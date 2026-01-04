# Pressure Sensor Error Clear Implementation

## Overview
When a user dismisses/clears a pressure sensor error in the frontend (ErrorHighlight component), the system should attempt to re-initialize the pressure sensor.

## Implementation Summary

### 1. ✅ Error State Tracking
**Location:** `PressureSensor.ts` lines 101-104

Added tracking variables:
- `initializationAttempts`: Tracks number of initialization attempts
- `maxInitializationAttempts`: Maximum attempts (3)
- `lastInitializationError`: Stores last initialization error for diagnostics

### 2. ✅ Extracted Initialization Logic
**Location:** `PressureSensor.ts` lines 296-420

**Changes:**
- Extracted initialization from constructor to `initialize()` method
- Allows re-initialization without creating new instance
- Properly cleans up existing connections before re-initializing
- Handles mock sensor cleanup

### 3. ✅ Enhanced I2C Bus Detection
**Location:** `PressureSensor.ts` lines 144-220

**Improvements:**
- More lenient detection - uses bus if it can be opened, even if device doesn't respond immediately
- Priority order: 13, 14 (Pi 5), then 1 (Pi 4), then 6, 10
- Stores openable buses even if device doesn't respond
- Fixed logic error in bus selection

### 4. ✅ Improved Initialization Sequence
**Location:** `PressureSensor.ts` lines 367-395

**Enhancements:**
- Tries multiple detection methods (read CONVERT, read CONFIG, write config)
- If all fail, attempts initialization sequence:
  1. Write config to device
  2. Wait 20ms for device to process
  3. Read config back to verify
- Accepts device if write succeeds (even if read fails)

### 5. ✅ Error State Method
**Location:** `PressureSensor.ts` lines 1096-1123

**Method:** `getErrorState()`
Returns:
- `hasErrors`: boolean
- `errorCodes`: string[] (HW_003 for init failed)
- `isInitialized`: boolean
- `isMock`: boolean
- `busNumber`: number
- `lastError`: string | null

### 6. ✅ Clear Error Method
**Location:** `PressureSensor.ts` lines 1125-1161

**Method:** `clearError(errorCode: string): Promise<void>`

**Actions for HW_003 (INIT_FAILED) or HW_004 (READ_ERROR):**
- Resets initialization attempts counter
- Clears last error
- Re-detects I2C bus (in case bus changed)
- Attempts re-initialization
- Reloads calibration offsets if successful

### 7. ✅ Re-initialize Method
**Location:** `PressureSensor.ts` lines 1163-1183

**Method:** `reinitialize(): Promise<boolean>`
- Checks attempt limit
- Calls `initialize()` method
- Returns success status
- Reloads calibration offsets on success

### 8. ✅ HardwareService Integration
**Location:** `HardwareService.ts` lines 1526-1600

**New Methods:**
- `getPressureSensorErrorState()`: Returns error state for frontend
- `clearPressureSensorError(errorCode)`: Clears error and re-initializes
- `reinitializePressureSensor()`: Forces re-initialization

### 9. ✅ IPC Bridge Handlers
**Location:** `IPCBridge.ts` lines 757-777

**New IPC Handlers:**
- `hardware:pressure-sensor:error-state`: Get error state
- `hardware:pressure-sensor:clear-error`: Clear error and re-initialize
- `hardware:pressure-sensor:reinitialize`: Force re-initialization

## Usage from Frontend

### Get Error State
```typescript
const errorState = await window.electronAPI.invoke('hardware:pressure-sensor:error-state');
// Returns: { hasErrors, errorCodes, isInitialized, isMock, busNumber, lastError }
```

### Clear Error
```typescript
await window.electronAPI.invoke('hardware:pressure-sensor:clear-error', 'HW_003');
// Attempts re-initialization
```

### Re-initialize
```typescript
const success = await window.electronAPI.invoke('hardware:pressure-sensor:reinitialize');
// Returns: { success: boolean }
```

## Error Codes Supported

- **HW_003**: PRESSURE_SENSOR_INIT_FAILED
- **HW_004**: PRESSURE_SENSOR_READ_ERROR

## Expected Behavior

### When User Clears Error:

1. **Reset State**
   - Initialization attempts counter reset
   - Last error cleared
   - I2C bus re-detected

2. **Re-initialization**
   - Cleanup existing connection
   - Open I2C bus
   - Attempt device communication
   - Try initialization sequence if needed

3. **Success Path**
   - Device responds → `isInitialized = true`
   - Calibration offsets reloaded
   - System ready for pressure readings

4. **Failure Path**
   - Device still not responding → `isInitialized = false`
   - Falls back to mock sensor
   - Error state updated
   - User can try again

## Integration with ErrorHighlight

The frontend should:
1. Call `hardware:pressure-sensor:clear-error` when user dismisses error
2. Check `hardware:pressure-sensor:error-state` to verify recovery
3. Update UI based on `isInitialized` status
4. Show recovery progress if needed

## Testing

After rebuild, test:
1. Start system with pressure sensor error
2. Dismiss error in frontend
3. Verify re-initialization attempt
4. Check if sensor becomes available
5. Verify calibration offsets are reloaded

## Files Modified

- `main/hardware/PressureSensor.ts`
  - Added error state tracking
  - Extracted initialization method
  - Added clearError and reinitialize methods
  - Enhanced I2C bus detection
  - Improved initialization sequence

- `main/services/HardwareService.ts`
  - Added getPressureSensorErrorState()
  - Added clearPressureSensorError()
  - Added reinitializePressureSensor()

- `main/services/IPCBridge.ts`
  - Added IPC handlers for pressure sensor error management

## Next Steps

1. Rebuild application: `npm run build`
2. Test error clearing functionality
3. Verify pressure sensor becomes available after clear
4. Check that calibration offsets are preserved
