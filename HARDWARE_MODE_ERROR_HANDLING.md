# Hardware Mode-Aware Error Handling

## Overview

The error handling system is now fully integrated with the hardware control mode configuration. All error handling components are hardware-mode-aware and adapt their behavior based on the configured hardware mode (GPIO, UART, or EtherCAT).

## Hardware Modes

The system supports three hardware modes:
- **GPIO Mode**: Direct Raspberry Pi GPIO pin control (HW_001 errors)
- **UART Mode**: Arduino Uno via USB serial (HW_011 errors)  
- **EtherCAT Mode**: EtherCAT I/O module via network (HW_021 errors)

Current configured mode: **EtherCAT** (from `config/system.config.json`)

## Components Created

### 1. ErrorHandler (`main/utils/ErrorHandler.ts`) ✅

Hardware-mode-aware centralized error handler that:
- Creates SystemError instances from error.config.json
- Maps hardware initialization errors to correct error codes based on mode:
  - GPIO Mode → HW_001 (GPIO_INIT_FAILED)
  - UART Mode → HW_011 (COMMUNICATION_IO_MODULE_INIT_FAILED)
  - EtherCAT Mode → HW_021 (ETHERCAT_INIT_FAILED)
- Automatically includes hardware mode in error context
- Integrates with existing ErrorConfig.ts

**Key Methods**:
```typescript
// Get hardware-specific error code
ErrorHandler.getHardwareInitErrorCode(): string

// Create hardware initialization error
ErrorHandler.createHardwareInitError(error: Error, context?: ErrorContext): SystemError

// Create error from message (auto-detects from config)
ErrorHandler.createErrorFromMessage(message: string, category?: ErrorCategory): SystemError
```

### 2. RecoveryManager (`main/utils/RecoveryManager.ts`) ✅

Hardware-mode-aware recovery strategy manager that:
- Implements all recovery actions from error.config.json
- Adapts recovery behavior based on hardware mode
- Provides recovery descriptions with hardware mode context
- Checks if errors are recoverable based on hardware mode

**Recovery Actions Supported**:
- `retry_with_backoff` - Exponential backoff retry
- `fallback_to_mock` - Hardware-mode-specific mock fallback
- `auto_empty` - Auto-empty chambers and stop test
- `reconnect` - Attempt reconnection
- `log_and_continue` - Log and continue operation
- `reject_request` - Reject request
- `use_last_known_value` - Use last known value
- `return_sentinel_value` - Return sentinel value
- `retry_read` - Retry read operation
- `complete_test_with_failure` - Complete test with failure
- `safe_shutdown` - Safe shutdown
- `fail_startup` - Fail startup

**Key Methods**:
```typescript
// Execute recovery strategy
RecoveryManager.executeRecovery(error: SystemError): Promise<RecoveryResult>

// Check if error is recoverable
RecoveryManager.isRecoverable(error: SystemError): boolean

// Get recovery description
RecoveryManager.getRecoveryDescription(error: SystemError): string
```

### 3. ErrorLogger (`main/utils/ErrorLogger.ts`) ✅

Hardware-mode-aware comprehensive logging system that:
- Logs to console with hardware mode prefix for hardware errors
- Logs to file with rotation (10MB max, 5 backup files)
- Logs to database via DatabaseManager
- Includes hardware mode in log context
- Formats logs with hardware mode information

**Logging Features**:
- Console logging with severity icons and hardware mode prefix
- File logging with automatic rotation
- Database logging with full error context
- Hardware mode context in all log entries

**Key Methods**:
```typescript
// Initialize logger with log directory
ErrorLogger.initialize(logDirectory?: string): void

// Log error with all configured outputs
ErrorLogger.log(error: SystemError, options?: LogOptions): Promise<void>
```

### 4. ErrorHighlight Component ✅

The ErrorHighlight component (`frontend/src/components/main/ErrorHighlight.tsx`) already works correctly with hardware mode-specific errors because:
- It receives error codes and messages from the backend
- Backend error handling is now hardware-mode-aware
- Error codes (HW_001, HW_011, HW_021) are correctly mapped
- Error messages include hardware mode context from backend
- Component displays error codes and messages correctly

**No changes needed** - Component already handles hardware mode-specific errors correctly via backend error handling.

## Hardware Mode Error Code Mapping

### GPIO Mode Errors
- **HW_001**: GPIO_INIT_FAILED
- **HW_002**: GPIO_PIN_ACCESS_FAILED
- **HW_003**: PRESSURE_SENSOR_INIT_FAILED
- **HW_004**: PRESSURE_SENSOR_READ_ERROR
- ... (other hardware errors)

### UART Mode Errors
- **HW_011**: COMMUNICATION_IO_MODULE_INIT_FAILED
- **HW_012**: COMMUNICATION_IO_MODULE_CONNECTION_LOST
- **HW_013**: COMMUNICATION_IO_MODULE_SEQUENCE_COLLISION
- **HW_014**: COMMUNICATION_IO_MODULE_BUFFER_OVERFLOW
- ... (other communication errors)
- **HW_003**: PRESSURE_SENSOR_INIT_FAILED (shared)
- ... (other hardware errors)

### EtherCAT Mode Errors
- **HW_021**: ETHERCAT_INIT_FAILED
- **HW_022**: ETHERCAT_CONNECTION_LOST
- **HW_023**: ETHERCAT_TOO_MANY_PENDING
- **HW_003**: PRESSURE_SENSOR_INIT_FAILED (shared)
- ... (other hardware errors)

## Integration Example

### Hardware Initialization Error

```typescript
// In HardwareService.ts or hardware managers
import { ErrorHandler } from '../utils/ErrorHandler'
import { ErrorLogger } from '../utils/ErrorLogger'
import { RecoveryManager } from '../utils/RecoveryManager'

try {
  // Hardware initialization code
  await hardwareManager.initialize()
} catch (error: any) {
  // Create hardware-mode-aware error
  const systemError = ErrorHandler.createHardwareInitError(error, {
    hardwareManager: 'EtherCATManager',
    interface: 'eth0'
  })
  
  // Log error with hardware mode context
  await ErrorLogger.log(systemError, {
    console: true,
    file: true,
    database: true,
    databaseManager: this.database
  })
  
  // Execute recovery strategy
  const recoveryResult = await RecoveryManager.executeRecovery(systemError)
  
  if (!recoveryResult.success && systemError.severity === 'critical') {
    throw systemError
  }
}
```

## Error Flow

1. **Error Occurs** → Hardware manager throws error
2. **ErrorHandler** → Creates SystemError with hardware-mode-specific code
3. **ErrorLogger** → Logs error with hardware mode context
4. **RecoveryManager** → Executes recovery strategy based on hardware mode
5. **Frontend** → ErrorHighlight displays error code and message

## Hardware Mode Detection

Hardware mode is detected at build time from `config/system.config.json`:
- `use_ethercat: 1` → EtherCAT mode
- `use_arduino_uart: 1` → UART mode
- `use_gpio: 1` → GPIO mode

Constants available in `main/constants/hardwareConfig.ts`:
- `HARDWARE_MODE`: 'gpio' | 'uart' | 'ethercat'
- `IS_ETHERCAT_MODE`: boolean
- `IS_UART_MODE`: boolean
- `IS_GPIO_MODE`: boolean

## Benefits

✅ **Hardware-mode-aware error codes** - Correct error codes for each mode
✅ **Hardware-mode-aware recovery** - Recovery strategies adapt to hardware mode
✅ **Hardware-mode-aware logging** - Logs include hardware mode context
✅ **Consistent error handling** - All errors follow same pattern
✅ **Type-safe error handling** - Full TypeScript support
✅ **Integration with error.config.json** - All error definitions from config
✅ **Database logging** - Errors logged to database with full context
✅ **File logging** - Errors logged to file with rotation
✅ **Console logging** - Errors logged to console with formatting

## Testing

All components compile successfully:
- ✅ ErrorHandler - No compilation errors
- ✅ RecoveryManager - No compilation errors
- ✅ ErrorLogger - No compilation errors
- ✅ SystemError - No compilation errors
- ✅ Type definitions - No compilation errors

## Next Steps

The error handling infrastructure is ready for integration. To use in existing code:

1. Replace error throwing with ErrorHandler.createHardwareInitError()
2. Add ErrorLogger.log() after error creation
3. Add RecoveryManager.executeRecovery() for recovery handling
4. ErrorHighlight component will automatically display errors correctly

