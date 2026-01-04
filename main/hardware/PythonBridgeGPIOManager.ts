import { EventEmitter } from 'events';
import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { GPIO_CONFIG, GPIOConfig } from '../constants/gpioConfig';
import { CHAMBER_COUNT } from '../constants/chamberCount';
import { ValveGPIOController } from './ValveController';

/**
 * Python Bridge GPIO Manager
 * Implements GPIO control using Python gpio_manager.py via stdio bridge
 * Controls GPIO pins on Raspberry Pi CM5 using Python libraries (RPi.GPIO or lgpio)
 * Communication via JSON over stdio
 */
export class PythonBridgeGPIOManager implements ValveGPIOController {
  private pythonProcess: ChildProcess | null = null;
  private isInitialized: boolean = false;
  private gpioConfigPath: string;
  private readonly defaultTimeout: number = 2000;
  
  // State tracking
  private valveStates: Map<string, boolean> = new Map();
  private ledStates: Map<number, boolean> = new Map();
  private buttonStates: Map<number, boolean> = new Map();
  private pinStates: Map<number, boolean> = new Map();
  
  // Event handlers
  private buttonCallbacks: Map<number, (state: boolean) => void> = new Map();
  private watchCallbacks: Map<number, (err: Error | null, value: number) => void> = new Map();
  private onStartCallback?: () => void;
  private onStopCallback?: () => void;
  private eventEmitter: EventEmitter = new EventEmitter();
  
  // Communication
  private pendingCommands: Map<number, { 
    command: string; 
    resolve: (result: any) => void; 
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }> = new Map();
  private isProcessing: boolean = false;
  private readBuffer: string = '';
  
  // Pin mapping from build-time constants
  private readonly INLET_PINS: number[];
  private readonly OUTLET_PINS: number[];
  private readonly EMPTY_TANK_PINS: number[];
  private readonly START_BTN: number;
  private readonly STOP_BTN: number;
  private readonly STATUS_LED_GREEN: number;
  private readonly STATUS_LED_RED: number;
  private readonly STATUS_LED_YELLOW: number;
  
  constructor(gpioConfigPath?: string) {
    // Load GPIO configuration
    this.gpioConfigPath = gpioConfigPath || this.findGPIOConfigPath();
    
    // Pin definitions from build-time constants
    this.INLET_PINS = [...GPIO_CONFIG.inletPins];
    this.OUTLET_PINS = [...GPIO_CONFIG.outletPins];
    this.EMPTY_TANK_PINS = [...GPIO_CONFIG.emptyTankPins];
    this.START_BTN = GPIO_CONFIG.startButton;
    this.STOP_BTN = GPIO_CONFIG.stopButton;
    this.STATUS_LED_GREEN = GPIO_CONFIG.statusLedGreen;
    this.STATUS_LED_RED = GPIO_CONFIG.statusLedRed;
    this.STATUS_LED_YELLOW = GPIO_CONFIG.statusLedYellow;
  }
  
  /**
   * Find GPIO config file path
   */
  private findGPIOConfigPath(): string {
    const possiblePaths = [
      path.join(process.cwd(), 'config', 'gpio.config.json'),
      path.join(process.cwd(), 'dist', 'config', 'gpio.config.json'),
      path.join(__dirname, '../../config/gpio.config.json'),
      path.join(__dirname, '../../../config/gpio.config.json'),
    ];
    
    for (const configPath of possiblePaths) {
      if (fs.existsSync(configPath)) {
        return configPath;
      }
    }
    
    // Default fallback
    return path.join(process.cwd(), 'config', 'gpio.config.json');
  }
  
  /**
   * Initialize GPIO connection via Python bridge
   */
  async initialize(): Promise<void> {
    try {
      console.log('Initializing Python GPIO bridge...');
      console.log(`  GPIO Config: ${this.gpioConfigPath}`);
      
      // Find Python bridge script
      const bridgeScript = this.findBridgeScript();
      if (!bridgeScript) {
        throw new Error('GPIO bridge script not found');
      }
      
      console.log(`  Bridge Script: ${bridgeScript}`);
      
      // Determine Python executable
      const pythonExecutable = process.env.PYTHON3_PATH || 'python3';
      
      // Start Python bridge process
      const pythonArgs = [bridgeScript, this.gpioConfigPath];
      
      this.pythonProcess = spawn(pythonExecutable, pythonArgs, {
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: process.cwd(),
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
          console.log(`[GPIO Python]: ${message}`);
        }
      });
      
      // Handle process exit
      this.pythonProcess.on('exit', (code, signal) => {
        console.error(`GPIO Python bridge exited with code ${code}, signal ${signal}`);
        this.isInitialized = false;
        this.pythonProcess = null;
      });
      
      // Wait for initialization
      console.log('  Waiting for GPIO bridge initialization...');
      const initResult = await this.sendCommand('init', {});
      
      if (initResult.status === 'ok' && initResult.initialized) {
        this.isInitialized = true;
        console.log('✅ Python GPIO bridge initialized');
        
        // Set up button monitoring
        await this.setupButtonMonitoring();
      } else {
        throw new Error(`GPIO initialization failed: ${initResult.error || 'unknown error'}`);
      }
      
    } catch (error: any) {
      console.error('Failed to initialize Python GPIO bridge:', error);
      this.cleanup();
      throw error;
    }
  }
  
  /**
   * Find GPIO bridge script
   */
  private findBridgeScript(): string | null {
    const possiblePaths = [
      path.join(process.cwd(), 'scripts', 'gpio_bridge.py'),
      path.join(process.cwd(), 'dist', 'scripts', 'gpio_bridge.py'),
      path.join(__dirname, '../../scripts/gpio_bridge.py'),
      path.join(__dirname, '../../../scripts/gpio_bridge.py'),
    ];
    
    for (const scriptPath of possiblePaths) {
      if (fs.existsSync(scriptPath)) {
        return scriptPath;
      }
    }
    
    return null;
  }
  
  /**
   * Set up button monitoring
   */
  private async setupButtonMonitoring(): Promise<void> {
    // For now, we'll use polling-based monitoring
    // The Python bridge can be extended to support event-based monitoring if needed
    // Store callbacks for button pins
    if (this.START_BTN >= 0) {
      this.buttonCallbacks.set(this.START_BTN, (state: boolean) => {
        if (state && this.onStartCallback) {
          this.onStartCallback();
        }
      });
    }
    
    if (this.STOP_BTN >= 0) {
      this.buttonCallbacks.set(this.STOP_BTN, (state: boolean) => {
        if (state && this.onStopCallback) {
          this.onStopCallback();
        }
      });
    }
  }
  
  /**
   * Send command to Python bridge
   */
  private async sendCommand(command: string, params: any): Promise<any> {
    return new Promise<any>((resolve, reject) => {
      // Generate unique command ID
      const commandId = Date.now() + Math.random();
      
      const timeout = setTimeout(() => {
        this.pendingCommands.delete(commandId);
        reject(new Error(`GPIO command '${command}' timeout after ${this.defaultTimeout}ms`));
      }, this.defaultTimeout);
      
      const commandObj = {
        id: commandId,
        command,
        params,
      };
      
      const message = JSON.stringify(commandObj) + '\n';
      
      // Store command with ID for response matching
      this.pendingCommands.set(commandId, {
        command: command,
        resolve: (result) => {
          clearTimeout(timeout);
          resolve(result);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        },
        timeout: timeout,
      });
      
      if (this.pythonProcess && this.pythonProcess.stdin) {
        this.pythonProcess.stdin.write(message);
      } else {
        clearTimeout(timeout);
        this.pendingCommands.delete(commandId);
        reject(new Error('Python process not available'));
      }
    });
  }
  
  /**
   * Process responses from Python bridge
   */
  private processResponses(): void {
    const lines = this.readBuffer.split('\n');
    this.readBuffer = lines.pop() || ''; // Keep incomplete line in buffer
    
    for (const line of lines) {
      if (!line.trim()) continue;
      
      try {
        const response = JSON.parse(line);
        
        // Match response by command ID
        if (response.id !== undefined && response.id !== null) {
          const commandId = response.id;
          const pending = this.pendingCommands.get(commandId);
          
          if (pending) {
            this.pendingCommands.delete(commandId);
            
            if (response.error) {
              pending.reject(new Error(response.error));
            } else {
              pending.resolve(response.result);
            }
          }
        }
      } catch (error) {
        console.warn('Failed to parse GPIO response:', line);
      }
    }
  }
  
  // ============================================================================
  // ValveGPIOController Interface Implementation
  // ============================================================================
  
  /**
   * Set inlet valve state
   */
  setInletValve(chamber: number, open: boolean): void {
    if (chamber < 0 || chamber >= this.INLET_PINS.length) {
      console.error(`Invalid chamber: ${chamber}`);
      return;
    }
    
    this.sendCommand('set_inlet_valve', { chamber, open })
      .then((result) => {
        if (result.status === 'ok') {
          this.valveStates.set(`ch${chamber}_inlet`, open);
        }
      })
      .catch((error) => {
        console.error(`Failed to set inlet valve ${chamber}:`, error);
      });
  }
  
  /**
   * Set outlet valve state
   */
  setOutletValve(chamber: number, open: boolean): void {
    if (chamber < 0 || chamber >= this.OUTLET_PINS.length) {
      console.error(`Invalid chamber: ${chamber}`);
      return;
    }
    
    this.sendCommand('set_outlet_valve', { chamber, open })
      .then((result) => {
        if (result.status === 'ok') {
          this.valveStates.set(`ch${chamber}_outlet`, open);
        }
      })
      .catch((error) => {
        console.error(`Failed to set outlet valve ${chamber}:`, error);
      });
  }
  
  /**
   * Set empty tank valve state
   */
  setEmptyTankValve(chamber: number, open: boolean): void {
    if (chamber < 0 || chamber >= this.EMPTY_TANK_PINS.length) {
      console.error(`Invalid chamber: ${chamber}`);
      return;
    }
    
    this.sendCommand('set_empty_tank_valve', { chamber, open })
      .then((result) => {
        if (result.status === 'ok') {
          this.valveStates.set(`ch${chamber}_empty`, open);
        }
      })
      .catch((error) => {
        console.error(`Failed to set empty tank valve ${chamber}:`, error);
      });
  }
  
  /**
   * Get status
   */
  getStatus(): any {
    return {
      available: this.isInitialized,
      initialized: this.isInitialized,
      type: 'python_bridge_gpio',
      config_path: this.gpioConfigPath,
    };
  }
  
  // ============================================================================
  // GPIOManager Interface Implementation
  // ============================================================================
  
  /**
   * Set pin state
   */
  setPin(pin: number, value: boolean): void {
    this.sendCommand('set_pin', { pin, value })
      .then((result) => {
        if (result.status === 'ok') {
          this.pinStates.set(pin, value);
        }
      })
      .catch((error) => {
        console.error(`Failed to set pin ${pin}:`, error);
      });
  }
  
  /**
   * Read pin value
   */
  readPin(pin: number): boolean {
    // Use cached value if available (for synchronous reads)
    if (this.pinStates.has(pin)) {
      return this.pinStates.get(pin) || false;
    }
    
    // For async read, send command and update cache
    this.sendCommand('read_pin', { pin })
      .then((result) => {
        if (result.status === 'ok') {
          this.pinStates.set(pin, result.value);
        }
      })
      .catch((error) => {
        console.error(`Failed to read pin ${pin}:`, error);
      });
    
    // Return cached value or false
    return this.pinStates.get(pin) || false;
  }
  
  /**
   * Watch pin for changes (polling-based for now)
   */
  watchPin(pin: number, callback: (err: Error | null, value: number) => void): void {
    // Store callback
    this.watchCallbacks.set(pin, callback);
    
    // Initialize intervals map if needed
    if (!(this as any).watchIntervals) {
      (this as any).watchIntervals = new Map();
    }
    
    // Don't start new interval if one already exists
    if ((this as any).watchIntervals.has(pin)) {
      return;
    }
    
    // Poll pin state periodically
    const pollInterval = setInterval(async () => {
      if (!this.isInitialized) {
        clearInterval(pollInterval);
        (this as any).watchIntervals.delete(pin);
        return;
      }
      
      try {
        const result = await this.sendCommand('read_pin', { pin });
        if (result.status === 'ok') {
          const newValue = result.value ? 1 : 0;
          const oldValue = this.pinStates.get(pin) ? 1 : 0;
          
          if (newValue !== oldValue) {
            this.pinStates.set(pin, result.value);
            const cb = this.watchCallbacks.get(pin);
            if (cb) {
              cb(null, newValue);
            }
          }
        }
      } catch (error) {
        const cb = this.watchCallbacks.get(pin);
        if (cb) {
          cb(error as Error, 0);
        }
      }
    }, 100); // Poll every 100ms
    
    // Store interval for cleanup
    (this as any).watchIntervals.set(pin, pollInterval);
  }
  
  /**
   * Unwatch pin (stop monitoring pin changes)
   */
  unwatchPin(pin: number): void {
    // Clear callback
    this.watchCallbacks.delete(pin);
    
    // Clear polling interval
    if ((this as any).watchIntervals) {
      const interval = (this as any).watchIntervals.get(pin);
      if (interval) {
        clearInterval(interval);
        (this as any).watchIntervals.delete(pin);
      }
    }
  }
  
  /**
   * Set status LED
   */
  setStatusLED(color: 'green' | 'red' | 'yellow', on: boolean): void {
    this.sendCommand('set_status_led', { led_type: color, state: on })
      .then((result) => {
        if (result.status === 'ok') {
          let pin: number;
          switch (color) {
            case 'green':
              pin = this.STATUS_LED_GREEN;
              break;
            case 'red':
              pin = this.STATUS_LED_RED;
              break;
            case 'yellow':
              pin = this.STATUS_LED_YELLOW;
              break;
            default:
              return;
          }
          this.ledStates.set(pin, on);
        }
      })
      .catch((error) => {
        console.error(`Failed to set ${color} LED:`, error);
      });
  }
  
  /**
   * Cleanup GPIO resources
   */
  cleanup(): void {
    // Clear watch intervals
    if ((this as any).watchIntervals) {
      for (const interval of (this as any).watchIntervals.values()) {
        clearInterval(interval);
      }
      (this as any).watchIntervals.clear();
    }
    
    // Close Python process
    if (this.pythonProcess) {
      if (this.pythonProcess.stdin) {
        this.pythonProcess.stdin.end();
      }
      this.pythonProcess.kill();
      this.pythonProcess = null;
    }
    
    this.isInitialized = false;
    this.pinStates.clear();
    this.watchCallbacks.clear();
    this.buttonCallbacks.clear();
    this.valveStates.clear();
    this.ledStates.clear();
  }
  
  /**
   * Set start button callback
   */
  setOnStartCallback(callback: () => void): void {
    this.onStartCallback = callback;
  }
  
  /**
   * Set stop button callback
   */
  setOnStopCallback(callback: () => void): void {
    this.onStopCallback = callback;
  }
}

