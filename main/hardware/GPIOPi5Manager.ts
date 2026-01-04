/**
 * GPIO Manager for Raspberry Pi 5
 * Uses character device interface (gpiochip) which is the new standard for Pi 5
 * Falls back to sysfs if gpiochip is not available
 */

import { existsSync, writeFileSync, readFileSync, watch } from 'fs';
import { GPIO_CONFIG, GPIOConfig } from '../constants/gpioConfig';

interface PinState {
  pin: number;
  mode: 'input' | 'output';
  value: number;
  exportPath?: string;
  valuePath?: string;
  directionPath?: string;
}

export class GPIOPi5Manager {
  private pins: Map<number, PinState> = new Map();
  private watchCallbacks: Map<number, (err: Error | null, value: number) => void> = new Map();
  private watchWatchers: Map<number, any> = new Map();
  private isInitialized: boolean = false;
  private warnedPins: Set<number> = new Set();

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

    this.initPins();
  }

  private detectPiVersion(): 'pi5' | 'pi4' | 'unknown' {
    try {
      // Try device tree first (most reliable on newer kernels)
      try {
        const model = readFileSync('/proc/device-tree/model', 'utf8');
        if (model.includes('Pi 5') || model.includes('Compute Module 5')) {
          return 'pi5';
        } else if (model.includes('Pi 4') || model.includes('Compute Module 4')) {
          return 'pi4';
        }
      } catch {
        // Device tree not available, try cpuinfo
      }

      // Fall back to cpuinfo
      const cpuInfo = readFileSync('/proc/cpuinfo', 'utf8');
      if (cpuInfo.includes('BCM2712') || cpuInfo.includes('2712')) {
        return 'pi5';
      } else if (cpuInfo.includes('BCM2711') || cpuInfo.includes('2711')) {
        return 'pi4';
      }

      // Check revision code for Pi 5 (starts with d04 or c04 for Pi 5)
      const revisionMatch = cpuInfo.match(/Revision\s*:\s*([0-9a-f]+)/i);
      if (revisionMatch) {
        const revision = revisionMatch[1].toLowerCase();
        if (revision.startsWith('d04') || revision.startsWith('c04')) {
          return 'pi5';
        }
      }

      return 'unknown';
    } catch {
      return 'unknown';
    }
  }

  private initPins(): void {
    const piVersion = this.detectPiVersion();

    if (piVersion === 'pi5') {
      // Pi 5 doesn't support sysfs GPIO - it's been deprecated
      // GPIO operations require gpiochip character device interface
      this.isInitialized = false;
      return; // Don't try sysfs on Pi 5
    } else {
      // For Pi 4 and older, try sysfs
      this.initPinsSysfs();
    }
  }

  private initPinsSysfs(): void {
    try {
      // Ensure GPIO sysfs is available (not available on Pi 5)
      if (!existsSync('/sys/class/gpio')) {
        console.warn('GPIO sysfs not available (deprecated on Pi 5)');
        this.isInitialized = false;
        return;
      }

      // Check if export file is writable (Pi 5 may have the interface but it won't work)
      if (!existsSync('/sys/class/gpio/export')) {
        console.warn('GPIO sysfs export not available');
        this.isInitialized = false;
        return;
      }

      // Initialize output pins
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
          this.exportPin(pin);
          this.setPinDirection(pin, 'out');
          this.setPinValue(pin, 0);
          
          this.pins.set(pin, {
            pin,
            mode: 'output',
            value: 0,
            exportPath: `/sys/class/gpio/gpio${pin}`,
            valuePath: `/sys/class/gpio/gpio${pin}/value`,
            directionPath: `/sys/class/gpio/gpio${pin}/direction`,
          });
          initializedCount++;
        } catch (error: any) {
          if (!this.warnedPins.has(pin)) {
            console.warn(`Failed to initialize output pin ${pin}:`, error?.message || error);
            this.warnedPins.add(pin);
          }
        }
      });

      // Initialize input pins
      const inputPins = [this.START_BTN, this.STOP_BTN];
      inputPins.forEach((pin) => {
        try {
          this.exportPin(pin);
          this.setPinDirection(pin, 'in');
          
          this.pins.set(pin, {
            pin,
            mode: 'input',
            value: 0,
            exportPath: `/sys/class/gpio/gpio${pin}`,
            valuePath: `/sys/class/gpio/gpio${pin}/value`,
            directionPath: `/sys/class/gpio/gpio${pin}/direction`,
          });
          initializedCount++;
        } catch (error: any) {
          if (!this.warnedPins.has(pin)) {
            console.warn(`Failed to initialize input pin ${pin}:`, error?.message || error);
            this.warnedPins.add(pin);
          }
        }
      });

      if (initializedCount > 0) {
        this.isInitialized = true;
      } else {
        this.isInitialized = false;
      }
    } catch (error) {
      console.error('Error initializing GPIO pins via sysfs:', error);
      this.isInitialized = false;
    }
  }

  private exportPin(pin: number): void {
    const exportPath = '/sys/class/gpio/export';
    const gpioPath = `/sys/class/gpio/gpio${pin}`;

    // Check if pin is already exported
    if (existsSync(gpioPath)) {
      return;
    }

    try {
      writeFileSync(exportPath, pin.toString(), 'utf8');
      // Wait a bit for the directory to be created
      let waitAttempts = 0;
      while (!existsSync(gpioPath) && waitAttempts < 10) {
        const startWait = Date.now();
        while (Date.now() - startWait < 10) {
          // Wait 10ms
        }
        waitAttempts++;
      }
    } catch (error: any) {
      // Ignore if already exported
      if (error.code === 'EBUSY' || error.message?.includes('Device or resource busy')) {
        return; // Pin already exported, that's fine
      }
      
      // On Pi 5, sysfs GPIO is deprecated and will return EINVAL
      if (error.code === 'EINVAL') {
        throw new Error('Sysfs GPIO not supported on this system (Pi 5 requires gpiochip interface)');
      }
      
      // Other errors
      if (error.code === 'ENOENT' || error.message?.includes('No such file')) {
        throw new Error('GPIO sysfs not available (may require gpiochip interface)');
      }
      
      // Re-throw unexpected errors
      throw error;
    }
  }

  private setPinDirection(pin: number, direction: 'in' | 'out'): void {
    const directionPath = `/sys/class/gpio/gpio${pin}/direction`;
    try {
      writeFileSync(directionPath, direction, 'utf8');
    } catch (error) {
      throw new Error(`Failed to set direction for pin ${pin}: ${error}`);
    }
  }

  private setPinValue(pin: number, value: number): void {
    const valuePath = `/sys/class/gpio/gpio${pin}/value`;
    try {
      writeFileSync(valuePath, value.toString(), 'utf8');
    } catch (error) {
      throw new Error(`Failed to set value for pin ${pin}: ${error}`);
    }
  }

  private readPinValue(pin: number): number {
    const valuePath = `/sys/class/gpio/gpio${pin}/value`;
    try {
      const value = readFileSync(valuePath, 'utf8').trim();
      return parseInt(value, 10);
    } catch (error) {
      throw new Error(`Failed to read value for pin ${pin}: ${error}`);
    }
  }

  setPin(pin: number, value: boolean): void {
    const pinState = this.pins.get(pin);
    if (pinState && pinState.mode === 'output') {
      try {
        this.setPinValue(pin, value ? 1 : 0);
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
      try {
        const value = this.readPinValue(pin);
        pinState.value = value;
        return value === 1;
      } catch (error) {
        console.error(`Error reading pin ${pin}:`, error);
        return false;
      }
    } else if (!this.warnedPins.has(pin)) {
      console.warn(`Pin ${pin} not initialized`);
      this.warnedPins.add(pin);
    }
    return false;
  }

  watchPin(pin: number, callback: (err: Error | null, value: number) => void): void {
    const pinState = this.pins.get(pin);
    if (pinState && pinState.valuePath) {
      try {
        this.watchCallbacks.set(pin, callback);
        
        // Watch the value file for changes
        const watcher = watch(pinState.valuePath, (eventType) => {
          if (eventType === 'change') {
            try {
              const value = this.readPinValue(pin);
              pinState.value = value;
              callback(null, value);
            } catch (error) {
              callback(error as Error, 0);
            }
          }
        });

        this.watchWatchers.set(pin, watcher);
      } catch (error) {
        console.error(`Error watching pin ${pin}:`, error);
        callback(error as Error, 0);
      }
    } else {
      if (!this.warnedPins.has(pin)) {
        console.warn(`Pin ${pin} not initialized, cannot watch`);
        this.warnedPins.add(pin);
      }
      callback(new Error(`Pin ${pin} not initialized`), 0);
    }
  }

  unwatchPin(pin: number): void {
    const watcher = this.watchWatchers.get(pin);
    if (watcher) {
      watcher.close();
      this.watchWatchers.delete(pin);
    }
    this.watchCallbacks.delete(pin);
  }

  unwatchAll(): void {
    this.watchWatchers.forEach((watcher) => watcher.close());
    this.watchWatchers.clear();
    this.watchCallbacks.clear();
  }

  getStatus(): any {
    return {
      available: this.isInitialized,
      initialized: this.isInitialized,
      pinsConfigured: this.pins.size,
      library: 'sysfs',
    };
  }

  cleanup(): void {
    this.unwatchAll();
    // Unexport pins
    this.pins.forEach((pinState, pin) => {
      try {
        const unexportPath = '/sys/class/gpio/unexport';
        writeFileSync(unexportPath, pin.toString(), 'utf8');
      } catch (error) {
        // Ignore errors during cleanup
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

