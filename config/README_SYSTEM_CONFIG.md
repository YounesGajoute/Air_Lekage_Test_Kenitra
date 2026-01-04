# System Configuration

## File: `config/system.config.json`

This file contains system-level configuration that requires application restart to take effect.

### Configuration Options

#### `chamber_count`
- **Type**: `number`
- **Range**: `1` to `3`
- **Default**: `1`
- **Description**: Number of chambers in the system
- **Note**: Changing this value requires:
  1. Updating `config/system.config.json`
  2. Ensuring `config/gpio.config.json` has matching GPIO pin arrays (one pin per chamber)
  3. Restarting the application

### Example Configuration

```json
{
  "system": {
    "description": "System Configuration for Air Leakage Test System",
    "version": "1.0.0",
    "chamber_count": 1,
    "comment": "Number of chambers (1-3). Change this value and restart the application to apply changes."
  }
}
```

### GPIO Configuration Compatibility

When changing `chamber_count`, ensure that `config/gpio.config.json` has matching pin arrays:

- For 1 chamber: Arrays should have 1 element each
- For 2 chambers: Arrays should have 2 elements each
- For 3 chambers: Arrays should have 3 elements each

Example for 1 chamber:
```json
{
  "gpio": {
    "pins": {
      "valves": {
        "inlet": { "chambers": [24] },
        "outlet": { "chambers": [27] },
        "emptyTank": { "chambers": [5] }
      }
    }
  }
}
```

### How to Change Configuration

1. Edit `config/system.config.json`
2. Update `chamber_count` to desired value (1, 2, or 3)
3. Update `config/gpio.config.json` to match (if needed)
4. Restart the application
5. The new configuration will be loaded automatically

