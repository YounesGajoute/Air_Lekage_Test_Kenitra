import { EventEmitter } from 'events';
import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { ETHERCAT_CONFIG } from '../constants/ethercatConfig';

/**
 * ValveGPIOController interface for compatibility
 */
export interface ValveGPIOController {
  setInletValve(chamber: number, open: boolean): void;
  setOutletValve(chamber: number, open: boolean): void;
  setEmptyTankValve(chamber: number, open: boolean): void;
  getStatus(): any;
}

/**
 * EtherCAT Manager
 * Implements EtherCAT communication using pysoem via Python bridge
 * Controls valves, LEDs, and buttons through EtherCAT I/O modules
 * 
 * Uses XHS_ECT_MD1616_V2.0 device (16DI/16DO) or similar EtherCAT I/O modules
 * Communication via Python subprocess bridge using pysoem library
 */
export class EtherCATManager implements ValveGPIOController {
  private pythonProcess: ChildProcess | null = null;
  private isInitialized: boolean = false;
  private interfaceName: string;
  private deviceName: string;
  private xmlPath: string;
  private readonly defaultTimeout: number = 5000; // Increased to 5s for Python bridge processing time
  
  // State tracking
  private valveStates: Map<string, boolean> = new Map();
  private ledStates: Map<number, boolean> = new Map();
  private buttonStates: Map<number, boolean> = new Map();
  private outletEmptyState: Map<number, 'outlet' | 'empty' | 'closed'> = new Map();
  
  // Event handlers
  private buttonCallbacks: Map<number, (state: boolean) => void> = new Map();
  private onStartCallback?: () => void;
  private onStopCallback?: () => void;
  private eventEmitter: EventEmitter = new EventEmitter();
  
  // Communication
  // Use Map keyed by command ID to match responses correctly (handles out-of-order responses)
  private pendingCommands: Map<number, { 
    command: string; 
    resolve: (result: any) => void; 
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
    timestamp: number; // When command was sent (for cleanup and late response handling)
    timedOut: boolean; // Track if command already timed out (for late response handling)
  }> = new Map();
  private commandIdCounter: number = 0; // Integer counter for command IDs (prevents floating-point precision issues)
  private isProcessing: boolean = false;
  private readBuffer: string = '';
  private staleCommandCleanupTimer: NodeJS.Timeout | null = null;
  private readonly staleCommandCleanupInterval: number = 30000; // Clean up stale commands every 30 seconds
  private readonly commandGracePeriod: number = 5000; // Keep timed-out commands for 5 seconds to handle late responses
  private readonly maxPendingCommands: number = 10; // Maximum concurrent pending commands to prevent bridge overload
  private seenUnknownIds: Set<number> = new Set(); // Track unknown IDs to reduce log noise (only log once per ID)
  private unknownIdCleanupTimer: NodeJS.Timeout | null = null; // Periodic cleanup of seenUnknownIds set
  
  // Health monitoring
  private healthCheckTimer: NodeJS.Timeout | null = null;
  private connectionHealthy: boolean = false;
  private readonly healthCheckInterval: number = 5000; // 5 seconds
  
  // Error state tracking
  private lastError: string | null = null;
  private initializationError: Error | null = null;
  
  // Pin mapping loaded from build-time constants (config/ethercat.config.json)
  // Outputs: 0-15 (DO0-DO15)
  // Inputs: 0-15 (DI0-DI15)
  private readonly NUM_CHAMBERS: number;
  
  // Pin assignments from build-time constants (supports 1-3 chambers)
  private readonly INLET_PINS: number[];      // One pin per chamber (from config)
  private readonly OUTLET_PINS: number[];    // One pin per chamber (shared with empty, from config)
  private readonly EMPTY_TANK_PINS: number[]; // Same as outlet (shared pin, from config)
  
  // User interface pins (from config)
  private readonly START_BTN_PIN: number;
  private readonly STOP_BTN_PIN: number;
  private readonly LED_GREEN_PIN: number;
  private readonly LED_RED_PIN: number;
  private readonly LED_YELLOW_PIN: number;
  
  constructor(interfaceName?: string, deviceName?: string, xmlPath?: string, chamberCount?: number) {
    this.interfaceName = interfaceName || 'eth0';
    this.deviceName = deviceName || 'XHS_ECT_MD1616_V2.0';
    // Handle both absolute and relative paths
    if (xmlPath) {
      this.xmlPath = path.isAbsolute(xmlPath) ? xmlPath : path.join(process.cwd(), xmlPath);
    } else {
      this.xmlPath = path.join(process.cwd(), 'XHS_ECT_050_v2.0 2.xml');
    }
    
    // Load chamber count from parameter or build-time constant
    this.NUM_CHAMBERS = chamberCount || this.loadChamberCount();
    
    // Load pin assignments from build-time constants (config/ethercat.config.json)
    try {
      // Use build-time constants
      this.INLET_PINS = [...ETHERCAT_CONFIG.inletPins];
      this.OUTLET_PINS = [...ETHERCAT_CONFIG.outletPins];
      this.EMPTY_TANK_PINS = [...ETHERCAT_CONFIG.emptyTankPins];
      this.START_BTN_PIN = ETHERCAT_CONFIG.startButton;
      this.STOP_BTN_PIN = ETHERCAT_CONFIG.stopButton;
      this.LED_GREEN_PIN = ETHERCAT_CONFIG.statusLedGreen;
      this.LED_RED_PIN = ETHERCAT_CONFIG.statusLedRed;
      this.LED_YELLOW_PIN = ETHERCAT_CONFIG.statusLedYellow;
      
      // Validate pin arrays match chamber count
      if (this.INLET_PINS.length !== this.NUM_CHAMBERS) {
        console.warn(`⚠️  EtherCAT inletPins length (${this.INLET_PINS.length}) does not match chamber_count (${this.NUM_CHAMBERS})`);
      }
      if (this.OUTLET_PINS.length !== this.NUM_CHAMBERS) {
        console.warn(`⚠️  EtherCAT outletPins length (${this.OUTLET_PINS.length}) does not match chamber_count (${this.NUM_CHAMBERS})`);
      }
      
      console.log(`EtherCAT: Loaded pin configuration from build-time constants`);
      console.log(`  Inlet pins: ${this.INLET_PINS.join(', ')}`);
      console.log(`  Outlet/Empty pins: ${this.OUTLET_PINS.join(', ')}`);
    } catch (error) {
      // Fallback to default pin assignments if constants not available
      console.warn('⚠️  EtherCAT config constants not available, using default pin assignments');
      this.INLET_PINS = this.initializeDefaultInletPins();
      this.OUTLET_PINS = this.initializeDefaultOutletPins();
      this.EMPTY_TANK_PINS = this.OUTLET_PINS;
      this.START_BTN_PIN = 0;
      this.STOP_BTN_PIN = 1;
      this.LED_GREEN_PIN = 14;
      this.LED_RED_PIN = 15;
      this.LED_YELLOW_PIN = 13;
    }
  }
  
  /**
   * Load chamber count from build-time constant
   * CRITICAL: Chamber count is ONLY checked at build time (npm run build)
   * In production, it works according to the chamber_count set before building
   * No runtime reading from system.config.json - uses build-time constant only
   */
  private loadChamberCount(): number {
    // Import build-time constant (generated during npm run build)
    const { CHAMBER_COUNT } = require('../constants/chamberCount');
    
    // Validate the constant exists and is valid
    if (!CHAMBER_COUNT || CHAMBER_COUNT < 1 || CHAMBER_COUNT > 3) {
      throw new Error(
        `Invalid CHAMBER_COUNT constant: ${CHAMBER_COUNT}. ` +
        `Must be between 1 and 3. ` +
        `This constant is generated at build time from config/system.config.json. ` +
        `Please rebuild the application with: npm run build`
      );
    }
    
    return CHAMBER_COUNT;
  }
  
  /**
   * Initialize default inlet valve pins (fallback if config not available)
   */
  private initializeDefaultInletPins(): number[] {
    const pins: number[] = [];
    for (let i = 0; i < this.NUM_CHAMBERS; i++) {
      pins.push(i * 2); // DO0, DO2, DO4 for chambers 0, 1, 2
    }
    return pins;
  }
  
  /**
   * Initialize default outlet/empty valve pins (fallback if config not available)
   */
  private initializeDefaultOutletPins(): number[] {
    const pins: number[] = [];
    for (let i = 0; i < this.NUM_CHAMBERS; i++) {
      pins.push(i * 2 + 1); // DO1, DO3, DO5 for chambers 0, 1, 2
    }
    return pins;
  }
  
  /**
   * Initialize EtherCAT connection via Python bridge
   * 
   * DEEP CORRECTION based on test_ethercat_io_sudo.sh pattern:
   * - Proactively brings interface up after 3 attempts (not just on last attempt)
   * - Uses sudo -E pattern (preserves environment) for reliable execution
   * - Increased timeouts and verification attempts for network manager operations
   * - Better error handling with graceful degradation
   * - Matches test script approach for consistent behavior
   */
  async initialize(): Promise<void> {
    try {
      // CRITICAL: Based on test_ethercat_io_sudo.sh pattern - just check interface exists, optionally try to bring it up, then proceed
      // The test script doesn't wait for interface to be UP - it just runs Python script with sudo -E
      // Python bridge handles interface connection, carrier checks, and error reporting
      
      const maxRetries = 20; // Wait up to 60s for interface to appear at boot time
      const retryDelay = 3000; // 3 seconds between checks
      let interfaceReady = false;
      let interfaceExists = false;
      let interfaceUp = false;
      
      console.log(`⏳ Checking for EtherCAT interface '${this.interfaceName}'...`);
      
      const { execSync } = require('child_process');
      
      // Step 1: Wait for interface to exist (important at boot time)
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        const interfacePath = `/sys/class/net/${this.interfaceName}`;
        if (fs.existsSync(interfacePath)) {
          interfaceExists = true;
          break;
        }
        if (attempt < maxRetries) {
          // Log every 5 attempts to avoid spam
          if (attempt % 5 === 0 || attempt <= 3) {
            console.log(`⏳ Interface ${this.interfaceName} not found yet, waiting... (attempt ${attempt}/${maxRetries})`);
          }
          await new Promise(resolve => setTimeout(resolve, retryDelay));
        }
      }
      
      if (!interfaceExists) {
        // List available interfaces for better error message
        const netDir = '/sys/class/net';
        let availableInterfaces: string[] = [];
        try {
          if (fs.existsSync(netDir)) {
            availableInterfaces = fs.readdirSync(netDir).filter(item => {
              const itemPath = path.join(netDir, item);
              return fs.statSync(itemPath).isDirectory();
            });
          }
        } catch (e) {
          // Ignore errors when listing interfaces
        }
        const availableMsg = availableInterfaces.length > 0 
          ? ` Available interfaces: ${availableInterfaces.join(', ')}`
          : '';
        throw new Error(`EtherCAT interface '${this.interfaceName}' does not exist after ${maxRetries} attempts (${maxRetries * retryDelay / 1000}s).${availableMsg}`);
      }
      
      // Find interface helper script (for bringing interface up with sudo)
      const projectRoot = process.cwd();
      const interfaceHelperPaths = [
        path.join(projectRoot, 'dist', 'scripts', 'ethercat_interface_up.sh'), // Packaged build
        path.join(projectRoot, 'scripts', 'ethercat_interface_up.sh'), // Source build
        path.join(__dirname, '../../scripts/ethercat_interface_up.sh'), // Fallback relative path
      ];
      let interfaceHelperScript: string | null = null;
      for (const helperPath of interfaceHelperPaths) {
        if (fs.existsSync(helperPath)) {
          interfaceHelperScript = helperPath;
          break;
        }
      }
      
      // Step 2: Check interface status and optionally try to bring it up
      // CRITICAL: Based on test_ethercat_io_sudo.sh pattern - the test script does NOT verify interface is UP.
      // It just runs the Python script with sudo -E. The Python bridge handles the connection.
      // We should: 1) Check if interface exists (already done), 2) Optionally try to bring it up once,
      // 3) Proceed immediately to start Python bridge (don't wait for interface to be UP).
      
      console.log(`✓ Interface ${this.interfaceName} exists`);
      
      // Optionally check interface status and try to bring it up (non-blocking)
      try {
        const interfaceStatus = execSync(`ip link show ${this.interfaceName}`, { encoding: 'utf-8', timeout: 3000 });
        
        if (interfaceStatus.includes('state UP')) {
          interfaceUp = true;
          console.log(`✓ Interface ${this.interfaceName} is UP`);
          
          // Check for PROMISC mode (EtherCAT doesn't work with PROMISC)
          if (interfaceStatus.includes('PROMISC')) {
            console.log(`⚠️  Interface ${this.interfaceName} is in PROMISC mode (disabling for EtherCAT)...`);
            try {
              if (interfaceHelperScript) {
                execSync(`bash "${interfaceHelperScript}" ${this.interfaceName} promisc_off`, { timeout: 5000, stdio: 'pipe' });
              } else {
                try {
                  execSync(`sudo -E ip link set ${this.interfaceName} promisc off`, { timeout: 5000, stdio: 'pipe' });
                } catch (e) {
                  // Ignore if it fails
                }
              }
            } catch (e) {
              // Ignore if it fails
            }
          }
        } else {
          // Interface exists but is not UP - try to bring it up once (non-blocking)
          console.log(`⚠️  Interface ${this.interfaceName} is not UP, attempting to bring it up...`);
          console.log(`   (Using sudo -E pattern from test_ethercat_io_sudo.sh for reliable execution)`);
          
          try {
            if (interfaceHelperScript) {
              console.log(`  → Using sudo helper script: ${interfaceHelperScript}`);
              const scriptOutput = execSync(`bash "${interfaceHelperScript}" ${this.interfaceName} promisc_off 2>&1`, { 
                timeout: 15000,
                encoding: 'utf-8'
              });
              // Log script output
              if (scriptOutput && scriptOutput.trim()) {
                const lines = scriptOutput.trim().split('\n');
                lines.forEach((line: string) => {
                  if (line.trim()) {
                    console.log(`  → ${line.trim()}`);
                  }
                });
              }
            } else {
              // Fallback: try with sudo -E directly
              console.log(`  → Helper script not found, trying sudo -E commands...`);
              try {
                execSync(`sudo -E ip link set ${this.interfaceName} promisc off`, { timeout: 5000, stdio: 'pipe' });
              } catch (e) {
                // Ignore errors when disabling PROMISC
              }
              execSync(`sudo -E ip link set ${this.interfaceName} up`, { timeout: 10000, stdio: 'pipe' });
              console.log(`  → Interface bring-up command executed`);
            }
          } catch (e) {
            // Ignore errors - Python bridge will handle connection
            console.warn(`  → Could not bring interface up (this is OK - Python bridge will handle connection)`);
          }
        }
      } catch (error) {
        // If we can't check interface status, that's OK - Python bridge will handle it
        console.warn(`⚠️  Could not check interface status: ${error instanceof Error ? error.message : String(error)}`);
        console.warn(`   Proceeding anyway - Python bridge will handle connection`);
      }
      
      // CRITICAL: According to test_ethercat_io_sudo.sh pattern, we proceed immediately
      // The test script doesn't wait for interface to be UP - it just runs Python script
      interfaceReady = true;
      
      // CRITICAL FIX: According to test_ethercat_io_sudo.sh pattern, we should NOT require interface to be UP.
      // The test script doesn't check if interface is UP - it just runs the Python script with sudo -E.
      // The Python bridge (ethercat_bridge.py) will handle opening the interface and checking carrier status.
      // If interfaceReady is true, it means we've done what we can (brought up interface if needed),
      // and we should proceed to let Python bridge handle the actual connection.
      if (!interfaceReady) {
        const netDir = '/sys/class/net';
        let availableInterfaces: string[] = [];
        try {
          if (fs.existsSync(netDir)) {
            availableInterfaces = fs.readdirSync(netDir).filter(item => {
              const itemPath = path.join(netDir, item);
              return fs.statSync(itemPath).isDirectory();
            });
          }
        } catch (e) {
          // Ignore errors when listing interfaces
        }
        
        const availableMsg = availableInterfaces.length > 0 
          ? ` Available interfaces: ${availableInterfaces.join(', ')}`
          : '';
        throw new Error(`EtherCAT interface '${this.interfaceName}' initialization failed after ${maxRetries} attempts (${maxRetries * retryDelay / 1000}s).${availableMsg}`);
      }
      
      // CRITICAL: Based on test_ethercat_io_sudo.sh pattern - no waiting/stabilization needed
      // The test script just runs Python script immediately after ensuring interface exists
      // Python bridge will handle interface connection, carrier check, and error handling
      console.log(`✓ Interface ${this.interfaceName} ready - proceeding to start Python bridge`);
      if (!interfaceUp) {
        console.log(`   Note: Interface is not UP (may be NetworkManager-managed) - Python bridge will handle connection`);
      }
      
      // Verify XML file exists
      if (!fs.existsSync(this.xmlPath)) {
        throw new Error(`EtherCAT XML file not found: ${this.xmlPath}`);
      }
      
      // Find Python bridge script
      // Try multiple paths: dist/scripts (for packaged builds), scripts (for source), or project root
      // Note: projectRoot already declared above for interface helper script
      const possiblePaths = [
        path.join(projectRoot, 'dist', 'scripts', 'ethercat_bridge.py'), // Packaged build
        path.join(projectRoot, 'scripts', 'ethercat_bridge.py'), // Source build
        path.join(__dirname, '../../scripts/ethercat_bridge.py'), // Fallback relative path
      ];
      
      let bridgeScript: string | null = null;
      for (const scriptPath of possiblePaths) {
        if (fs.existsSync(scriptPath)) {
          bridgeScript = scriptPath;
          break;
        }
      }
      
      if (!bridgeScript) {
        throw new Error(`EtherCAT bridge script not found. Searched: ${possiblePaths.join(', ')}`);
      }
      
      // Determine Python executable and execution method
      // Priority: 1) File capabilities on Python (most reliable), 2) Sudo wrapper (if allowed)
      // CRITICAL: Node.js spawn() does NOT inherit AmbientCapabilities from systemd service
      // We must use either file capabilities on Python executable OR sudo wrapper
      
      const venvPython = path.join(projectRoot, 'venv_ethercat', 'bin', 'python3');
      let pythonExecutable: string;
      let pythonArgs: string[];
      let pythonEnv: NodeJS.ProcessEnv = { ...process.env };
      let useSudoWrapper = false;
      let sudoWrapperScript: string | null = null;
      
      // Find capability-preserving wrapper script (CRITICAL: Node.js spawn() doesn't preserve file capabilities)
      // The wrapper script has cap_net_raw+ep set and uses exec to preserve capabilities
      const capabilityWrapperPaths = [
        path.join(projectRoot, 'dist', 'scripts', 'ethercat_python_wrapper.sh'),
        path.join(projectRoot, 'scripts', 'ethercat_python_wrapper.sh'),
      ];
      let capabilityWrapperScript: string | null = null;
      for (const wrapperPath of capabilityWrapperPaths) {
        if (fs.existsSync(wrapperPath) && fs.statSync(wrapperPath).isFile()) {
          capabilityWrapperScript = wrapperPath;
          break;
        }
      }
      
      // Find sudo wrapper script (for fallback)
      const sudoWrapperPaths = [
        path.join(projectRoot, 'dist', 'scripts', 'ethercat_bridge_sudo.sh'),
        path.join(projectRoot, 'scripts', 'ethercat_bridge_sudo.sh'),
      ];
      for (const wrapperPath of sudoWrapperPaths) {
        if (fs.existsSync(wrapperPath) && fs.statSync(wrapperPath).isFile()) {
          sudoWrapperScript = wrapperPath;
          break;
        }
      }
      
      // Check if we can use sudo (NoNewPrivileges must be false)
      const hasNoNewPrivileges = process.env.SYSTEMD_NO_NEW_PRIVILEGES === '1';
      const canUseSudo = sudoWrapperScript !== null && !hasNoNewPrivileges;
      
      // CRITICAL: Node.js spawn() does NOT preserve file capabilities when executing Python directly
      // Solution: Use sudo wrapper (most reliable) or capability wrapper script
      // Strategy priority:
      // 1. Sudo wrapper (most reliable - works consistently, requires passwordless sudo)
      // 2. Capability wrapper script (may not work due to Linux capability limitations with exec/spawn)
      // 3. Direct Python with file capabilities (may not work due to spawn() limitation)
      
      // Prefer sudo wrapper if available (it works consistently)
      const preferSudo = canUseSudo && sudoWrapperScript !== null;
      
      if (fs.existsSync(venvPython)) {
        // Determine if we're using a wrapper script (sudo or capability wrapper)
        // Both wrapper scripts set PYTHONPATH themselves
        const usingWrapper = preferSudo || capabilityWrapperScript !== null;
        
        // Set up PYTHONPATH to include venv site-packages (only if NOT using wrapper)
        // The wrapper scripts set PYTHONPATH themselves, so setting it here would cause duplication
        if (!usingWrapper) {
          const venvLib = path.join(projectRoot, 'venv_ethercat', 'lib');
          try {
            const libContents = fs.readdirSync(venvLib);
            const pythonVersionDir = libContents.find(dir => dir.startsWith('python'));
            if (pythonVersionDir) {
              const sitePackagesPath = path.join(venvLib, pythonVersionDir, 'site-packages');
              if (fs.existsSync(sitePackagesPath)) {
                const currentPythonPath = pythonEnv.PYTHONPATH || '';
                pythonEnv.PYTHONPATH = currentPythonPath 
                  ? `${sitePackagesPath}:${currentPythonPath}`
                  : sitePackagesPath;
              }
            }
          } catch (error) {
            console.warn('⚠️  Could not find venv site-packages, pysoem may not be found');
          }
        }
        
        // PREFERRED: Use sudo wrapper if available (most reliable)
        if (preferSudo && sudoWrapperScript) {
          pythonExecutable = '/bin/bash';
          pythonArgs = [sudoWrapperScript, this.interfaceName, this.deviceName, this.xmlPath];
          useSudoWrapper = true;
          console.log('Using EtherCAT sudo wrapper script (recommended):');
          console.log(`  → Wrapper: ${sudoWrapperScript}`);
          console.log('  → Uses sudo -E to preserve environment and ensure proper permissions');
          console.log(`  → Bridge script: ${bridgeScript}`);
        } else if (capabilityWrapperScript) {
          // FALLBACK: Use capability wrapper script (may not work due to Linux capability limitations)
          pythonExecutable = capabilityWrapperScript;
          pythonArgs = [bridgeScript, this.interfaceName, this.deviceName, this.xmlPath];
          console.log('Using capability-preserving wrapper script (fallback):');
          console.log(`  → Wrapper: ${capabilityWrapperScript}`);
          console.log(`  → Wrapper has cap_net_raw+ep set (preserves capabilities through exec)`);
          console.log(`  → Bridge script: ${bridgeScript}`);
          console.log('  → Note: If this fails, sudo wrapper is recommended');
          // NOTE: PYTHONPATH is set by the wrapper script itself, so we don't need to set it here
          // The wrapper script will find venv_ethercat and set PYTHONPATH correctly
          // Setting it here would cause duplication and potential conflicts
        } else {
          // FALLBACK: Try direct Python execution (may not work due to spawn() limitation)
          try {
            const resolvedPath = fs.realpathSync(venvPython);
            pythonExecutable = resolvedPath;
            pythonArgs = [bridgeScript, this.interfaceName, this.deviceName, this.xmlPath];
            console.warn('⚠️  Using Python directly (capability wrapper not found)');
            console.warn('⚠️  This may fail - Node.js spawn() does not preserve file capabilities');
            console.log(`  → Python: ${resolvedPath}`);
            console.log(`  → PYTHONPATH: ${pythonEnv.PYTHONPATH || '(not set)'}`);
            console.log('  → File capabilities (cap_net_raw+ep) should be set on Python executable');
            console.log('  → If this fails, ensure wrapper script exists and has capabilities set');
            
            // Fallback to sudo wrapper if available and allowed
            if (canUseSudo && sudoWrapperScript) {
              console.log('  → Fallback: sudo wrapper available if capabilities fail');
            }
          } catch (error) {
            // If realpath fails, fall back to sudo wrapper or error
            if (canUseSudo && sudoWrapperScript) {
              pythonExecutable = '/bin/bash';
              pythonArgs = [sudoWrapperScript, this.interfaceName, this.deviceName, this.xmlPath];
              useSudoWrapper = true;
              console.log('⚠️  Could not resolve Python symlink, using sudo wrapper instead');
            } else {
              throw new Error(`Could not resolve Python executable path: ${error}. ` +
                (canUseSudo ? 'Sudo wrapper not available.' : 'NoNewPrivileges prevents sudo.'));
            }
          }
        }
      } else {
        // Venv not found - use sudo wrapper if available
        if (canUseSudo && sudoWrapperScript) {
          pythonExecutable = '/bin/bash';
          pythonArgs = [sudoWrapperScript, this.interfaceName, this.deviceName, this.xmlPath];
          useSudoWrapper = true;
          console.warn('⚠️  Virtual environment not found, using sudo wrapper');
        } else {
          throw new Error(
            `EtherCAT virtual environment not found at ${venvPython}. ` +
            `Run: ./scripts/setup_ethercat_venv.sh\n` +
            (hasNoNewPrivileges 
              ? 'Also: Capabilities must be set via: sudo bash scripts/setup_ethercat_permissions.sh'
              : 'Sudo wrapper not available.')
          );
        }
      }
      
      // CRITICAL: Working directory must match wrapper script expectation
      // The wrapper script changes to project root (PROJECT_ROOT)
      // We should use projectRoot as working directory to match wrapper behavior
      const workingDirectory = projectRoot;
      
      // Merge with process.env to ensure all environment variables are available
      // CRITICAL: Match test_ethercat_io_sudo.sh pattern:
      // 1. Wrapper script sets PYTHONUNBUFFERED=1 for unbuffered output
      // 2. Wrapper script uses sudo -E to preserve environment
      // 3. Wrapper script changes to project root before execution
      // 4. Wrapper script handles venv Python detection
      const mergedEnv = {
        ...process.env,
        ...pythonEnv,
      };
      
      // CRITICAL: Set PYTHONUNBUFFERED=1 to match wrapper script behavior
      // This ensures Python output is not buffered (important for real-time log messages)
      // The wrapper script sets this, but we also set it here for consistency
      // When using wrapper script, it will override, but setting here ensures it's available
      mergedEnv.PYTHONUNBUFFERED = '1';
      
      console.log('Starting EtherCAT Python bridge...');
      console.log(`  Working directory: ${workingDirectory}`);
      if (useSudoWrapper || capabilityWrapperScript) {
        console.log(`  Executable: ${pythonExecutable} (wrapper script)`);
        if (useSudoWrapper) {
          console.log(`  → Wrapper pattern: matches test_ethercat_io_sudo.sh`);
          console.log(`  → Wrapper uses: sudo -E (preserves environment)`);
          console.log(`  → Wrapper sets: PYTHONUNBUFFERED=1 (unbuffered output)`);
          console.log(`  → Wrapper changes to: PROJECT_ROOT before execution`);
        }
      } else {
        console.log(`  Python: ${pythonExecutable}`);
      }
      console.log(`  Interface: ${this.interfaceName}`);
      console.log(`  Device: ${this.deviceName}`);
      console.log(`  XML Path: ${this.xmlPath}`);
      console.log(`  Chambers: ${this.NUM_CHAMBERS}`);
      console.log(`  Pin Mapping:`);
      console.log(`    Inlet valves: ${this.INLET_PINS.map((p, i) => `Ch${i}=DO${p}`).join(', ')}`);
      console.log(`    Outlet/Empty valves: ${this.OUTLET_PINS.map((p, i) => `Ch${i}=DO${p}`).join(', ')}`);
      console.log(`    LEDs: Green=DO${this.LED_GREEN_PIN}, Red=DO${this.LED_RED_PIN}, Yellow=DO${this.LED_YELLOW_PIN}`);
      console.log(`    Buttons: Start=DI${this.START_BTN_PIN}, Stop=DI${this.STOP_BTN_PIN}`);
      
      // Log environment info for debugging
      if (capabilityWrapperScript) {
        // Wrapper script sets PYTHONPATH itself, so don't log it here
        console.log('  → Environment: PYTHONPATH will be set by wrapper script');
        console.log('  → PYTHONUNBUFFERED=1 (set for unbuffered output)');
      } else if (useSudoWrapper && sudoWrapperScript) {
        // Wrapper script handles environment setup (PYTHONPATH, PYTHONUNBUFFERED)
        // It uses sudo -E to preserve environment variables
        console.log('  → Environment: PYTHONPATH will be set by wrapper script');
        console.log('  → Environment: PYTHONUNBUFFERED will be set by wrapper script');
        console.log('  → Wrapper uses sudo -E to preserve environment');
      } else if (pythonEnv.PYTHONPATH) {
        console.log(`  → PYTHONPATH: ${pythonEnv.PYTHONPATH}`);
        console.log(`  → PYTHONUNBUFFERED: ${mergedEnv.PYTHONUNBUFFERED || 'not set'}`);
      }
      
      // Spawn Python process
      // Note: Using sudo wrapper script is most reliable for permissions
      // Alternative: Set capabilities with: sudo bash scripts/setup_ethercat_permissions.sh
      // The sudo wrapper uses sudo -E to preserve environment variables
      
      this.pythonProcess = spawn(pythonExecutable, pythonArgs, {
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: workingDirectory, // Use project root to match wrapper script behavior
        env: mergedEnv,
        // Allow the process to request sudo password if needed (for interactive use)
        // In production, configure passwordless sudo for this specific command
        // The wrapper script uses exec with sudo -E, which preserves environment
      });
      
      // Handle stdout (JSON responses)
      this.pythonProcess.stdout?.on('data', (data: Buffer) => {
        this.readBuffer += data.toString();
        this.processResponses();
      });
      
      // Handle stderr (errors/logs)
      this.pythonProcess.stderr?.on('data', (data: Buffer) => {
        const message = data.toString().trim();
        if (message) {
          console.log(`[EtherCAT Python]: ${message}`);
        }
      });
      
      // Handle process exit (especially important for early failures)
      let processExitedBeforeInit = false;
      let processExitCode: number | null = null;
      let processExitSignal: string | null = null;
      
      this.pythonProcess.on('exit', (code, signal) => {
        processExitCode = code;
        processExitSignal = signal;
        console.error(`EtherCAT Python bridge exited with code ${code}, signal ${signal}`);
        
        // If process exits before initialization completes, mark it
        if (!this.isInitialized) {
          processExitedBeforeInit = true;
          console.error('❌ EtherCAT Python bridge exited before initialization completed');
          console.error('   This usually indicates:');
          console.error('   1. Permission error (missing cap_net_raw capability)');
          console.error('   2. Interface not ready or not accessible');
          console.error('   3. EtherCAT device not connected or not powered');
          console.error('   4. Python bridge script error');
        }
        
        this.isInitialized = false;
        this.connectionHealthy = false;
        this.pythonProcess = null;
      });
      
      // Wait for initialization - direct execution (retry only on actual errors)
      // CRITICAL: Send init command immediately - only retry if there's an actual error
      // Enhanced retry logic with progressive delays for different error types
      const maxInitRetries = 3; // Keep at 3 for reasonable startup time
      const initRetryDelay = 2000; // Base delay (carrier errors use progressive delays)
      let initResult: any = null;
      let lastError: Error | null = null;
      
      console.log('⏳ Sending initialization command to EtherCAT Python bridge...');
      console.log(`   Timeout: 15 seconds per attempt (allows time for device scanning and state transitions)`);
      console.log(`   Retries: ${maxInitRetries} attempts (only on errors)`);
      
      for (let attempt = 1; attempt <= maxInitRetries; attempt++) {
        try {
          // Minimal wait only to ensure process started (reduced from 500ms to 100ms)
          if (attempt === 1) {
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          
          // Check if process exited - if so and it's retryable, restart the process
          if (processExitedBeforeInit || (this.pythonProcess === null || this.pythonProcess.killed)) {
            // Check if this is a retryable error (device not ready at boot)
            const exitInfo = processExitCode !== null 
              ? `exit code ${processExitCode}${processExitSignal ? `, signal ${processExitSignal}` : ''}`
              : 'unknown reason';
            
            if (attempt < maxInitRetries) {
              console.log(`⚠️  EtherCAT Python bridge exited (${exitInfo}) - restarting and retrying...`);
              console.log(`⏳ Retrying (attempt ${attempt + 1}/${maxInitRetries})...`);
              
              // Clean up old process reference
              this.pythonProcess = null;
              processExitedBeforeInit = false;
              processExitCode = null;
              processExitSignal = null;
              
              // Minimal wait before restarting (reduced delay)
              await new Promise(resolve => setTimeout(resolve, 1000));
              
              // Restart the Python bridge process
              // CRITICAL: Use same environment and working directory as initial spawn
              // This matches the wrapper script pattern and ensures consistency
              console.log('🔄 Restarting EtherCAT Python bridge process...');
              this.pythonProcess = spawn(pythonExecutable, pythonArgs, {
                stdio: ['pipe', 'pipe', 'pipe'],
                cwd: workingDirectory, // Use project root to match wrapper script behavior
                env: mergedEnv, // Use same environment with PYTHONUNBUFFERED=1
              });
              
              // Re-setup event handlers for new process
              this.pythonProcess.stdout?.on('data', (data: Buffer) => {
                this.readBuffer += data.toString();
                this.processResponses();
              });
              
              this.pythonProcess.stderr?.on('data', (data: Buffer) => {
                const message = data.toString().trim();
                if (message) {
                  console.log(`[EtherCAT Python]: ${message}`);
                }
              });
              
              this.pythonProcess.on('exit', (code, signal) => {
                processExitCode = code;
                processExitSignal = signal;
                console.error(`EtherCAT Python bridge exited with code ${code}, signal ${signal}`);
                if (!this.isInitialized) {
                  processExitedBeforeInit = true;
                }
                this.isInitialized = false;
                this.connectionHealthy = false;
                this.pythonProcess = null;
              });
              
              // Minimal wait for process to start (reduced from 1000ms to 200ms)
              await new Promise(resolve => setTimeout(resolve, 200));
              continue; // Retry the initialization
            } else {
              // Last attempt - throw error
              throw new Error(
                `EtherCAT Python bridge exited before initialization (${exitInfo}) after ${maxInitRetries} attempts. ` +
                `This usually indicates a permission error or interface access issue. ` +
                `Check logs above for details. ` +
                `Solution: Run 'sudo bash scripts/setup_ethercat_permissions.sh' to set capabilities.`
              );
            }
          }
          
          if (attempt > 1) {
            console.log(`⏳ Retrying EtherCAT initialization (attempt ${attempt}/${maxInitRetries})...`);
            // Minimal delay only if retrying due to error (reduced from 5s to 1s)
            await new Promise(resolve => setTimeout(resolve, 1000));
            
            // Verify process is still running before retry
            if (this.pythonProcess === null || this.pythonProcess.killed) {
              // Process died during wait - will be handled in next iteration
              continue;
            }
          }
          
          // Send init command immediately (no pre-delay)
          initResult = await this.sendCommand('init', {}, 15000);
          
          // If we get here, initialization succeeded
          if (initResult && initResult.status === 'ok') {
            if (attempt > 1) {
              console.log(`✅ EtherCAT initialization succeeded on attempt ${attempt}`);
            } else {
              console.log(`✅ EtherCAT initialization successful (direct)`);
            }
            break;
          }
          
          // If result indicates error, check if it's retryable
          const errorMsg = initResult?.error || 'Unknown error';
          lastError = new Error(errorMsg);
          
          // CRITICAL: Enhanced error categorization for better retry logic
          const errorLower = errorMsg.toLowerCase();
          const isCarrierError = errorLower.includes('no carrier') || 
                                 errorLower.includes('no-carrier') ||
                                 errorLower.includes('carrier signal');
          const isPermissionError = errorLower.includes('permission') ||
                                    errorLower.includes('cap_net_raw') ||
                                    errorLower.includes('could not open') ||
                                    errorLower.includes('failed to open ethercat interface');
          const isDeviceNotFound = errorLower.includes('device') && 
                                   (errorLower.includes('not found') || errorLower.includes('not available'));
          const isInterfaceError = errorLower.includes('interface') && 
                                   (errorLower.includes('does not exist') || errorLower.includes('not ready'));
          const isRetryableError = isCarrierError || 
                                   isPermissionError ||
                                   isDeviceNotFound ||
                                   isInterfaceError ||
                                   errorLower.includes('failed to open') ||
                                   errorLower.includes('not ready') ||
                                   errorLower.includes('device not');
          
          // Carrier errors need longer retry delays (device might need time to power up or stabilize)
          // Permission errors are typically permanent but might be retryable if capabilities are set during retry
          // Device/interface errors might be temporary boot-time issues
          const isCarrierRetryable = isCarrierError && attempt < maxInitRetries;
          const isOtherRetryable = !isCarrierError && isRetryableError && attempt < maxInitRetries;
          
          if (!isRetryableError || attempt === maxInitRetries) {
            // Non-retryable error or last attempt - throw error with enhanced context
            if (isCarrierError) {
              const enhancedError = new Error(
                `${errorMsg}\n\n` +
                `EtherCAT initialization failed: No carrier signal detected after ${maxInitRetries} attempts.\n` +
                `This usually indicates:\n` +
                `  1. EtherCAT device is not physically connected to ${this.interfaceName}\n` +
                `  2. EtherCAT device is not powered on\n` +
                `  3. Cable is damaged or not properly connected\n` +
                `  4. Interface ${this.interfaceName} is not configured correctly\n\n` +
                `The application will continue to run in degraded mode without hardware control.\n` +
                `To recover: Connect and power on the EtherCAT device, then restart the application.`
              );
              throw enhancedError;
            }
            throw lastError;
          }
          
          // Determine retry delay based on error type
          let retryDelay = initRetryDelay;
          if (isCarrierError) {
            // Progressive delay for carrier errors: 2s, 5s, 10s (gives device time to stabilize)
            const carrierDelays = [2000, 5000, 10000];
            retryDelay = carrierDelays[Math.min(attempt - 1, carrierDelays.length - 1)];
            console.log(`⚠️  Initialization attempt ${attempt} failed (carrier signal issue): ${errorMsg.substring(0, 150)}...`);
            console.log(`   Carrier errors may indicate device is still powering up or not connected`);
            console.log(`   Will retry in ${retryDelay/1000}s (${maxInitRetries - attempt} attempts remaining)`);
          } else if (isPermissionError) {
            console.log(`⚠️  Initialization attempt ${attempt} failed (permission issue): ${errorMsg.substring(0, 150)}...`);
            console.log(`   Will retry in ${retryDelay/1000}s (${maxInitRetries - attempt} attempts remaining)`);
            console.log(`   Note: If this persists, run: sudo bash scripts/setup_ethercat_permissions.sh`);
          } else {
            console.log(`⚠️  Initialization attempt ${attempt} failed (retryable): ${errorMsg.substring(0, 150)}...`);
            console.log(`   Will retry in ${retryDelay/1000}s (${maxInitRetries - attempt} attempts remaining)`);
          }
          
          // Wait before retrying (only if not last attempt)
          if (attempt < maxInitRetries) {
            await new Promise(resolve => setTimeout(resolve, retryDelay));
            
            // Before retrying carrier errors, optionally check if carrier signal is now available
            if (isCarrierError) {
              try {
                const carrierPath = `/sys/class/net/${this.interfaceName}/carrier`;
                if (fs.existsSync(carrierPath)) {
                  const carrierStatus = fs.readFileSync(carrierPath, 'utf-8').trim();
                  if (carrierStatus === "1") {
                    console.log(`✓ Carrier signal detected on ${this.interfaceName} - proceeding with retry`);
                  } else {
                    console.log(`⚠️  Still no carrier signal on ${this.interfaceName} - will retry anyway`);
                  }
                }
              } catch (e) {
                // Ignore carrier check errors - proceed with retry
              }
            }
          }
          
        } catch (error: any) {
          lastError = error;
          
          const errorMsg = error.message || String(error);
          const errorLower = errorMsg.toLowerCase();
          const isCarrierError = errorLower.includes('no carrier') || 
                                 errorLower.includes('no-carrier') ||
                                 errorLower.includes('carrier signal');
          
          // If this is the last attempt, throw enhanced error
          if (attempt === maxInitRetries) {
            if (isCarrierError) {
              const enhancedError = new Error(
                `${errorMsg}\n\n` +
                `EtherCAT initialization failed: No carrier signal detected after ${maxInitRetries} attempts.\n` +
                `This usually indicates:\n` +
                `  1. EtherCAT device is not physically connected to ${this.interfaceName}\n` +
                `  2. EtherCAT device is not powered on\n` +
                `  3. Cable is damaged or not properly connected\n` +
                `  4. Interface ${this.interfaceName} is not configured correctly\n\n` +
                `The application will continue to run in degraded mode without hardware control.\n` +
                `To recover: Connect and power on the EtherCAT device, then restart the application.`
              );
              throw enhancedError;
            }
            throw error;
          }
          
          // For non-last attempts, log the error and let the loop continue
          // The retry delay and logging is already handled in the main error handling block above
          // This catch block only handles exceptions thrown during sendCommand or other operations
          console.log(`⚠️  Initialization attempt ${attempt} failed (exception): ${errorMsg.substring(0, 150)}...`);
          console.log(`   Will retry in ${initRetryDelay/1000}s (${maxInitRetries - attempt} attempts remaining)`);
          
          // Wait before retrying (use base delay for exceptions, carrier-specific delays are handled in main error path)
          await new Promise(resolve => setTimeout(resolve, initRetryDelay));
        }
      }
      
      // If we get here without initResult, something went wrong
      if (!initResult) {
        throw lastError || new Error('EtherCAT initialization failed after all retries');
      }
      
      // Verify initialization result
      // CRITICAL: The Python bridge init() method only returns {"status": "ok", "slave_count": N}
      // after ALL slaves have successfully reached OP state (verified twice for stability).
      // According to ethercat_bridge.py lines 186-228:
      // - It waits up to 20 retries (4 seconds) for all slaves to reach OP state
      // - It verifies OP state by checking twice (with 100ms delay)
      // - It throws an exception if slaves don't reach OP state
      // - Only returns success when all slaves are confirmed in OP state
      if (initResult && initResult.status === 'ok') {
        console.log('✅ EtherCAT Python bridge initialization successful');
        if (initResult.slave_count !== undefined) {
          console.log(`   → Found ${initResult.slave_count} EtherCAT slave(s)`);
          console.log(`   → All slaves confirmed in OP (Operational) state by Python bridge`);
          console.log(`   → Python bridge verified OP state twice for stability (see ethercat_bridge.py:206-214)`);
        }
        
        // CRITICAL: No ping/state verification after initialization
        // After first initialization, EtherCAT stays in OP state and only performs I/O
        // The OP state maintainer thread in Python bridge continuously sends process data
        // to keep slaves in OP state (required every <200ms per XML BackToSafeopTimeout)
        // No need to verify state - just trust the bridge maintains OP state
        console.log('✅ EtherCAT initialization complete - OP state maintained by bridge (no verification needed)');
      } else {
        const errorMsg = initResult?.error || 'Unknown initialization error';
        // Check if error message contains permission-related keywords
        const isPermissionError = errorMsg.toLowerCase().includes('permission') || 
                                  errorMsg.toLowerCase().includes('could not open') ||
                                  errorMsg.toLowerCase().includes('cap_net_raw') ||
                                  errorMsg.toLowerCase().includes('failed to open ethercat interface');
        
        let fullErrorMsg = `EtherCAT initialization failed: ${errorMsg}`;
        
        if (isPermissionError) {
          fullErrorMsg += '\n\nCRITICAL: Permission error - Python process cannot access EtherCAT interface';
          fullErrorMsg += '\n\nSolution: Set file capabilities on Python executable';
          fullErrorMsg += '\n  1. Run: sudo bash scripts/setup_ethercat_permissions.sh';
          fullErrorMsg += '\n     This sets cap_net_raw+ep on venv_ethercat/bin/python3';
          fullErrorMsg += '\n  2. Verify capabilities are set:';
          fullErrorMsg += '\n     getcap venv_ethercat/bin/python3';
          fullErrorMsg += '\n     (Should show: cap_net_raw+ep)';
          fullErrorMsg += '\n  3. Verify interface exists and is UP:';
          fullErrorMsg += `\n     ip link show ${this.interfaceName}`;
          fullErrorMsg += '\n  4. Check if EtherCAT device is connected and powered on';
          fullErrorMsg += '\n\nNote: File capabilities must be set after Python updates';
        }
        
        throw new Error(fullErrorMsg);
      }
      
      // CRITICAL: At this point, the Python bridge has confirmed:
      // 1. All slaves have reached OP state (verified twice for stability)
      // 2. OP state maintainer thread has started (sends process data every 5ms to maintain OP)
      // 3. Device will stay in OP state as long as process data continues (<200ms intervals)
      // See ethercat_bridge.py lines 186-233 for detailed OP state verification logic
      
      // CRITICAL: Do NOT start health monitoring after first initialization
      // After first initialization, EtherCAT stays in OP state and only performs I/O
      // No state verification needed - the bridge maintains OP state automatically
      // Health monitoring would cause unnecessary ping commands that could interfere
      
      // Start stale command cleanup timer
      this.startStaleCommandCleanup();
      
      // Start unknown ID cleanup timer (prevents memory leak from seenUnknownIds set)
      this.startUnknownIdCleanup();
      
      // Mark as initialized and healthy
      // CRITICAL: We can confidently set these to true because:
      // - Python bridge only returns success after ALL slaves reach OP state
      // - Python bridge verifies OP state twice before returning success
      // - OP state maintainer thread is running to keep slaves in OP state
      this.isInitialized = true;
      this.connectionHealthy = true;
      
      // CRITICAL: Clear any previous error states on successful initialization
      // This ensures getErrorState() will report hasErrors: false when hardware is operational
      this.initializationError = null;
      this.lastError = null;
      
      console.log(`✅ EtherCAT manager initialized on interface ${this.interfaceName}`);
      console.log(`   → Device: ${this.deviceName}`);
      console.log(`   → Interface: ${this.interfaceName}`);
      console.log(`   → Status: Operational (OP state confirmed by Python bridge)`);
      console.log(`   → OP state maintainer: Active (process data exchange at 200Hz)`);
      console.log(`   → I/O mode: Command output and receive inputs only (no state verification)`);
    } catch (error: any) {
      console.error('Failed to initialize EtherCAT manager:', error);
      console.error('   → Error details:', error?.message || String(error));
      
      // Store error state for error reporting and retry
      // CRITICAL: Store the full error object so error message is preserved
      this.initializationError = error instanceof Error ? error : new Error(String(error));
      this.lastError = error?.message || String(error);
      this.isInitialized = false;
      this.connectionHealthy = false;
      
      // Clean up Python process if it exists
      if (this.pythonProcess) {
        try {
          this.pythonProcess.kill();
        } catch (killError) {
          console.warn('Error killing Python process:', killError);
        }
        this.pythonProcess = null;
      }
      
      throw error;
    }
  }
  
  /**
   * Get next available command ID (integer-based to prevent floating-point precision issues)
   * Uses collision detection to ensure uniqueness
   * Format: timestamp (ms) * 1000000 + counter (0-999999) = unique integer ID
   * This ensures integer IDs that won't have floating-point precision issues when used as Map keys
   */
  private getNextCommandId(): number {
    const timestamp = Date.now();
    const maxAttempts = 1000; // Reasonable limit for collision retries
    
    // Try to find an available ID (collisions are extremely unlikely)
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const counter = this.commandIdCounter % 1000000;
      const commandId = timestamp * 1000000 + counter;
      this.commandIdCounter = (this.commandIdCounter + 1) % 1000000;
      
      // Check for collision with pending commands (extremely unlikely with 1M counter range)
      if (!this.pendingCommands.has(commandId)) {
        return commandId;
      }
    }
    
    // Fallback: if somehow we exhausted counter space in this millisecond (should never happen)
    // Use timestamp + 1ms to get a fresh ID space
    const fallbackTimestamp = Date.now() + 1;
    return fallbackTimestamp * 1000000;
  }

  /**
   * Send command to Python bridge (fire-and-forget version)
   * Used for non-critical commands like LED updates when queue is full
   */
  private sendCommandAsync(command: string, params: any): void {
    // Check if Python process is available before sending
    if (!this.pythonProcess || !this.pythonProcess.stdin || this.pythonProcess.killed) {
      return; // Silently fail for async commands
    }
    
    const commandId = this.getNextCommandId();
    const commandObj = {
      id: commandId,
      command,
      params,
    };
    
    const message = JSON.stringify(commandObj) + '\n';
    
    try {
      this.pythonProcess.stdin.write(message);
    } catch (error: any) {
      // Silently ignore write errors for async commands
    }
  }

  /**
   * Wait for available slot in command queue (with timeout)
   */
  private async waitForQueueSlot(timeoutMs: number = 1000): Promise<boolean> {
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      const activePendingCount = Array.from(this.pendingCommands.values()).filter(cmd => !cmd.timedOut).length;
      if (activePendingCount < this.maxPendingCommands) {
        return true; // Slot available
      }
      // Wait a bit before checking again
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return false; // Timeout waiting for slot
  }

  /**
   * Send command to Python bridge
   * Uses command ID to match responses (handles out-of-order responses)
   * @param timeout Optional timeout in milliseconds. If not provided, uses defaultTimeout (5000ms)
   * @param allowAsync If true and queue is full, send as fire-and-forget instead of waiting
   */
  private async sendCommand(command: string, params: any, timeout?: number, allowAsync: boolean = false): Promise<any> {
    // Check if Python process is available before sending
    if (!this.pythonProcess || !this.pythonProcess.stdin || this.pythonProcess.killed) {
      throw new Error('EtherCAT Python bridge process not available');
    }
    
    // Check if queue is full - handle based on allowAsync flag
    let activePendingCount = Array.from(this.pendingCommands.values()).filter(cmd => !cmd.timedOut).length;
    if (activePendingCount >= this.maxPendingCommands) {
      if (allowAsync) {
        // Send as fire-and-forget instead of waiting (for non-critical commands like LEDs)
        this.sendCommandAsync(command, params);
        // Log only if queue is very full (to avoid spam)
        if (activePendingCount >= this.maxPendingCommands * 1.5) {
          console.debug(`EtherCAT: Queue full (${activePendingCount} commands), sending '${command}' as fire-and-forget`);
        }
        // Return immediately with a resolved promise (optimistic update)
        return Promise.resolve({ status: 'ok', queued: true });
      } else {
        // For critical commands, wait briefly for a slot to become available
        // This prevents rejecting critical commands while still preventing queue overflow
        const slotAvailable = await this.waitForQueueSlot(500); // Wait up to 500ms for a slot
        if (!slotAvailable) {
          // Still full after wait - reject to prevent indefinite blocking
          throw new Error(`EtherCAT command queue full (${activePendingCount} pending commands). Cannot send '${command}'.`);
        }
        // Slot became available, continue with sending
        activePendingCount = Array.from(this.pendingCommands.values()).filter(cmd => !cmd.timedOut).length;
      }
    }
    
    const commandTimeout = timeout ?? this.defaultTimeout;
    return new Promise<any>((resolve, reject) => {
      // Generate unique integer command ID (prevents floating-point precision issues with Map keys)
      const commandId = this.getNextCommandId();
      const commandTimestamp = Date.now();
      
      const timeoutHandle = setTimeout(() => {
        // Mark command as timed out but keep it for grace period to handle late responses
        const pending = this.pendingCommands.get(commandId);
        if (pending) {
          pending.timedOut = true;
          // Reject the promise (caller gets timeout error)
          pending.reject(new Error(`EtherCAT command '${command}' timeout after ${commandTimeout}ms`));
          // Note: Don't delete here - keep for grace period to handle late responses
          // Cleanup will remove it later
        }
      }, commandTimeout);
      
      const commandObj = {
        id: commandId,
        command,
        params,
      };
      
      const message = JSON.stringify(commandObj) + '\n';
      
      // Store command with ID for response matching (before sending to handle immediate failures)
      this.pendingCommands.set(commandId, {
        command: command,
        resolve: (result) => {
          clearTimeout(timeoutHandle);
          this.pendingCommands.delete(commandId);
          resolve(result);
        },
        reject: (error) => {
          clearTimeout(timeoutHandle);
          // Only delete if not already timed out (to allow grace period cleanup)
          if (!this.pendingCommands.get(commandId)?.timedOut) {
            this.pendingCommands.delete(commandId);
          }
          reject(error);
        },
        timeout: timeoutHandle,
        timestamp: commandTimestamp,
        timedOut: false,
      });
      
      // Verify process is still available (double-check before sending)
      if (!this.pythonProcess || !this.pythonProcess.stdin || this.pythonProcess.killed) {
        clearTimeout(timeoutHandle);
        this.pendingCommands.delete(commandId);
        reject(new Error('EtherCAT Python bridge process not available'));
        return;
      }
      
      try {
        // Send command to Python bridge
        this.pythonProcess.stdin.write(message);
      } catch (error: any) {
        // Handle write errors (e.g., broken pipe)
        clearTimeout(timeoutHandle);
        this.pendingCommands.delete(commandId);
        reject(new Error(`Failed to send command to EtherCAT bridge: ${error.message}`));
      }
    });
  }
  
  /**
   * Process responses from Python bridge
   * Matches responses by command ID (handles out-of-order responses)
   */
  private processResponses(): void {
    const lines = this.readBuffer.split('\n');
    this.readBuffer = lines.pop() || ''; // Keep incomplete line in buffer
    
    for (const line of lines) {
      if (!line.trim()) continue;
      
      try {
        const response = JSON.parse(line);
        
        // Match response by command ID (handles out-of-order responses)
        if (response.id !== undefined && response.id !== null) {
          const commandId = response.id;
          const pending = this.pendingCommands.get(commandId);
          
          if (pending) {
            // Remove from pending commands
            clearTimeout(pending.timeout);
            this.pendingCommands.delete(commandId);
            
            if (pending.timedOut) {
              // Response arrived after timeout - log but don't throw error
              // This helps reduce noise in logs while still handling late responses gracefully
              // The caller already got a timeout error, so this is just cleanup
              if (response.error) {
                // Log error but don't reject again (already rejected on timeout)
                console.debug(`EtherCAT: Late response received for timed-out command '${pending.command}' (ID: ${commandId}): ${response.error}`);
              } else {
                // Log successful late response for debugging
                console.debug(`EtherCAT: Late response received for timed-out command '${pending.command}' (ID: ${commandId}) - response ignored (already timed out)`);
              }
            } else {
              // Normal response (within timeout) - process normally
              if (response.error) {
                pending.reject(new Error(response.error));
              } else {
                pending.resolve(response.result);
              }
            }
          } else {
            // Response ID doesn't match any pending command
            // This could be a very late response (beyond grace period) or duplicate
            // Since outputs work correctly, these are just noise - log once per ID to reduce spam
            if (this.isInitialized && !this.seenUnknownIds.has(commandId)) {
              this.seenUnknownIds.add(commandId);
              // Only log the first occurrence of each unknown ID to reduce noise
              // Outputs work correctly, so these late responses don't indicate a problem
              console.debug(`EtherCAT: Received response with unknown ID ${commandId} (late response, will be ignored)`);
            }
          }
        } else if (response.event) {
          // Handle async events (e.g., button presses)
          this.handleEvent(response.event, response.data);
        }
      } catch (error) {
        console.warn('Failed to parse EtherCAT response:', line);
      }
    }
  }
  
  /**
   * Start periodic cleanup of stale commands
   */
  private startStaleCommandCleanup(): void {
    if (this.staleCommandCleanupTimer) {
      return; // Already running
    }
    
    this.staleCommandCleanupTimer = setInterval(() => {
      this.cleanupStaleCommands();
    }, this.staleCommandCleanupInterval);
  }
  
  /**
   * Stop periodic cleanup of stale commands
   */
  private stopStaleCommandCleanup(): void {
    if (this.staleCommandCleanupTimer) {
      clearInterval(this.staleCommandCleanupTimer);
      this.staleCommandCleanupTimer = null;
    }
  }
  
  /**
   * Start periodic cleanup of seen unknown IDs set (prevents memory leak)
   */
  private startUnknownIdCleanup(): void {
    if (this.unknownIdCleanupTimer) {
      return; // Already running
    }
    
    // Clean up every 5 minutes - clear the set to prevent memory leak
    // Since we only log once per ID, keeping the set for a while is fine
    this.unknownIdCleanupTimer = setInterval(() => {
      if (this.seenUnknownIds.size > 1000) {
        // If set gets too large, clear it (unlikely but safety measure)
        this.seenUnknownIds.clear();
      }
    }, 5 * 60 * 1000); // 5 minutes
  }
  
  /**
   * Stop periodic cleanup of seen unknown IDs set
   */
  private stopUnknownIdCleanup(): void {
    if (this.unknownIdCleanupTimer) {
      clearInterval(this.unknownIdCleanupTimer);
      this.unknownIdCleanupTimer = null;
    }
  }
  
  /**
   * Clean up stale commands (timed-out commands beyond grace period)
   * Called periodically to prevent memory leaks
   */
  private cleanupStaleCommands(): void {
    const now = Date.now();
    const staleThreshold = this.commandGracePeriod;
    let cleanedCount = 0;
    
    for (const [commandId, pending] of this.pendingCommands.entries()) {
      const age = now - pending.timestamp;
      
      // Remove commands that are timed out and beyond grace period
      if (pending.timedOut && age > staleThreshold) {
        clearTimeout(pending.timeout);
        this.pendingCommands.delete(commandId);
        cleanedCount++;
        // Note: Already rejected on timeout, so no need to reject again
      }
      // Also remove very old commands (safety net - should never happen)
      else if (age > staleThreshold * 2) {
        clearTimeout(pending.timeout);
        this.pendingCommands.delete(commandId);
        cleanedCount++;
        if (!pending.timedOut) {
          pending.reject(new Error(`Command '${pending.command}' stale and removed (age: ${age}ms)`));
        }
      }
    }
    
    if (cleanedCount > 0) {
      const remainingCount = this.pendingCommands.size;
      const activeCount = Array.from(this.pendingCommands.values()).filter(cmd => !cmd.timedOut).length;
      console.debug(`EtherCAT: Cleaned up ${cleanedCount} stale command(s) (${activeCount} active, ${remainingCount} total remaining)`);
      
      // Warn if queue is still very full after cleanup
      if (activeCount >= this.maxPendingCommands * 0.8) {
        console.warn(`EtherCAT: Command queue still high (${activeCount}/${this.maxPendingCommands} active commands). Bridge may be overloaded.`);
      }
    }
  }
  
  /**
   * Handle async events from Python bridge
   */
  private handleEvent(event: string, data: any): void {
    if (event === 'button_press') {
      const buttonId = data.button;
      const state = data.state;
      
      // Update button state
      this.buttonStates.set(buttonId, state === 1);
      
      // Only trigger callbacks on button PRESS (state = 1), not release (state = 0)
      if (state === 1) {
        if (buttonId === this.START_BTN_PIN && this.onStartCallback) {
          console.log('🔘 EtherCAT START button pressed');
          this.onStartCallback();
        } else if (buttonId === this.STOP_BTN_PIN && this.onStopCallback) {
          console.log('🔘 EtherCAT STOP button pressed');
          this.onStopCallback();
        }
      }
      
      // Always update callbacks for state changes (for watchPin compatibility)
      const callback = this.buttonCallbacks.get(buttonId);
      if (callback) {
        callback(state === 1);
      }
    }
  }
  
  /**
   * Start health monitoring
   */
  private startHealthMonitoring(): void {
    if (this.healthCheckTimer) {
      return; // Already monitoring
    }
    
    // CRITICAL: Health monitoring verifies that all EtherCAT slaves remain in OP state
    // The ping command in ethercat_bridge.py (lines 362-400) checks:
    // - All slave states == OP_STATE (8)
    // - Returns {"status": "ok"} if all slaves are in OP state
    // - Returns {"status": "error", "error": "Slave(s) not in OP state"} if not
    // The OP state maintainer thread (lines 407-483) continuously sends process data
    // to keep slaves in OP state (required every <200ms per XML BackToSafeopTimeout)
    this.healthCheckTimer = setInterval(async () => {
      try {
        const pingResult = await this.sendCommand('ping', {});
        
        // Verify ping result indicates OP state
        if (pingResult && pingResult.status === 'ok') {
          // All slaves confirmed in OP state - connection is healthy
          this.connectionHealthy = true;
          
          // Clear any error states when connection is healthy and initialized
          if (this.lastError && this.isInitialized) {
            const previousError = this.lastError;
            this.lastError = null;
            // Log in development mode only (TypeScript file doesn't have access to import.meta)
            // Use console.log with conditional check instead
            if (process.env.NODE_ENV === 'development' || !process.env.NODE_ENV) {
              console.log(`[EtherCATManager] Health check: Connection healthy (OP state), cleared error: ${previousError}`);
            }
          }
        } else {
          // Ping returned error - slaves not in OP state
          const errorMsg = pingResult?.error || 'Slave(s) not in OP state';
          this.connectionHealthy = false;
          console.warn(`⚠️  EtherCAT health check: ${errorMsg}`);
          
          // Store error if not already set or if it's a connection loss
          if (!this.lastError || !this.lastError.includes('connection')) {
            this.lastError = `EtherCAT connection health check failed: ${errorMsg}`;
          }
        }
      } catch (error: any) {
        // Command send failed - possible communication error
        this.connectionHealthy = false;
        const errorMsg = error?.message || String(error);
        console.warn(`⚠️  EtherCAT health check command failed: ${errorMsg}`);
        
        // Only store error if it's a new connection loss or different from previous
        if (!this.lastError || !this.lastError.includes('health check')) {
          this.lastError = `EtherCAT connection health check failed: ${errorMsg}`;
        }
      }
    }, this.healthCheckInterval);
  }

  private stopHealthMonitoring(): void {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
  }
  
  /**
   * Validate chamber number
   */
  private validateChamber(chamber: number): void {
    if (chamber < 0 || chamber >= this.NUM_CHAMBERS || !Number.isInteger(chamber)) {
      throw new Error(`Invalid chamber number: ${chamber}. Must be 0-${this.NUM_CHAMBERS - 1}`);
    }
  }
  
  // ============================================================================
  // ValveGPIOController Interface Implementation
  // ============================================================================
  
  /**
   * Set inlet valve state
   */
  setInletValve(chamber: number, open: boolean): void {
    try {
      this.validateChamber(chamber);
      
      if (chamber < 0 || chamber >= this.INLET_PINS.length) {
        throw new Error(`Chamber ${chamber} not configured (only ${this.INLET_PINS.length} chamber(s) available)`);
      }
      
      const pin = this.INLET_PINS[chamber];
      
      this.sendCommand('set_output', { pin, value: open ? 1 : 0 })
        .then(() => {
          this.valveStates.set(`ch${chamber}_inlet`, open);
        })
        .catch((error) => {
          console.error(`Failed to set inlet valve ${chamber}:`, error);
        });
    } catch (error: any) {
      console.error(`setInletValve: ${error.message}`);
    }
  }
  
  /**
   * Set outlet valve state
   * CRITICAL: Handles shared pin conflict with empty valve
   */
  setOutletValve(chamber: number, open: boolean): void {
    this.setOutletOrEmpty(chamber, 'outlet', open).catch((error) => {
      console.error(`Failed to set outlet valve ${chamber}:`, error);
    });
  }
  
  /**
   * Set empty tank valve state
   * CRITICAL: Handles shared pin conflict with outlet valve
   */
  setEmptyTankValve(chamber: number, open: boolean): void {
    this.setOutletOrEmpty(chamber, 'empty', open).catch((error) => {
      console.error(`Failed to set empty tank valve ${chamber}:`, error);
    });
  }
  
  /**
   * Handle outlet/empty shared pin conflict
   */
  private async setOutletOrEmpty(
    chamber: number,
    type: 'outlet' | 'empty',
    open: boolean
  ): Promise<void> {
    this.validateChamber(chamber);
    
    if (chamber < 0 || chamber >= this.OUTLET_PINS.length) {
      throw new Error(`Chamber ${chamber} not configured (only ${this.OUTLET_PINS.length} chamber(s) available)`);
    }
    
    const pin = this.OUTLET_PINS[chamber];
    
    const currentState = this.outletEmptyState.get(chamber) || 'closed';
    
    if (open) {
      // If other type is open, close it first
      if (currentState !== 'closed' && currentState !== type) {
        await this.sendCommand('set_output', { pin, value: 0 });
        await this.delay(50); // Allow valve to close
        this.outletEmptyState.set(chamber, 'closed');
      }
      
      // Open requested type
      await this.sendCommand('set_output', { pin, value: 1 });
      this.outletEmptyState.set(chamber, type);
      const key = `ch${chamber}_${type}`;
      this.valveStates.set(key, true);
      
      // Update other valve state to false
      const otherKey = `ch${chamber}_${type === 'outlet' ? 'empty' : 'outlet'}`;
      this.valveStates.set(otherKey, false);
    } else {
      // Close
      await this.sendCommand('set_output', { pin, value: 0 });
      this.outletEmptyState.set(chamber, 'closed');
      const key = `ch${chamber}_${type}`;
      this.valveStates.set(key, false);
    }
  }
  
  /**
   * Set LED state
   * Uses fire-and-forget when queue is full to prevent blocking
   */
  setLED(led: 'green' | 'red' | 'yellow', state: boolean): void {
    let pin: number;
    switch (led) {
      case 'green':
        pin = this.LED_GREEN_PIN;
        break;
      case 'red':
        pin = this.LED_RED_PIN;
        break;
      case 'yellow':
        pin = this.LED_YELLOW_PIN;
        break;
      default:
        return;
    }
    
    // Update state optimistically (LED commands are non-critical)
    this.ledStates.set(pin, state);
    
    // Send command with allowAsync=true - will send fire-and-forget if queue is full
    this.sendCommand('set_output', { pin, value: state ? 1 : 0 }, undefined, true)
      .then(() => {
        // Command succeeded - state already updated optimistically
      })
      .catch((error) => {
        // Only log if it's not a queue-full error (those are handled gracefully)
        if (!error.message.includes('queue full')) {
          console.error(`Failed to set LED ${led}:`, error);
        }
        // Note: State was updated optimistically, so even on error the state reflects the intent
      });
  }
  
  /**
   * Set status LED (for compatibility with GPIOManager interface)
   */
  setStatusLED(color: 'green' | 'red' | 'yellow', on: boolean): void {
    this.setLED(color, on);
  }
  
  /**
   * Set pin state (for compatibility with GPIOManager interface)
   * Note: For EtherCAT, this method maps GPIO pin numbers to EtherCAT pins
   * This allows diagnostic page to use GPIO pin numbers while EtherCAT uses 0-15
   * Prefer using specific methods (setInletValve, setLED, etc.) when possible
   */
  setPin(pin: number, value: boolean): void {
    // Map GPIO pin numbers to EtherCAT output pins
    // This mapping allows diagnostics to use GPIO pin numbers while EtherCAT uses 0-15
    let ethercatPin: number;
    let isLED = false;
    let ledColor: 'green' | 'red' | 'yellow' | null = null;
    
    // Map GPIO pins to EtherCAT pins or use EtherCAT pins directly
    // LEDs (outputs):
    // GPIO 17 (Green LED) -> EtherCAT DO14 (LED_GREEN_PIN)
    // GPIO 27 (Red LED) -> EtherCAT DO15 (LED_RED_PIN)
    // GPIO 13 (Yellow LED) -> EtherCAT DO13 (LED_YELLOW_PIN)
    if (pin === 17) { // Green LED GPIO pin
      ethercatPin = this.LED_GREEN_PIN;
      isLED = true;
      ledColor = 'green';
    } else if (pin === 27) { // Red LED GPIO pin
      ethercatPin = this.LED_RED_PIN;
      isLED = true;
      ledColor = 'red';
    } else if (pin === 13 && this.LED_YELLOW_PIN >= 0) { // Yellow LED GPIO pin
      ethercatPin = this.LED_YELLOW_PIN;
      isLED = true;
      ledColor = 'yellow';
    } else if (pin === this.LED_GREEN_PIN) { // Already EtherCAT pin for green LED
      ethercatPin = pin;
      isLED = true;
      ledColor = 'green';
    } else if (pin === this.LED_RED_PIN) { // Already EtherCAT pin for red LED
      ethercatPin = pin;
      isLED = true;
      ledColor = 'red';
    } else if (pin === this.LED_YELLOW_PIN && this.LED_YELLOW_PIN >= 0) { // Already EtherCAT pin for yellow LED
      ethercatPin = pin;
      isLED = true;
      ledColor = 'yellow';
    } else {
      // Valves (outputs) - map GPIO pins to EtherCAT pins
      // GPIO 18 (Inlet) -> EtherCAT DO0 (INLET_PINS[0])
      // GPIO 19 (Outlet/Empty) -> EtherCAT DO1 (OUTLET_PINS[0])
      if (pin === 18) { // Inlet valve GPIO pin
        ethercatPin = this.INLET_PINS[0] || 0;
      } else if (pin === 19) { // Outlet/Empty valve GPIO pin
        ethercatPin = this.OUTLET_PINS[0] || 1;
      } else if (pin >= 0 && pin < 16) {
        // Assume it's already an EtherCAT pin (0-15)
        ethercatPin = pin;
      } else {
        console.warn(`EtherCAT: Pin ${pin} is out of range or unmapped (valid: 0-15 or GPIO pins 13,17,18,19,27)`);
        return;
      }
    }
    
    // Validate EtherCAT pin range
    if (ethercatPin < 0 || ethercatPin >= 16) {
      console.warn(`EtherCAT: Mapped pin ${ethercatPin} is out of range (0-15)`);
      return;
    }
    
    // For LEDs, use the setLED method which properly updates state
    if (isLED && ledColor) {
      this.setLED(ledColor, value);
      return;
    }
    
    // For other pins, use set_output command
    this.sendCommand('set_output', { pin: ethercatPin, value: value ? 1 : 0 })
      .then(() => {
        // Update state if it's a known pin
        // Check if it's a valve pin
        for (let ch = 0; ch < this.NUM_CHAMBERS; ch++) {
          if (this.INLET_PINS[ch] === ethercatPin) {
            this.valveStates.set(`ch${ch}_inlet`, value);
            return;
          }
          if (this.OUTLET_PINS[ch] === ethercatPin) {
            this.valveStates.set(`ch${ch}_outlet`, value);
            this.valveStates.set(`ch${ch}_empty`, value);
            return;
          }
        }
      })
      .catch((error) => {
        console.error(`Failed to set EtherCAT pin ${pin} (mapped to ${ethercatPin}):`, error);
      });
  }
  
  /**
   * Read button state
   */
  async readButton(button: 'start' | 'stop'): Promise<boolean> {
    const pin = button === 'start' ? this.START_BTN_PIN : this.STOP_BTN_PIN;
    
    try {
      const result = await this.sendCommand('get_input', { pin });
      const state = result.value === 1;
      this.buttonStates.set(pin, state);
      return state;
    } catch (error) {
      console.error(`Failed to read button ${button}:`, error);
      return false;
    }
  }
  
  /**
   * Read pin state (for compatibility with GPIOManager interface)
   * Note: Returns cached state for synchronous compatibility
   * For fresh reads, use readButton() which is async
   */
  readPin(pin: number): boolean {
    // For EtherCAT, we need to map GPIO pin numbers to EtherCAT pins
    // This mapping allows diagnostics to use GPIO pin numbers while EtherCAT uses 0-15
    // Also handle EtherCAT pin numbers directly (0=START/DI0, 1=STOP/DI1)
    let ethercatPin: number;
    
    // Map GPIO pins to EtherCAT pins or use EtherCAT pins directly
    // Buttons (inputs):
    // GPIO 10 (START button) -> EtherCAT DI0 (START_BTN_PIN)
    // GPIO 22 (STOP button) -> EtherCAT DI1 (STOP_BTN_PIN)
    // Or use EtherCAT pins directly: START_BTN_PIN (0) or STOP_BTN_PIN (1)
    if (pin === this.START_BTN_PIN || pin === 10) { // START button - EtherCAT pin or GPIO pin
      ethercatPin = this.START_BTN_PIN;
      // Return cached button state
      return this.buttonStates.get(ethercatPin) || false;
    } else if (pin === this.STOP_BTN_PIN || pin === 22) { // STOP button - EtherCAT pin or GPIO pin
      ethercatPin = this.STOP_BTN_PIN;
      // Return cached button state
      return this.buttonStates.get(ethercatPin) || false;
    }
    
    // LEDs (outputs):
    // GPIO 17 (Green LED) -> EtherCAT DO14
    // GPIO 27 (Red LED) -> EtherCAT DO15
    // GPIO 13 (Yellow LED) -> EtherCAT DO13
    if (pin === 17) { // Green LED GPIO pin
      ethercatPin = this.LED_GREEN_PIN;
      // Return cached LED state
      return this.ledStates.get(ethercatPin) || false;
    } else if (pin === 27) { // Red LED GPIO pin
      ethercatPin = this.LED_RED_PIN;
      // Return cached LED state
      return this.ledStates.get(ethercatPin) || false;
    } else if (pin === 13 && this.LED_YELLOW_PIN >= 0) { // Yellow LED GPIO pin
      ethercatPin = this.LED_YELLOW_PIN;
      // Return cached LED state
      return this.ledStates.get(ethercatPin) || false;
    }
    
    // Valves (outputs):
    // GPIO 18 (Inlet) -> EtherCAT DO0
    // GPIO 19 (Outlet/Empty) -> EtherCAT DO1
    if (pin === 18) { // Inlet valve GPIO pin
      ethercatPin = this.INLET_PINS[0] || 0;
      return this.valveStates.get(`ch0_inlet`) || false;
    } else if (pin === 19) { // Outlet/Empty valve GPIO pin
      ethercatPin = this.OUTLET_PINS[0] || 1;
      return this.valveStates.get(`ch0_outlet`) || false;
    }
    
    // Unmapped pin - assume it's already an EtherCAT pin (0-15)
    // This allows direct EtherCAT pin access
    if (pin >= 0 && pin < 16) {
      // Check if it's a cached button state
      if (this.buttonStates.has(pin)) {
        return this.buttonStates.get(pin) || false;
      }
      // Check if it's a cached LED state
      if (this.ledStates.has(pin)) {
        return this.ledStates.get(pin) || false;
      }
      // Default to false for unmapped pins
      return false;
    }
    
    console.warn(`EtherCAT: Unmapped GPIO pin ${pin}, using as-is (may be out of range)`);
    return false;
  }
  
  /**
   * Watch pin for changes (for compatibility with GPIOManager interface)
   * Note: EtherCAT uses event-based monitoring, so we simulate watchPin
   */
  watchPin(pin: number, callback: (err: Error | null, value: number) => void): void {
    // Map GPIO pin to EtherCAT input pin
    // Handle multiple pin number formats:
    // 1. EtherCAT pin numbers directly (0=START/DI0, 1=STOP/DI1) - used when HardwareService passes ETHERCAT_CONFIG values
    // 2. GPIO pin numbers (10=START, 22=STOP) - for compatibility with GPIO mode code
    // 3. -1 pins - when GPIO_CONFIG is stub, HardwareService now passes ETHERCAT_CONFIG values, but handle gracefully
    let ethercatPin: number;
    let buttonType: 'start' | 'stop' | null = null;
    
    // Check if pin is already an EtherCAT button pin (0 or 1, which match START_BTN_PIN and STOP_BTN_PIN)
    // HardwareService now passes ETHERCAT_CONFIG.startButton (0) and ETHERCAT_CONFIG.stopButton (1)
    if (pin === this.START_BTN_PIN) {
      ethercatPin = this.START_BTN_PIN;
      buttonType = 'start';
    } else if (pin === this.STOP_BTN_PIN) {
      ethercatPin = this.STOP_BTN_PIN;
      buttonType = 'stop';
    } else if (pin === 10) {
      // GPIO pin 10 = START button (GPIO mode compatibility, legacy support)
      ethercatPin = this.START_BTN_PIN;
      buttonType = 'start';
    } else if (pin === 22) {
      // GPIO pin 22 = STOP button (GPIO mode compatibility, legacy support)
      ethercatPin = this.STOP_BTN_PIN;
      buttonType = 'stop';
    } else {
      callback(new Error(`EtherCAT: Pin ${pin} not supported for watching (use ${this.START_BTN_PIN} for START or ${this.STOP_BTN_PIN} for STOP). HardwareService should pass ETHERCAT_CONFIG pin numbers in EtherCAT mode.`), 0);
      return;
    }
    
    // Store callback for watchPin compatibility (for state changes)
    // HardwareService expects active LOW: pressed = 0, released = 1
    // EtherCAT bridge returns: pressed = 1, released = 0 (after inversion)
    // So we need to invert back for compatibility with GPIO mode
    this.buttonCallbacks.set(ethercatPin, (state: boolean) => {
      // Invert: pressed (true) -> 0, released (false) -> 1
      const value = state ? 0 : 1;
      callback(null, value);
    });
    
    // Enable button monitoring if not already enabled
    if (!this.buttonMonitoring) {
      this.enableButtonMonitoring().catch((error) => {
        console.error('Failed to enable button monitoring:', error);
        callback(error as Error, 0);
      });
    }
    
    // Read initial state
    this.readButton(buttonType!).then((state) => {
      // Invert for compatibility: pressed (true) -> 0, released (false) -> 1
      const value = state ? 0 : 1;
      callback(null, value);
    }).catch((error) => {
      callback(error as Error, 0);
    });
  }
  
  /**
   * Unwatch pin (for compatibility)
   */
  unwatchPin(pin: number): void {
    let ethercatPin: number;
    // Handle same pin mappings as watchPin
    if (pin === this.START_BTN_PIN || pin === 10) {
      ethercatPin = this.START_BTN_PIN;
    } else if (pin === this.STOP_BTN_PIN || pin === 22) {
      ethercatPin = this.STOP_BTN_PIN;
    } else {
      return;
    }
    
    this.buttonCallbacks.delete(ethercatPin);
  }
  
  /**
   * Enable button monitoring
   */
  async enableButtonMonitoring(): Promise<void> {
    if (this.buttonMonitoring) {
      return; // Already enabled
    }
    
    try {
      await this.sendCommand('enable_button_monitor', {
        start_pin: this.START_BTN_PIN,
        stop_pin: this.STOP_BTN_PIN,
      });
      this.buttonMonitoring = true;
    } catch (error) {
      console.error('Failed to enable button monitoring:', error);
      throw error;
    }
  }
  
  /**
   * Set button callbacks
   * These are called when buttons are pressed (not released)
   */
  onStartButton(callback: () => void): void {
    this.onStartCallback = callback;
    console.log('✅ EtherCAT START button callback registered');
  }
  
  onStopButton(callback: () => void): void {
    this.onStopCallback = callback;
    console.log('✅ EtherCAT STOP button callback registered');
  }
  
  private buttonMonitoring: boolean = false;
  
  /**
   * Get status
   */
  getStatus(): any {
    return {
      available: this.isInitialized && this.connectionHealthy,
      initialized: this.isInitialized,
      interface: this.interfaceName,
      device: this.deviceName,
      connectionHealthy: this.connectionHealthy,
      pendingCommands: this.pendingCommands.size,
      library: 'ethercat-pysoem',
    };
  }
  
  /**
   * Get error state for error reporting and retry functionality
   */
  getErrorState(): {
    hasErrors: boolean;
    errorCodes: string[];
    isInitialized: boolean;
    connectionHealthy: boolean;
    lastError: string | null;
    pendingCommands: number;
  } {
    const errorCodes: string[] = [];
    
    // Check for initialization failure
    if (!this.isInitialized && this.initializationError) {
      errorCodes.push('HW_021'); // ETHERCAT_INIT_FAILED
    }
    
    // Check for connection health
    if (this.isInitialized && !this.connectionHealthy) {
      errorCodes.push('HW_022'); // ETHERCAT_CONNECTION_LOST
    }
    
    // Check for too many pending commands
    if (this.pendingCommands.size > 100) {
      errorCodes.push('HW_023'); // ETHERCAT_TOO_MANY_PENDING
    }
    
    // CRITICAL: Only report hasErrors if:
    // 1. There are actual error codes, OR
    // 2. We have a lastError AND hardware is not initialized (indicating initialization failure)
    // If hardware is initialized and healthy, clear any stale error messages
    const hasErrors = errorCodes.length > 0 || (this.lastError !== null && !this.isInitialized);
    
    // CRITICAL: If hardware is fully initialized and healthy, ensure no errors are reported
    // This is the key check that ensures when EtherCAT is in OP state, getErrorState() returns hasErrors: false
    // Conditions for operational state:
    // 1. isInitialized === true (EtherCAT manager initialized successfully)
    // 2. connectionHealthy === true (All slaves are in OP state, verified by ping)
    // 3. errorCodes.length === 0 (No active error codes from state checks)
    // When all conditions are met, EtherCAT is operational (in OP state) and ready for use
    if (this.isInitialized && this.connectionHealthy && errorCodes.length === 0) {
      // Hardware is operational (OP state confirmed) - don't report errors even if lastError exists
      // This ensures that after successful initialization, the frontend will see hasErrors: false
      return {
        hasErrors: false,
        errorCodes: [],
        isInitialized: this.isInitialized,
        connectionHealthy: this.connectionHealthy,
        lastError: null, // Clear stale error when hardware is operational (OP state)
        pendingCommands: this.pendingCommands.size,
      };
    }
    
    return {
      hasErrors,
      errorCodes,
      isInitialized: this.isInitialized,
      connectionHealthy: this.connectionHealthy,
      lastError: this.lastError,
      pendingCommands: this.pendingCommands.size,
    };
  }
  
  /**
   * Clear error state and attempt reinitialization
   * Called when user dismisses an error in the frontend or clicks retry
   */
  async clearError(errorCode: string): Promise<void> {
    console.log(`[EtherCATManager] Clearing error ${errorCode} - attempting reinitialization...`);
    
    // Clear error state
    this.lastError = null;
    this.initializationError = null;
    
    // If we're not initialized, attempt to reinitialize
    if (!this.isInitialized) {
      try {
        console.log(`[EtherCATManager] Retrying initialization...`);
        await this.initialize();
        console.log(`✅ EtherCAT reinitialization successful`);
      } catch (error: any) {
        console.error(`❌ EtherCAT reinitialization failed:`, error);
        // Store the new error
        this.initializationError = error;
        this.lastError = error?.message || String(error);
        throw error; // Re-throw so caller knows it failed
      }
    } else if (!this.connectionHealthy) {
      // If initialized but connection unhealthy, try to recover
      console.log(`[EtherCATManager] Attempting to recover connection...`);
      // Restart health monitoring which may help recover
      this.stopHealthMonitoring();
      this.startHealthMonitoring();
      
      // Try a ping to verify connection
      try {
        const pingResult = await this.sendCommand('ping', {});
        if (pingResult && pingResult.status === 'ok') {
          this.connectionHealthy = true;
          console.log(`✅ EtherCAT connection recovered`);
        } else {
          // Connection recovery failed - store error
          const errorMsg = 'EtherCAT connection recovery failed - ping verification unsuccessful';
          console.error(`❌ ${errorMsg}`);
          this.lastError = errorMsg;
          // Don't throw here - connection issues are less critical than initialization failures
          // The health monitoring will continue to try to recover
        }
      } catch (error: any) {
        console.error(`❌ Failed to recover EtherCAT connection:`, error);
        this.lastError = error?.message || String(error);
        // Don't throw here - connection issues are less critical than initialization failures
        // The health monitoring will continue to try to recover
      }
    }
  }
  
  /**
   * Cleanup - transitions EtherCAT device from OP to INIT state before shutdown
   * Based on test_ethercat_io_sudo.sh pattern - proper state transition on exit
   */
  async cleanup(): Promise<void> {
    // Stop health monitoring
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
    
    // Stop stale command cleanup
    this.stopStaleCommandCleanup();
    
    // Stop unknown ID cleanup
    this.stopUnknownIdCleanup();
    
    // CRITICAL: Send cleanup command to transition EtherCAT device from OP to INIT state
    // This ensures proper shutdown - device should not remain in OP state after application exits
    // Based on test_ethercat_io_sudo.sh pattern - proper state machine transition
    if (this.pythonProcess && this.isInitialized && !this.pythonProcess.killed) {
      try {
        console.log('🔄 Sending cleanup command to EtherCAT bridge (transitioning from OP to INIT state)...');
        
        // Send cleanup command with timeout (don't wait too long on shutdown)
        const cleanupResult = await Promise.race([
          this.sendCommand('cleanup', {}, 5000), // 5 second timeout for cleanup
          new Promise((_, reject) => setTimeout(() => reject(new Error('Cleanup timeout')), 5000))
        ]) as any;
        
        if (cleanupResult && cleanupResult.status === 'ok') {
          console.log('✅ EtherCAT device transitioned to INIT state successfully');
        } else {
          console.warn('⚠️  EtherCAT cleanup command completed but may not have transitioned state properly');
        }
      } catch (error) {
        // Don't fail cleanup if command fails - just log and continue
        console.warn(`⚠️  EtherCAT cleanup command failed (device may remain in OP state): ${error instanceof Error ? error.message : String(error)}`);
        console.warn('   This is non-critical - Python bridge cleanup() will be called on process exit');
      }
    }
    
    // Clear all pending commands and their timeouts
    for (const [commandId, pending] of this.pendingCommands.entries()) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('EtherCAT manager cleanup: command cancelled'));
    }
    this.pendingCommands.clear();
    
    // Kill Python process (cleanup() will be called in finally block of Python bridge)
    if (this.pythonProcess) {
      this.pythonProcess.kill();
      this.pythonProcess = null;
    }
    
    this.isInitialized = false;
    this.connectionHealthy = false;
  }
  
  /**
   * Delay helper
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

