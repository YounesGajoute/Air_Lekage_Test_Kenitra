# Pressure Sensor I2C Fix Summary

## Issue Identified
**Problem:** ADS1115 pressure sensor not detected, system falling back to mock mode

**Root Cause:** Hardcoded I2C bus number (bus 1) while device is on bus 13 or 14

## Diagnostic Results
```
✓ ADS1115 found at address 0x48 on bus 13
✓ ADS1115 found at address 0x48 on bus 14
✗ Device on bus 1 (code default) - NOT FOUND
✗ Read test fails on bus 13/14 (permission or communication error)
```

## Fixes Implemented

### 1. ✅ Auto-Detection of I2C Bus Number
**Location:** `PressureSensor.ts` lines 139-183

**Implementation:**
- Scans buses in priority order: 13, 14, 1, 6, 10
- Tests each bus for ADS1115 device presence
- Uses first bus where device is detected
- Falls back to bus 1 if no device found

**Methods Used:**
1. Read CONVERT register (0x00)
2. Read CONFIG register (0x01) - more reliable
3. Write test config - verifies device ACKs

### 2. ✅ Enhanced Error Reporting
**Location:** `PressureSensor.ts` lines 265-278, 292-299

**Improvements:**
- Shows which bus was tested
- Displays error code and message
- Provides troubleshooting steps
- Includes device address information

### 3. ✅ Multi-Method Device Detection
**Location:** `PressureSensor.ts` lines 257-283

**Implementation:**
- Tries multiple detection methods during initialization
- More robust than single read attempt
- Handles devices that need initialization

## Remaining Issue: Read Permission/Communication Error

### Observation
Diagnostic shows:
- ✅ Device detected by `i2cdetect` on bus 13 and 14
- ✗ `i2cget` read fails with "permission or communication error"
- ✅ User is in `i2c` group

### Possible Causes

1. **Device Needs Initialization**
   - ADS1115 might need config written before reading
   - First read might fail until device is configured
   - **Status:** Code now tries write test as fallback

2. **I2C Bus Speed/Configuration**
   - Bus might be configured at wrong speed
   - Device might need slower communication
   - **Check:** `sudo i2cget -y 13 0x48 0x01 w` (with sudo)

3. **Device State**
   - Device might be in sleep mode
   - Needs wake-up sequence
   - **Solution:** Write config register to wake device

4. **Permission Issue (Less Likely)**
   - User in i2c group but permissions not applied
   - Need to logout/login or `newgrp i2c`
   - **Check:** `groups` should show `i2c`

### Recommended Next Steps

1. **Test with sudo** (to rule out permissions):
   ```bash
   sudo i2cget -y 13 0x48 0x01 w
   sudo i2cget -y 14 0x48 0x01 w
   ```

2. **Initialize device manually**:
   ```bash
   # Write config to wake device
   sudo i2cset -y 13 0x48 0x01 0x8583 w
   # Then try read
   sudo i2cget -y 13 0x48 0x00 w
   ```

3. **Check I2C bus speed**:
   ```bash
   cat /sys/bus/i2c/devices/i2c-13/name
   ```

4. **Verify device responds after initialization**:
   - The code now writes a test config during detection
   - This should wake/initialize the device
   - If this works, device should be accessible

## Expected Behavior After Fix

1. **Auto-detection will find bus 13 or 14**
2. **Device detection will use write test if read fails**
3. **Initialization will succeed if device responds to writes**
4. **Better error messages** if device still not accessible

## Testing

After rebuild, the system should:
1. Auto-detect bus 13 or 14
2. Successfully initialize ADS1115
3. Use real pressure sensor instead of mock

If still failing:
- Check error messages for specific bus/address
- Run diagnostic script again: `./scripts/diagnose-pressure-sensor.sh`
- Verify device with manual I2C commands
- Check if device needs external pull-up resistors

## Code Changes Summary

### Files Modified
- `main/hardware/PressureSensor.ts`
  - Added `detectI2CBus()` method
  - Changed `ADC_BUS_NUM` from constant to auto-detected
  - Enhanced error reporting
  - Multi-method device detection

### New Features
- ✅ Auto-detection of I2C bus (Pi 5 compatible)
- ✅ Multi-method device detection (read/write tests)
- ✅ Enhanced error diagnostics
- ✅ Priority-based bus scanning

## Verification

After code changes, rebuild and test:
```bash
npm run build
npm run start:kiosk:prod
```

Expected output:
```
✓ Auto-detected I2C bus 13 (/dev/i2c-13) with ADS1115 at 0x48
✓ Pressure sensor initialized (ADS1115 detected on I2C bus 13)
  Address: 0x48
  Using 32 SPS data rate for optimal noise rejection
```

Instead of:
```
⚠️  Pressure sensor: ADS1115 not responding on I2C bus, using mock mode
```
