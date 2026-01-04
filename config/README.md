# GPIO Configuration

This directory contains GPIO pin configuration for the Air Leakage Test System.

## Configuration File

**File:** `config/gpio.config.json`

This JSON file defines all GPIO pins used by the system:
- Valve control pins (inlet, outlet, empty tank)
- Button input pins (start, stop)
- Status LED pins (green, red, yellow)
- GPIO chip device name

## Structure

```json
{
  "gpio": {
    "pins": {
      "valves": {
        "inlet": { "chambers": [24, 6, 13] },
        "outlet": { "chambers": [27, 22, 17] },
        "emptyTank": { "chambers": [27, 17, 22] }
      },
      "buttons": {
        "start": { "pin": 16 },
        "stop": { "pin": 25 }
      },
      "leds": {
        "statusGreen": { "pin": 4 },
        "statusRed": { "pin": 23 },
        "statusYellow": { "pin": 18 }
      }
    },
    "gpiochip": {
      "name": "gpiochip0"
    }
  }
}
```

## Pin Numbering

- **BCM (Broadcom) numbering** is used (GPIO pin numbers, not physical pin numbers)
- Valid GPIO pins: 0-53 (Raspberry Pi 5)
- Pin numbers must be unique (no duplicates)

## Default Configuration

If the config file is missing or invalid, the system uses these default pins:

- **Inlet Valves:** GPIO 24, 6, 13 (Chambers 0, 1, 2)
- **Outlet Valves:** GPIO 27, 22, 17 (Chambers 0, 1, 2)
- **Empty Tank Valves:** GPIO 27, 17, 22 (Chambers 0, 1, 2)
- **Start Button:** GPIO 16
- **Stop Button:** GPIO 25
- **Status LEDs:** GPIO 4 (green), 23 (red), 18 (yellow)
- **GPIO Chip:** gpiochip0

## Customizing GPIO Pins

1. Edit `config/gpio.config.json`
2. Ensure pin arrays have the same length (one pin per chamber)
3. Ensure all pin numbers are valid (0-53)
4. Ensure no duplicate pin numbers
5. Restart the application

## Validation

The configuration is automatically validated on load:
- ✅ Pin arrays must have same length
- ✅ Pin numbers must be integers 0-53
- ✅ No duplicate pins allowed

If validation fails, the system falls back to default configuration.

## Usage in Code

```typescript
import { loadGPIOConfig } from './config/GPIOConfig';

// Load config (cached after first load)
const config = loadGPIOConfig();

// Access pin definitions
const inletPins = config.inletPins;      // [24, 6, 13]
const startButton = config.startButton;   // 16
const gpiochip = config.gpiochip;        // "gpiochip0"
```

## Notes

- Configuration is cached after first load for performance
- Changes to config file require application restart
- All GPIO managers (GPIOManager, GPIOPi5GpiodManager, GPIOPi5Manager, MockGPIOManager) use the same config
- Config file path defaults to `config/gpio.config.json` relative to project root

