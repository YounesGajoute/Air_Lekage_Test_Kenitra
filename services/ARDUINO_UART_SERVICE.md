# Arduino UART Service Documentation

## Overview

The `arduino-uart.service` is a dedicated systemd service that manages Arduino UART port configuration on boot. It ensures:

1. **Arduino device detection** - Waits for Arduino to be available
2. **Proper permissions** - Sets correct permissions for serial port access
3. **Environment variable** - Exports `ARDUINO_UART_PORT` for the main application
4. **USB storage prevention** - Prevents Arduino from being treated as USB storage device

## Components

### 1. Systemd Service: `arduino-uart.service`

**Location**: `/etc/systemd/system/arduino-uart.service`

**Purpose**: Runs on boot to detect and configure Arduino UART port.

**Dependencies**:
- Runs after `systemd-udevd.service`
- Runs before `air-leakage-test.service`

**Features**:
- Type: `oneshot` (runs once and exits)
- `RemainAfterExit=yes` (keeps service active after completion)
- Does not fail if Arduino is not connected (allows GPIO fallback)

### 2. Setup Script: `setup-arduino-uart.sh`

**Location**: `/home/bot/Air_Leakage_Test/services/setup-arduino-uart.sh`

**Purpose**: Detects Arduino port and creates environment file.

**Functions**:
- Detects Arduino on common ports (`/dev/ttyACM0`, `/dev/ttyACM1`, `/dev/ttyUSB0`, `/dev/ttyUSB1`)
- Verifies Arduino by checking vendor/product IDs (only actual Arduino vendor ID 2341):
  - Arduino Uno: `2341:0043` or `2341:0001`
  - Arduino Mega 2560: `2341:0010`
- Sets permissions (`chmod 666`)
- Creates `/etc/systemd/system/arduino-uart.env` with `ARDUINO_UART_PORT`

### 3. Udev Rules: `99-arduino-uart.rules`

**Location**: `/etc/udev/rules.d/99-arduino-uart.rules`

**Purpose**: 
- Sets permissions when Arduino is plugged in
- Creates symlinks for easy identification
- Prevents Arduino from being auto-mounted as USB storage
- Triggers setup script when Arduino is detected

**Rules**:
- Matches Arduino by vendor/product IDs
- Sets `MODE="0666"` and `GROUP="dialout"`
- Creates symlinks: `/dev/arduino-uno`, `/dev/arduino-mega`, etc.
- Blocks USB storage mounting for Arduino vendors

## Installation

### Quick Install

```bash
cd /home/bot/Air_Leakage_Test
sudo bash services/install-arduino-uart.sh
```

### Manual Install

1. **Install udev rules**:
   ```bash
   sudo cp services/99-arduino-uart.rules /etc/udev/rules.d/
   sudo chmod 644 /etc/udev/rules.d/99-arduino-uart.rules
   sudo udevadm control --reload-rules
   sudo udevadm trigger
   ```

2. **Install systemd service**:
   ```bash
   sudo cp services/arduino-uart.service /etc/systemd/system/
   sudo chmod 644 /etc/systemd/system/arduino-uart.service
   sudo systemctl daemon-reload
   sudo systemctl enable arduino-uart.service
   sudo systemctl start arduino-uart.service
   ```

3. **Make setup script executable**:
   ```bash
   chmod +x services/setup-arduino-uart.sh
   ```

## Usage

### Check Service Status

```bash
sudo systemctl status arduino-uart.service
```

### View Logs

```bash
# Follow logs in real-time
sudo journalctl -u arduino-uart.service -f

# View recent logs
sudo journalctl -u arduino-uart.service -n 50

# View logs since boot
sudo journalctl -u arduino-uart.service -b
```

### Check Environment File

```bash
# View ARDUINO_UART_PORT value
cat /etc/systemd/system/arduino-uart.env

# Or check if it's set
systemctl show air-leakage-test.service | grep ARDUINO_UART_PORT
```

### Test Detection

```bash
# Run setup script manually
sudo bash /home/bot/Air_Leakage_Test/services/setup-arduino-uart.sh

# Check detected port
cat /etc/systemd/system/arduino-uart.env
```

## Boot Sequence

```
1. System boots
2. systemd-udevd.service starts
3. arduino-uart.service starts (detects Arduino)
4. Creates /etc/systemd/system/arduino-uart.env
5. air-leakage-test.service starts (reads ARDUINO_UART_PORT)
```

## Configuration

### Port Detection

The service automatically detects Arduino on these ports (in order):
1. `/dev/ttyACM0` (Arduino Uno native USB)
2. `/dev/ttyACM1` (Alternative ACM port)
3. `/dev/ttyUSB0` (USB-to-Serial chip)
4. `/dev/ttyUSB1` (Alternative USB port)

### Manual Port Override

If you need to manually set the port, edit the environment file:

```bash
sudo nano /etc/systemd/system/arduino-uart.env
# Set: ARDUINO_UART_PORT=/dev/ttyUSB0
```

Then restart the service:

```bash
sudo systemctl restart arduino-uart.service
```

### Baud Rate

Baud rate is configured in `config/system.config.json`:
```json
{
  "system": {
    "arduino_uart_baud": 9600
  }
}
```

## Troubleshooting

### Arduino Not Detected

**Symptoms**: Service completes but no port is set.

**Solutions**:
1. Check if Arduino is connected:
   ```bash
   ls -l /dev/ttyACM* /dev/ttyUSB*
   ```

2. Check udev rules:
   ```bash
   sudo udevadm info /dev/ttyACM0
   ```

3. Check service logs:
   ```bash
   sudo journalctl -u arduino-uart.service -n 50
   ```

4. Verify Arduino vendor/product ID:
   ```bash
   lsusb | grep -i arduino
   ```

### Permission Denied

**Symptoms**: Application can't access Arduino port.

**Solutions**:
1. Ensure user is in `dialout` group:
   ```bash
   sudo usermod -a -G dialout $USER
   # Log out and log back in
   ```

2. Check port permissions:
   ```bash
   ls -l /dev/ttyACM0
   # Should show: crw-rw-rw- or crw-rw---- dialout
   ```

3. Manually set permissions:
   ```bash
   sudo chmod 666 /dev/ttyACM0
   ```

### Arduino Treated as USB Storage

**Symptoms**: Arduino appears as mounted USB drive.

**Solutions**:
1. Verify udev rules are installed:
   ```bash
   ls -l /etc/udev/rules.d/99-arduino-uart.rules
   ```

2. Reload udev rules:
   ```bash
   sudo udevadm control --reload-rules
   sudo udevadm trigger
   ```

3. Check if rules are blocking storage:
   ```bash
   sudo udevadm info /dev/sda1 | grep UDISKS_IGNORE
   ```

### Service Fails to Start

**Symptoms**: `systemctl status` shows failed state.

**Solutions**:
1. Check service logs:
   ```bash
   sudo journalctl -u arduino-uart.service -n 100
   ```

2. Verify setup script is executable:
   ```bash
   ls -l /home/bot/Air_Leakage_Test/services/setup-arduino-uart.sh
   ```

3. Test script manually:
   ```bash
   sudo bash /home/bot/Air_Leakage_Test/services/setup-arduino-uart.sh
   ```

## Integration with Main Application

The main application (`air-leakage-test.service`) reads the `ARDUINO_UART_PORT` environment variable from the environment file:

```ini
[Service]
EnvironmentFile=-/etc/systemd/system/arduino-uart.env
```

The `-` prefix means the service won't fail if the file doesn't exist (allows GPIO fallback).

The application then uses this in `HardwareService.ts`:
```typescript
const arduinoUARTPath = process.env.ARDUINO_UART_PORT || '/dev/ttyACM0';
```

## Removal

To remove the Arduino UART service:

```bash
# Stop and disable service
sudo systemctl stop arduino-uart.service
sudo systemctl disable arduino-uart.service

# Remove service file
sudo rm /etc/systemd/system/arduino-uart.service

# Remove udev rules
sudo rm /etc/udev/rules.d/99-arduino-uart.rules

# Remove environment file
sudo rm /etc/systemd/system/arduino-uart.env

# Reload systemd and udev
sudo systemctl daemon-reload
sudo udevadm control --reload-rules
```

## Support

For issues or questions:
1. Check service logs: `sudo journalctl -u arduino-uart.service -f`
2. Check application logs: `sudo journalctl -u air-leakage-test.service -f`
3. Verify Arduino connection: `lsusb | grep -i arduino`
4. Check port availability: `ls -l /dev/ttyACM*`
