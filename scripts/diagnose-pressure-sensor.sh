#!/bin/bash
# Pressure Sensor (ADS1115) I2C Diagnostic Script
# Helps diagnose why ADS1115 is not detected

echo "=========================================="
echo "Pressure Sensor (ADS1115) I2C Diagnostics"
echo "=========================================="
echo ""

# Check I2C library installation
echo "1. Checking i2c-bus npm package..."
if npm list i2c-bus > /dev/null 2>&1; then
    echo "   ✓ i2c-bus package is installed"
    npm list i2c-bus | grep i2c-bus
else
    echo "   ✗ i2c-bus package NOT installed"
    echo "   Fix: npm install i2c-bus"
fi
echo ""

# Check native module
echo "2. Checking native module build..."
if [ -f "node_modules/i2c-bus/build/Release/i2c.node" ]; then
    echo "   ✓ Native module built"
    ls -lh node_modules/i2c-bus/build/Release/i2c.node
else
    echo "   ✗ Native module NOT built"
    echo "   Fix: npm run rebuild"
fi
echo ""

# Check available I2C buses
echo "3. Checking available I2C buses..."
if ls /dev/i2c-* > /dev/null 2>&1; then
    echo "   Available I2C buses:"
    ls -l /dev/i2c-* | awk '{print "     " $9 " -> " $10}'
    
    # Detect Pi model
    if ls /dev/i2c-6 > /dev/null 2>&1; then
        echo "   → Detected: Raspberry Pi 5 (bus 6 available)"
        PRIMARY_BUS=6
    elif ls /dev/i2c-1 > /dev/null 2>&1; then
        echo "   → Detected: Raspberry Pi 4 or earlier (bus 1 available)"
        PRIMARY_BUS=1
    else
        echo "   → Unknown Pi model"
        PRIMARY_BUS=1
    fi
else
    echo "   ✗ No I2C buses found!"
    echo "   Fix: Enable I2C in /boot/firmware/config.txt"
    PRIMARY_BUS=1
fi
echo ""

# Check user permissions
echo "4. Checking I2C permissions..."
if groups | grep -q i2c; then
    echo "   ✓ User is in i2c group"
else
    echo "   ✗ User NOT in i2c group"
    echo "   Fix: sudo usermod -a -G i2c $USER"
    echo "        Then logout/login or run: newgrp i2c"
fi
echo ""

# Check I2C bus enablement
echo "5. Checking I2C bus configuration..."
if [ -f /boot/firmware/config.txt ]; then
    CONFIG_FILE="/boot/firmware/config.txt"
elif [ -f /boot/config.txt ]; then
    CONFIG_FILE="/boot/config.txt"
else
    CONFIG_FILE=""
fi

if [ -n "$CONFIG_FILE" ]; then
    echo "   Config file: $CONFIG_FILE"
    if grep -q "i2c" "$CONFIG_FILE"; then
        echo "   I2C settings found:"
        grep "i2c" "$CONFIG_FILE" | sed 's/^/     /'
    else
        echo "   ✗ No I2C settings found in config.txt"
        echo "   Fix: Add 'dtparam=i2c_arm=on' to $CONFIG_FILE"
    fi
else
    echo "   ⚠ Could not find config.txt"
fi
echo ""

# Scan for ADS1115 on all available buses
echo "6. Scanning for ADS1115 (address 0x48) on all I2C buses..."
FOUND_DEVICE=0

for bus in /dev/i2c-*; do
    if [ -c "$bus" ]; then
        BUS_NUM=$(echo "$bus" | sed 's/.*i2c-//')
        echo "   Scanning bus $BUS_NUM ($bus)..."
        
        # Use i2cdetect to scan
        if command -v i2cdetect > /dev/null 2>&1; then
            OUTPUT=$(sudo i2cdetect -y "$BUS_NUM" 2>&1)
            if echo "$OUTPUT" | grep -q "48"; then
                echo "     ✓ ADS1115 found at address 0x48 on bus $BUS_NUM!"
                FOUND_DEVICE=1
                
                # Try to read from device
                echo "     Testing read from device..."
                if sudo i2cget -y "$BUS_NUM" 0x48 0x00 w > /dev/null 2>&1; then
                    VALUE=$(sudo i2cget -y "$BUS_NUM" 0x48 0x00 w)
                    echo "     ✓ Successfully read value: $VALUE"
                else
                    echo "     ✗ Could not read from device (permission or communication error)"
                fi
            else
                echo "     ✗ No device at 0x48"
                
                # Check other possible addresses
                for addr in 49 4a 4b; do
                    if echo "$OUTPUT" | grep -qi "$addr"; then
                        echo "     ⚠ Device found at 0x$addr (might be ADS1115 with different ADDR pin config)"
                    fi
                done
            fi
        else
            echo "     ⚠ i2cdetect not available (install i2c-tools: sudo apt install i2c-tools)"
        fi
    fi
done

if [ $FOUND_DEVICE -eq 0 ]; then
    echo ""
    echo "   ✗ ADS1115 NOT FOUND on any I2C bus!"
    echo ""
    echo "   Troubleshooting steps:"
    echo "   1. Check physical connections:"
    echo "      - SDA -> GPIO 2 (Pi 4) or GPIO 6 (Pi 5)"
    echo "      - SCL -> GPIO 3 (Pi 4) or GPIO 7 (Pi 5)"
    echo "      - Power -> 3.3V or 5V"
    echo "      - Ground -> GND"
    echo ""
    echo "   2. Verify device is powered (LED on board if present)"
    echo ""
    echo "   3. Check pull-up resistors (usually 4.7kΩ on board)"
    echo ""
    echo "   4. Try different I2C address (check ADDR pin configuration)"
    echo ""
    echo "   5. Test with multimeter:"
    echo "      - SDA/SCL should be ~3.3V when idle"
    echo ""
fi
echo ""

# Check current code configuration
echo "7. Checking code configuration..."
if [ -f "main/hardware/PressureSensor.ts" ]; then
    echo "   Current I2C bus number in code:"
    grep "ADC_BUS_NUM" main/hardware/PressureSensor.ts | head -1 | sed 's/^/     /'
    echo ""
    echo "   Current I2C address in code:"
    grep "ADS1115_ADDRESS" main/hardware/PressureSensor.ts | head -1 | sed 's/^/     /'
    
    # Check if auto-detection is implemented
    if grep -q "detectI2CBus\|detectI2C" main/hardware/PressureSensor.ts; then
        echo "   ✓ Auto-detection code found"
    else
        echo "   ✗ No auto-detection - using hardcoded bus number"
        echo "   Recommendation: Implement auto-detection for Pi 5 compatibility"
    fi
else
    echo "   ⚠ Could not find PressureSensor.ts"
fi
echo ""

# Summary
echo "=========================================="
echo "Summary"
echo "=========================================="
if [ $FOUND_DEVICE -eq 1 ]; then
    echo "✓ ADS1115 is detected on I2C bus"
    echo ""
    echo "If code still fails, check:"
    echo "  1. I2C bus number matches code (Pi 5 = bus 6, Pi 4 = bus 1)"
    echo "  2. User permissions (must be in i2c group)"
    echo "  3. Native module is built for correct architecture"
else
    echo "✗ ADS1115 NOT detected"
    echo ""
    echo "Most likely causes:"
    echo "  1. Device not connected or powered"
    echo "  2. Wrong I2C bus number in code (Pi 5 uses bus 6, not 1)"
    echo "  3. Wiring issues (SDA/SCL swapped or loose)"
    echo "  4. Device at different address (check ADDR pin)"
fi
echo ""
