# EtherCAT Configuration Guide

## File: `config/ethercat.config.json`

This file configures EtherCAT I/O module pin assignments, similar to `gpio.config.json` for GPIO pins.

## Structure

```json
{
  "ethercat": {
    "device": {
      "name": "XHS_ECT_MD1616_V2.0",
      "numInputs": 16,
      "numOutputs": 16
    },
    "pins": {
      "valves": {
        "inlet": {
          "chambers": [0, 2, 4]  // One pin per chamber
        },
        "outlet": {
          "chambers": [1, 3, 5]  // One pin per chamber (shared with empty)
        },
        "emptyTank": {
          "chambers": [1, 3, 5]  // Same as outlet (shared pin)
        }
      },
      "buttons": {
        "start": { "pin": 0 },
        "stop": { "pin": 1 }
      },
      "leds": {
        "statusGreen": { "pin": 14 },
        "statusRed": { "pin": 15 },
        "statusYellow": { "pin": 13 }
      }
    }
  }
}
```

## Pin Numbering

- **EtherCAT I/O module pin numbers** (0-15 for 16DI/16DO device)
- **Outputs**: DO0-DO15 (0-15)
- **Inputs**: DI0-DI15 (0-15)

## Chamber Count Compatibility

Pin arrays **must match** `chamber_count` in `config/system.config.json`:

### 1 Chamber Configuration

```json
{
  "valves": {
    "inlet": { "chambers": [0] },
    "outlet": { "chambers": [1] },
    "emptyTank": { "chambers": [1] }
  }
}
```

### 2 Chamber Configuration

```json
{
  "valves": {
    "inlet": { "chambers": [0, 2] },
    "outlet": { "chambers": [1, 3] },
    "emptyTank": { "chambers": [1, 3] }
  }
}
```

### 3 Chamber Configuration

```json
{
  "valves": {
    "inlet": { "chambers": [0, 2, 4] },
    "outlet": { "chambers": [1, 3, 5] },
    "emptyTank": { "chambers": [1, 3, 5] }
  }
}
```

## Default Configuration

The default configuration (for 1 chamber) uses:
- **Inlet Valve**: DO0
- **Outlet/Empty Valve**: DO1 (shared)
- **START Button**: DI0
- **STOP Button**: DI1
- **Green LED**: DO14
- **Red LED**: DO15
- **Yellow LED**: DO13

## Customizing Pin Assignments

1. **Edit `config/ethercat.config.json`**
   - Update pin arrays to match your wiring
   - Ensure arrays match `chamber_count`

2. **Regenerate Constants**
   ```bash
   npm run generate:config
   ```

3. **Rebuild Application**
   ```bash
   npm run build:main
   ```

4. **Restart Application**

## Validation

The build script automatically validates:
- ✅ Pin arrays length matches `chamber_count`
- ✅ Pin numbers are within valid range (0-15)
- ✅ No duplicate pins (except outlet/empty which are intentionally shared)

If validation fails, the build will show warnings.

## Example: Custom Pin Mapping

If you want to use consecutive pins instead of alternating:

```json
{
  "ethercat": {
    "pins": {
      "valves": {
        "inlet": {
          "chambers": [0, 1, 2]  // Consecutive pins
        },
        "outlet": {
          "chambers": [3, 4, 5]  // Consecutive pins
        },
        "emptyTank": {
          "chambers": [3, 4, 5]  // Same as outlet
        }
      }
    }
  }
}
```

## Notes

- Outlet and Empty tank valves **must share the same pin** per chamber
- Pin arrays are validated at build time
- Changes require rebuild: `npm run build:main`
- See `ETHERCAT_PIN_MAPPING.md` for detailed pin mapping documentation

