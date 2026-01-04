import { GPIOPi5Manager } from './GPIOPi5Manager';
import { GPIOPi5GpiodManager } from './GPIOPi5GpiodManager';
import { GPIO_CONFIG, GPIOConfig } from '../constants/gpioConfig';

let Gpio: any = null;
let GPIO_AVAILABLE = false;
let Pi5Manager: typeof GPIOPi5Manager | null = null;
let Pi5GpiodManager: typeof GPIOPi5GpiodManager | null = null;

try {
  // Try to import onoff (works on older Raspberry Pi, but not Pi 5/CM5)
  // Note: onoff v6 uses old sysfs interface which doesn't work on Pi 5
  Gpio = require('onoff').Gpio;
  GPIO_AVAILABLE = true;
  console.log('✓ onoff GPIO library loaded (may not work on Pi 5/CM5)');
} catch (error: any) {
  GPIO_AVAILABLE = false;
  Gpio = null;
  console.warn('⚠️  onoff not available, will use libgpiod for Pi 5:', error?.message || error);
}

// Try to load Pi5 managers as fallback
try {
  Pi5Manager = GPIOPi5Manager;
} catch (error) {
  console.warn('Pi5 GPIO manager not available');
  Pi5Manager = null;
}

// Try to load Pi5 gpiod manager (for real GPIO control on Pi 5)
try {
  Pi5GpiodManager = GPIOPi5GpiodManager;
} catch (error) {
  console.warn('Pi5 gpiod manager not available');
  Pi5GpiodManager = null;
}

interface PinState {
  pin: number;
  mode: 'input' | 'output';
  gpio: any; // onoff Gpio instance
  value: number;
}

export class GPIOManager {
  private pins: Map<number, PinState> = new Map();
  private watchCallbacks: Map<number, (err: Error | null, value: number) => void> = new Map();
  private isInitialized: boolean = false;
  private warnedPins: Set<number> = new Set(); // Track pins that have already been warned
  private pi5Manager: GPIOPi5Manager | null = null; // Pi5 GPIO manager as fallback (sysfs)
  private pi5GpiodManager: GPIOPi5GpiodManager | null = null; // Pi5 gpiod manager (real GPIO on Pi 5)

  // Pin definitions from build-time constants
  private readonly INLET_PINS: number[];
  private readonly OUTLET_PINS: number[];
  private readonly EMPTY_TANK_PINS: number[];
  private readonly START_BTN: number;
  private readonly STOP_BTN: number;
  private readonly STATUS_LED_GREEN: number;
  private readonly STATUS_LED_RED: number;
  private readonly STATUS_LED_YELLOW: number;

  constructor() {
    // Use build-time GPIO configuration constants (spread to make mutable arrays)
    this.INLET_PINS = [...GPIO_CONFIG.inletPins];
    this.OUTLET_PINS = [...GPIO_CONFIG.outletPins];
    this.EMPTY_TANK_PINS = [...GPIO_CONFIG.emptyTankPins];
    this.START_BTN = GPIO_CONFIG.startButton;
    this.STOP_BTN = GPIO_CONFIG.stopButton;
    this.STATUS_LED_GREEN = GPIO_CONFIG.statusLedGreen;
    this.STATUS_LED_RED = GPIO_CONFIG.statusLedRed;
    this.STATUS_LED_YELLOW = GPIO_CONFIG.statusLedYellow;

    console.log('🔧 Initializing GPIO Manager...');
    
    if (GPIO_AVAILABLE && Gpio) {
      console.log('  → Trying onoff library first...');
      this.initPins();
      // If no pins were successfully initialized (e.g., Pi 5 compatibility issue),
      // try Pi5 gpiod manager first (real GPIO on Pi 5), then sysfs fallback
      if (this.pins.size === 0) {
        console.log('  → onoff failed (likely Pi 5), trying libgpiod manager...');
        // Try gpiod manager first (provides real GPIO control on Pi 5)
        if (Pi5GpiodManager) {
          try {
            this.pi5GpiodManager = new Pi5GpiodManager(GPIO_CONFIG);
            const gpiodStatus = this.pi5GpiodManager.getStatus();
            if (gpiodStatus.initialized) {
              console.log('✅ GPIO initialized using libgpiod (Pi 5)');
              this.isInitialized = true;
            } else {
              throw new Error('Gpiod manager not initialized');
            }
          } catch (error: any) {
            console.warn('  → libgpiod failed:', error?.message || error);
            this.pi5GpiodManager = null;
            
            // Try sysfs manager as fallback
            if (Pi5Manager) {
              try {
                console.log('  → Trying sysfs fallback...');
                this.pi5Manager = new Pi5Manager();
                const pi5Status = this.pi5Manager.getStatus();
                if (pi5Status.initialized) {
                  console.log('✅ GPIO initialized using sysfs fallback');
                  this.isInitialized = true;
                } else {
                  throw new Error('Sysfs manager not initialized');
                }
              } catch (sysfsError: any) {
                console.error('❌ GPIO initialization failed:', sysfsError?.message || sysfsError);
                throw new Error('GPIO hardware not available: Both gpiod and sysfs managers failed to initialize');
              }
            } else {
              throw new Error('GPIO hardware not available: No GPIO managers available');
            }
          }
        } else {
          // gpiod manager not available, try sysfs
          if (Pi5Manager) {
            try {
              console.log('  → libgpiod not available, trying sysfs...');
              this.pi5Manager = new Pi5Manager();
              const pi5Status = this.pi5Manager.getStatus();
              if (pi5Status.initialized) {
                console.log('✅ GPIO initialized using sysfs');
                this.isInitialized = true;
              } else {
                throw new Error('Sysfs manager not initialized');
              }
            } catch (error: any) {
              console.error('❌ GPIO initialization failed:', error?.message || error);
              throw new Error('GPIO hardware not available: Sysfs manager failed to initialize');
            }
          } else {
            throw new Error('GPIO hardware not available: No GPIO managers available');
          }
        }
      } else {
        console.log(`✅ GPIO initialized using onoff (${this.pins.size} pins)`);
        this.isInitialized = true;
      }
    } else {
      // onoff not available, try Pi5 gpiod manager first, then sysfs
      console.log('  → onoff not available, trying libgpiod manager...');
      if (Pi5GpiodManager) {
        try {
          this.pi5GpiodManager = new Pi5GpiodManager(GPIO_CONFIG);
          const gpiodStatus = this.pi5GpiodManager.getStatus();
          if (gpiodStatus.initialized) {
            console.log('✅ GPIO initialized using libgpiod (onoff not available)');
            this.isInitialized = true;
          } else {
            throw new Error('Gpiod manager not initialized');
          }
        } catch (error: any) {
          console.warn('  → libgpiod failed:', error?.message || error);
          this.pi5GpiodManager = null;
          
          // Try sysfs fallback
          if (Pi5Manager) {
            try {
              console.log('  → Trying sysfs fallback...');
              this.pi5Manager = new Pi5Manager();
              const pi5Status = this.pi5Manager.getStatus();
              if (pi5Status.initialized) {
                console.log('✅ GPIO initialized using sysfs fallback');
                this.isInitialized = true;
              } else {
                throw new Error('Sysfs manager not initialized');
              }
            } catch (sysfsError: any) {
              console.error('❌ GPIO initialization failed:', sysfsError?.message || sysfsError);
              throw new Error('GPIO hardware not available: Both gpiod and sysfs managers failed to initialize');
            }
          } else {
            throw new Error('GPIO hardware not available: No GPIO managers available');
          }
        }
      } else if (Pi5Manager) {
        // gpiod not available, try sysfs
        try {
          console.log('  → libgpiod not available, trying sysfs...');
          this.pi5Manager = new Pi5Manager();
          const pi5Status = this.pi5Manager.getStatus();
          if (pi5Status.initialized) {
            console.log('✅ GPIO initialized using sysfs');
            this.isInitialized = true;
          } else {
            throw new Error('Sysfs manager not initialized');
          }
        } catch (error: any) {
          console.error('❌ GPIO initialization failed:', error?.message || error);
          throw new Error('GPIO hardware not available: Sysfs manager failed to initialize');
        }
      } else {
        throw new Error('GPIO hardware not available: No GPIO managers available');
      }
    }
  }

  private initPins() {
    if (!GPIO_AVAILABLE || !Gpio) {
      console.warn('GPIO not available or not initialized, skipping pin initialization');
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

      // Remove duplicates
      const uniqueOutputPins = Array.from(new Set(outputPins));
      
      let failedPins = 0;
      let pi5Detected = false;

      uniqueOutputPins.forEach((pin) => {
        try {
          // onoff uses 'out' for output, 'in' for input
          const gpio = new Gpio(pin, 'out');
          this.pins.set(pin, {
            pin,
            mode: 'output',
            gpio,
            value: 0,
          });
        } catch (error: any) {
          failedPins++;
          // EINVAL on Pi 5 means the old sysfs interface doesn't work
          if (error?.code === 'EINVAL' || error?.errno === -22) {
            pi5Detected = true;
          } else {
            console.error(`Failed to initialize output pin ${pin}:`, error);
          }
        }
      });

      // Initialize input pins (buttons)
      const inputPins = [this.START_BTN, this.STOP_BTN];
      inputPins.forEach((pin) => {
        try {
          // onoff uses 'in' for input, 'both' for both edges, 'rising' for rising edge, 'falling' for falling edge
          // 'high' means pull-up resistor, 'low' means pull-down resistor
          const gpio = new Gpio(pin, 'in', 'high');
          this.pins.set(pin, {
            pin,
            mode: 'input',
            gpio,
            value: 0,
          });
        } catch (error: any) {
          failedPins++;
          // EINVAL on Pi 5 means the old sysfs interface doesn't work
          if (error?.code === 'EINVAL' || error?.errno === -22) {
            pi5Detected = true;
          } else {
            console.error(`Failed to initialize input pin ${pin}:`, error);
          }
        }
      });

      // Silent initialization - errors are handled by fallback managers
    } catch (error) {
      console.error('Error initializing GPIO pins:', error);
      this.isInitialized = false;
    }
  }

  setPin(pin: number, value: boolean): void {
    // Delegate to Pi5 gpiod manager if available (real GPIO on Pi 5)
    if (this.pi5GpiodManager) {
      this.pi5GpiodManager.setPin(pin, value);
      return;
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      this.pi5Manager.setPin(pin, value);
      return;
    }

    const pinState = this.pins.get(pin);
    if (pinState && pinState.mode === 'output' && pinState.gpio) {
      try {
        // onoff uses writeSync() for synchronous writes
        pinState.gpio.writeSync(value ? 1 : 0);
        pinState.value = value ? 1 : 0;
      } catch (error) {
        console.error(`Error setting pin ${pin}:`, error);
        throw new Error(`Failed to set GPIO pin ${pin}: ${error}`);
      }
    } else {
      // Only warn once per pin
      if (!this.warnedPins.has(pin)) {
        console.warn(`Pin ${pin} not initialized or not an output pin`);
        this.warnedPins.add(pin);
      }
      throw new Error(`GPIO pin ${pin} not initialized or not an output pin`);
    }
  }

  readPin(pin: number): boolean {
    // Delegate to Pi5 gpiod manager if available (real GPIO on Pi 5)
    if (this.pi5GpiodManager) {
      return this.pi5GpiodManager.readPin(pin);
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      return this.pi5Manager.readPin(pin);
    }

    const pinState = this.pins.get(pin);
    if (pinState && pinState.gpio) {
      try {
        // onoff uses readSync() for synchronous reads
        const value = pinState.gpio.readSync();
        pinState.value = value;
        return value === 1;
      } catch (error) {
        console.error(`Error reading pin ${pin}:`, error);
        throw new Error(`Failed to read GPIO pin ${pin}: ${error}`);
      }
    } else {
      // Only warn once per pin
      if (!this.warnedPins.has(pin)) {
        console.warn(`Pin ${pin} not initialized`);
        this.warnedPins.add(pin);
      }
      throw new Error(`GPIO pin ${pin} not initialized`);
    }
  }

  watchPin(pin: number, callback: (err: Error | null, value: number) => void): void {
    // Delegate to Pi5 gpiod manager if available (real GPIO on Pi 5)
    if (this.pi5GpiodManager) {
      this.pi5GpiodManager.watchPin(pin, callback);
      return;
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      this.pi5Manager.watchPin(pin, callback);
      return;
    }

    const pinState = this.pins.get(pin);
    if (pinState && pinState.gpio) {
      try {
        // Store callback for cleanup
        this.watchCallbacks.set(pin, callback);
        
        // onoff uses watch() for watching pin changes
        pinState.gpio.watch((err: Error | null, value: number) => {
          if (err) {
            callback(err, 0);
          } else {
            pinState.value = value;
            callback(null, value);
          }
        });
      } catch (error) {
        console.error(`Error watching pin ${pin}:`, error);
        callback(error as Error, 0);
      }
    } else {
      // Only warn once per pin
      if (!this.warnedPins.has(pin)) {
        console.warn(`Pin ${pin} not initialized, cannot watch`);
        this.warnedPins.add(pin);
      }
      callback(new Error(`Pin ${pin} not initialized`), 0);
    }
  }

  unwatchPin(pin: number): void {
    // Delegate to Pi5 gpiod manager if available
    if (this.pi5GpiodManager) {
      this.pi5GpiodManager.unwatchPin(pin);
      return;
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      this.pi5Manager.unwatchPin(pin);
      return;
    }

    const pinState = this.pins.get(pin);
    if (pinState && pinState.gpio) {
      try {
        // onoff uses unwatch() to stop watching
        pinState.gpio.unwatch();
        this.watchCallbacks.delete(pin);
      } catch (error) {
        console.error(`Error unwatching pin ${pin}:`, error);
      }
    }
  }

  unwatchAll(): void {
    // Delegate to Pi5 gpiod manager if available
    if (this.pi5GpiodManager) {
      this.pi5GpiodManager.unwatchAll();
      return;
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      this.pi5Manager.unwatchAll();
      return;
    }

    this.pins.forEach((pinState, pin) => {
      if (pinState.gpio) {
        try {
          pinState.gpio.unwatch();
        } catch (error) {
          console.error(`Error unwatching pin ${pin}:`, error);
        }
      }
    });
    this.watchCallbacks.clear();
  }

  getStatus(): any {
    // Delegate to Pi5 gpiod manager if available
    if (this.pi5GpiodManager) {
      return this.pi5GpiodManager.getStatus();
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      return this.pi5Manager.getStatus();
    }

    return {
      available: GPIO_AVAILABLE,
      initialized: this.isInitialized,
      pinsConfigured: this.pins.size,
      library: GPIO_AVAILABLE ? 'onoff' : 'none',
    };
  }

  cleanup(): void {
    // Delegate to Pi5 gpiod manager if available
    if (this.pi5GpiodManager) {
      this.pi5GpiodManager.cleanup();
      this.pi5GpiodManager = null;
      return;
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      this.pi5Manager.cleanup();
      this.pi5Manager = null;
      return;
    }

    // Unwatch all pins
    this.unwatchAll();
    
    // Close all pins
    this.pins.forEach((pinState, pin) => {
      if (pinState.gpio) {
        try {
          // onoff uses unexport() to free the pin
          pinState.gpio.unexport();
        } catch (error) {
          console.error(`Error closing pin ${pin}:`, error);
        }
      }
    });
    
    this.pins.clear();
  }

  // Convenience methods for specific pins
  setInletValve(chamber: number, open: boolean): void {
    // Delegate to Pi5 gpiod manager if available
    if (this.pi5GpiodManager) {
      this.pi5GpiodManager.setInletValve(chamber, open);
      return;
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      this.pi5Manager.setInletValve(chamber, open);
      return;
    }

    if (chamber >= 0 && chamber < this.INLET_PINS.length) {
      this.setPin(this.INLET_PINS[chamber], open);
    }
  }

  setOutletValve(chamber: number, open: boolean): void {
    // Delegate to Pi5 gpiod manager if available
    if (this.pi5GpiodManager) {
      this.pi5GpiodManager.setOutletValve(chamber, open);
      return;
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      this.pi5Manager.setOutletValve(chamber, open);
      return;
    }

    if (chamber >= 0 && chamber < this.OUTLET_PINS.length) {
      this.setPin(this.OUTLET_PINS[chamber], open);
    }
  }

  setEmptyTankValve(chamber: number, open: boolean): void {
    // Delegate to Pi5 gpiod manager if available
    if (this.pi5GpiodManager) {
      this.pi5GpiodManager.setEmptyTankValve(chamber, open);
      return;
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      this.pi5Manager.setEmptyTankValve(chamber, open);
      return;
    }

    if (chamber >= 0 && chamber < this.EMPTY_TANK_PINS.length) {
      this.setPin(this.EMPTY_TANK_PINS[chamber], open);
    }
  }

  setStatusLED(color: 'green' | 'red' | 'yellow', on: boolean): void {
    // Delegate to Pi5 gpiod manager if available
    if (this.pi5GpiodManager) {
      this.pi5GpiodManager.setStatusLED(color, on);
      return;
    }

    // Delegate to Pi5 sysfs manager if available
    if (this.pi5Manager) {
      this.pi5Manager.setStatusLED(color, on);
      return;
    }

    const pinMap: Record<string, number> = {
      green: this.STATUS_LED_GREEN,
      red: this.STATUS_LED_RED,
      yellow: this.STATUS_LED_YELLOW,
    };
    const pin = pinMap[color];
    if (pin) {
      this.setPin(pin, on);
    }
  }
}
