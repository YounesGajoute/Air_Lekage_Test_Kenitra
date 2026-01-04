# Comprehensive Error Handling Implementation Plan

## Overview

This document outlines the implementation plan for comprehensive error handling across the Air Leakage Test System based on `config/error.config.json` v1.5.0.

## Scope

- **Total Error Codes**: 63 errors across 5 categories
- **Test Execution**: 25 errors (TEST_001 to TEST_025)
- **Hardware**: 23 errors (HW_001 to HW_023)  
- **Database**: 6 errors (DB_001 to DB_006)
- **System**: 6 errors (SYS_001 to SYS_006)
- **Configuration**: 3 errors (CFG_001 to CFG_003)

## Implementation Status

### Phase 1: Core Infrastructure ✅ (COMPLETED)
- [x] Error type definitions (`main/types/errors.ts`)
- [x] SystemError class (`main/utils/SystemError.ts`)
- [x] Error config loader (already exists in `main/config/ErrorConfig.ts`)

### Phase 2: Foundation (IN PROGRESS)
- [ ] ErrorHandler class (centralized error handling)
- [ ] RecoveryManager (all recovery strategies)
- [ ] ErrorLogger (console, file, database)
- [ ] Integration with existing errorCodes.ts

### Phase 3: Hardware Errors (PENDING)
- [ ] Update HW_001 to HW_023 in hardware modules
- [ ] Integrate with HardwareService
- [ ] Update GPIOManager, PressureSensor, UARTArduinoManager, EtherCATManager

### Phase 4: Test Execution Errors (PENDING)
- [ ] Update TEST_001 to TEST_025 in TestManager
- [ ] Integrate with all test phases

### Phase 5: Database & System Errors (PENDING)
- [ ] Update DB_001 to DB_006
- [ ] Update SYS_001 to SYS_006
- [ ] Update CFG_001 to CFG_003

### Phase 6: UI Components (PENDING)
- [ ] ErrorDialog component
- [ ] Update StatusControl for error display
- [ ] Error monitoring dashboard

### Phase 7: Logging & Monitoring (PENDING)
- [ ] File logging with rotation
- [ ] Database error logging
- [ ] Error statistics tracking
- [ ] Health check system

### Phase 8: Testing (PENDING)
- [ ] Unit tests for error handling
- [ ] Integration tests
- [ ] Error simulation tool

## Foundation Architecture

### SystemError Class
```typescript
// Located: main/utils/SystemError.ts
// Provides standardized error structure with:
// - Error code, severity, category
// - Recovery configuration
// - Context and display information
// - Integration with error.config.json
```

### Error Types
```typescript
// Located: main/types/errors.ts
// Defines all error-related types:
// - ErrorSeverity, ErrorCategory
// - RecoveryAction types
// - ErrorContext, ErrorDisplayConfig
// - ErrorLogEntry
```

## Integration Examples

### Example 1: Hardware Error (HW_001 - GPIO Init Failed)

```typescript
// In GPIOManager.ts
import { SystemError } from '../utils/SystemError'
import { loadErrorConfig, findErrorDefinition } from '../config/ErrorConfig'

try {
  // GPIO initialization code
} catch (error: any) {
  const errorConfig = loadErrorConfig()
  const errorDef = findErrorDefinition(error.message, errorConfig)
  
  if (errorDef) {
    throw new SystemError({
      code: errorDef.code,
      severity: errorDef.severity as ErrorSeverity,
      category: 'hardware',
      message: errorDef.message,
      description: errorDef.description,
      recovery: errorDef.recovery,
      context: {
        gpioMethods: ['gpiod', 'sysfs'],
        lastError: error.message
      },
      originalError: error
    })
  }
  throw error
}
```

### Example 2: Test Execution Error (TEST_001 - Fill Timeout)

```typescript
// In TestManager.ts
import { SystemError } from '../utils/SystemError'
import { loadErrorConfig } from '../config/ErrorConfig'

if (fillTimeoutExceeded) {
  const errorConfig = loadErrorConfig()
  const fillTimeoutError = errorConfig.error_config.error_categories
    .test_execution?.errors?.FILL_TIMEOUT
  
  if (fillTimeoutError) {
    throw new SystemError({
      code: fillTimeoutError.code,
      severity: fillTimeoutError.severity as ErrorSeverity,
      category: 'test_execution',
      message: fillTimeoutError.error_message_format
        .replace('{timeout}', String(timeout))
        .replace('{chambers}', chambers.join(', ')),
      description: fillTimeoutError.description,
      recovery: fillTimeoutError.recovery,
      context: {
        chambers: failedChambers,
        timeout: fillTimeout,
        currentPressure: pressure,
        chamber: chamberNumber
      },
      display: fillTimeoutError.ui_display?.status_control
    })
  }
}
```

## Next Steps

1. **Complete Phase 2**: Implement ErrorHandler, RecoveryManager, ErrorLogger
2. **Integrate HW_001**: Fix current GPIO error using new system
3. **Systematic Integration**: Update errors category by category
4. **UI Integration**: Create error display components
5. **Logging Infrastructure**: Implement comprehensive logging
6. **Testing**: Write tests as we go

## Notes

- All error definitions come from `config/error.config.json`
- SystemError class integrates with existing ErrorConfig.ts
- Recovery strategies are defined in error.config.json
- Error logging can integrate with existing error_history table
- UI components should use ErrorHighlight component as base

## References

- `config/error.config.json` - Complete error definitions
- `main/config/ErrorConfig.ts` - Error config loader
- `main/constants/errorCodes.ts` - Hardware error codes (needs integration)
- `main/database/DatabaseManager.ts` - error_history table exists

