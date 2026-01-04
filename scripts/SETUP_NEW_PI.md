# Setting Up Air Leakage Test on a New Raspberry Pi

This guide explains which scripts to run to set up the application on a fresh Raspberry Pi.

## Prerequisites

Before running setup scripts, ensure:
1. **User `bot` exists**: `sudo useradd -m -s /bin/bash bot` (if not exists)
2. **Application code is installed** in `/home/bot/Air_Leakage_Test`
3. **Node.js is installed** (version 18+ recommended)
4. **Logo file exists**: `logo.png` in the project root directory

## Recommended: Complete Setup (One Command)

For a **fresh installation** on a new Raspberry Pi, run:

```bash
sudo bash /home/bot/Air_Leakage_Test/scripts/reinstall-services.sh
```

This script will:
- ✅ Stop and remove old services
- ✅ Install splash screen dependencies (fbi, feh)
- ✅ Set up splash screen (early boot + X11)
- ✅ Configure boot sequence (disable RPI logo, hide desktop)
- ✅ Install all systemd services (main app, early splash, USB monitor)
- ✅ Configure LightDM for auto-login
- ✅ Enable all services to start on boot

## Alternative: Step-by-Step Setup

If you prefer to run setup in separate steps:

### Step 1: Setup Splash Screen & Boot Configuration

```bash
sudo bash /home/bot/Air_Leakage_Test/scripts/setup-splash-screen.sh
```

This will:
- Install splash screen dependencies (fbi, feh)
- Configure early boot splash service
- Set up LightDM auto-login
- Create hide-desktop script
- Configure boot settings

### Step 2: Install Services

```bash
sudo bash /home/bot/Air_Leakage_Test/services/setup-boot.sh
```

This will:
- Install main application service
- Install early splash service
- Install USB monitor service
- Configure USB device detection
- Enable all services

### Step 3: Apply Boot Sequence Fixes (Optional)

If you need to fix the boot sequence (disable RPI logo, ensure custom session):

```bash
sudo bash /home/bot/Air_Leakage_Test/scripts/comprehensive-boot-fix.sh
```

## What Each Script Does

### `reinstall-services.sh` ⭐ **RECOMMENDED FOR FRESH INSTALL**
- **Purpose**: Complete reinstallation of all services and configuration
- **When to use**: Fresh installation on a new Raspberry Pi
- **What it does**:
  - Stops and removes old services
  - Makes all scripts executable
  - Runs `setup-splash-screen.sh` (installs dependencies, configures splash)
  - Installs all systemd services
  - Enables services to start on boot
  - Verifies installation

### `setup-splash-screen.sh`
- **Purpose**: Sets up splash screen and boot configuration
- **When to use**: Initial setup or when splash screen needs reconfiguration
- **What it does**:
  - Installs fbi (framebuffer) and feh (X11) for splash screens
  - Installs early boot splash service
  - Configures LightDM for auto-login
  - Creates custom X session
  - Creates hide-desktop script
  - Disables desktop autostart components

### `services/setup-boot.sh`
- **Purpose**: Installs systemd services and USB detection
- **When to use**: When you need to install/update services
- **What it does**:
  - Checks prerequisites (user, Node.js, project directory)
  - Installs USB storage rules
  - Installs all systemd services
  - Enables services to start on boot

### `comprehensive-boot-fix.sh`
- **Purpose**: Fixes boot sequence to ensure: My logo → Application
- **When to use**: When RPI logo or desktop is still showing
- **What it does**:
  - Disables RPI boot logo in config.txt
  - Updates early splash service
  - Creates/updates custom session
  - Configures LightDM
  - Disables desktop autostart

## Verification

After setup, verify everything is working:

```bash
# Check service status
sudo systemctl status air-leakage-test.service
sudo systemctl status air-leakage-early-splash.service

# Check process counts
bash /home/bot/Air_Leakage_Test/scripts/check-process-count.sh

# Verify boot sequence
bash /home/bot/Air_Leakage_Test/scripts/verify-boot-sequence.sh
```

## Troubleshooting

### If services fail to start:
1. Check logs: `sudo journalctl -u air-leakage-test.service -n 50`
2. Verify X server: `export DISPLAY=:0 && xset q`
3. Check LightDM: `sudo systemctl status lightdm`

### If splash screen doesn't show:
1. Verify logo exists: `ls -la /home/bot/Air_Leakage_Test/logo.png`
2. Check early splash service: `sudo systemctl status air-leakage-early-splash.service`
3. Test manually: `bash /home/bot/Air_Leakage_Test/scripts/show-splash-fb.sh show`

### If application doesn't start:
1. Check Node.js: `node --version` (should be 18+)
2. Install dependencies: `cd /home/bot/Air_Leakage_Test && npm install`
3. Check logs: `tail -50 /home/bot/air-leakage-startup.log`

## Summary

**For a new Raspberry Pi, run:**
```bash
sudo bash /home/bot/Air_Leakage_Test/scripts/reinstall-services.sh
```

This single command will set up everything needed for the application to start automatically on boot with the splash screen.

