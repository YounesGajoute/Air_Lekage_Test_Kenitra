# Pressure Sensor (ADS1115) I2C Communication Failure - Deep Analysis

## Issue Summary
**Error Message:** `⚠️  Pressure sensor: ADS1115 not responding on I2C bus, using mock mode`

**Location:** `main/hardware/PressureSensor.ts` line 214

**Impact:** System falls back to mock pressure sensor, preventing real pressure measurements

## Initialization Flow Analysis

### Code Path (PressureSensor.ts:197-244)

```typescript
constructor(forceMock: boolean = false, chamberCount: number = 1) {
  // 1. Check if I2C library is available
  if (I2C_AVAILABLE && I2CBus) {
    try {
      // 2. Open I2C bus (bus number 1)
      this.bus = I2CBus.openSync(this.ADC_BUS_NUM); // ADC_BUS_NUM = 1
      
      // 3. Test read to verify device exists
      try {
        const testBuffer = Buffer.allocUnsafe(2);
        this.bus.readI2cBlockSync(ADS1115_ADDRESS, ADS1115_REG_POINTER_CONVERT, 2, testBuffer);
        this.isInitialized = true;
        console.log('✓ Pressure sensor initialized (ADS1115 detected on I2C bus)');
      } catch (testError: any) {
        // THIS IS WHERE THE ERROR OCCURS
        console.warn('⚠️  Pressure sensor: ADS1115 not responding on I2C bus, using mock mode');
        this.isInitialized = false;
        // Cleanup and fallback to mock
      }
    } catch (error: any) {
      // I2C bus open failed
      console.warn('⚠️  Error initializing pressure sensor, using mock mode:', error?.message || error);
    }
  }
}
```

## Root Cause Analysis

### 1. I2C Library Availability Check
**Location:** Lines 6-13
```typescript
try {
  const i2cBus = require('i2c-bus');
  I2CBus = i2cBus;
  I2C_AVAILABLE = true;
} catch (error: any) {
  console.warn('i2c-bus not available, pressure sensor will be mocked');
  I2C_AVAILABLE = false;
}
```

**Possible Issues:**
- ✅ `i2c-bus` npm package not installed
- ✅ Package not rebuilt for Electron/Node.js version
- ✅ Native module compilation failed
- ✅ Architecture mismatch (ARM vs x86)

**Detection:** Check if `I2C_AVAILABLE` is true (no warning about i2c-bus)

### 2. I2C Bus Number Configuration
**Location:** Line 99
```typescript
private readonly ADC_BUS_NUM = 1;
```

**Possible Issues:**
- ❌ **WRONG BUS NUMBER** - Raspberry Pi 5 uses I2C bus 6 or 10, not bus 1
- ❌ Bus 1 might not exist on Pi 5
- ❌ Bus 1 might be disabled in config

**Critical:** Raspberry Pi 5 has different I2C bus numbering than Pi 4!

### 3. I2C Bus Open Failure
**Location:** Line 205
```typescript
this.bus = I2CBus.openSync(this.ADC_BUS_NUM);
```

**Possible Error Causes:**
- ❌ **Bus number doesn't exist** (most likely on Pi 5)
- ❌ I2C bus not enabled in `/boot/config.txt`
- ❌ Permission denied (user not in `i2c` group)
- ❌ Bus already in use by another process
- ❌ Hardware failure

**Error Codes:**
- `EACCES` - Permission denied
- `ENOENT` - Bus doesn't exist
- `EBUSY` - Bus in use
- `EIO` - I/O error

### 4. Device Detection Test Read
**Location:** Lines 208-210
```typescript
const testBuffer = Buffer.allocUnsafe(2);
this.bus.readI2cBlockSync(ADS1115_ADDRESS, ADS1115_REG_POINTER_CONVERT, 2, testBuffer);
```

**Device Configuration:**
- **Address:** `0x48` (ADS1115_ADDRESS)
- **Register:** `0x00` (CONVERT register)
- **Expected:** 2 bytes of data

**Possible Failure Causes:**
- ❌ **Device not connected** to I2C bus
- ❌ **Wrong I2C address** (device might be at 0x49, 0x4A, or 0x4B)
- ❌ **Device not powered** (no 3.3V or 5V supply)
- ❌ **Wiring issues:**
  - SDA/SCL swapped
  - Loose connections
  - Short circuits
  - Missing pull-up resistors
- ❌ **Device malfunction** (ADS1115 chip failure)
- ❌ **I2C bus speed mismatch** (device can't handle bus speed)
- ❌ **Bus interference** (other devices causing conflicts)

**Error Types:**
- `EREMOTEIO` (errno 121) - Remote I/O error (device not responding)
- `ENOENT` - Device not found
- `EIO` - I/O error during communication
- Timeout (no response)

## Raspberry Pi 5 Specific Issues

### I2C Bus Numbering Change
**CRITICAL:** Raspberry Pi 5 uses **different I2C bus numbers** than Pi 4:

| Pi Model | I2C Bus 1 | I2C Bus 6 | I2C Bus 10 |
|----------|-----------|-----------|------------|
| Pi 4     | ✅ Primary | ❌ N/A    | ❌ N/A     |
| Pi 5     | ❌ May not exist | ✅ Primary | ✅ Secondary |

**Current Code:** Uses bus 1 (hardcoded)
**Pi 5 Reality:** Should use bus 6 or 10

### Detection Method
```bash
# Check available I2C buses on Pi 5
ls -l /dev/i2c-*

# Expected on Pi 5:
# /dev/i2c-6  (primary)
# /dev/i2c-10 (secondary, if enabled)
```

## Diagnostic Steps

### Step 1: Verify I2C Library Installation
```bash
cd /home/bot/Air_Leakage_Test
npm list i2c-bus
# Should show: i2c-bus@x.x.x

# Check if native module is built
ls -l node_modules/i2c-bus/build/Release/
# Should contain: i2c.node
```

### Step 2: Check I2C Bus Availability
```bash
# List available I2C buses
ls -l /dev/i2c-*

# On Pi 5, you should see:
# /dev/i2c-6  (and possibly /dev/i2c-10)
```

### Step 3: Verify I2C Bus is Enabled
```bash
# Check boot config
cat /boot/firmware/config.txt | grep i2c
# Should show:
# dtparam=i2c_arm=on
# or
# dtparam=i2c1=on
```

### Step 4: Check User Permissions
```bash
# Check if user is in i2c group
groups | grep i2c
# Should show: i2c

# If not, add user:
sudo usermod -a -G i2c $USER
# Then logout/login or:
newgrp i2c
```

### Step 5: Detect ADS1115 on I2C Bus
```bash
# Scan I2C bus 1 (Pi 4)
sudo i2cdetect -y 1

# Scan I2C bus 6 (Pi 5 primary)
sudo i2cdetect -y 6

# Scan I2C bus 10 (Pi 5 secondary)
sudo i2cdetect -y 10

# Expected output: Device at 0x48 (or 0x49, 0x4A, 0x4B)
# Example:
#      0  1  2  3  4  5  6  7  8  9  a  b  c  d  e  f
# 00:                         -- -- -- -- -- -- -- --
# 10: -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- --
# 20: -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- --
# 30: -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- --
# 40: -- -- -- -- -- -- -- -- 48 -- -- -- -- -- -- --
# 50: -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- --
```

### Step 6: Test I2C Communication
```bash
# Read from ADS1115 (if detected at 0x48)
sudo i2cget -y 6 0x48 0x00 w
# Should return: 0xXXXX (16-bit value)

# Read config register
sudo i2cget -y 6 0x48 0x01 w
# Should return: 0xXXXX (configuration value)
```

### Step 7: Check Hardware Connections
**Physical Verification:**
- ✅ ADS1115 powered (3.3V or 5V)
- ✅ SDA connected to GPIO 2 (Pi 4) or GPIO 6 (Pi 5)
- ✅ SCL connected to GPIO 3 (Pi 4) or GPIO 7 (Pi 5)
- ✅ Pull-up resistors present (usually 4.7kΩ on board)
- ✅ Ground connected
- ✅ No loose connections

## Code Issues Identified

### Issue 1: Hardcoded I2C Bus Number
**Severity:** 🔴 CRITICAL
**Location:** Line 99
```typescript
private readonly ADC_BUS_NUM = 1;
```

**Problem:** 
- Works on Pi 4 (bus 1)
- **Fails on Pi 5** (bus 1 may not exist, should use bus 6)

**Fix Required:**
```typescript
// Auto-detect I2C bus number
private detectI2CBus(): number {
  // Try bus 6 first (Pi 5 primary)
  if (fs.existsSync('/dev/i2c-6')) {
    return 6;
  }
  // Try bus 1 (Pi 4)
  if (fs.existsSync('/dev/i2c-1')) {
    return 1;
  }
  // Try bus 10 (Pi 5 secondary)
  if (fs.existsSync('/dev/i2c-10')) {
    return 10;
  }
  // Default fallback
  return 1;
}

private readonly ADC_BUS_NUM = this.detectI2CBus();
```

### Issue 2: No Error Details in Warning
**Severity:** 🟡 MEDIUM
**Location:** Line 214

**Problem:** Error message doesn't include:
- Which I2C bus was tried
- What error code was received
- Device address that was tested

**Current:**
```typescript
console.warn('⚠️  Pressure sensor: ADS1115 not responding on I2C bus, using mock mode');
```

**Improved:**
```typescript
console.warn(`⚠️  Pressure sensor: ADS1115 not responding on I2C bus ${this.ADC_BUS_NUM} at address 0x${ADS1115_ADDRESS.toString(16)}, using mock mode`);
console.warn(`   Error: ${testError?.message || testError}`);
console.warn(`   Error code: ${testError?.errno || testError?.code || 'unknown'}`);
console.warn(`   Troubleshooting: Run 'i2cdetect -y ${this.ADC_BUS_NUM}' to check for device`);
```

### Issue 3: No Alternative Address Detection
**Severity:** 🟡 MEDIUM

**Problem:** ADS1115 can be at addresses 0x48, 0x49, 0x4A, or 0x4B depending on ADDR pin configuration.

**Current:** Only checks 0x48

**Fix:** Scan all possible addresses:
```typescript
private async detectADS1115Address(bus: any): Promise<number | null> {
  const possibleAddresses = [0x48, 0x49, 0x4A, 0x4B];
  
  for (const address of possibleAddresses) {
    try {
      const testBuffer = Buffer.allocUnsafe(2);
      bus.readI2cBlockSync(address, ADS1115_REG_POINTER_CONVERT, 2, testBuffer);
      console.log(`✓ ADS1115 detected at address 0x${address.toString(16)}`);
      return address;
    } catch (error) {
      // Try next address
      continue;
    }
  }
  
  return null;
}
```

### Issue 4: No Retry Logic
**Severity:** 🟢 LOW

**Problem:** Single attempt, no retry on transient failures

**Fix:** Add retry with exponential backoff:
```typescript
private async initializeWithRetry(maxRetries: number = 3): Promise<boolean> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      // ... initialization code ...
      return true;
    } catch (error) {
      if (attempt < maxRetries - 1) {
        const delay = 100 * Math.pow(2, attempt);
        await this.delay(delay);
        continue;
      }
      throw error;
    }
  }
  return false;
}
```

## Recommended Fixes

### Fix 1: Auto-Detect I2C Bus Number (CRITICAL)
```typescript
import * as fs from 'fs';

private detectI2CBus(): number {
  // Priority order: Pi 5 primary, Pi 4, Pi 5 secondary
  const busOrder = [6, 1, 10];
  
  for (const busNum of busOrder) {
    const busPath = `/dev/i2c-${busNum}`;
    if (fs.existsSync(busPath)) {
      try {
        // Try to open to verify it's accessible
        const testBus = I2CBus.openSync(busNum);
        testBus.closeSync();
        console.log(`✓ Using I2C bus ${busNum} (${busPath})`);
        return busNum;
      } catch (error) {
        // Bus exists but not accessible, try next
        continue;
      }
    }
  }
  
  // Fallback to bus 1 (Pi 4 default)
  console.warn('⚠️  Could not detect I2C bus, defaulting to bus 1');
  return 1;
}

private readonly ADC_BUS_NUM = this.detectI2CBus();
```

### Fix 2: Enhanced Error Reporting
```typescript
catch (testError: any) {
  const errorCode = testError?.errno || testError?.code || 'unknown';
  const errorMsg = testError?.message || String(testError);
  
  console.warn('⚠️  Pressure sensor: ADS1115 not responding on I2C bus, using mock mode');
  console.warn(`   Bus: ${this.ADC_BUS_NUM} (/dev/i2c-${this.ADC_BUS_NUM})`);
  console.warn(`   Address: 0x${ADS1115_ADDRESS.toString(16)}`);
  console.warn(`   Error: ${errorMsg}`);
  console.warn(`   Error code: ${errorCode}`);
  console.warn(`   Troubleshooting:`);
  console.warn(`   1. Check device: sudo i2cdetect -y ${this.ADC_BUS_NUM}`);
  console.warn(`   2. Verify wiring: SDA/SCL connections`);
  console.warn(`   3. Check power: ADS1115 needs 3.3V or 5V`);
  console.warn(`   4. Verify permissions: groups | grep i2c`);
  
  this.isInitialized = false;
  // ... cleanup ...
}
```

### Fix 3: Address Scanning
```typescript
private async detectDeviceAddress(bus: any): Promise<number | null> {
  const addresses = [0x48, 0x49, 0x4A, 0x4B];
  
  for (const addr of addresses) {
    try {
      const testBuffer = Buffer.allocUnsafe(2);
      bus.readI2cBlockSync(addr, ADS1115_REG_POINTER_CONVERT, 2, testBuffer);
      console.log(`✓ ADS1115 detected at address 0x${addr.toString(16)}`);
      return addr;
    } catch (error) {
      // Not at this address, continue
    }
  }
  
  return null;
}

// In constructor:
const detectedAddress = await this.detectDeviceAddress(this.bus);
if (detectedAddress) {
  // Use detected address instead of hardcoded 0x48
  // Note: This requires making ADS1115_ADDRESS configurable
}
```

## Configuration Options

### Option 1: Environment Variable
```typescript
// Allow override via environment variable
private readonly ADC_BUS_NUM = process.env.I2C_BUS_NUM 
  ? parseInt(process.env.I2C_BUS_NUM, 10)
  : this.detectI2CBus();
```

### Option 2: System Config File
Add to `system.config.json`:
```json
{
  "system": {
    "pressure_sensor": {
      "i2c_bus": 6,
      "i2c_address": 72,
      "auto_detect": true
    }
  }
}
```

## Testing Checklist

- [ ] Verify I2C bus exists: `ls -l /dev/i2c-*`
- [ ] Check user permissions: `groups | grep i2c`
- [ ] Scan for device: `i2cdetect -y 6` (or appropriate bus)
- [ ] Test read: `i2cget -y 6 0x48 0x00 w`
- [ ] Verify wiring connections
- [ ] Check power supply to ADS1115
- [ ] Test with different I2C addresses (0x48-0x4B)
- [ ] Verify pull-up resistors (4.7kΩ)
- [ ] Check for I2C bus conflicts
- [ ] Test with minimal I2C speed (if configurable)

## Expected Behavior After Fix

1. **Auto-detect I2C bus** (Pi 5 = bus 6, Pi 4 = bus 1)
2. **Scan all possible addresses** (0x48-0x4B)
3. **Detailed error messages** with troubleshooting steps
4. **Graceful fallback** to mock mode with clear explanation
5. **Configuration option** to override auto-detection

## Priority Actions

1. 🔴 **CRITICAL:** Fix hardcoded I2C bus number (Pi 5 compatibility)
2. 🟡 **HIGH:** Add detailed error reporting
3. 🟡 **MEDIUM:** Implement address scanning
4. 🟢 **LOW:** Add retry logic for transient failures
5. 🟢 **LOW:** Add configuration file support

## Summary

The most likely cause on Raspberry Pi 5 is:
- **Wrong I2C bus number** (using bus 1 instead of bus 6)
- **Device not detected** due to bus mismatch
- **Fallback to mock mode** without clear indication of the root cause

The fix should prioritize:
1. Auto-detection of correct I2C bus
2. Better error diagnostics
3. Address scanning for device detection
