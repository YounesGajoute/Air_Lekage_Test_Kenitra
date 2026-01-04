# Air Leakage Test Services

This directory contains systemd service files and setup scripts for running the Air Leakage Test application as a system service.

## Quick Start

### Complete Boot Setup

Run the comprehensive setup script to install everything:

```bash
sudo bash services/setup-boot.sh
```

This installs all services, USB detection, and configures boot startup.

## Directory Contents

### Service Files

- **air-leakage-test.service** - Main application service (starts on boot)
- **usb-monitor.service** - USB device monitoring service
- **usb-check.service** - Periodic USB status checker (optional)
- **usb-storage@.service** - Template service for USB storage devices
- **usb-printer@.service** - Template service for USB printers

### Installation Scripts

- **setup-boot.sh** - Comprehensive boot setup (installs everything)
- **install-service.sh** - Install main application service
- **install-usb-storage-rules.sh** - Install USB storage detection
- **remove-conflicts.sh** - Remove conflicting USB rules

### USB Detection Scripts

- **ensure-usb-detection.sh** - Script to ensure USB devices are detected
- **check-usb-status.sh** - Script to check USB device status
- **usb-mount-handler.sh** - Handler for USB mount events

### udev Rules

- **99-usb-storage-systemd.rules** - udev rules for USB storage devices
- **99-usb-air-leakage-test.rules** - Legacy USB rules (may be disabled)

## Service Overview

### air-leakage-test.service

Main application service that starts the Electron application.

**Features:**
- Starts after graphical.target (X server ready)
- Waits for network and USB monitor
- Integrates with splash screen
- Auto-restarts on failure
- Runs as user 'bot'

**Dependencies:**
- graphical.target
- network-online.target
- usb-monitor.service

### usb-monitor.service

Early boot service that ensures USB devices are detected and accessible.

**Features:**
- Runs before main application
- Detects and mounts USB devices
- Creates necessary directories
- Sets proper permissions

**Dependencies:**
- systemd-udevd.service

### usb-check.service

Optional service that periodically checks USB device status.

**Features:**
- Runs continuously after main app starts
- Checks USB device status every 30 seconds
- Logs status changes

## Installation

### Option 1: Complete Setup (Recommended)

```bash
sudo bash services/setup-boot.sh
```

### Option 2: Step-by-Step

1. Install main service:
   ```bash
   sudo bash services/install-service.sh
   ```

2. Install USB detection:
   ```bash
   sudo bash services/install-usb-storage-rules.sh
   ```

3. Remove conflicts:
   ```bash
   sudo bash services/remove-conflicts.sh
   ```

## Usage

### Start Services

```bash
sudo systemctl start usb-monitor.service
sudo systemctl start air-leakage-test.service
```

### Stop Services

```bash
sudo systemctl stop air-leakage-test.service
sudo systemctl stop usb-monitor.service
```

### Check Status

```bash
sudo systemctl status air-leakage-test.service
sudo systemctl status usb-monitor.service
```

### View Logs

```bash
# Main application logs
sudo journalctl -u air-leakage-test.service -f

# USB monitor logs
sudo journalctl -u usb-monitor.service -f

# All logs combined
sudo journalctl -u air-leakage-test.service -u usb-monitor.service -f
```

### Enable/Disable Boot

```bash
# Enable services to start on boot
sudo systemctl enable air-leakage-test.service
sudo systemctl enable usb-monitor.service

# Disable services from starting on boot
sudo systemctl disable air-leakage-test.service
sudo systemctl disable usb-monitor.service
```

## Service Dependencies

```
Boot Sequence:
  1. System boots to graphical.target
  2. Network comes online (network-online.target)
  3. USB monitor starts (usb-monitor.service)
  4. Main application starts (air-leakage-test.service)
  5. USB check starts (usb-check.service, optional)
```

## USB Device Detection

The system uses udev rules and systemd services to detect and mount USB devices automatically.

### USB Storage Devices

When a USB storage device is plugged in:
1. udev rule detects the device
2. systemd service (usb-storage@.service) is triggered
3. Device is mounted to /media/bot/
4. Application is notified of the new device

### USB Printers

When a USB printer is plugged in:
1. udev rule detects the printer
2. systemd service (usb-printer@.service) is triggered
3. Printer device is available at /dev/usb/lp*
4. Application can use the printer

## Configuration

### Service Configuration

Edit service files:
```bash
sudo systemctl edit --full air-leakage-test.service
```

Or create overrides:
```bash
sudo systemctl edit air-leakage-test.service
```

### USB Detection Configuration

Edit udev rules:
```bash
sudo nano /etc/udev/rules.d/99-usb-storage-systemd.rules
sudo udevadm control --reload-rules
sudo udevadm trigger
```

## Troubleshooting

See [BOOT_SETUP.md](BOOT_SETUP.md) for detailed troubleshooting guide.

Common issues:
- Service fails to start → Check logs with `journalctl`
- USB devices not detected → Check USB monitor service status
- Application doesn't appear → Check X server and DISPLAY variable

## Documentation

- [BOOT_SETUP.md](BOOT_SETUP.md) - Comprehensive boot setup guide
- [../scripts/SPLASH_SCREEN_SETUP.md](../scripts/SPLASH_SCREEN_SETUP.md) - Splash screen setup
- [../README.md](../README.md) - Main project documentation

## Removing Services

To remove all services and boot setup:

```bash
# Disable services
sudo systemctl disable air-leakage-test.service
sudo systemctl disable usb-monitor.service
sudo systemctl disable usb-check.service

# Stop services
sudo systemctl stop air-leakage-test.service
sudo systemctl stop usb-monitor.service
sudo systemctl stop usb-check.service

# Remove service files (optional)
sudo rm /etc/systemd/system/air-leakage-test.service
sudo rm /etc/systemd/system/usb-monitor.service
sudo rm /etc/systemd/system/usb-check.service
sudo systemctl daemon-reload
```

Or use the removal script:
```bash
sudo bash ../scripts/remove-boot-setup.sh
```


