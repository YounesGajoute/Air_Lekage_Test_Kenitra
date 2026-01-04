# Error Codes Reference

## Overview
This document provides a comprehensive reference of all error codes used in the Air Leakage Test System. All error codes are defined in `config/error.config.json` and are automatically matched to error messages in `TestManager.ts`.

**Last Updated:** 2024-12-19  
**Configuration Version:** 1.3.0

---

## Test Execution Errors (TEST_001 - TEST_025)

### TEST_001 - FILL_TIMEOUT
- **Severity:** High
- **Description:** Fill timeout exceeded
- **Message Format:** `Fill timeout exceeded ({timeout}s) for chambers: {chambers}`
- **Recovery:** Auto-empty chambers and stop test

### TEST_002 - REGULATION_TIMEOUT
- **Severity:** High
- **Description:** Regulation timeout exceeded
- **Message Format:** `Regulation timeout exceeded ({timeout}s) for chambers: {chambers}`
- **Recovery:** Auto-empty chambers and stop test

### TEST_003 - STABILITY_FAILURE
- **Severity:** High
- **Description:** Stability variation threshold exceeded
- **Message Format:** `Stability variation {variation} mbar > {threshold} mbar`
- **Recovery:** Complete test with failure

### TEST_004 - PRESSURE_BELOW_THRESHOLD
- **Severity:** Medium
- **Description:** Pressure below threshold during test
- **Message Format:** `Pressure below threshold ({current} < {threshold})`
- **Recovery:** Continue test, mark as failed

### TEST_005 - TEST_ALREADY_RUNNING
- **Severity:** Low
- **Description:** Test is already running
- **Recovery:** Reject request

### TEST_006 - NO_CHAMBERS_ENABLED
- **Severity:** Medium
- **Description:** No chambers enabled for testing
- **Recovery:** Reject request

### TEST_007 - TEST_STOPPED
- **Severity:** Low
- **Description:** Test stopped by operator
- **Recovery:** Safe shutdown

### TEST_008 - REFERENCE_NOT_FOUND
- **Severity:** Medium
- **Description:** Reference not found
- **Recovery:** Reject request

### TEST_009 - REFERENCE_ID_REQUIRED
- **Severity:** Medium
- **Description:** Reference mode requires a reference identifier
- **Recovery:** Reject request

### TEST_010 - FILL_VALVE_CONTROL_ERROR
- **Severity:** High
- **Description:** Valve control error during fill phase
- **Message Format:** `Valve control error: {error_details}`
- **Recovery:** Log and continue, retry 2 attempts

### TEST_011 - REGULATION_VALVE_CONTROL_ERROR
- **Severity:** High
- **Description:** Valve control error during regulation phase
- **Message Format:** `Regulation valve error: {error_details}`
- **Recovery:** Log and continue, retry 2 attempts

### TEST_012 - INVALID_PRESSURE_READING
- **Severity:** Medium
- **Description:** Invalid pressure reading detected
- **Recovery:** Use last known value

### TEST_013 - PRESSURE_READ_ERROR_DURING_PHASE
- **Severity:** High
- **Description:** Failed to read pressure during test phase
- **Recovery:** Retry read, 3 attempts

### TEST_014 - EMPTYING_VALVE_CONTROL_ERROR
- **Severity:** Medium
- **Description:** Valve control error during emptying phase
- **Recovery:** Log and continue, retry 2 attempts

### TEST_015 - CHAMBER_INDIVIDUAL_FAILURE
- **Severity:** Medium
- **Description:** Individual chamber failure during test
- **Message Format:** `Chamber {chamber} failure: {error_details}`
- **Recovery:** Continue with other chambers

### TEST_016 - STABILITY_CHECK_ERROR
- **Severity:** High
- **Description:** Stability check error
- **Message Format:** `Stability check error: {error_details}`
- **Recovery:** Complete test with failure

### TEST_017 - INVALID_PRESSURE_TOLERANCE
- **Severity:** High
- **Description:** Invalid pressure tolerance configuration
- **Message Format:** `Chamber {chamber}: pressure_tolerance is required for FILLING phase but is not set`
- **Recovery:** Reject request

### TEST_018 - INVALID_PRESSURE_THRESHOLD
- **Severity:** High
- **Description:** Invalid pressure threshold configuration
- **Message Format:** `Chamber {chamber}: pressure_threshold is required for TESTING phase but is not set`
- **Recovery:** Reject request

### TEST_019 - STABILIZATION_INITIALIZATION_ERROR
- **Severity:** High
- **Description:** Stabilization initialization error
- **Message Format:** `Stabilization initialization error: {error_details}`
- **Recovery:** Complete test with failure

### TEST_020 - TESTING_PHASE_ERROR
- **Severity:** High
- **Description:** Testing phase error
- **Message Format:** `Testing phase error: {error_details}`
- **Recovery:** Complete test with failure

### TEST_021 - EMPTYING_PHASE_ERROR
- **Severity:** Medium
- **Description:** Emptying phase error
- **Message Format:** `Emptying phase error: {error_details}`
- **Recovery:** Log and continue, retry 2 attempts

### TEST_022 - INVALID_FINAL_PRESSURE_READING
- **Severity:** High
- **Description:** Invalid final pressure reading
- **Message Format:** `Invalid final pressure reading: {error_details}`
- **Recovery:** Complete test with failure

### TEST_023 - GPIO_BUTTON_ERROR
- **Severity:** Low
- **Description:** GPIO button error
- **Message Format:** `GPIO {button} button failed: {error_details}`
- **Recovery:** Log and continue

### TEST_024 - PHASE_INITIALIZATION_ERROR
- **Severity:** High
- **Description:** Phase initialization error
- **Message Format:** `{phase} initialization error: {error_details}`
- **Recovery:** Complete test with failure

### TEST_025 - CONFIGURATION_VALIDATION_ERROR
- **Severity:** High
- **Description:** Configuration validation error
- **Message Format:** `Configuration validation error: {error_details}`
- **Recovery:** Reject request

---

## Hardware Errors (HW_001 - HW_010)

### HW_001 - GPIO_INIT_FAILED
- **Severity:** Critical
- **Description:** GPIO initialization failed

### HW_002 - GPIO_PIN_ACCESS_FAILED
- **Severity:** High
- **Description:** GPIO pin access failed

### HW_003 - PRESSURE_SENSOR_INIT_FAILED
- **Severity:** Critical
- **Description:** Pressure sensor initialization failed

### HW_004 - PRESSURE_SENSOR_READ_ERROR
- **Severity:** High
- **Description:** Pressure sensor read error

### HW_005 - PRESSURE_SENSOR_TIMEOUT
- **Severity:** Medium
- **Description:** ADC conversion timeout

### HW_006 - VALVE_CONTROL_ERROR
- **Severity:** High
- **Description:** Valve control error

### HW_007 - PRINTER_INIT_FAILED
- **Severity:** Low
- **Description:** Printer initialization failed

### HW_008 - PRINTER_WRITE_ERROR
- **Severity:** Low
- **Description:** Printer write error

### HW_009 - HARDWARE_NOT_AVAILABLE
- **Severity:** Critical
- **Description:** Hardware not available

### HW_010 - PRESSURE_READING_VALIDATION_ERROR
- **Severity:** Medium
- **Description:** Pressure reading validation failed

---

## Database Errors (DB_001 - DB_006)

### DB_001 - DB_INIT_FAILED
- **Severity:** Critical
- **Description:** Database initialization failed

### DB_002 - DB_CONNECTION_ERROR
- **Severity:** Critical
- **Description:** Database connection error

### DB_003 - DB_QUERY_ERROR
- **Severity:** High
- **Description:** Database query error

### DB_004 - DB_SAVE_FAILED
- **Severity:** Medium
- **Description:** Failed to save test result

### DB_005 - DB_MIGRATION_ERROR
- **Severity:** Critical
- **Description:** Database migration error

### DB_006 - DB_FOREIGN_KEY_ERROR
- **Severity:** High
- **Description:** Foreign key constraint violation

---

## System Errors (SYS_001 - SYS_006)

### SYS_001 - ELECTRON_WINDOW_ERROR
- **Severity:** Critical
- **Description:** Electron window creation failed

### SYS_002 - FRONTEND_CONNECTION_ERROR
- **Severity:** Critical
- **Description:** Frontend dev server connection failed

### SYS_003 - IPC_COMMUNICATION_ERROR
- **Severity:** High
- **Description:** IPC communication error

### SYS_004 - FILE_SYSTEM_ERROR
- **Severity:** Medium
- **Description:** File system error

### SYS_005 - PERMISSION_ERROR
- **Severity:** High
- **Description:** Permission denied

### SYS_006 - NATIVE_MODULE_ERROR
- **Severity:** Critical
- **Description:** Native module error

---

## Configuration Errors (CFG_001 - CFG_003)

### CFG_001 - INVALID_CHAMBER_CONFIG
- **Severity:** Medium
- **Description:** Invalid chamber configuration

### CFG_002 - INVALID_PRESSURE_SETTINGS
- **Severity:** Medium
- **Description:** Invalid pressure settings

### CFG_003 - GPIO_CONFIG_ERROR
- **Severity:** High
- **Description:** GPIO configuration validation failed

---

## Error Code Summary

| Category | Count | Critical | High | Medium | Low |
|----------|-------|----------|------|--------|-----|
| Test Execution | 25 | 0 | 15 | 8 | 2 |
| Hardware | 10 | 3 | 4 | 2 | 1 |
| Database | 6 | 3 | 2 | 1 | 0 |
| System | 6 | 3 | 2 | 1 | 0 |
| Configuration | 3 | 0 | 1 | 2 | 0 |
| **Total** | **50** | **9** | **24** | **14** | **3** |

---

## Error Matching

Errors are automatically matched to error codes using `match_patterns` defined in `error.config.json`. The `saveErrorToDatabase` method in `TestManager.ts` uses the `findErrorDefinition` function to match error messages to error codes.

### Matching Process:
1. Error message is generated in TestManager
2. `saveErrorToDatabase` is called with error details
3. Error config is loaded and searched for matching patterns
4. Error code and type are extracted from config
5. Error is saved to database with code and type

---

## Usage in Code

### TestManager.ts
All errors in TestManager.ts are automatically matched to error codes via the `saveErrorToDatabase` method. Error codes are extracted from `error.config.json` using pattern matching.

### Example:
```typescript
await this.saveErrorToDatabase({
  error_message: "Fill timeout exceeded (30s) for chambers: 2",
  error_type: 'Fill Phase Error',
  phase: 'FILLING',
  chamber_number: 2,
  failure_reason: "Fill timeout: Chambers 2 failed to reach target"
});
```

This will automatically match to **TEST_001** (FILL_TIMEOUT) based on the match pattern `"fill timeout exceeded"`.

---

## See Also

- `config/error.config.json` - Complete error configuration
- `main/services/TestManager.ts` - Error handling implementation
- `main/config/ErrorConfig.ts` - Error config loader and matcher

