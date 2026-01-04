/**
 * GPIO Manager for Raspberry Pi 5 using libgpiod (gpiochip character device)
 * Uses gpiod command-line tools for GPIO control on Pi 5
 * This provides real GPIO control on Raspberry Pi 5
 */

import { execSync, spawn, ChildProcess } from 'child_process';
import { existsSync } from 'fs';
import { GPIO_CONFIG, GPIOConfig } from '../constants/gpioConfig';

interface PinState {
  pin: number;
  mode: 'input' | 'output';
  value: number;
}

export class GPIOPi5GpiodManager {
  private pins: Map<number, PinState> = new Map();
  private watchCallbacks: Map<number, (err: Error | null, value: number) => void> = new Map();
  private watchInterval: NodeJS.Timeout | null = null;
  private outputProcesses: Map<number, ChildProcess> = new Map(); // Keep gpioset processes for output pins
  private isInitialized: boolean = false;
  private warnedPins: Set<number> = new Set();
  private readonly GPIO_CHIP: string;
  private readonly CONSUMER_NAME = 'air-leakage-test';

  // Pin definitions loaded from config
  private readonly INLET_PINS: number[];
  private readonly OUTLET_PINS: number[];
  private readonly EMPTY_TANK_PINS: number[];
  private readonly START_BTN: number;
  private readonly STOP_BTN: number;
  private readonly STATUS_LED_GREEN: number;
  private readonly STATUS_LED_RED: number;
  private readonly STATUS_LED_YELLOW: number;

  constructor(config?: GPIOConfig) {
    // Use build-time GPIO configuration constants or provided config
    const pinConfig = config || GPIO_CONFIG;
    
    this.INLET_PINS = [...pinConfig.inletPins];
    this.OUTLET_PINS = [...pinConfig.outletPins];
    this.EMPTY_TANK_PINS = [...pinConfig.emptyTankPins];
    this.START_BTN = pinConfig.startButton;
    this.STOP_BTN = pinConfig.stopButton;
    this.STATUS_LED_GREEN = pinConfig.statusLedGreen;
    this.STATUS_LED_RED = pinConfig.statusLedRed;
    this.STATUS_LED_YELLOW = pinConfig.statusLedYellow;
    this.GPIO_CHIP = pinConfig.gpiochip;

    this.initPins();
  }

  private checkGpiodTools(): boolean {
    try {
      // Check if gpiod tools are available
      execSync('which gpioget', { stdio: 'ignore' });
      execSync('which gpioset', { stdio: 'ignore' });
      // Check if gpiochip exists
      if (!existsSync(`/dev/${this.GPIO_CHIP}`)) {
        console.warn(`GPIO chip ${this.GPIO_CHIP} not found`);
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  private initPins(): void {
    if (!this.checkGpiodTools()) {
      console.warn('⚠️  gpiod tools not available - GPIO control requires libgpiod');
      console.warn('   Install with: sudo apt install gpiod');
      this.isInitialized = false;
      return;
    }

    try {
      // Initialize output pins (valves, LEDs)
      const outputPins = [
        ...this.INLET_PINS,
        ...this.OUTLET_PINS,
        ...this.EMPTY_TANK_PINS,
        this.STATUS_LED_GREEN,
        this.STATUS_LED_RED,
        ...(this.STATUS_LED_YELLOW >= 0 ? [this.STATUS_LED_YELLOW] : []), // Only include if used (>= 0)
      ];

      const uniqueOutputPins = Array.from(new Set(outputPins));
      let initializedCount = 0;

      uniqueOutputPins.forEach((pin) => {
        try {
          // Verify pin exists by checking if we can query it
          // We don't set it yet - that happens when setPin is called
          // For initialization, we just verify the pin is accessible
          // Simply add pin to our map - we'll verify it works when we actually use it
          // gpiochip0 on Pi 5 has lines 0-53, so our pins should be valid
          this.pins.set(pin, {
            pin,
            mode: 'output',
            value: 0,
          });
          initializedCount++;
        } catch (error: any) {
          if (!this.warnedPins.has(pin)) {
            console.warn(`Failed to verify output pin ${pin}:`, error?.message || error);
            this.warnedPins.add(pin);
          }
        }
      });

      // Initialize input pins (buttons) with pull-up resistors
      const inputPins = [this.START_BTN, this.STOP_BTN].filter(pin => pin >= 0); // Filter out invalid pins
      inputPins.forEach((pin) => {
        try {
          // Configure pin as input with pull-up resistor by reading it with bias flag
          // This configures the pin and reads its initial value
          // Format: gpioget -B pull-up gpiochip0 <pin>
          const result = execSync(
            `gpioget -B pull-up ${this.GPIO_CHIP} ${pin}`,
            { encoding: 'utf8', timeout: 100 }
          ).trim();
          
          const value = parseInt(result, 10);
          
          // Add pin to our map
          this.pins.set(pin, {
            pin,
            mode: 'input',
            value: value,
          });
          initializedCount++;
        } catch (error: any) {
          if (!this.warnedPins.has(pin)) {
            console.warn(`Failed to configure input pin ${pin} with pull-up:`, error?.message || error);
            // Still add pin to map - might work without explicit configuration
            this.pins.set(pin, {
              pin,
              mode: 'input',
              value: 0,
            });
            initializedCount++;
          }
        }
      });

      if (initializedCount > 0) {
        this.isInitialized = true;
        console.log(`✓ GPIO (libgpiod): Initialized ${initializedCount} pins on ${this.GPIO_CHIP}`);
        console.log(`✓ Button pins initialized - START: ${this.START_BTN}, STOP: ${this.STOP_BTN}`);
        // Don't start watching here - wait for watchPin to be called
        // This ensures callbacks are registered before polling starts
      } else {
        console.warn('⚠️  GPIO: Failed to initialize any pins via libgpiod');
        this.isInitialized = false;
      }
    } catch (error) {
      console.error('Error initializing GPIO pins via libgpiod:', error);
      this.isInitialized = false;
    }
  }

  setPin(pin: number, value: boolean): void {
    const pinState = this.pins.get(pin);
    if (pinState && pinState.mode === 'output') {
      try {
        // Kill existing gpioset process for this pin if it exists
        const existingProcess = this.outputProcesses.get(pin);
        if (existingProcess && !existingProcess.killed) {
          try {
            existingProcess.kill('SIGTERM');
            // Wait a moment for process to die
            const killStart = Date.now();
            while (!existingProcess.killed && Date.now() - killStart < 100) {
              // Wait up to 100ms
            }
            if (!existingProcess.killed) {
              existingProcess.kill('SIGKILL'); // Force kill if needed
            }
          } catch {
            // Ignore errors killing old process
          }
          this.outputProcesses.delete(pin);
        }

        // Spawn new gpioset process to hold the pin value
        // gpioset by default holds the pin value until the process exits
        // We keep the process reference so we can manage it, but use stdio: 'ignore' to avoid blocking
        const gpiosetProcess = spawn(
          'gpioset',
          [this.GPIO_CHIP, `${pin}=${value ? 1 : 0}`],
          { 
            stdio: 'ignore',
          }
        );

        // Handle process errors silently
        gpiosetProcess.on('error', () => {
          // Ignore process errors
        });
        
        // Store process for later cleanup
        this.outputProcesses.set(pin, gpiosetProcess);
        
        // Update state
        pinState.value = value ? 1 : 0;
      } catch (error) {
        console.error(`Error setting pin ${pin}:`, error);
      }
    } else if (!this.warnedPins.has(pin)) {
      console.warn(`Pin ${pin} not initialized or not an output pin`);
      this.warnedPins.add(pin);
    }
  }

  readPin(pin: number): boolean {
    const pinState = this.pins.get(pin);
    if (pinState) {
      // For output pins, return the cached value instead of trying to read
      // Output pins are locked by gpioset processes, so gpioget will fail
      if (pinState.mode === 'output') {
        return pinState.value === 1;
      }
      
      // For input pins, use gpioget to read the actual value
      // Note: Pin should already be configured with pull-up during init
      // Try without bias flag first (faster), fall back to with bias if needed
      try {
        let result: string;
        try {
          // Try reading without bias flag (pin should already be configured)
          result = execSync(
            `gpioget ${this.GPIO_CHIP} ${pin}`,
            { encoding: 'utf8', timeout: 100 }
          ).trim();
        } catch (error) {
          // If that fails, try with pull-up bias
          result = execSync(
            `gpioget -B pull-up ${this.GPIO_CHIP} ${pin}`,
            { encoding: 'utf8', timeout: 100 }
          ).trim();
        }
        
        const value = parseInt(result, 10);
        pinState.value = value;
        return value === 1;
      } catch (error: any) {
        // Check if it's a "busy" error (pin is locked by another process)
        // execSync puts stderr in error.stderr or error.output[2]
        const stderr = error?.stderr?.toString() || error?.output?.[2]?.toString() || '';
        const errorMsg = error?.message || String(error);
        const errorOutput = stderr || errorMsg;
        const isBusyError = errorOutput.includes('Device or resource busy') || 
                           errorOutput.includes('unable to request lines');
        
        // Suppress repeated errors for busy pins - this is expected for output pins
        // or when pins are temporarily locked
        if (!isBusyError && !this.warnedPins.has(pin)) {
          console.error(`Error reading pin ${pin}:`, errorOutput);
          this.warnedPins.add(pin);
        }
        // Return cached value as fallback (for output pins or when read fails)
        return pinState.value === 1;
      }
    } else if (!this.warnedPins.has(pin)) {
      console.warn(`Pin ${pin} not initialized`);
      this.warnedPins.add(pin);
    }
    return false;
  }

  watchPin(pin: number, callback: (err: Error | null, value: number) => void): void {
    const pinState = this.pins.get(pin);
    if (pinState) {
      if (pinState.mode !== 'input') {
        console.error(`❌ Pin ${pin} is not configured as input, cannot watch (mode: ${pinState.mode})`);
        callback(new Error(`Pin ${pin} is not an input pin`), 0);
        return;
      }
      
      console.log(`🔘 Registering watch callback for pin ${pin} (input pin)`);
      this.watchCallbacks.set(pin, callback);
      
      // Start watching if not already started
      this.startWatching();
      
      // Immediately read and report current value
      try {
        const currentValue = this.readPin(pin) ? 1 : 0;
        pinState.value = currentValue;
        console.log(`🔘 Pin ${pin} initial value: ${currentValue} (${currentValue === 0 ? 'LOW/PRESSED' : 'HIGH/RELEASED'})`);
        callback(null, currentValue);
      } catch (error) {
        console.error(`❌ Error reading initial value for pin ${pin}:`, error);
        callback(error as Error, 0);
      }
    } else {
      if (!this.warnedPins.has(pin)) {
        console.error(`❌ Pin ${pin} not initialized, cannot watch`);
        this.warnedPins.add(pin);
      }
      callback(new Error(`Pin ${pin} not initialized`), 0);
    }
  }

  private startWatching(): void {
    if (this.watchInterval) {
      // Already watching - verify it's still running
      const activeCallbacks = Array.from(this.watchCallbacks.keys()).filter(pin => {
        const pinState = this.pins.get(pin);
        return pinState && pinState.mode === 'input';
      });
      if (activeCallbacks.length > 0) {
        console.log(`🔘 Watch interval already running, monitoring ${activeCallbacks.length} input pin(s): ${activeCallbacks.join(', ')}`);
      }
      return; // Already watching
    }

    console.log('🔘 Starting watch interval for input pins (polling every 50ms)');
    
    // Poll input pins every 50ms
    this.watchInterval = setInterval(() => {
      this.pins.forEach((pinState, pin) => {
        if (pinState.mode === 'input' && this.watchCallbacks.has(pin)) {
          try {
            // CRITICAL: Store old value BEFORE reading, because readPin() updates pinState.value
            const oldValue = pinState.value;
            
            // Read the pin (this will update pinState.value internally)
            const currentValue = this.readPin(pin) ? 1 : 0;
            
            // Compare with the OLD value (before readPin updated it)
            if (currentValue !== oldValue) {
              const callback = this.watchCallbacks.get(pin);
              if (callback) {
                console.log(`🔘 Pin ${pin} value changed: ${oldValue} → ${currentValue} (${currentValue === 0 ? 'LOW/PRESSED' : 'HIGH/RELEASED'})`);
                callback(null, currentValue);
              }
            }
          } catch (error) {
            const callback = this.watchCallbacks.get(pin);
            if (callback) {
              console.error(`❌ Error reading pin ${pin} during watch:`, error);
              callback(error as Error, 0);
            }
          }
        }
      });
    }, 50); // Check every 50ms
    
    console.log('✅ Watch interval started successfully');
  }

  unwatchPin(pin: number): void {
    this.watchCallbacks.delete(pin);
  }

  unwatchAll(): void {
    this.watchCallbacks.clear();
    if (this.watchInterval) {
      clearInterval(this.watchInterval);
      this.watchInterval = null;
    }
  }

  getStatus(): any {
    return {
      available: this.isInitialized,
      initialized: this.isInitialized,
      pinsConfigured: this.pins.size,
      library: 'libgpiod',
      chip: this.GPIO_CHIP,
    };
  }

  cleanup(): void {
    this.unwatchAll();
    
    // Kill all gpioset processes and set pins to low
    this.outputProcesses.forEach((process, pin) => {
      try {
        if (!process.killed) {
          process.kill();
        }
      } catch {
        // Ignore errors
      }
    });
    this.outputProcesses.clear();
    
    // Set all output pins to low
    this.pins.forEach((pinState, pin) => {
      if (pinState.mode === 'output') {
        try {
          // Set pin to low using a brief gpioset process
          // We spawn a process that will exit quickly, releasing the pin
          const cleanupProcess = spawn(
            'gpioset',
            [this.GPIO_CHIP, `${pin}=0`],
            { stdio: 'ignore', detached: true }
          );
          cleanupProcess.unref();
          // Process will exit immediately, setting pin to 0
          // Note: This is a best-effort cleanup - the pin state is not guaranteed after process exits
        } catch {
          // Ignore errors during cleanup
        }
      }
    });
    
    this.pins.clear();
  }

  // Convenience methods
  setInletValve(chamber: number, open: boolean): void {
    if (chamber >= 0 && chamber < this.INLET_PINS.length) {
      this.setPin(this.INLET_PINS[chamber], open);
    }
  }

  setOutletValve(chamber: number, open: boolean): void {
    if (chamber >= 0 && chamber < this.OUTLET_PINS.length) {
      this.setPin(this.OUTLET_PINS[chamber], open);
    }
  }

  setEmptyTankValve(chamber: number, open: boolean): void {
    if (chamber >= 0 && chamber < this.EMPTY_TANK_PINS.length) {
      this.setPin(this.EMPTY_TANK_PINS[chamber], open);
    }
  }

  setStatusLED(color: 'green' | 'red' | 'yellow', on: boolean): void {
    const pinMap: Record<string, number> = {
      green: this.STATUS_LED_GREEN,
      red: this.STATUS_LED_RED,
      yellow: this.STATUS_LED_YELLOW,
    };
    const pin = pinMap[color];
    if (pin && pin >= 0) { // Only set if pin is valid (>= 0)
      this.setPin(pin, on);
    }
  }
}

