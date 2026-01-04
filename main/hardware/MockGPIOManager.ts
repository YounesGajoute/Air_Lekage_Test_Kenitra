/**
 * Mock GPIO Manager
 * 
 * Provides mock implementation of GPIO operations for development and testing
 * without requiring physical hardware.
 */

import { GPIO_CONFIG, GPIOConfig } from '../constants/gpioConfig';

interface PinState {
  pin: number;
  mode: 'input' | 'output';
  value: number;
}

export class MockGPIOManager {
  private pins: Map<number, PinState> = new Map();
  private watchCallbacks: Map<number, (err: Error | null, value: number) => void> = new Map();
  private isInitialized: boolean = true; // Mock is always "initialized"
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

  private initPins() {
    // Initialize all pins in mock mode (no actual hardware access)
    const outputPins = [
      ...this.INLET_PINS,
      ...this.OUTLET_PINS,
      ...this.EMPTY_TANK_PINS,
      this.STATUS_LED_GREEN,
      this.STATUS_LED_RED,
      ...(this.STATUS_LED_YELLOW >= 0 ? [this.STATUS_LED_YELLOW] : []), // Only include if used (>= 0)
    ];

    const uniqueOutputPins = Array.from(new Set(outputPins));
    
    uniqueOutputPins.forEach((pin) => {
      this.pins.set(pin, {
        pin,
        mode: 'output',
        value: 0,
      });
    });

    // Initialize input pins (buttons)
    const inputPins = [this.START_BTN, this.STOP_BTN];
    inputPins.forEach((pin) => {
      this.pins.set(pin, {
        pin,
        mode: 'input',
        value: 0,
      });
    });
  }

  setPin(pin: number, value: boolean): void {
    const pinState = this.pins.get(pin);
    if (pinState && pinState.mode === 'output') {
      pinState.value = value ? 1 : 0;
      // In mock mode, we can optionally log operations for debugging
      // console.log(`[MOCK] Set pin ${pin} to ${value ? 1 : 0}`);
    } else if (pinState && pinState.mode === 'input') {
      // Allow setting input pins in mock mode (for testing button presses)
      pinState.value = value ? 1 : 0;
    } else if (!this.warnedPins.has(pin)) {
      console.warn(`[MOCK] Pin ${pin} not configured`);
      this.warnedPins.add(pin);
    }
  }

  readPin(pin: number): boolean {
    const pinState = this.pins.get(pin);
    if (pinState) {
      return pinState.value === 1;
    }
    // In mock mode, return false for unconfigured pins
    return false;
  }

  watchPin(pin: number, callback: (err: Error | null, value: number) => void): void {
    const pinState = this.pins.get(pin);
    if (pinState) {
      // Store callback for potential manual triggering in mock mode
      this.watchCallbacks.set(pin, callback);
      // In mock mode, we don't automatically trigger callbacks
      // They can be manually triggered for testing if needed
      // Mock pin watching enabled
    } else {
      callback(new Error(`Pin ${pin} not initialized`), 0);
    }
  }

  unwatchPin(pin: number): void {
    this.watchCallbacks.delete(pin);
  }

  unwatchAll(): void {
    this.watchCallbacks.clear();
  }

  getStatus(): any {
    return {
      available: false, // Mock mode - hardware not actually available
      initialized: this.isInitialized,
      pinsConfigured: this.pins.size,
      library: 'mock',
      mock: true,
    };
  }

  cleanup(): void {
    this.unwatchAll();
    this.pins.clear();
  }

  // Convenience methods for specific pins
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

  // Mock-specific helper methods for testing
  /**
   * Manually trigger a pin watch callback (for testing)
   */
  triggerPinWatch(pin: number, value: number): void {
    const callback = this.watchCallbacks.get(pin);
    if (callback) {
      const pinState = this.pins.get(pin);
      if (pinState) {
        pinState.value = value;
      }
      callback(null, value);
    }
  }

  /**
   * Get current pin state (for testing/debugging)
   */
  getPinState(pin: number): PinState | undefined {
    return this.pins.get(pin);
  }
}

