/**
 * GPIO Configuration Loader
 * 
 * Loads and validates GPIO pin configuration from JSON file
 */

import fs from 'fs';
import path from 'path';

export interface GPIOConfig {
  gpio: {
    description: string;
    version: string;
    pins: {
      valves: {
        inlet: {
          description: string;
          chambers: number[];
          mode: string;
          activeHigh: boolean;
          comment: string;
        };
        outlet: {
          description: string;
          chambers: number[];
          mode: string;
          activeHigh: boolean;
          comment: string;
        };
        emptyTank: {
          description: string;
          chambers: number[];
          mode: string;
          activeHigh: boolean;
          comment: string;
        };
      };
      buttons: {
        start: {
          description: string;
          pin: number;
          mode: string;
          pullUp: boolean;
          activeLow: boolean;
          comment: string;
        };
        stop: {
          description: string;
          pin: number;
          mode: string;
          pullUp: boolean;
          activeLow: boolean;
          comment: string;
        };
      };
      leds: {
        statusGreen: {
          description: string;
          pin: number;
          mode: string;
          activeHigh: boolean;
          comment: string;
        };
        statusRed: {
          description: string;
          pin: number;
          mode: string;
          activeHigh: boolean;
          comment: string;
        };
        statusYellow?: {
          description: string;
          pin: number;
          mode: string;
          activeHigh: boolean;
          comment: string;
        };
      };
    };
    gpiochip: {
      name: string;
      description: string;
      comment: string;
    };
    notes: string[];
  };
}

export interface GPIOPinConfig {
  inletPins: number[];
  outletPins: number[];
  emptyTankPins: number[];
  startButton: number;
  stopButton: number;
  statusLedGreen: number;
  statusLedRed: number;
  statusLedYellow: number;
  gpiochip: string;
}

let cachedConfig: GPIOPinConfig | null = null;

/**
 * Load GPIO configuration from JSON file
 * @param configPath Optional path to config file (defaults to config/gpio.config.json)
 * @returns GPIO pin configuration
 */
export function loadGPIOConfig(configPath?: string): GPIOPinConfig {
  // Return cached config if available
  if (cachedConfig) {
    return cachedConfig;
  }

  // Try multiple possible paths:
  // 1. Custom path if provided
  // 2. Project root config/ (for compiled code in dist/main/config/)
  // 3. Same directory config/ (for development/debugging)
  let filePath: string;
  
  if (configPath) {
    filePath = configPath;
  } else {
    // From dist/main/config/, go up 3 levels to project root, then to config/
    const projectRootPath = path.join(__dirname, '../../../config/gpio.config.json');
    // Also try dist/config/ in case config files were copied there
    const distConfigPath = path.join(__dirname, '../../config/gpio.config.json');
    
    // Prefer project root config/ over dist/config/
    if (fs.existsSync(projectRootPath)) {
      filePath = projectRootPath;
    } else if (fs.existsSync(distConfigPath)) {
      filePath = distConfigPath;
    } else {
      filePath = projectRootPath; // Use this as default for error message
    }
  }

  try {
    // Check if file exists
    if (!fs.existsSync(filePath)) {
      console.warn(`⚠️  GPIO config file not found: ${filePath}`);
      console.warn('   Using default GPIO pin configuration');
      return getDefaultConfig();
    }

    // Read and parse config file
    const fileContent = fs.readFileSync(filePath, 'utf8');
    const config: GPIOConfig = JSON.parse(fileContent);

    // Extract pin configuration
    const pinConfig: GPIOPinConfig = {
      inletPins: config.gpio.pins.valves.inlet.chambers,
      outletPins: config.gpio.pins.valves.outlet.chambers,
      emptyTankPins: config.gpio.pins.valves.emptyTank.chambers,
      startButton: config.gpio.pins.buttons.start.pin,
      stopButton: config.gpio.pins.buttons.stop.pin,
      statusLedGreen: config.gpio.pins.leds.statusGreen.pin,
      statusLedRed: config.gpio.pins.leds.statusRed.pin,
      statusLedYellow: config.gpio.pins.leds.statusYellow?.pin ?? -1, // -1 indicates not used
      gpiochip: config.gpio.gpiochip.name,
    };

    // Validate configuration (chamber count validation will be done at runtime if needed)
    validateGPIOConfig(pinConfig);

    // Cache the config
    cachedConfig = pinConfig;

    console.log(`✓ GPIO configuration loaded from: ${filePath}`);
    return pinConfig;
  } catch (error: any) {
    console.error(`❌ Error loading GPIO config from ${filePath}:`, error?.message || error);
    console.warn('   Using default GPIO pin configuration');
    return getDefaultConfig();
  }
}

/**
 * Get default GPIO pin configuration (fallback)
 */
function getDefaultConfig(): GPIOPinConfig {
  return {
    inletPins: [14, 15, 18],
    outletPins: [6, 13, 19],
    emptyTankPins: [6, 13, 19],
    startButton: 22,
    stopButton: 10,
    statusLedGreen: 17,
    statusLedRed: 27,
    statusLedYellow: -1, // Not used
    gpiochip: 'gpiochip0',
  };
}

/**
 * Validate GPIO pin configuration
 * @param config GPIO pin configuration
 * @param chamberCount Optional chamber count to validate against (if provided, must match pin array lengths)
 */
export function validateGPIOConfig(config: GPIOPinConfig, chamberCount?: number): void {
  const errors: string[] = [];

  // Validate pin arrays have same length
  if (config.inletPins.length !== config.outletPins.length || 
      config.inletPins.length !== config.emptyTankPins.length) {
    errors.push('Valve pin arrays must have the same length (one pin per chamber)');
  }

  // Validate against chamber count if provided
  if (chamberCount !== undefined) {
    if (config.inletPins.length !== chamberCount) {
      errors.push(`GPIO pin arrays length (${config.inletPins.length}) does not match configured chamber count (${chamberCount}). Update config/gpio.config.json to match.`);
    }
  }

  // Validate pin numbers are positive integers
  const allPins = [
    ...config.inletPins,
    ...config.outletPins,
    ...config.emptyTankPins,
    config.startButton,
    config.stopButton,
    config.statusLedGreen,
    config.statusLedRed,
    ...(config.statusLedYellow >= 0 ? [config.statusLedYellow] : []), // Only include if used (>= 0)
  ];

  for (const pin of allPins) {
    if (!Number.isInteger(pin) || pin < 0 || pin > 53) {
      errors.push(`Invalid GPIO pin number: ${pin} (must be 0-53)`);
    }
  }

  // Check for duplicate pins (allow outlet and emptyTank to share pins)
  // Check for duplicates excluding the intentional outlet/emptyTank overlap
  const pinsExcludingOutletEmptyTank = [
    ...config.inletPins,
    config.startButton,
    config.stopButton,
    config.statusLedGreen,
    config.statusLedRed,
    ...(config.statusLedYellow >= 0 ? [config.statusLedYellow] : []), // Only include if used (>= 0)
  ];
  const pinSetExcludingOutletEmptyTank = new Set(pinsExcludingOutletEmptyTank);
  if (pinSetExcludingOutletEmptyTank.size !== pinsExcludingOutletEmptyTank.length) {
    errors.push('Duplicate GPIO pin numbers detected');
  }
  
  // Check if outlet/emptyTank pins conflict with inlet pins, buttons, or LEDs
  // (outlet and emptyTank are allowed to share pins with each other)
  const allOutletEmptyTankPins = [...new Set([...config.outletPins, ...config.emptyTankPins])];
  for (const pin of allOutletEmptyTankPins) {
    if (config.inletPins.includes(pin)) {
      errors.push(`Valve pin ${pin} conflicts with inlet valve pin`);
    }
    if (pin === config.startButton || pin === config.stopButton) {
      errors.push(`Valve pin ${pin} conflicts with button pin`);
    }
    if (pin === config.statusLedGreen || pin === config.statusLedRed || 
        (config.statusLedYellow >= 0 && pin === config.statusLedYellow)) {
      errors.push(`Valve pin ${pin} conflicts with LED pin`);
    }
  }

  if (errors.length > 0) {
    throw new Error(`GPIO configuration validation failed:\n${errors.join('\n')}`);
  }
}

/**
 * Validate GPIO pin configuration (internal function, kept for backward compatibility)
 */
function validateConfig(config: GPIOPinConfig): void {
  validateGPIOConfig(config);
}

/**
 * Clear cached configuration (useful for testing or reloading config)
 */
export function clearGPIOConfigCache(): void {
  cachedConfig = null;
}

