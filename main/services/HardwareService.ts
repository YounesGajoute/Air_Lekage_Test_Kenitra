import fs from 'fs';
import path from 'path';
import { GPIOManager } from '../hardware/GPIOManager';
import { UARTArduinoManager } from '../hardware/UARTArduinoManager';
import { EtherCATManager } from '../hardware/EtherCATManager';
import { PressureSensor } from '../hardware/PressureSensor';
import { ValveController } from '../hardware/ValveController';
import { PrinterManager } from '../hardware/PrinterManager';
import { DatabaseManager } from '../database/DatabaseManager';
import { GPIO_CONFIG } from '../constants/gpioConfig';
import { ETHERCAT_CONFIG } from '../constants/ethercatConfig';
import { CHAMBER_COUNT } from '../constants/chamberCount';
import { HARDWARE_MODE, IS_ETHERCAT_MODE } from '../constants/hardwareConfig';
import { createHardwareManager, HardwareManager } from '../constants/hardwareManagerFactory';
import { HARDWARE_ERROR_CODES, ERROR_CODE_DETAILS, type HardwareErrorCode } from '../constants/errorCodes';

type AnyGPIOManager = HardwareManager;
type AnyPressureSensor = PressureSensor;

export enum HardwareInitState {
  NOT_STARTED = 'not_started',
  INITIALIZING = 'initializing',
  INITIALIZED = 'initialized',
  FAILED = 'failed'
}

export class HardwareService {
  private gpio: AnyGPIOManager | null = null; // UARTArduinoManager when use_arduino_uart is true, otherwise GPIOManager
  private pressureSensor: AnyPressureSensor | null = null;
  private valveController: ValveController | null = null;
  private printer: PrinterManager | null = null;
  private isInitialized: boolean = false;
  private initState: HardwareInitState = HardwareInitState.NOT_STARTED;
  private initPromise: Promise<void> | null = null;
  private database: DatabaseManager | null = null;
  private lastHardwareInitError: Error | null = null; // Store last hardware initialization error
  private lastPressureSensorInitError: Error | null = null; // Store last pressure sensor initialization error
  private printerReinitPromise: Promise<void> | null = null; // Track ongoing printer reinitialization
  private initCallbacks: Array<(state: HardwareInitState) => void> = []; // Callbacks for initialization state changes

  constructor(database?: DatabaseManager) {
    this.database = database || null;
  }

  /**
   * Start hardware initialization in background (non-blocking)
   * Returns immediately, initialization happens asynchronously
   */
  startBackgroundInitialization(): void {
    if (this.initState === HardwareInitState.INITIALIZING || this.initState === HardwareInitState.INITIALIZED) {
      console.log('[HardwareService] Initialization already started or completed');
      return;
    }

    this.initState = HardwareInitState.INITIALIZING;
    console.log('[HardwareService] Starting background hardware initialization...');
    
    // Start initialization in background (don't await)
    this.initPromise = this.initializeHardware()
      .then(() => {
        this.initState = HardwareInitState.INITIALIZED;
        this.isInitialized = true;
        console.log('[HardwareService] ✅ Background hardware initialization completed');
        this.notifyInitStateChange(HardwareInitState.INITIALIZED);
      })
      .catch((error) => {
        this.initState = HardwareInitState.FAILED;
        this.isInitialized = false;
        // Ensure error is stored for error reporting (if not already stored by initializeHardware)
        if (!this.lastHardwareInitError) {
          this.lastHardwareInitError = error instanceof Error ? error : new Error(String(error));
        }
        console.error('[HardwareService] ❌ Background hardware initialization failed:', error);
        console.error('   → Error message:', error instanceof Error ? error.message : String(error));
        console.error('   → System will continue with limited hardware functionality');
        console.error('   → Error Highlight Component will display the error for user action');
        this.notifyInitStateChange(HardwareInitState.FAILED);
      })
      .finally(() => {
        this.initPromise = null;
      });
  }

  /**
   * Wait for hardware initialization to complete (if started in background)
   * Returns immediately if already initialized
   */
  async waitForInitialization(timeoutMs: number = 90000): Promise<void> {
    if (this.initState === HardwareInitState.INITIALIZED) {
      return; // Already initialized
    }

    if (this.initState === HardwareInitState.NOT_STARTED) {
      // Start initialization if not started
      this.startBackgroundInitialization();
    }

    if (!this.initPromise) {
      throw new Error('Initialization promise not available');
    }

    // Wait for initialization with timeout
    const timeoutPromise = new Promise<void>((_, reject) => {
      setTimeout(() => reject(new Error('Hardware initialization timeout')), timeoutMs);
    });

    await Promise.race([this.initPromise, timeoutPromise]);
  }

  /**
   * Register callback for initialization state changes
   */
  onInitStateChange(callback: (state: HardwareInitState) => void): void {
    this.initCallbacks.push(callback);
    // Immediately call with current state
    callback(this.initState);
  }

  /**
   * Remove callback for initialization state changes
   */
  removeInitStateChangeCallback(callback: (state: HardwareInitState) => void): void {
    this.initCallbacks = this.initCallbacks.filter(cb => cb !== callback);
  }

  private notifyInitStateChange(state: HardwareInitState): void {
    this.initCallbacks.forEach(callback => {
      try {
        callback(state);
      } catch (error) {
        console.error('[HardwareService] Error in init state change callback:', error);
      }
    });
  }

  /**
   * Get current initialization state
   */
  getInitState(): HardwareInitState {
    return this.initState;
  }

  /**
   * Initialize hardware synchronously (for backward compatibility)
   * Use startBackgroundInitialization() for non-blocking initialization
   */
  async initialize(): Promise<void> {
    if (this.initState === HardwareInitState.INITIALIZING && this.initPromise) {
      // Wait for existing initialization
      await this.initPromise;
      return;
    }
    
    if (this.initState === HardwareInitState.NOT_STARTED) {
      // Start initialization and wait
      this.startBackgroundInitialization();
      if (this.initPromise) {
        await this.initPromise;
      }
      return;
    }

    // If already initialized or failed, just return
    if (this.initState === HardwareInitState.INITIALIZED) {
      return;
    }

    // If failed, try to reinitialize
    await this.initializeHardware();
  }

  private async initializeHardware(): Promise<void> {
    try {
      // Cleanup existing hardware if reinitializing
      if (this.isInitialized) {
        this.isInitialized = false; // Set to false before cleanup to prevent race conditions
        this.cleanup();
      }

      // Reset references before attempting new initialization
      this.gpio = null;
      this.pressureSensor = null;
      this.valveController = null;
      this.printer = null;
      this.lastHardwareInitError = null; // Clear previous error
      this.lastPressureSensorInitError = null; // Clear previous error

      const isDevelopmentMode = process.env.NODE_ENV !== 'production';
      
      // PRODUCTION MODE ENFORCEMENT:
      // In production, HardwareService MUST use ONLY the hardware mode selected at build time.
      // The build-time factory (createHardwareManager) only creates the selected mode's manager.
      // No runtime fallback or mode switching is allowed in production.
      // Build-time selected mode: ${HARDWARE_MODE}
      
      // Production mode validation: Ensure we're using the build-time selected mode
      if (!isDevelopmentMode) {
        if (HARDWARE_MODE !== 'ethercat' && HARDWARE_MODE !== 'uart' && HARDWARE_MODE !== 'gpio') {
          throw new Error(`Invalid hardware mode in production: ${HARDWARE_MODE}. Must be one of: ethercat, uart, gpio`);
        }
        console.log(`🔒 Production mode: Using ONLY ${HARDWARE_MODE} hardware mode (build-time configured)`);
      }

      let gpioInstance: AnyGPIOManager | null = null;
      let pressureInstance: AnyPressureSensor | null = null;

      const initializationErrors: Error[] = [];

      // PRODUCTION MODE: Use build-time generated hardware manager factory
      // The factory is mode-specific and ONLY creates the manager for the selected hardware mode.
      // In production, this is the ONLY way hardware is initialized - no runtime mode selection or fallback.
      console.log(`Hardware mode (build-time configured): ${HARDWARE_MODE}`);
      if (!isDevelopmentMode) {
        console.log(`🔒 Production mode: Hardware mode is locked to ${HARDWARE_MODE} (cannot be changed at runtime)`);
      }

      try {
        // Use the factory to create the hardware manager for the configured mode
        // The factory is generated at build time based on hardware_mode in system.config.json
        // PRODUCTION ENFORCEMENT: In production, createHardwareManager() ONLY creates the build-time selected mode.
        // - If HARDWARE_MODE='ethercat', factory ONLY creates EtherCATManager
        // - If HARDWARE_MODE='uart', factory ONLY creates UARTArduinoManager  
        // - If HARDWARE_MODE='gpio', factory ONLY creates GPIOManager
        // No runtime fallback or mode switching is possible.
        // Always use real hardware (no mock hardware support)
        gpioInstance = await createHardwareManager(false);
        
        console.log(`✅ Hardware manager initialized for ${HARDWARE_MODE} mode (for buttons, LEDs, and valves)`);
        if (IS_ETHERCAT_MODE) {
          console.log(`   → EtherCAT device should be in OP (Operational) state`);
        }
      } catch (error: any) {
        initializationErrors.push(error);
        
        // Determine error code based on hardware mode
        let errorCode: HardwareErrorCode;
        let errorDetails: typeof ERROR_CODE_DETAILS[HardwareErrorCode];
        
        if (IS_ETHERCAT_MODE) {
          errorCode = HARDWARE_ERROR_CODES.ETHERCAT_INIT_FAILED;
        } else if (HARDWARE_MODE === 'uart') {
          errorCode = HARDWARE_ERROR_CODES.UART_INIT_FAILED;
        } else {
          // GPIO mode
          errorCode = HARDWARE_ERROR_CODES.GPIO_INIT_FAILED;
        }
        
        errorDetails = ERROR_CODE_DETAILS[errorCode];
        
        // Store error state for ALL hardware initialization failures - don't throw immediately
        // This allows the Error Highlight Component to be displayed and user can retry
        // Applies to EtherCAT, UART, and GPIO modes
        this.lastHardwareInitError = error; // Store error for error reporting
        console.error(`❌ [${errorCode}] ${errorDetails.title}`);
        console.error(`   → ${error?.message || error}`);
        console.error(`   → User can retry initialization after addressing the error`);
        // Set gpioInstance to null so we don't use it, but don't throw - let system continue
        gpioInstance = null;
      }

      try {
        pressureInstance = new PressureSensor(false, CHAMBER_COUNT);
      } catch (error: any) {
        initializationErrors.push(error);
        
        // Use standardized error code for pressure sensor initialization failure
        const errorCode: HardwareErrorCode = HARDWARE_ERROR_CODES.PRESSURE_SENSOR_INIT_FAILED;
        const errorDetails = ERROR_CODE_DETAILS[errorCode];
        
        // Store error state for pressure sensor initialization failures - don't throw immediately
        // This allows the Error Highlight Component to be displayed and user can retry
        this.lastPressureSensorInitError = error; // Store error for error reporting
        console.error(`❌ [${errorCode}] ${errorDetails.title}`);
        console.error(`   → ${error?.message || error}`);
        console.error(`   → User can retry initialization after addressing the error`);
        // Set pressureInstance to null so we don't use it, but don't throw - let system continue
        pressureInstance = null;
      }

      // For ALL modes, allow continuing without hardware instances if initialization failed
      // Error will be shown via Error Highlight Component and user can retry
      // Applies to EtherCAT, UART, GPIO modes, and pressure sensor
      if (!gpioInstance || !pressureInstance) {
        // If hardware manager initialization failed, don't throw - show error instead
        // This allows Error Highlight Component to display the error and user can retry
        if (!gpioInstance && initializationErrors.some(e => !e.message.includes('Pressure'))) {
          console.warn(`⚠️  ${HARDWARE_MODE.toUpperCase()} initialization failed - system will continue with limited functionality`);
          console.warn('   → Error Highlight Component should display the error');
          console.warn('   → User can retry initialization after addressing the error');
          // Continue without gpioInstance - error will be exposed via getGPIOErrorState()
        }
        // If pressure sensor initialization failed, don't throw - show error instead
        if (!pressureInstance && this.lastPressureSensorInitError) {
          console.warn('⚠️  Pressure sensor initialization failed - system will continue with limited functionality');
          console.warn('   → Error Highlight Component should display the error');
          console.warn('   → User can retry initialization after addressing the error');
          // Continue without pressureInstance - error will be exposed via getPressureSensorErrorState()
        }
      }

      // For ALL modes, allow continuing without hardware instances if initialization failed (error shown via Error Highlight)
      // This applies to EtherCAT, UART, GPIO modes, and pressure sensor
      if (!pressureInstance && this.lastPressureSensorInitError) {
        console.warn('⚠️  Continuing without pressure sensor - initialization failed');
        console.warn('   → Error Highlight Component will display the error');
        console.warn('   → System will have limited functionality until pressure sensor is initialized');
      }
      
      if (!gpioInstance && this.lastHardwareInitError) {
        console.warn(`⚠️  Continuing without GPIO manager - ${HARDWARE_MODE.toUpperCase()} initialization failed`);
        console.warn('   → Error Highlight Component will display the error');
        console.warn(`   → System will have limited functionality until ${HARDWARE_MODE.toUpperCase()} is initialized`);
      }

      this.gpio = gpioInstance;
      this.pressureSensor = pressureInstance;
      
      // Create valve controller only if GPIO is available
      if (this.gpio) {
        this.valveController = new ValveController(this.gpio);
      }
      
      // Always create printer instance (will use mock mode if not available)
      // Check for printer port path from system settings
      let systemSettings: Record<string, any> = {};
      if (this.database) {
        try {
          systemSettings = await this.database.getSystemSettings();
        } catch (settingsError) {
          console.warn('Failed to load system settings for printer initialization:', settingsError);
        }
      }
      const printerPortPath = systemSettings?.printer_port_path || null;
      if (printerPortPath) {
        console.log(`[HardwareService] Initializing printer with configured port: ${printerPortPath}`);
      } else {
        console.log(`[HardwareService] Initializing printer with auto-detect (no printer_port_path in settings)`);
      }
      this.printer = new PrinterManager(printerPortPath);
      // Initialize printer asynchronously (non-blocking)
      // Don't await - let it initialize in background to avoid blocking app startup
      // The initialization will complete in the background and device will be available when ready
      this.printer.initialize().catch((error: any) => {
        console.warn(`[HardwareService] Printer initialization failed (non-blocking): ${error?.message || error}`);
        // Printer will remain uninitialized but app can continue
      });

      // GPIO configuration validated at build time - no runtime validation needed
      console.log(`✓ GPIO configuration validated at build time for ${CHAMBER_COUNT} chamber(s)`);

      // Load calibration offsets from database and apply to pressure sensor
      await this.loadCalibrationOffsets();

      this.isInitialized = true;
      // Note: initState will be set by startBackgroundInitialization() if called from there
      // Otherwise, set it here for synchronous initialization
      if (this.initState === HardwareInitState.INITIALIZING) {
        // State will be updated by startBackgroundInitialization()
      } else {
        this.initState = HardwareInitState.INITIALIZED;
      }
    } catch (error) {
      console.error('Hardware initialization failed:', error);
      this.isInitialized = false;
      
      // Ensure error is stored for error reporting
      if (!this.lastHardwareInitError) {
        this.lastHardwareInitError = error instanceof Error ? error : new Error(String(error));
      }
      
      // Note: initState will be set by startBackgroundInitialization() if called from there
      // Otherwise, set it here for synchronous initialization
      if (this.initState === HardwareInitState.INITIALIZING) {
        // State will be updated by startBackgroundInitialization()
      } else {
        this.initState = HardwareInitState.FAILED;
      }
      throw error; // Re-throw to indicate failure
    }
  }

  async reinitialize(): Promise<void> {
    // Clear error states before reinitializing
    this.lastHardwareInitError = null;
    this.lastPressureSensorInitError = null;
    this.initState = HardwareInitState.NOT_STARTED;
    this.isInitialized = false;
    await this.initialize();
  }

  /**
   * Reinitialize only the printer (useful for hot-plug detection)
   * @param devicePath - Optional specific device path to use. If not provided, will auto-detect or use settings.
   */
  async reinitializePrinter(devicePath?: string): Promise<void> {
    // If reinitialization is already in progress, wait for it to complete
    if (this.printerReinitPromise) {
      console.log(`[HardwareService] Printer reinitialization already in progress, waiting...`);
      try {
        await this.printerReinitPromise;
        return; // Reinitialization completed
      } catch (error) {
        // If previous reinitialization failed, continue with new one
        console.debug(`[HardwareService] Previous reinitialization failed, starting new one: ${error}`);
      }
    }
    
    // Create and store the reinitialization promise
    this.printerReinitPromise = this._doReinitializePrinter(devicePath).finally(() => {
      // Clear the promise when done (success or failure)
      this.printerReinitPromise = null;
    });
    
    return this.printerReinitPromise;
  }
  
  private async _doReinitializePrinter(devicePath?: string): Promise<void> {
    try {
      // Cleanup existing printer
      if (this.printer) {
        try {
          // Use PrinterManager's cleanup method if available
          if (this.printer.cleanup && typeof this.printer.cleanup === 'function') {
            this.printer.cleanup();
          } else {
            // Fallback: try to close the port directly
            const status = this.printer.getStatus();
            const port = this.printer['port'];
            if (status.isOpen && port) {
              try {
                if (port.close && typeof port.close === 'function') {
                  if (port.close.length === 0) {
                    // Synchronous close
                    port.close();
                  } else {
                    // Asynchronous close
                    await new Promise<void>((resolve) => {
                      port.close((err: any) => {
                        if (err) console.debug('Error closing printer port:', err);
                        resolve();
                      });
                    });
                  }
                }
              } catch (closeError) {
                // Ignore close errors
                console.debug('Error closing printer port:', closeError);
              }
            }
          }
        } catch (error) {
          // Ignore cleanup errors
          console.debug('Error during printer cleanup:', error);
        }
        this.printer = null;
      }

      // Get system settings to check for mock mode
      let systemSettings: Record<string, any> = {};
      if (this.database) {
        try {
          systemSettings = await this.database.getSystemSettings();
        } catch (settingsError) {
          console.warn('Failed to load system settings for printer reinitialization:', settingsError);
        }
      }

      // Printer should always use real hardware, even when mock hardware is enabled
      // Mock hardware only affects GPIO and pressure sensors, not the printer
      // Use provided device path, or system settings, or let PrinterManager auto-detect
      const printerPortPath = devicePath || systemSettings?.printer_port_path;
      console.log(`[HardwareService] Reinitializing printer with path: ${printerPortPath || 'auto-detect'}`);
      
      this.printer = new PrinterManager(printerPortPath);
      // Initialize printer asynchronously - wait for it to complete
      console.log(`[HardwareService] Starting printer initialization...`);
      await this.printer.initialize();
      
      // Wait a bit more to ensure initialization is fully complete
      // Sometimes the status check happens before internal state is updated
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Also wait for any pending initPromise
      try {
        const initPromise = (this.printer as any).initPromise;
        if (initPromise) {
          await Promise.race([
            initPromise,
            new Promise((_, reject) => setTimeout(() => reject(new Error('InitPromise timeout')), 5000))
          ]).catch(() => {
            // Ignore timeout - status check will reveal if it worked
          });
        }
      } catch {
        // Ignore
      }

      // Check if printer was successfully initialized
      const status = this.printer.getStatus();
      console.log(`[HardwareService] Printer status after reinitialization:`, JSON.stringify(status, null, 2));
      
      if (status.initialized && status.available) {
        console.log(`✅ Printer reinitialized successfully: ${status.portPath || 'unknown'}`);
      } else {
        console.warn(`⚠️ Printer reinitialization: Printer not available or not initialized (tried path: ${printerPortPath || 'auto-detect'})`);
        console.warn(`   Status details: initialized=${status.initialized}, available=${status.available}, mode=${status.mode}, portPath=${status.portPath || 'null'}`);
        
        // If device path was provided, check if it exists and is accessible
        if (printerPortPath) {
          try {
            const fs = require('fs');
            const exists = fs.existsSync(printerPortPath);
            console.warn(`   Device file exists: ${exists}`);
            if (exists) {
              try {
                const stats = fs.statSync(printerPortPath);
                console.warn(`   Device is character device: ${stats.isCharacterDevice()}`);
                console.warn(`   Device permissions: ${stats.mode.toString(8)}`);
                try {
                  fs.accessSync(printerPortPath, fs.constants.R_OK);
                  console.warn(`   Device is readable: true`);
                } catch {
                  console.warn(`   Device is readable: false`);
                }
                try {
                  fs.accessSync(printerPortPath, fs.constants.W_OK);
                  console.warn(`   Device is writable: true`);
                } catch {
                  console.warn(`   Device is writable: false`);
                }
              } catch (statError: any) {
                console.warn(`   Error checking device: ${statError?.message || statError}`);
              }
            }
          } catch (checkError: any) {
            console.warn(`   Error checking device file: ${checkError?.message || checkError}`);
          }
        }
      }
    } catch (error: any) {
      console.error('Error reinitializing printer:', error);
      // Don't throw - allow application to continue with mock printer
      this.printer = null;
    }
  }

  async getStatus(): Promise<any> {
    try {
      // getStatus() methods may return Promises or synchronous values
      // Handle both cases properly
      const gpioStatus = this.gpio ? this.gpio.getStatus() : { available: false };
      const pressureStatus = this.pressureSensor ? this.pressureSensor.getStatus() : { available: false };
      const valveStatus = this.valveController ? this.valveController.getStatus() : { available: false };
      const printerStatus = this.printer ? this.printer.getStatus() : { available: false, initialized: false };

      // If any status is a Promise, await it
      const [gpio, pressure, valve, printer] = await Promise.all([
        Promise.resolve(gpioStatus),
        Promise.resolve(pressureStatus),
        Promise.resolve(valveStatus),
        Promise.resolve(printerStatus),
      ]);

      return {
        initialized: this.isInitialized,
        initState: this.initState, // Current initialization state
        gpio, // GPIO for buttons, LEDs, and valves (UART Arduino when enabled, otherwise direct GPIO)
        pressureSensor: pressure,
        valveController: valve,
        printer,
      };
    } catch (error: any) {
      console.error('Error getting hardware status:', error);
      return {
        initialized: this.isInitialized,
        initState: this.initState, // Current initialization state
        gpio: { available: false, error: error?.message },
        pressureSensor: { available: false, error: error?.message },
        valveController: { available: false, error: error?.message },
        printer: { available: false, initialized: false, error: error?.message },
      };
    }
  }

  // Valve methods
  async getValveStatus(): Promise<any> {
    if (!this.gpio || !this.isInitialized) {
      return { available: false, error: 'GPIO not available' };
    }
    
    // For UARTArduinoManager, use getValveStates method
    if (this.gpio instanceof UARTArduinoManager) {
      const valveStates = (this.gpio as UARTArduinoManager).getValveStates();
      const status: any = {
        chambers: [],
      };
      
      for (let i = 0; i < CHAMBER_COUNT; i++) {
        status.chambers.push({
          chamber: i,
          inlet: valveStates.inlet[i] || false,
          outlet: valveStates.outlet[i] || false,
          emptyTank: valveStates.empty[i] || false,
        });
      }
      
      return status;
    }
    
    // For GPIOManager, read pins directly
    const INLET_PINS = GPIO_CONFIG.inletPins;
    const OUTLET_PINS = GPIO_CONFIG.outletPins;
    const EMPTY_TANK_PINS = GPIO_CONFIG.emptyTankPins;
    
    const status: any = {
      chambers: [],
    };
    
    for (let i = 0; i < CHAMBER_COUNT; i++) {
      if (i < INLET_PINS.length && i < OUTLET_PINS.length && i < EMPTY_TANK_PINS.length) {
        status.chambers.push({
          chamber: i,
          inlet: this.gpio.readPin(INLET_PINS[i]),
          outlet: this.gpio.readPin(OUTLET_PINS[i]),
          emptyTank: this.gpio.readPin(EMPTY_TANK_PINS[i]),
        });
      }
    }
    
    return status;
  }

  async getChamberValveStatus(chamber: number): Promise<any> {
    if (!this.gpio || !this.isInitialized) {
      return { available: false, error: 'GPIO not available' };
    }
    
    if (chamber < 0 || chamber >= CHAMBER_COUNT) {
      return { error: `Invalid chamber number. Must be between 0 and ${CHAMBER_COUNT - 1}` };
    }
    
    // For UART mode, use getValveStates method if available
    if (HARDWARE_MODE === 'uart' && 'getValveStates' in this.gpio && typeof (this.gpio as any).getValveStates === 'function') {
      const valveStates = (this.gpio as any).getValveStates();
      return {
        chamber,
        inlet: valveStates.inlet[chamber] || false,
        outlet: valveStates.outlet[chamber] || false,
        emptyTank: valveStates.empty[chamber] || false,
      };
    }
    
    // For GPIO and EtherCAT modes, read pins directly (if GPIO_CONFIG has valid pins)
    const INLET_PINS = GPIO_CONFIG.inletPins;
    const OUTLET_PINS = GPIO_CONFIG.outletPins;
    const EMPTY_TANK_PINS = GPIO_CONFIG.emptyTankPins;
    
    // Extract lengths as numbers to avoid literal type issues with empty arrays
    const inletPinsLength: number = INLET_PINS.length;
    const outletPinsLength: number = OUTLET_PINS.length;
    const emptyTankPinsLength: number = EMPTY_TANK_PINS.length;
    
    if (inletPinsLength === 0 || outletPinsLength === 0 || emptyTankPinsLength === 0) {
      return { error: `GPIO pin configuration not available for ${HARDWARE_MODE} mode` };
    }
    
    if (chamber >= inletPinsLength || chamber >= outletPinsLength || chamber >= emptyTankPinsLength) {
      return { error: `Chamber ${chamber} exceeds GPIO pin configuration` };
    }
    
    return {
      chamber,
      inlet: this.gpio.readPin(INLET_PINS[chamber]),
      outlet: this.gpio.readPin(OUTLET_PINS[chamber]),
      emptyTank: this.gpio.readPin(EMPTY_TANK_PINS[chamber]),
    };
  }

  /**
   * Validate chamber number against configured chamber count
   */
  private validateChamber(chamber: number): { valid: boolean; error?: string } {
    if (chamber < 0 || chamber >= CHAMBER_COUNT) {
      return {
        valid: false,
        error: `Invalid chamber number. Must be between 0 and ${CHAMBER_COUNT - 1} (got ${chamber})`,
      };
    }
    return { valid: true };
  }

  async controlValve(chamber: number, valveType: string, state: boolean): Promise<any> {
    if (!this.valveController || !this.isInitialized) {
      return { success: false, error: 'Valve controller not available' };
    }
    
    // Use dynamic chamber validation
    const validation = this.validateChamber(chamber);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }
    
    // Validate valve type
    if (!valveType || typeof valveType !== 'string') {
      return { success: false, error: 'Invalid valve type. Must be a non-empty string' };
    }
    
    // Validate state type
    if (typeof state !== 'boolean') {
      return { success: false, error: `Invalid state type. Must be boolean (got ${typeof state})` };
    }
    
    let action: string;
    switch (valveType.toLowerCase()) {
      case 'inlet':
        action = state ? 'openInlet' : 'closeInlet';
        break;
      case 'outlet':
        action = state ? 'openOutlet' : 'closeOutlet';
        break;
      case 'emptytank':
      case 'empty_tank':
        action = state ? 'openEmptyTank' : 'closeEmptyTank';
        break;
      default:
        return { success: false, error: `Invalid valve type: ${valveType}. Must be 'inlet', 'outlet', or 'emptytank'` };
    }
    
    try {
      await this.valveController.controlValve(chamber, action);
      return { success: true };
    } catch (error: any) {
      console.error(`Error controlling valve (chamber ${chamber}, ${action}):`, error);
      return { success: false, error: error.message || 'Failed to control valve' };
    }
  }

  async closeChamberValves(chamber: number): Promise<any> {
    if (!this.valveController || !this.isInitialized) {
      return { success: false, error: 'Valve controller not available' };
    }
    
    // Use dynamic chamber validation
    const validation = this.validateChamber(chamber);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }
    
    try {
      await this.valveController.controlValve(chamber, 'closeInlet');
      await this.valveController.controlValve(chamber, 'closeOutlet');
      await this.valveController.controlValve(chamber, 'closeEmptyTank');
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to close valves' };
    }
  }

  async closeAllValves(): Promise<any> {
    if (!this.valveController || !this.isInitialized) {
      return { success: false, error: 'Valve controller not available' };
    }
    
    try {
      for (let i = 0; i < CHAMBER_COUNT; i++) {
        await this.valveController.controlValve(i, 'closeInlet');
        await this.valveController.controlValve(i, 'closeOutlet');
        await this.valveController.controlValve(i, 'closeEmptyTank');
      }
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to close all valves' };
    }
  }

  // Pressure methods
  async getChamberPressure(chamber: number): Promise<any> {
    if (!this.pressureSensor || !this.isInitialized) {
      return { available: false, error: 'Pressure sensor not available' };
    }
    
    if (chamber < 0 || chamber >= CHAMBER_COUNT) {
      return { error: `Invalid chamber number. Must be between 0 and ${CHAMBER_COUNT - 1}` };
    }
    
    try {
      const pressure = await this.pressureSensor.readPressure(chamber);
      return { chamber, pressure, unit: 'mbar' };
    } catch (error: any) {
      return { error: error.message || 'Failed to read pressure' };
    }
  }

  async getAllPressureChannels(): Promise<any> {
    if (!this.pressureSensor || !this.isInitialized) {
      return { available: false, error: 'Pressure sensor not available' };
    }
    
    try {
      const pressures: Array<{ channel: number; pressure: number; unit: string; }> = [];
      for (let i = 0; i < CHAMBER_COUNT; i++) {
        const pressure = await this.pressureSensor.readPressure(i);
        pressures.push({ channel: i, pressure, unit: 'mbar' });
      }
      return { channels: pressures };
    } catch (error: any) {
      return { error: error.message || 'Failed to read pressure channels' };
    }
  }

  /**
   * Validate GPIO pin number
   */
  private validatePin(pin: number): { valid: boolean; error?: string } {
    if (typeof pin !== 'number' || isNaN(pin) || pin < 0 || pin > 53) {
      return {
        valid: false,
        error: `Invalid GPIO pin number. Must be between 0 and 53 (got ${pin})`,
      };
    }
    return { valid: true };
  }

  // GPIO methods
  async readGPIOPin(pin: number): Promise<any> {
    if (!this.gpio || !this.isInitialized) {
      return { available: false, error: 'GPIO not available' };
    }
    
    // Validate pin number
    const pinValidation = this.validatePin(pin);
    if (!pinValidation.valid) {
      return { error: pinValidation.error };
    }
    
    try {
      const value = this.gpio.readPin(pin);
      return { pin, value };
    } catch (error: any) {
      console.error(`Error reading GPIO pin ${pin}:`, error);
      return { error: error.message || 'Failed to read GPIO pin' };
    }
  }

  async setGPIOPin(pin: number, value: boolean): Promise<any> {
    if (!this.gpio || !this.isInitialized) {
      return { success: false, error: 'GPIO not available' };
    }
    
    // Validate pin number
    const pinValidation = this.validatePin(pin);
    if (!pinValidation.valid) {
      return { success: false, error: pinValidation.error };
    }
    
    // Validate value type
    if (typeof value !== 'boolean') {
      return { success: false, error: `Invalid value type. Must be boolean (got ${typeof value})` };
    }
    
    try {
      this.gpio.setPin(pin, value);
      return { success: true, pin, value };
    } catch (error: any) {
      console.error(`Error setting GPIO pin ${pin} to ${value}:`, error);
      return { success: false, error: error.message || 'Failed to set GPIO pin' };
    }
  }

  async getGPIOStatus(): Promise<any> {
    if (!this.gpio) {
      return { available: false, error: 'GPIO not available' };
    }
    
    try {
      const status = this.gpio.getStatus();
      // Handle both Promise and synchronous return values
      return await Promise.resolve(status);
    } catch (error: any) {
      console.error('Error getting GPIO status:', error);
      return { available: false, error: error?.message || 'Failed to get GPIO status' };
    }
  }

  async getGPIOConfig(): Promise<any> {
    try {
      // Return appropriate config based on hardware mode
      // For EtherCAT mode, GPIO_CONFIG is a stub, so use ETHERCAT_CONFIG
      // For UART and GPIO modes, use GPIO_CONFIG (loaded from config file)
      if (IS_ETHERCAT_MODE) {
        return {
          startButton: ETHERCAT_CONFIG.startButton,
          stopButton: ETHERCAT_CONFIG.stopButton,
          statusLedGreen: ETHERCAT_CONFIG.statusLedGreen,
          statusLedRed: ETHERCAT_CONFIG.statusLedRed,
          statusLedYellow: ETHERCAT_CONFIG.statusLedYellow,
          inletPins: ETHERCAT_CONFIG.inletPins,
          outletPins: ETHERCAT_CONFIG.outletPins,
          emptyTankPins: ETHERCAT_CONFIG.emptyTankPins,
        };
      } else {
        // For GPIO and UART modes, use GPIO_CONFIG (loaded from config file)
        return {
          startButton: GPIO_CONFIG.startButton,
          stopButton: GPIO_CONFIG.stopButton,
          statusLedGreen: GPIO_CONFIG.statusLedGreen,
          statusLedRed: GPIO_CONFIG.statusLedRed,
          statusLedYellow: GPIO_CONFIG.statusLedYellow,
          inletPins: GPIO_CONFIG.inletPins,
          outletPins: GPIO_CONFIG.outletPins,
          emptyTankPins: GPIO_CONFIG.emptyTankPins,
        };
      }
    } catch (error: any) {
      return { error: error?.message || 'Failed to load GPIO config' };
    }
  }

  // Printer methods
  async getPrinterStatus(): Promise<any> {
    if (!this.printer) {
      return {
        status: 'error',
        available: false,
        connected: false,
        device_path: null,
        message: 'Printer not available',
      };
    }

    const status = this.printer.getStatus();
    return {
      status: 'success',
      available: Boolean(status.available),
      connected: Boolean(status.connected),
      device_path: status.portPath || null,
      mode: status.mode,
      initialized: status.initialized,
      is_open: status.isOpen,
    };
  }

  async printTestPage(): Promise<any> {
    if (!this.printer || !this.isInitialized) {
      return {
        status: 'error',
        success: false,
        message: 'Printer not available',
      };
    }

    try {
      // Get project root: from dist/main/services/ go up to project root, or use cwd if in dev
      const projectRoot = __dirname.includes('/dist/') 
        ? path.resolve(__dirname, '../../../') 
        : process.cwd();
      const labelPath = path.resolve(projectRoot, 'main/hardware/label_test.zpl');
      const template = fs.readFileSync(labelPath, 'utf8');

      // Get RTC time for label
      const { getCurrentTime } = require('../utils/TimeUtils');
      const now = await getCurrentTime();
      const dateStr = now.toISOString().slice(0, 10);
      const timeStr = now.toTimeString().slice(0, 8);

      const payload = template
        .replace(/{{DATE}}/g, dateStr)
        .replace(/{{TIME}}/g, timeStr);

      const result = await this.printer.print(payload);
      return {
        status: result ? 'success' : 'error',
        success: result,
        message: result ? 'Print sent successfully' : 'Failed to print test page',
      };
    } catch (error: any) {
      return {
        status: 'error',
        success: false,
        message: error.message || 'Failed to print test page',
      };
    }
  }

  async printCustomZPL(zpl: string): Promise<any> {
    console.log(`[HardwareService] printCustomZPL called - printer exists: ${!!this.printer}, initialized: ${this.isInitialized}`);
    
    if (!this.printer) {
      console.error('[HardwareService] ❌ Printer instance not available');
      return {
        status: 'error',
        success: false,
        message: 'Printer not available - printer instance not created',
      };
    }

    // Wait for any ongoing printer reinitialization to complete first
    if (this.printerReinitPromise) {
      console.log(`[HardwareService] Waiting for ongoing printer reinitialization to complete...`);
      try {
        await Promise.race([
          this.printerReinitPromise,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Reinitialization timeout')), 10000))
        ]);
        console.log(`[HardwareService] Printer reinitialization completed`);
      } catch (error: any) {
        console.warn(`[HardwareService] Printer reinitialization wait error: ${error?.message || error}`);
        // Continue anyway - might still work
      }
    }
    
    // Wait for printer initialization to complete (with timeout)
    // This ensures device nodes are created before attempting to print
    try {
      const initPromise = (this.printer as any).initPromise;
      if (initPromise) {
        console.log(`[HardwareService] Waiting for printer initialization to complete...`);
        await Promise.race([
          initPromise,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Initialization timeout')), 10000))
        ]).catch((error: any) => {
          console.debug(`[HardwareService] Printer initialization wait: ${error?.message || error}`);
          // Continue anyway - initialization might have completed or device might be ready
        });
      }
    } catch {
      // Ignore - initialization might already be complete
    }

    // Get printer status to see what's available
    let printerStatus = this.printer.getStatus();
    console.log(`[HardwareService] Printer status:`, JSON.stringify(printerStatus, null, 2));
    
    // Only reinitialize if printer is actually not initialized
    // Don't reinitialize if printer is already working
    if (!printerStatus.initialized) {
      console.log(`[HardwareService] Printer not initialized, attempting to initialize...`);
      try {
        // Call initialize() which returns a promise
        const initPromise = this.printer.initialize();
        
        // Wait for initialization to complete with timeout
        await Promise.race([
          initPromise,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Printer initialization timeout after 10 seconds')), 10000))
        ]).catch((error: any) => {
          console.warn(`[HardwareService] Printer initialization wait error: ${error?.message || error}`);
          // Don't throw - we'll check status below
        });
        
        // Wait a bit more for initialization to fully complete
        await new Promise(resolve => setTimeout(resolve, 500));
        
        // Re-check status
        printerStatus = this.printer.getStatus();
        if (printerStatus.initialized && printerStatus.portPath) {
          console.log(`[HardwareService] ✅ Printer reinitialized successfully: ${printerStatus.portPath}`);
        } else {
          console.warn(`[HardwareService] ⚠️ Printer initialization completed but status shows not initialized`);
        }
      } catch (reinitError: any) {
        console.warn(`[HardwareService] Printer reinitialization failed: ${reinitError?.message || reinitError}`);
        // Re-check status after error
        printerStatus = this.printer.getStatus();
      }
    }
    
    // Wait for any pending initialization promise
    try {
      const initPromise = (this.printer as any).initPromise;
      if (initPromise) {
        console.log(`[HardwareService] Waiting for any pending printer initialization...`);
        await Promise.race([
          initPromise,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Pending initialization timeout')), 5000))
        ]).catch((error: any) => {
          console.debug(`[HardwareService] Pending initialization wait: ${error?.message || error}`);
        });
        // Update status after waiting
        printerStatus = this.printer.getStatus();
      }
    } catch {
      // Ignore - initialization might already be complete
    }
    
    // Final status check - must be initialized to print
    if (!printerStatus.initialized) {
      console.error(`[HardwareService] ❌ Printer not initialized after all attempts. Status:`, JSON.stringify(printerStatus, null, 2));
      return {
        status: 'error',
        success: false,
        message: `Printer not initialized - cannot print. PortPath: ${printerStatus.portPath || 'none'}, Mode: ${printerStatus.mode || 'none'}`,
      };
    }
    
    if (!printerStatus.portPath) {
      console.error(`[HardwareService] ❌ Printer initialized but no device path available`);
      return {
        status: 'error',
        success: false,
        message: 'Printer initialized but no device path available',
      };
    }

    try {
      if (!zpl || typeof zpl !== 'string') {
        console.error('[HardwareService] ❌ Invalid ZPL string provided');
        return {
          status: 'error',
          success: false,
          message: 'Invalid ZPL string provided',
        };
      }

      console.log(`[HardwareService] Attempting to print ZPL (${zpl.length} characters) to ${printerStatus.portPath || 'unknown device'}`);
      const result = await this.printer.print(zpl);
      console.log(`[HardwareService] Print result: ${result ? 'SUCCESS' : 'FAILED'}`);
      
      return {
        status: result ? 'success' : 'error',
        success: result,
        message: result ? 'Print sent successfully' : 'Failed to print label',
      };
    } catch (error: any) {
      console.error(`[HardwareService] ❌ Error printing ZPL:`, error);
      return {
        status: 'error',
        success: false,
        message: error.message || 'Failed to print label',
      };
    }
  }

  async getPrinterDevice(): Promise<any> {
    if (!this.printer) {
      return {
        status: 'error',
        available: false,
        device_path: null,
        message: 'Printer not available',
      };
    }

    const status = this.printer.getStatus();
    return {
      status: 'success',
      available: Boolean(status.available),
      device_path: status.portPath || null,
      mode: status.mode,
      initialized: status.initialized,
      is_open: status.isOpen,
    };
  }

  async control(action: string, params: any): Promise<any> {
    const payload = params ?? {};
    
    // Always use real hardware instances
    const gpioTarget: AnyGPIOManager | null = this.gpio;
    const pressureTarget: AnyPressureSensor | null = this.pressureSensor;
    const valveTarget: ValveController | null = this.valveController;

    switch (action) {
      case 'setPin':
        if (gpioTarget) {
          gpioTarget.setPin(payload.pin, payload.value);
          return { success: true };
        }
        break;
      case 'readPin':
        if (gpioTarget) {
          return { value: gpioTarget.readPin(payload.pin) };
        }
        break;
      case 'readPressure':
        if (pressureTarget) {
          // Use unfiltered readings by default (filtered=false)
          const filtered = payload.filtered !== undefined ? Boolean(payload.filtered) : false;
          const pressure = await pressureTarget.readPressure(payload.channel, filtered);
          return { pressure };
        }
        break;
      case 'clearPressureHistory':
        if (pressureTarget) {
          if (pressureTarget.clearPressureHistory) {
            pressureTarget.clearPressureHistory(payload.channel);
            return { success: true };
          }
        }
        break;
      case 'controlValve':
        if (valveTarget) {
          await valveTarget.controlValve(payload.chamber, payload.action, payload.value);
          return { success: true };
        }
        break;
      default:
        throw new Error(`Unknown hardware action: ${action}`);
    }
    return { success: false, error: 'Hardware not available' };
  }

  getGPIOManager(options?: { forTest?: boolean }): AnyGPIOManager {
    if (!this.gpio) {
      throw new Error('GPIO manager not available');
    }
    return this.gpio;
  }

  getPressureSensor(options?: { forTest?: boolean }): AnyPressureSensor {
    if (!this.pressureSensor) {
      throw new Error('Pressure sensor not available');
    }
    return this.pressureSensor;
  }

  getValveController(options?: { forTest?: boolean }): ValveController {
    if (!this.valveController) {
      if (!this.gpio) {
        throw new Error('Valve controller not available');
      }
      this.valveController = new ValveController(this.gpio);
    }
    return this.valveController;
  }

  getPrinter(): PrinterManager {
    if (!this.printer) {
      // Printer should always use real hardware, even when mock hardware is enabled
      // Mock hardware only affects GPIO and pressure sensors
      this.printer = new PrinterManager();
      // Initialize printer asynchronously (non-blocking) - don't await to avoid blocking
      this.printer.initialize().catch((error: any) => {
        console.warn(`[HardwareService] Printer initialization failed in getPrinter (non-blocking): ${error?.message || error}`);
      });
    }
    return this.printer;
  }

  // Diagnostic mode - uses real hardware for diagnostics
  // Reuses main hardware instances if they're already initialized,
  // otherwise creates temporary instances (always real hardware, no mock)
  private diagnosticGpio: AnyGPIOManager | null = null;
  private diagnosticPressureSensor: PressureSensor | null = null;
  private diagnosticValveController: ValveController | null = null;
  private diagnosticGpioIsOwned: boolean = false; // Track if we created diagnostic GPIO or reused main

  async initializeDiagnosticHardware(): Promise<void> {
    try {
      // PRODUCTION MODE ENFORCEMENT: Diagnostic hardware MUST use the same mode as main hardware
      // This ensures consistency between main hardware and diagnostics
      // Use build-time configured hardware mode - diagnostic hardware uses ONLY the build-time selected mode
      const isDevelopmentMode = process.env.NODE_ENV !== 'production';
      if (!isDevelopmentMode) {
        console.log(`🔒 Production mode: Diagnostic hardware using ONLY ${HARDWARE_MODE} mode (build-time configured)`);
      }
      
      // Always reuse main GPIO manager if it exists and is initialized
      // This avoids "Device or resource busy" errors from trying to lock the same pins twice
      // All hardware managers (GPIO, UART, EtherCAT) can be reused for diagnostics
      if (this.gpio) {
        const mainGpioStatus = this.gpio.getStatus();
        // Handle both Promise and synchronous returns
        const status = await Promise.resolve(mainGpioStatus);
        
        if (status?.available && status?.initialized) {
          // Reuse main GPIO instance (it's already initialized with the correct mode)
          this.diagnosticGpio = this.gpio;
          this.diagnosticGpioIsOwned = false;
          console.log(`✅ Diagnostic hardware reusing main GPIO (${HARDWARE_MODE} mode)`);
        } else {
          // Main GPIO not available or not initialized, need to create new instance
          console.log(`Creating new diagnostic GPIO instance (hardware_mode: ${HARDWARE_MODE})`);
          await this.createDiagnosticGPIOInstance();
        }
      } else {
        // No main GPIO, create new instance using the factory
        console.log(`Creating new diagnostic GPIO instance (no main GPIO, hardware_mode: ${HARDWARE_MODE})`);
        await this.createDiagnosticGPIOInstance();
      }
      
      // Pressure sensor can be separate (I2C doesn't have the same locking issue)
      // But check if main one is initialized first
      const mainPressureStatus = this.pressureSensor?.getStatus();
      const mainPressureIsInitialized =
        this.pressureSensor instanceof PressureSensor && mainPressureStatus?.available && mainPressureStatus?.initialized;

      if (mainPressureIsInitialized) {
        this.diagnosticPressureSensor = this.pressureSensor as PressureSensor;
      } else {
        this.diagnosticPressureSensor = new PressureSensor(false, CHAMBER_COUNT);
      }
      
      // Valve controller uses the diagnostic GPIO
      if (this.diagnosticGpio) {
        this.diagnosticValveController = new ValveController(this.diagnosticGpio);
      }
    } catch (error) {
      console.error('Error initializing diagnostic hardware:', error);
    }
  }

  /**
   * Create diagnostic GPIO instance based on hardware mode
   * PRODUCTION MODE ENFORCEMENT: Diagnostic hardware MUST use the same mode as main hardware
   * This ensures consistency between main hardware and diagnostics
   * Uses the build-time generated factory to create the correct manager type
   * In production, this ONLY creates the build-time selected mode - no fallback or mode switching
   */
  private async createDiagnosticGPIOInstance(): Promise<void> {
    try {
      // Use the build-time generated factory to create diagnostic hardware manager
      // PRODUCTION ENFORCEMENT: In production, createHardwareManager() ONLY creates the build-time selected mode.
      // Diagnostic hardware always uses real hardware to ensure accurate diagnostics
      // No runtime mode selection or fallback is possible - only the build-time selected mode is used
      this.diagnosticGpio = await createHardwareManager(false);
      this.diagnosticGpioIsOwned = true;
      console.log(`✅ Diagnostic hardware: Using ${HARDWARE_MODE} manager (same as main hardware, build-time configured)`);
    } catch (error: any) {
      console.error('Error creating diagnostic GPIO instance:', error);
      // PRODUCTION ENFORCEMENT: Don't allow fallback - diagnostic hardware must match main hardware mode
      // In production, we MUST use the build-time selected mode only. No fallback allowed.
      throw error;
    }
  }

  cleanupDiagnosticHardware(): void {
    // Only cleanup GPIO if we created it (not if we're reusing main)
    if (this.diagnosticGpio && this.diagnosticGpioIsOwned) {
      try {
        // GPIOManager, UARTArduinoManager, and EtherCATManager all have cleanup() method
        if (this.diagnosticGpio.cleanup && typeof this.diagnosticGpio.cleanup === 'function') {
          this.diagnosticGpio.cleanup();
        }
      } catch (error) {
        console.error('Error cleaning up diagnostic GPIO:', error);
      }
    }
    this.diagnosticGpio = null;
    this.diagnosticGpioIsOwned = false;
    
    // Only cleanup pressure sensor if we created it (not if we're reusing main)
    if (this.diagnosticPressureSensor && this.diagnosticPressureSensor !== this.pressureSensor) {
      this.diagnosticPressureSensor.cleanup();
    }
    this.diagnosticPressureSensor = null;
    
    if (this.diagnosticValveController) {
      this.diagnosticValveController.cleanup();
      this.diagnosticValveController = null;
    }
  }

  // Diagnostic methods - use diagnostic hardware instances (real hardware only)
  async getDiagnosticStatus(): Promise<any> {
    if (!this.diagnosticGpio || !this.diagnosticPressureSensor) {
      await this.initializeDiagnosticHardware();
    }
    
    return {
      initialized: true,
      gpio: this.diagnosticGpio ? this.diagnosticGpio.getStatus() : { available: false },
      pressureSensor: this.diagnosticPressureSensor ? this.diagnosticPressureSensor.getStatus() : { available: false },
      valveController: this.diagnosticValveController ? this.diagnosticValveController.getStatus() : { available: false },
    };
  }

  async getDiagnosticChamberPressure(chamber: number): Promise<any> {
    if (!this.diagnosticPressureSensor) {
      await this.initializeDiagnosticHardware();
    }
    
    if (!this.diagnosticPressureSensor) {
      return { available: false, error: 'Diagnostic pressure sensor not available' };
    }
    
    // Use dynamic chamber validation
    const validation = this.validateChamber(chamber);
    if (!validation.valid) {
      return { error: validation.error };
    }
    
    try {
      const pressure = await this.diagnosticPressureSensor.readPressure(chamber);
      return { chamber, pressure, unit: 'mbar' };
    } catch (error: any) {
      return { error: error.message || 'Failed to read pressure' };
    }
  }

  async getDiagnosticValveStatus(): Promise<any> {
    if (!this.diagnosticGpio) {
      await this.initializeDiagnosticHardware();
    }
    
    if (!this.diagnosticGpio) {
      return { available: false, error: 'Diagnostic GPIO not available' };
    }
    
    // Return structure matching the expected format for DiagnosticsSection
    const valves = {
      inlet: [] as boolean[],
      outlet: [] as boolean[],
      empty: [] as boolean[],
    };
    
    // Handle different hardware modes - UART mode uses getValveStates, others use direct pin reads
    if (HARDWARE_MODE === 'uart' && 'getValveStates' in this.diagnosticGpio && typeof (this.diagnosticGpio as any).getValveStates === 'function') {
      // Use UARTArduinoManager's getValveStates method
      const valveStates = (this.diagnosticGpio as any).getValveStates();
      valves.inlet = valveStates.inlet;
      valves.outlet = valveStates.outlet;
      valves.empty = valveStates.empty;
    } else {
      // For GPIO and EtherCAT modes, read pins directly
      const INLET_PINS = GPIO_CONFIG.inletPins;
      const OUTLET_PINS = GPIO_CONFIG.outletPins;
      const EMPTY_TANK_PINS = GPIO_CONFIG.emptyTankPins;
      
      // Only read pins if GPIO_CONFIG has valid pins (GPIO mode)
      if (INLET_PINS.length > 0 && OUTLET_PINS.length > 0 && EMPTY_TANK_PINS.length > 0) {
        for (let i = 0; i < CHAMBER_COUNT; i++) {
          if (i < INLET_PINS.length && i < OUTLET_PINS.length && i < EMPTY_TANK_PINS.length) {
            valves.inlet.push(this.diagnosticGpio.readPin(INLET_PINS[i]));
            valves.outlet.push(this.diagnosticGpio.readPin(OUTLET_PINS[i]));
            valves.empty.push(this.diagnosticGpio.readPin(EMPTY_TANK_PINS[i]));
          }
        }
      }
    }
    
    return {
      status: 'ok',
      valves: valves,
    };
  }

  async controlDiagnosticValve(chamber: number, valveType: string, state: boolean): Promise<any> {
    if (!this.diagnosticValveController) {
      await this.initializeDiagnosticHardware();
    }
    
    if (!this.diagnosticValveController) {
      return { success: false, error: 'Diagnostic valve controller not available' };
    }
    
    // Use dynamic chamber validation
    const validation = this.validateChamber(chamber);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }
    
    // Validate valve type
    if (!valveType || typeof valveType !== 'string') {
      return { success: false, error: 'Invalid valve type. Must be a non-empty string' };
    }
    
    // Validate state type
    if (typeof state !== 'boolean') {
      return { success: false, error: `Invalid state type. Must be boolean (got ${typeof state})` };
    }
    
    let action: string;
    switch (valveType.toLowerCase()) {
      case 'inlet':
        action = state ? 'openInlet' : 'closeInlet';
        break;
      case 'outlet':
        action = state ? 'openOutlet' : 'closeOutlet';
        break;
      case 'emptytank':
      case 'empty_tank':
        action = state ? 'openEmptyTank' : 'closeEmptyTank';
        break;
      default:
        return { success: false, error: `Invalid valve type: ${valveType}. Must be 'inlet', 'outlet', or 'emptytank'` };
    }
    
    try {
      await this.diagnosticValveController.controlValve(chamber, action);
      return { success: true };
    } catch (error: any) {
      console.error(`Error controlling diagnostic valve (chamber ${chamber}, ${action}):`, error);
      return { success: false, error: error.message || 'Failed to control valve' };
    }
  }

  async readDiagnosticGPIOPin(pin: number): Promise<any> {
    // Use main hardware instance (same as test running and hardware control)
    if (!this.gpio || !this.isInitialized) {
      return { available: false, error: 'GPIO not available or not initialized' };
    }
    
    // Validate pin number
    const pinValidation = this.validatePin(pin);
    if (!pinValidation.valid) {
      return { error: pinValidation.error };
    }
    
    try {
      // Handle UARTArduinoManager for LEDs and buttons
      if (this.gpio instanceof UARTArduinoManager) {
        const uartManager = this.gpio as UARTArduinoManager;
        
        // Check if this is an LED pin
        const LED_GREEN = GPIO_CONFIG.statusLedGreen;
        const LED_RED = GPIO_CONFIG.statusLedRed;
        const LED_YELLOW = GPIO_CONFIG.statusLedYellow;
        
        if (pin === LED_GREEN) {
          const value = uartManager.getLEDState('green');
          return { pin, value };
        } else if (pin === LED_RED) {
          const value = uartManager.getLEDState('red');
          return { pin, value };
        } else if (pin === LED_YELLOW && LED_YELLOW >= 0) {
          const value = uartManager.getLEDState('yellow');
          return { pin, value };
        }
        
        // For button pins, UARTArduinoManager maps them differently
        // Arduino button 0 = START (Arduino pin 8), Button 1 = STOP (Arduino pin 9)
        // But GPIO config shows START=10, STOP=22
        const START_BTN = GPIO_CONFIG.startButton;
        const STOP_BTN = GPIO_CONFIG.stopButton;
        
        if (pin === START_BTN) {
          // Map to Arduino button 0 (pin 8 in Arduino)
          const value = uartManager.readPin(8);
          return { pin, value };
        } else if (pin === STOP_BTN) {
          // Map to Arduino button 1 (pin 9 in Arduino)
          const value = uartManager.readPin(9);
          return { pin, value };
        }
      }
      
      // Handle EtherCATManager for LEDs
      // EtherCAT uses EtherCAT pin numbers (from ETHERCAT_CONFIG)
      if (this.gpio instanceof EtherCATManager) {
        const ethercatManager = this.gpio as EtherCATManager;
        
        // Use ETHERCAT_CONFIG values (diagnostic page gets these from getGPIOConfig())
        const LED_GREEN_EC = ETHERCAT_CONFIG.statusLedGreen;  // EtherCAT pin 9 (DO9)
        const LED_RED_EC = ETHERCAT_CONFIG.statusLedRed;      // EtherCAT pin 10 (DO10)
        const LED_YELLOW_EC = ETHERCAT_CONFIG.statusLedYellow; // EtherCAT pin 11 (DO11)
        
        // Check if this is an LED pin and use getLEDState if available
        if (pin === LED_GREEN_EC && LED_GREEN_EC >= 0) {
          // Use readPin which handles EtherCAT pin reading
          const value = ethercatManager.readPin(pin);
          return { pin, value, status: 'ok' };
        } else if (pin === LED_RED_EC && LED_RED_EC >= 0) {
          const value = ethercatManager.readPin(pin);
          return { pin, value, status: 'ok' };
        } else if (pin === LED_YELLOW_EC && LED_YELLOW_EC >= 0) {
          const value = ethercatManager.readPin(pin);
          return { pin, value, status: 'ok' };
        }
        
        // For button pins and other pins, readPin handles EtherCAT pin reading
      }
      
      // For GPIOManager or other pins, read directly
      const value = this.gpio.readPin(pin);
      return { pin, value };
    } catch (error: any) {
      console.error(`Error reading diagnostic GPIO pin ${pin}:`, error);
      return { error: error.message || 'Failed to read GPIO pin' };
    }
  }

  async setDiagnosticGPIOPin(pin: number, value: boolean): Promise<any> {
    // Use main hardware instance (same as test running and hardware control)
    if (!this.gpio || !this.isInitialized) {
      return { success: false, status: 'error', error: 'GPIO not available or not initialized', pin, value, message: 'GPIO not available or not initialized' };
    }
    
    // Validate pin number
    const pinValidation = this.validatePin(pin);
    if (!pinValidation.valid) {
      return { success: false, status: 'error', error: pinValidation.error, pin, value, message: pinValidation.error };
    }
    
    // Validate value type
    if (typeof value !== 'boolean') {
      return { success: false, status: 'error', error: `Invalid value type. Must be boolean (got ${typeof value})`, pin, value, message: `Invalid value type. Must be boolean (got ${typeof value})` };
    }
    
    try {
      // Handle UARTArduinoManager for LEDs
      // UART Arduino uses LED colors (green/red/yellow), not pin numbers
      // Map GPIO_CONFIG pin numbers to Arduino LED colors:
      // - GPIO_CONFIG.statusLedGreen -> Arduino 'green' LED (Arduino pin 4)
      // - GPIO_CONFIG.statusLedRed -> Arduino 'red' LED (Arduino pin 5)
      // - GPIO_CONFIG.statusLedYellow -> Arduino 'yellow' LED (if configured)
      if (this.gpio instanceof UARTArduinoManager) {
        const uartManager = this.gpio as UARTArduinoManager;
        
        // Map GPIO config pin numbers to Arduino LED colors
        // The diagnostic page uses GPIO pin numbers, but Arduino uses LED colors
        const LED_GREEN_GPIO = GPIO_CONFIG.statusLedGreen;
        const LED_RED_GPIO = GPIO_CONFIG.statusLedRed;
        const LED_YELLOW_GPIO = GPIO_CONFIG.statusLedYellow;
        
        if (pin === LED_GREEN_GPIO && LED_GREEN_GPIO >= 0) {
          // GPIO config green LED -> Arduino green LED (pin 4)
          uartManager.setStatusLED('green', value);
          return { success: true, status: 'success', pin, value, message: 'Green LED set via UART Arduino (Arduino pin 4)' };
        } else if (pin === LED_RED_GPIO && LED_RED_GPIO >= 0) {
          // GPIO config red LED -> Arduino red LED (pin 5)
          uartManager.setStatusLED('red', value);
          return { success: true, status: 'success', pin, value, message: 'Red LED set via UART Arduino (Arduino pin 5)' };
        } else if (pin === LED_YELLOW_GPIO && LED_YELLOW_GPIO >= 0) {
          // GPIO config yellow LED -> Arduino yellow LED (if supported)
          uartManager.setStatusLED('yellow', value);
          return { success: true, status: 'success', pin, value, message: 'Yellow LED set via UART Arduino' };
        }
        
        // Button pins are input only, cannot be set
        const START_BTN_GPIO = GPIO_CONFIG.startButton;
        const STOP_BTN_GPIO = GPIO_CONFIG.stopButton;
        if (pin === START_BTN_GPIO || pin === STOP_BTN_GPIO) {
          return { success: false, status: 'error', error: `Pin ${pin} is a button pin (input only, cannot be set)`, pin, value, message: `Pin ${pin} is a button pin (input only, cannot be set)` };
        }
        
        // For other pins, setPin is not supported in UARTArduinoManager
        return { success: false, status: 'error', error: `Pin ${pin} cannot be set via UARTArduinoManager - use specific LED control methods`, pin, value, message: `Pin ${pin} cannot be set via UARTArduinoManager - use specific LED control methods` };
      }
      
      // Handle EtherCATManager for LEDs
      // EtherCAT uses EtherCAT pin numbers (from ETHERCAT_CONFIG)
      // The diagnostic page will receive ETHERCAT_CONFIG values from getGPIOConfig()
      if (this.gpio instanceof EtherCATManager) {
        const ethercatManager = this.gpio as EtherCATManager;
        
        // Use ETHERCAT_CONFIG values (diagnostic page gets these from getGPIOConfig())
        const LED_GREEN_EC = ETHERCAT_CONFIG.statusLedGreen;  // EtherCAT pin 9 (DO9)
        const LED_RED_EC = ETHERCAT_CONFIG.statusLedRed;      // EtherCAT pin 10 (DO10)
        const LED_YELLOW_EC = ETHERCAT_CONFIG.statusLedYellow; // EtherCAT pin 11 (DO11)
        
        // Map EtherCAT pin numbers to LED colors
        if (pin === LED_GREEN_EC && LED_GREEN_EC >= 0) {
          // EtherCAT pin 9 -> Green LED (DO9)
          ethercatManager.setLED('green', value);
          return { success: true, status: 'success', pin, value, message: 'Green LED set via EtherCAT (DO9)' };
        } else if (pin === LED_RED_EC && LED_RED_EC >= 0) {
          // EtherCAT pin 10 -> Red LED (DO10)
          ethercatManager.setLED('red', value);
          return { success: true, status: 'success', pin, value, message: 'Red LED set via EtherCAT (DO10)' };
        } else if (pin === LED_YELLOW_EC && LED_YELLOW_EC >= 0) {
          // EtherCAT pin 11 -> Yellow LED (DO11)
          ethercatManager.setLED('yellow', value);
          return { success: true, status: 'success', pin, value, message: 'Yellow LED set via EtherCAT (DO11)' };
        }
        
        // For other pins, setPin will handle EtherCAT pin mapping
        // Button pins are input only, cannot be set
        const START_BTN_EC = ETHERCAT_CONFIG.startButton;
        const STOP_BTN_EC = ETHERCAT_CONFIG.stopButton;
        if (pin === START_BTN_EC || pin === STOP_BTN_EC) {
          return { success: false, status: 'error', error: `Pin ${pin} is a button pin (input only, cannot be set)`, pin, value, message: `Pin ${pin} is a button pin (input only, cannot be set)` };
        }
        
        // Use setPin which handles EtherCAT pin mapping
        ethercatManager.setPin(pin, value);
        return { success: true, status: 'success', pin, value, message: 'Pin set via EtherCAT' };
      }
      
      // For GPIOManager, check if this is an LED pin and use setStatusLED if available
      if (this.gpio instanceof GPIOManager) {
        const gpioManager = this.gpio as GPIOManager;
        
        // Check if this is an LED pin
        const LED_GREEN = GPIO_CONFIG.statusLedGreen;
        const LED_RED = GPIO_CONFIG.statusLedRed;
        const LED_YELLOW = GPIO_CONFIG.statusLedYellow;
        
        // Use setStatusLED for LED pins if available (more reliable)
        if (pin === LED_GREEN) {
          if (typeof gpioManager.setStatusLED === 'function') {
            gpioManager.setStatusLED('green', value);
            return { success: true, status: 'success', pin, value, message: 'Green LED set via GPIO' };
          }
        } else if (pin === LED_RED) {
          if (typeof gpioManager.setStatusLED === 'function') {
            gpioManager.setStatusLED('red', value);
            return { success: true, status: 'success', pin, value, message: 'Red LED set via GPIO' };
          }
        } else if (pin === LED_YELLOW && LED_YELLOW >= 0) {
          if (typeof gpioManager.setStatusLED === 'function') {
            gpioManager.setStatusLED('yellow', value);
            return { success: true, status: 'success', pin, value, message: 'Yellow LED set via GPIO' };
          }
        }
        
        // For non-LED pins or if setStatusLED is not available, use setPin directly
        gpioManager.setPin(pin, value);
        return { success: true, status: 'success', pin, value, message: 'Pin set successfully via GPIO' };
      }
      
      // For other GPIO managers (fallback), set pin directly
      if (this.gpio && typeof this.gpio.setPin === 'function') {
        this.gpio.setPin(pin, value);
        return { success: true, status: 'success', pin, value, message: 'Pin set successfully' };
      }
      
      // If we get here, the GPIO manager doesn't support setPin
      return { success: false, status: 'error', error: 'GPIO manager does not support setPin', pin, value, message: 'GPIO manager does not support setPin' };
    } catch (error: any) {
      console.error(`Error setting diagnostic GPIO pin ${pin} to ${value}:`, error);
      const errorMessage = error.message || 'Failed to set GPIO pin';
      return { success: false, status: 'error', error: errorMessage, pin, value, message: errorMessage };
    }
  }

  async getDiagnosticGPIOStatus(): Promise<any> {
    // Use main hardware instance (same as test running and hardware control)
    if (!this.gpio || !this.isInitialized) {
      return { available: false, error: 'GPIO not available or not initialized' };
    }
    
    return this.gpio.getStatus();
  }

  // Button monitoring and LED control
  private buttonCallbacks: {
    onStart?: () => void | Promise<void>;
    onStop?: () => void | Promise<void>;
  } = {};
  private buttonMonitoringActive: boolean = false;
  private lastStartButtonState: boolean = false;
  private lastStopButtonState: boolean = false;
  private startButtonInitialCallback: boolean = true; // Flag to ignore first callback from watchPin
  private stopButtonInitialCallback: boolean = true; // Flag to ignore first callback from watchPin

  /**
   * Start monitoring buttons for start/stop test actions
   */
  startButtonMonitoring(onStart?: () => void, onStop?: () => void): void {
    if (!this.gpio) {
      // Mode-aware error message
      if (IS_ETHERCAT_MODE) {
        console.error('❌ Cannot start button monitoring: EtherCAT not available');
      } else if (HARDWARE_MODE === 'uart') {
        console.error('❌ Cannot start button monitoring: UART Arduino not available');
      } else {
        console.error('❌ Cannot start button monitoring: GPIO not available');
      }
      console.error('❌ Hardware initialized:', this.isInitialized);
      const hardwareType = IS_ETHERCAT_MODE ? 'EtherCAT' : (HARDWARE_MODE === 'uart' ? 'UART Arduino' : 'GPIO');
      console.error(`❌ ${hardwareType} instance:`, this.gpio ? 'exists' : 'null');
      return;
    }

    // Check if using UART Arduino manager (handles button monitoring differently)
    if (this.gpio instanceof UARTArduinoManager) {
      console.log('🔘 Starting button monitoring via UART Arduino manager');
      (this.gpio as UARTArduinoManager).startButtonMonitoring(onStart, onStop);
      this.buttonMonitoringActive = true;
      this.buttonCallbacks = { onStart, onStop };
      console.log('✅ Button monitoring started via UART Arduino');
      return;
    }

    // Existing hardware button monitoring code (for GPIO/UART/EtherCAT)
    // Verify hardware is actually initialized
    try {
      const gpioStatus = this.gpio.getStatus();
      // Handle both Promise and synchronous returns
      Promise.resolve(gpioStatus).then((status: any) => {
        const hardwareType = IS_ETHERCAT_MODE ? 'EtherCAT' : (HARDWARE_MODE === 'uart' ? 'UART Arduino' : 'GPIO');
        const isInitialized = status?.initialized || status?.available || false;
        if (!isInitialized) {
          console.error(`❌ ${hardwareType} status check: ${hardwareType} may not be fully initialized`);
          console.error(`❌ ${hardwareType} status:`, JSON.stringify(status, null, 2));
          // Continue anyway - watchPin might still work, but log the issue
        } else {
          console.log(`✅ ${hardwareType} status verified - initialized and available`);
          console.log(`✅ ${hardwareType} library:`, status?.library || 'unknown');
          if (status?.pinsConfigured !== undefined) {
            console.log(`✅ ${hardwareType} pins configured:`, status.pinsConfigured);
          }
        }
      }).catch((error: any) => {
        const hardwareType = IS_ETHERCAT_MODE ? 'EtherCAT' : (HARDWARE_MODE === 'uart' ? 'UART Arduino' : 'GPIO');
        console.error(`❌ Cannot verify ${hardwareType} status:`, error?.message || error);
        // Continue anyway - might still work
      });
    } catch (error: any) {
      const hardwareType = IS_ETHERCAT_MODE ? 'EtherCAT' : (HARDWARE_MODE === 'uart' ? 'UART Arduino' : 'GPIO');
      console.error(`❌ Cannot verify ${hardwareType} status (sync error):`, error?.message || error);
      // Continue anyway - might still work
    }

    // Store callbacks and verify they exist
    this.buttonCallbacks = { onStart, onStop };
    
    if (!onStart && !onStop) {
      console.warn('⚠️  Button monitoring started but no callbacks provided');
    } else {
      console.log('✅ Button callbacks registered:', {
        onStart: !!onStart,
        onStop: !!onStop
      });
    }
    
    if (this.buttonMonitoringActive) {
      console.log('⚠️  Button monitoring already active, stopping and restarting...');
      this.stopButtonMonitoring();
    }

    try {
      // Use EtherCAT pin configuration when in EtherCAT mode, otherwise use GPIO config
      // In EtherCAT mode, GPIO_CONFIG is a stub with -1 values, so we must use ETHERCAT_CONFIG
      const startButtonPin = IS_ETHERCAT_MODE ? ETHERCAT_CONFIG.startButton : GPIO_CONFIG.startButton;
      const stopButtonPin = IS_ETHERCAT_MODE ? ETHERCAT_CONFIG.stopButton : GPIO_CONFIG.stopButton;

      console.log(`🔘 Initializing button monitoring - START pin: ${startButtonPin}, STOP pin: ${stopButtonPin}`);

      // Verify pins are accessible before trying to watch them
      try {
        // Test read to ensure pins are accessible
        const startTestRead = this.gpio.readPin(startButtonPin);
        const stopTestRead = this.gpio.readPin(stopButtonPin);
        console.log(`✅ Button pins accessible - START: ${startTestRead ? 'HIGH' : 'LOW'}, STOP: ${stopTestRead ? 'HIGH' : 'LOW'}`);
      } catch (readError: any) {
        console.error(`❌ Cannot read button pins - pins may not be initialized:`, readError?.message || readError);
        console.error('❌ This usually means button pins were not set up as input pins during GPIO initialization');
        throw new Error(`Button pins not accessible: ${readError?.message || readError}`);
      }

      // Read initial button states
      try {
        const startInitialValue = this.gpio.readPin(startButtonPin) ? 1 : 0;
        const stopInitialValue = this.gpio.readPin(stopButtonPin) ? 1 : 0;
        const startPressed = startInitialValue === 0; // activeLow: 0 = pressed
        const stopPressed = stopInitialValue === 0; // activeLow: 0 = pressed
        
        console.log(`🔘 Initial button states - START: ${startPressed ? 'PRESSED' : 'RELEASED'}, STOP: ${stopPressed ? 'PRESSED' : 'RELEASED'}`);
        
        // Set initial state - if button is pressed, we need to wait for release first
        // This ensures we detect the next press correctly
        this.lastStartButtonState = startPressed;
        this.lastStopButtonState = stopPressed;
        
      } catch (error: any) {
        console.error('❌ Could not read initial button states:', error?.message || error);
        // Initialize to not pressed (assume buttons are released)
        this.lastStartButtonState = false;
        this.lastStopButtonState = false;
      }

      // Watch start button
      this.startButtonInitialCallback = true; // Reset flag for new watch
      console.log(`🔘 Setting up watch for START button on pin ${startButtonPin}...`);
      
      try {
        this.gpio.watchPin(startButtonPin, (err: Error | null, value: number) => {
          if (err) {
            console.error('❌ Error watching start button:', err);
            console.error('❌ Error details:', err.message);
            if (err.stack) {
              console.error('❌ Error stack:', err.stack);
            }
            return;
          }
          
          // Buttons are activeLow, so pressed = 0, released = 1
          const isPressed = value === 0;
          
          // Ignore the initial callback from watchPin (it's just reporting current state)
          // We already set the initial state from readPin above
          if (this.startButtonInitialCallback) {
            console.log(`🔘 START button initial callback - value: ${value} (${isPressed ? 'PRESSED' : 'RELEASED'}), ignoring...`);
            this.startButtonInitialCallback = false;
            // Don't update lastStartButtonState here - it's already set from initial read
            return;
          }
          
          // Log button state changes for debugging
          if (isPressed !== this.lastStartButtonState) {
            console.log(`🔘 START button state changed: ${this.lastStartButtonState ? 'PRESSED' : 'RELEASED'} → ${isPressed ? 'PRESSED' : 'RELEASED'} (pin value: ${value})`);
          }
          
          // Detect button press (transition from not pressed to pressed)
          // Also handle case where button was already pressed on startup - wait for release then press
          // IMPORTANT: If button starts pressed, we need to wait for it to be released first
          if (isPressed && !this.lastStartButtonState) {
            console.log('🔘 START button PRESSED - triggering callback');
            if (this.buttonCallbacks.onStart) {
              try {
                const callbackResult = this.buttonCallbacks.onStart();
                // Handle if callback returns a Promise
                if (callbackResult !== undefined && callbackResult !== null && typeof callbackResult === 'object' && 'then' in callbackResult) {
                  (callbackResult as Promise<void>).catch((callbackError: any) => {
                    console.error('❌ Error in async start button callback:', callbackError);
                    if (callbackError?.stack) {
                      console.error('❌ Callback error stack:', callbackError.stack);
                    }
                  });
                }
              } catch (error: any) {
                console.error('❌ Error in start button callback:', error);
                if (error?.stack) {
                  console.error('❌ Callback error stack:', error.stack);
                }
              }
            } else {
              console.warn('⚠️  START button pressed but no callback registered');
            }
          }
          
          // Update state AFTER processing
          this.lastStartButtonState = isPressed;
        });
        console.log('✅ START button watch set up successfully');
      } catch (watchError: any) {
        console.error(`❌ Failed to set up watch for START button on pin ${startButtonPin}:`, watchError?.message || watchError);
        throw watchError;
      }
      // Watch stop button
      this.stopButtonInitialCallback = true; // Reset flag for new watch
      console.log(`🔘 Setting up watch for STOP button on pin ${stopButtonPin}...`);
      
      try {
        this.gpio.watchPin(stopButtonPin, (err: Error | null, value: number) => {
          if (err) {
            console.error('❌ Error watching stop button:', err);
            console.error('❌ Error details:', err.message);
            if (err.stack) {
              console.error('❌ Error stack:', err.stack);
            }
            return;
          }
          
          // Buttons are activeLow, so pressed = 0, released = 1
          const isPressed = value === 0;
          
          // Ignore the initial callback from watchPin (it's just reporting current state)
          // We already set the initial state from readPin above
          if (this.stopButtonInitialCallback) {
            console.log(`🔘 STOP button initial callback - value: ${value} (${isPressed ? 'PRESSED' : 'RELEASED'}), ignoring...`);
            this.stopButtonInitialCallback = false;
            // Don't update lastStopButtonState here - it's already set from initial read
            return;
          }
          
          // Log button state changes for debugging
          if (isPressed !== this.lastStopButtonState) {
            console.log(`🔘 STOP button state changed: ${this.lastStopButtonState ? 'PRESSED' : 'RELEASED'} → ${isPressed ? 'PRESSED' : 'RELEASED'} (pin value: ${value})`);
          }
          
          // Detect button press (transition from not pressed to pressed)
          // Also handle case where button was already pressed on startup - wait for release then press
          if (isPressed && !this.lastStopButtonState) {
            console.log('🔘 STOP button PRESSED - triggering callback');
            if (this.buttonCallbacks.onStop) {
              try {
                const callbackResult = this.buttonCallbacks.onStop();
                // Handle if callback returns a Promise
                if (callbackResult !== undefined && callbackResult !== null && typeof callbackResult === 'object' && 'then' in callbackResult) {
                  (callbackResult as Promise<void>).catch((callbackError: any) => {
                    console.error('❌ Error in async stop button callback:', callbackError);
                    if (callbackError?.stack) {
                      console.error('❌ Callback error stack:', callbackError.stack);
                    }
                  });
                }
              } catch (error: any) {
                console.error('❌ Error in stop button callback:', error);
                if (error?.stack) {
                  console.error('❌ Callback error stack:', error.stack);
                }
              }
            } else {
              console.warn('⚠️  STOP button pressed but no callback registered');
            }
          }
          
          // Update state AFTER processing
          this.lastStopButtonState = isPressed;
        });
        console.log('✅ STOP button watch set up successfully');
      } catch (watchError: any) {
        console.error(`❌ Failed to set up watch for STOP button on pin ${stopButtonPin}:`, watchError?.message || watchError);
        throw watchError;
      }
      
      this.buttonMonitoringActive = true;
      console.log('✅ Button monitoring started successfully');
      
      // Verify button monitoring is actually working by checking if watch interval is running
      // This is a diagnostic check
      setTimeout(() => {
        try {
          if (!this.gpio) {
            // Mode-aware error message
            if (IS_ETHERCAT_MODE) {
              console.warn('⚠️  Cannot verify button monitoring: EtherCAT not available');
            } else if (HARDWARE_MODE === 'uart') {
              console.warn('⚠️  Cannot verify button monitoring: UART Arduino not available');
            } else {
              console.warn('⚠️  Cannot verify button monitoring: GPIO not available');
            }
            return;
          }
          
          const gpioStatus = this.gpio.getStatus();
          Promise.resolve(gpioStatus).then((status: any) => {
            const hardwareType = IS_ETHERCAT_MODE ? 'EtherCAT' : (HARDWARE_MODE === 'uart' ? 'UART Arduino' : 'GPIO');
            console.log(`🔍 Button monitoring verification - ${hardwareType} status:`, JSON.stringify(status, null, 2));
            
            // Try to read button pins one more time to verify they're accessible
            if (!this.gpio) {
              // Mode-aware error message
              if (IS_ETHERCAT_MODE) {
                console.warn('⚠️  EtherCAT not available for pin verification');
              } else if (HARDWARE_MODE === 'uart') {
                console.warn('⚠️  UART Arduino not available for pin verification');
              } else {
                console.warn('⚠️  GPIO not available for pin verification');
              }
              return;
            }
            
            try {
              const startRead = this.gpio.readPin(startButtonPin);
              const stopRead = this.gpio.readPin(stopButtonPin);
              console.log(`🔍 Button pin verification - START pin ${startButtonPin}: ${startRead ? 'HIGH' : 'LOW'}, STOP pin ${stopButtonPin}: ${stopRead ? 'HIGH' : 'LOW'}`);
              console.log('🔍 If buttons are not working, check:');
              console.log('   1. Button pins are correctly wired (START: GPIO 10, STOP: GPIO 22)');
              console.log('   2. Buttons are active-low (pressed = LOW/0, released = HIGH/1)');
              console.log('   3. Pull-up resistors are configured correctly');
              console.log('   4. GPIO permissions are correct (user in gpio group)');
            } catch (readError: any) {
              console.error('❌ Cannot read button pins for verification:', readError?.message || readError);
            }
          }).catch((err: any) => {
            console.warn('⚠️  Could not verify GPIO status:', err?.message || err);
          });
        } catch (err: any) {
          console.warn('⚠️  Could not verify button monitoring:', err?.message || err);
        }
      }, 1000); // Check after 1 second
      
    } catch (error: any) {
      console.error('❌ Failed to start button monitoring:', error);
      console.error('❌ Error details:', error?.message || error);
      if (error?.stack) {
        console.error('❌ Error stack:', error.stack);
      }
      this.buttonMonitoringActive = false;
    }
  }

  /**
   * Stop monitoring buttons
   */
  stopButtonMonitoring(): void {
    if (!this.gpio || !this.buttonMonitoringActive) {
      return;
    }

    // Check if using UART Arduino manager
    if (this.gpio instanceof UARTArduinoManager) {
      (this.gpio as UARTArduinoManager).stopButtonMonitoring();
      this.buttonMonitoringActive = false;
      this.buttonCallbacks = {};
      console.log('✅ Button monitoring stopped (UART Arduino)');
      return;
    }

    // Existing GPIO button monitoring stop code
    try {
      const startButtonPin = GPIO_CONFIG.startButton;
      const stopButtonPin = GPIO_CONFIG.stopButton;

      this.gpio.unwatchPin(startButtonPin);
      this.gpio.unwatchPin(stopButtonPin);
      
      this.buttonMonitoringActive = false;
      this.buttonCallbacks = {};
      console.log('✅ Button monitoring stopped');
    } catch (error: any) {
      console.error('Failed to stop button monitoring:', error);
    }
  }

  /**
   * Apply a calibration offset to the pressure sensor for a specific chamber
   * @param chamberId - Chamber ID (0-based)
   * @param offset - Offset value in mbar
   */
  async applyCalibrationOffset(chamberId: number, offset: number): Promise<void> {
    if (!this.pressureSensor || !this.isInitialized) {
      console.warn('Pressure sensor not initialized, cannot apply calibration offset');
      return;
    }

    try {
      this.pressureSensor.setCalibrationOffset(chamberId, offset);
      console.log(`✓ Applied calibration offset ${offset.toFixed(1)} mbar to chamber ${chamberId}`);
    } catch (error: any) {
      console.error(`Failed to apply calibration offset to chamber ${chamberId}:`, error);
    }
  }

  /**
   * Load calibration offsets from database and apply them to the pressure sensor
   */
  private async loadCalibrationOffsets(): Promise<void> {
    if (!this.database || !this.pressureSensor) {
      return;
    }

    try {
      const chambers = await this.database.getCalibrationChambers();
      for (const chamber of chambers) {
        if (chamber.offset !== undefined && chamber.offset !== null) {
          // Chamber ID is already 0-based (as returned by getCalibrationChambers)
          const chamberId = chamber.chamber;
          this.pressureSensor.setCalibrationOffset(chamberId, chamber.offset);
          console.log(`✓ Loaded calibration offset ${chamber.offset.toFixed(1)} mbar for chamber ${chamberId}`);
        }
      }
    } catch (error: any) {
      console.warn('Failed to load calibration offsets from database:', error?.message || error);
      // Don't throw - allow system to continue without offsets
    }
  }

  /**
   * Get pressure sensor error state
   */
  getPressureSensorErrorState(): {
    hasErrors: boolean;
    errorCodes: string[];
    isInitialized: boolean;
    isMock: boolean;
    busNumber: number;
    lastError: string | null;
  } {
    if (!this.pressureSensor) {
      // If pressure sensor is null, check if we have an initialization error
      if (this.lastPressureSensorInitError) {
        // Pressure sensor initialization failed - expose error with details
        const errorMsg = this.lastPressureSensorInitError.message || 'Pressure sensor initialization failed';
        return {
          hasErrors: true,
          errorCodes: [HARDWARE_ERROR_CODES.PRESSURE_SENSOR_INIT_FAILED],
          isInitialized: false,
          isMock: false, // Not using mock if initialization failed
          busNumber: 1,
          lastError: errorMsg,
        };
      }
      // Fallback: pressure sensor not initialized (generic)
      return {
        hasErrors: true,
        errorCodes: [HARDWARE_ERROR_CODES.PRESSURE_SENSOR_INIT_FAILED],
        isInitialized: false,
        isMock: false, // Not mock - just not initialized
        busNumber: 1,
        lastError: 'Pressure sensor not initialized',
      };
    }
    
    // Check if it's a PressureSensor instance (has getErrorState method)
    if (this.pressureSensor instanceof PressureSensor && typeof (this.pressureSensor as any).getErrorState === 'function') {
      return (this.pressureSensor as PressureSensor).getErrorState();
    }
    
    // Fallback if pressure sensor doesn't have getErrorState
    const status = this.pressureSensor.getStatus();
    return {
      hasErrors: !status.available,
      errorCodes: !status.available ? ['HW_003'] : [],
      isInitialized: status.initialized || false,
      isMock: false, // Real hardware (not mock)
      busNumber: (status as any).busNumber || 1,
      lastError: null,
    };
  }
  
  /**
   * Clear pressure sensor error and attempt re-initialization
   * Called when user dismisses an error in the frontend
   * CRITICAL: This method clears the error state and attempts to re-initialize the ADS1115 sensor
   */
  async clearPressureSensorError(errorCode: string): Promise<void> {
    // Handle pressure sensor initialization failure - need to retry initialization
    if (errorCode === 'HW_003' && !this.pressureSensor && this.lastPressureSensorInitError) {
      console.log(`[HardwareService] Clearing pressure sensor initialization error ${errorCode} and attempting re-initialization...`);
      try {
        // Clear the stored error first
        this.lastPressureSensorInitError = null;
        // Retry full hardware initialization (which will recreate PressureSensor)
        await this.reinitialize();
        console.log('✅ Pressure sensor reinitialized successfully after error clear');
      } catch (error: any) {
        // Store the new error for error reporting
        this.lastPressureSensorInitError = error;
        console.error('❌ Pressure sensor re-initialization failed after error clear:', error);
        throw error; // Re-throw so frontend knows retry failed
      }
      return;
    }
    
    if (!this.pressureSensor) {
      console.warn('Cannot clear pressure sensor error: pressure sensor not initialized');
      return;
    }
    
    // Check if it's a PressureSensor instance (has clearError method)
    if (this.pressureSensor instanceof PressureSensor && typeof (this.pressureSensor as any).clearError === 'function') {
      console.log(`[HardwareService] Clearing pressure sensor error ${errorCode} and attempting re-initialization...`);
      await (this.pressureSensor as PressureSensor).clearError(errorCode);
      
      // After clearing error, check if sensor is now available
      const status = this.pressureSensor.getStatus();
      if (status.available && status.initialized) {
        console.log('✅ Pressure sensor is now available after error clear');
        // Reload calibration offsets in case they were lost
        await this.loadCalibrationOffsets();
      } else {
        // If sensor is still not available after clearError, try explicit reinitialize
        console.log('⚠️  Pressure sensor still not available after clearError, attempting explicit reinitialize...');
        try {
          const reinitSuccess = await this.reinitializePressureSensor();
          if (reinitSuccess) {
            console.log('✅ Pressure sensor reinitialized successfully via explicit reinitialize call');
          } else {
            console.warn('⚠️  Pressure sensor re-initialization failed, sensor may still be unavailable');
          }
        } catch (reinitError: any) {
          console.error('❌ Error during pressure sensor re-initialization:', reinitError);
        }
      }
    } else {
      console.warn('Pressure sensor does not support error clearing (using mock sensor)');
    }
  }
  
  /**
   * Re-initialize pressure sensor
   * Can be called manually to attempt recovery
   */
  async reinitializePressureSensor(): Promise<boolean> {
    if (!this.pressureSensor) {
      console.warn('Cannot re-initialize pressure sensor: pressure sensor not initialized');
      return false;
    }
    
    // Check if it's a PressureSensor instance (has reinitialize method)
    if (this.pressureSensor instanceof PressureSensor && typeof (this.pressureSensor as any).reinitialize === 'function') {
      const success = await (this.pressureSensor as PressureSensor).reinitialize();
      
      if (success) {
        // Reload calibration offsets
        await this.loadCalibrationOffsets();
      }
      
      return success;
    } else {
      console.warn('Pressure sensor does not support re-initialization');
      return false;
    }
  }

  /**
   * Get GPIO/LEDs/Buttons error state (always uses buttonLedGpio - direct GPIO)
   */
  getGPIOErrorState(): {
    hasErrors: boolean;
    errorCodes: string[];
    isInitialized: boolean;
    library: string;
    connectionHealthy?: boolean;
    reconnectionAttempts?: number;
    pendingCommands?: number;
    isReconnecting?: boolean;
    lastError?: string | null;
  } {
    // CRITICAL: Check actual hardware status first - if gpio exists, use its status
    // Only check lastHardwareInitError if gpio is null AND we have a stored error
    // This prevents stale error messages from being reported when hardware is actually available
    if (this.gpio) {
      // Hardware exists - check its actual status (handled below)
    } else if (this.lastHardwareInitError) {
      // gpio is null but we have a stored error - check if this error is still valid
      // Only report error if hardware is truly not available (gpio is still null)
      const errorMsg = this.lastHardwareInitError.message;
      
      // Determine error code based on hardware mode
      if (IS_ETHERCAT_MODE) {
        // EtherCAT initialization failed
        return {
          hasErrors: true,
          errorCodes: [HARDWARE_ERROR_CODES.ETHERCAT_INIT_FAILED],
          isInitialized: false,
          library: 'ethercat-pysoem',
          connectionHealthy: false,
          lastError: errorMsg,
        };
      } else if (HARDWARE_MODE === 'uart') {
        // UART initialization failed
        return {
          hasErrors: true,
          errorCodes: [HARDWARE_ERROR_CODES.UART_INIT_FAILED],
          isInitialized: false,
          library: 'uart-arduino',
          connectionHealthy: false,
          lastError: errorMsg,
        };
      } else if (HARDWARE_MODE === 'gpio') {
        // GPIO initialization failed
        return {
          hasErrors: true,
          errorCodes: [HARDWARE_ERROR_CODES.GPIO_INIT_FAILED],
          isInitialized: false,
          library: 'gpio',
          lastError: errorMsg,
        };
      }
      
      // Fallback: generic GPIO not available
      return {
        hasErrors: true,
        errorCodes: [HARDWARE_ERROR_CODES.GPIO_INIT_FAILED],
        isInitialized: false,
        library: 'none',
        lastError: errorMsg,
      };
    } else {
      // gpio is null but no stored error - hardware not initialized but no error yet
      // This can happen during initial startup before initialization completes
      return {
        hasErrors: false,
        errorCodes: [],
        isInitialized: false,
        library: 'none',
      };
    }
    
    // Check if it's EtherCATManager (has getErrorState method)
    // CRITICAL: EtherCATManager.getErrorState() checks:
    // - If initialized && healthy && no error codes: returns hasErrors=false (OP state confirmed)
    // - If not initialized: returns hasErrors=true with HW_021 (initialization failed)
    // - If unhealthy: returns hasErrors=true with HW_022 (connection lost)
    if (this.gpio instanceof EtherCATManager) {
      const errorState = (this.gpio as EtherCATManager).getErrorState();
      
      // Log for debugging when EtherCAT is in OP state (development only)
      if (errorState.isInitialized && errorState.connectionHealthy && !errorState.hasErrors) {
        // EtherCAT is operational (OP state) - no errors to report
        // This is the expected state when all slaves are in OP state
      }
      
      return {
        hasErrors: errorState.hasErrors,
        errorCodes: errorState.errorCodes,
        isInitialized: errorState.isInitialized,
        library: 'ethercat-pysoem',
        connectionHealthy: errorState.connectionHealthy,
        pendingCommands: errorState.pendingCommands,
        lastError: errorState.lastError,
      };
    }
    
    // Check if it's UARTArduinoManager (has getErrorState method)
    if (this.gpio instanceof UARTArduinoManager) {
      const errorState = (this.gpio as UARTArduinoManager).getErrorState();
      return {
        hasErrors: errorState.hasErrors,
        errorCodes: errorState.errorCodes,
        isInitialized: this.isInitialized,
        library: 'uart-arduino',
        connectionHealthy: errorState.connectionHealthy,
        reconnectionAttempts: errorState.reconnectionAttempts,
        pendingCommands: errorState.pendingCommands,
        isReconnecting: errorState.isReconnecting,
      };
    }
    
    // For GPIOManager, check status
    const status = this.gpio.getStatus();
    const hasErrors = !status.available || !status.initialized;
    const errorCodes: string[] = [];
    
    if (!status.available) {
      errorCodes.push('HW_001'); // GPIO_NOT_AVAILABLE
    }
    if (!status.initialized) {
      errorCodes.push('HW_002'); // GPIO_NOT_INITIALIZED
    }
    
    return {
      hasErrors,
      errorCodes,
      isInitialized: status.initialized || false,
      library: status.library || 'unknown',
    };
  }
  
  /**
   * Clear GPIO/LEDs/Buttons error and attempt recovery
   * Called when user dismisses an error in the frontend
   * CRITICAL: This method clears the error state and attempts to re-initialize the hardware manager
   */
  async clearGPIOError(errorCode: string): Promise<void> {
    // Handle hardware initialization failures - need to retry initialization
    // Applies to EtherCAT (HW_021), UART (HW_011), and GPIO (HW_001) initialization failures
    const isInitializationError = errorCode === 'HW_021' || errorCode === 'HW_011' || errorCode === 'HW_001';
    const isMatchingMode = 
      (errorCode === 'HW_021' && IS_ETHERCAT_MODE) ||
      (errorCode === 'HW_011' && HARDWARE_MODE === 'uart') ||
      (errorCode === 'HW_001' && HARDWARE_MODE === 'gpio');
    
    if (isInitializationError && isMatchingMode && !this.gpio) {
      // Hardware manager initialization failed - retry full hardware initialization
      const modeName = HARDWARE_MODE.toUpperCase();
      console.log(`[HardwareService] Clearing ${modeName} initialization error ${errorCode} and attempting re-initialization...`);
      try {
        // Clear the stored error first
        this.lastHardwareInitError = null;
        // Retry full hardware initialization (which will recreate the hardware manager)
        // This will call initializeHardware() which will attempt to create a new EtherCATManager
        await this.reinitialize();
        
        // After reinitialization, verify that hardware is now available
        // Wait a moment for initialization to complete
        await new Promise(resolve => setTimeout(resolve, 500));
        
        const status = await this.getStatus();
        if (status.initialized && status.gpio && status.gpio.available) {
          // Success! Hardware is now available - clear any stored errors
          this.lastHardwareInitError = null;
          console.log(`✅ ${modeName} reinitialized successfully after error clear`);
          console.log(`   → Hardware status: initialized=${status.initialized}, available=${status.gpio.available}`);
        } else {
          // Reinitialization completed but hardware still not available
          // Only throw error if gpio is still null (hardware truly failed)
          if (!this.gpio) {
            const errorMsg = `${modeName} re-initialization completed but hardware is still not available`;
            console.warn(`⚠️  ${errorMsg}`);
            // Store the error for error reporting
            this.lastHardwareInitError = new Error(errorMsg);
            throw new Error(errorMsg);
          } else {
            // gpio exists but status says not available - might be a temporary state
            // Clear the error and let hardware recover
            this.lastHardwareInitError = null;
            console.log(`⚠️  ${modeName} reinitialization completed, hardware exists but status shows not available - clearing error state`);
          }
        }
      } catch (error: any) {
        // Store the new error for error reporting
        this.lastHardwareInitError = error;
        console.error(`❌ ${modeName} re-initialization failed after error clear:`, error);
        throw error; // Re-throw so frontend knows retry failed
      }
      return;
    }
    
    if (!this.gpio) {
      console.warn('Cannot clear GPIO error: GPIO not initialized');
      return;
    }
    
    // Check if it's EtherCATManager (has clearError method)
    if (this.gpio instanceof EtherCATManager && 'clearError' in this.gpio && typeof (this.gpio as any).clearError === 'function') {
      console.log(`[HardwareService] Clearing EtherCAT error ${errorCode} and attempting re-initialization...`);
      try {
        await (this.gpio as EtherCATManager).clearError(errorCode);
        
        // After clearing error, check if EtherCAT is now available
        const status = this.gpio.getStatus();
        if (status.available && status.initialized) {
          console.log('✅ EtherCAT is now available after error clear');
          this.isInitialized = true; // Update HardwareService initialization state
        } else {
          // EtherCAT still not available after clearError - throw error so frontend can handle it
          const errorMsg = 'EtherCAT re-initialization failed, device may still be unavailable';
          console.warn(`⚠️  ${errorMsg}`);
          throw new Error(errorMsg);
        }
      } catch (error: any) {
        console.error('❌ Error during EtherCAT error clear/re-initialization:', error);
        throw error; // Re-throw so frontend knows retry failed
      }
      return;
    }
    
    // Check if it's UARTArduinoManager (has clearError method)
    if (HARDWARE_MODE === 'uart' && this.gpio && 'clearError' in this.gpio && typeof (this.gpio as any).clearError === 'function') {
      console.log(`[HardwareService] Clearing UART Arduino error ${errorCode} and attempting re-initialization...`);
      try {
        await (this.gpio as any).clearError(errorCode);
        
        // After clearing error, check if UART Arduino is now available
        const status = this.gpio.getStatus();
        if (status.available && status.initialized) {
          console.log('✅ UART Arduino is now available after error clear');
        } else {
          // If UART Arduino is still not available after clearError, try explicit reinitialize
          console.log('⚠️  UART Arduino still not available after clearError, attempting explicit reinitialize...');
          const reinitSuccess = await this.reinitializeGPIO();
          if (reinitSuccess) {
            console.log('✅ UART Arduino reinitialized successfully via explicit reinitialize call');
          } else {
            // Reinitialization failed - throw error so frontend can handle it
            const errorMsg = 'UART Arduino re-initialization failed, device may still be unavailable';
            console.warn(`⚠️  ${errorMsg}`);
            throw new Error(errorMsg);
          }
        }
      } catch (error: any) {
        console.error('❌ Error during UART Arduino error clear/re-initialization:', error);
        throw error; // Re-throw so frontend knows retry failed
      }
      return;
    }
    
    // For GPIOManager, try to reinitialize if needed
    if (errorCode === 'HW_001' || errorCode === 'HW_002') {
      console.log(`Attempting to reinitialize GPIO after error ${errorCode}...`);
      try {
        // Reinitialize hardware (which will reinitialize GPIO)
        await this.reinitialize();
        console.log('✅ GPIO reinitialized after error clear');
      } catch (error: any) {
        console.error('Failed to reinitialize GPIO:', error);
      }
    } else {
      console.log(`✅ GPIO error ${errorCode} acknowledged (GPIOManager)`);
    }
  }
  
  /**
   * Re-initialize GPIO
   * Can be called manually to attempt recovery
   * CRITICAL: For UART Arduino, this performs a full reinitialization including port close/reopen
   */
  async reinitializeGPIO(): Promise<boolean> {
    if (!this.gpio) {
      console.warn('Cannot re-initialize GPIO: GPIO not initialized');
      return false;
    }
    
    try {
      // Check if it's UARTArduinoManager - needs special handling
      if (this.gpio instanceof UARTArduinoManager) {
        console.log('[HardwareService] Reinitializing UART Arduino manager...');
        const uartManager = this.gpio as UARTArduinoManager;
        
        // Store button monitoring callbacks from HardwareService before cleanup
        const onStartCallback = this.buttonCallbacks.onStart;
        const onStopCallback = this.buttonCallbacks.onStop;
        const wasMonitoring = this.buttonMonitoringActive;
        
        // Cleanup existing connection (this will stop button monitoring)
        uartManager.cleanup();
        this.buttonMonitoringActive = false;
        
        // Reinitialize UART Arduino (this will close and reopen the serial port)
        await uartManager.initialize();
        
        // Restore button monitoring if it was active before cleanup
        if (wasMonitoring && (onStartCallback || onStopCallback)) {
          this.startButtonMonitoring(onStartCallback, onStopCallback);
          console.log('✅ Button monitoring restored after UART Arduino reinitialization');
        }
        
        const status = uartManager.getStatus();
        if (status.available && status.initialized) {
          console.log('✅ UART Arduino reinitialized successfully');
          return true;
        } else {
          console.warn('⚠️  UART Arduino reinitialization completed but status shows not available');
          return false;
        }
      }
      
      // For GPIOManager, reinitialize all hardware (which will reinitialize GPIO)
      await this.reinitialize();
      console.log('✅ GPIO reinitialized successfully');
      return true;
    } catch (error: any) {
      console.error('Failed to reinitialize GPIO:', error);
      return false;
    }
  }

  /**
   * Update status LEDs based on button states
   * Green LED reflects START button state (ON when START is enabled)
   * Red LED reflects STOP button state (ON when STOP is enabled)
   * 
   * @param startEnabled - Whether the START button should be enabled (test can be started)
   * @param stopEnabled - Whether the STOP button should be enabled (test can be stopped)
   */
  updateStatusLEDs(startEnabled: boolean, stopEnabled: boolean): void {
    if (!this.gpio) {
      return;
    }

    try {
      // Green LED reflects START button state
      // ON when START button is enabled (ready to start test)
      this.gpio.setStatusLED('green', startEnabled);
      
      // Red LED reflects STOP button state
      // ON when STOP button is enabled (test is running, can be stopped)
      this.gpio.setStatusLED('red', stopEnabled);
    } catch (error: any) {
      console.error('Failed to update status LEDs:', error);
    }
  }

  cleanup() {
    try {
      // Stop button monitoring first
      this.stopButtonMonitoring();
      
      // Cleanup diagnostic hardware first
      this.cleanupDiagnosticHardware();
      
      // Then cleanup main hardware
      if (this.gpio) {
        try {
          // GPIOManager, UARTArduinoManager, and EtherCATManager all have cleanup() method
          // EtherCATManager.cleanup() is async - handle both sync and async cleanup
          if (this.gpio.cleanup && typeof this.gpio.cleanup === 'function') {
            const cleanupResult = this.gpio.cleanup();
            // If cleanup returns a Promise (async), we should await it
            // But since this cleanup() is sync, we'll handle it in a fire-and-forget way
            // The before-quit handler will need to await hardware.cleanup() if it becomes async
            if (cleanupResult instanceof Promise) {
              // Fire and forget - but log if it fails
              cleanupResult.catch((error) => {
                console.error('Error in async GPIO cleanup:', error);
              });
            }
          }
        } catch (error) {
          console.error('Error cleaning up GPIO:', error);
        }
      }
      if (this.pressureSensor) {
        try {
          this.pressureSensor.cleanup();
        } catch (error) {
          console.error('Error cleaning up pressure sensor:', error);
        }
      }
      if (this.valveController) {
        try {
          this.valveController.cleanup();
        } catch (error) {
          console.error('Error cleaning up valve controller:', error);
        }
      }
      if (this.printer) {
        try {
          this.printer.cleanup();
        } catch (error) {
          console.error('Error cleaning up printer:', error);
        }
      }

      // Clear all references
      this.gpio = null;
      this.pressureSensor = null;
      this.valveController = null;
      this.printer = null;
      this.isInitialized = false;
    } catch (error) {
      console.error('Error during hardware cleanup:', error);
    }
  }
}

