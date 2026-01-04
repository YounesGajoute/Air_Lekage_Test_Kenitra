# Splash Screen Setup Guide

This guide explains how to set up and configure the splash screen for the Air Leakage Test system.

## Quick Setup

Run the setup script as root:

```bash
sudo bash scripts/setup-splash-screen.sh
```

This will:
- Install required dependencies (feh, fbi)
- Install the early boot splash service
- Configure boot settings to hide Raspberry Pi logo
- Enable splash screen on system boot

## How It Works

The splash screen system uses a two-stage approach:

### Stage 1: Early Boot Splash (Framebuffer)
- Shows immediately when the system boots
- Uses `fbi` to display logo on framebuffer (`/dev/fb0`)
- Works before X server starts
- Service: `air-leakage-early-splash.service`

### Stage 2: X11 Splash Screen
- Shows after X server starts
- Uses `feh` to display logo in X11
- Automatically hidden when Electron application window appears
- Managed by `start-with-splash.sh`

## Components

### Scripts

- **`setup-splash-screen.sh`** - Main setup script (run once)
- **`show-splash-fb.sh`** - Framebuffer splash control (show/hide)
- **`show-splash.sh`** - X11 splash control (show/hide)
- **`start-with-splash.sh`** - Application startup with splash integration
- **`configure-boot-splash.sh`** - Advanced boot configuration (alternative setup)

### Services

- **`air-leakage-early-splash.service`** - Early boot framebuffer splash
- **`air-leakage-test.service`** - Main application service (uses splash)

### Files

- **`logo.png`** - Logo image file (must be in project root)

## Manual Testing

### Test Framebuffer Splash

```bash
# Show splash
sudo bash scripts/show-splash-fb.sh show

# Hide splash (after a few seconds)
sudo bash scripts/show-splash-fb.sh hide
```

### Test X11 Splash

```bash
# Show splash
bash scripts/show-splash.sh show

# Hide splash (after a few seconds)
bash scripts/show-splash.sh hide
```

## Dependencies

The splash screen requires one or more of these tools:

- **feh** - Recommended for X11 splash (lightweight, fast)
- **fbi** - Required for framebuffer splash (early boot)
- **imagemagick** - Alternative X11 option (display command)

Install missing dependencies:
```bash
sudo apt-get update
sudo apt-get install feh fbi
```

## Troubleshooting

### Splash doesn't show on boot

1. Check if logo.png exists:
   ```bash
   ls -la /home/bot/Air_Leakage_Test/logo.png
   ```

2. Check early splash service:
   ```bash
   sudo systemctl status air-leakage-early-splash.service
   ```

3. View logs:
   ```bash
   sudo journalctl -u air-leakage-early-splash.service -f
   ```

4. Verify dependencies:
   ```bash
   which feh fbi
   ```

### Splash shows but doesn't hide

1. Check if application is starting:
   ```bash
   sudo systemctl status air-leakage-test.service
   ```

2. Check startup logs:
   ```bash
   tail -f /tmp/air-leakage-startup.log
   ```

3. Manually hide splash:
   ```bash
   bash scripts/show-splash.sh hide
   bash scripts/show-splash-fb.sh hide
   ```

### X11 splash doesn't show

1. Ensure X server is running:
   ```bash
   echo $DISPLAY
   xset q
   ```

2. Check if feh is installed:
   ```bash
   which feh
   ```

3. Try alternative method:
   - The script will fallback to fbi or ImageMagick if feh is not available

## Advanced Configuration

### Custom Logo

Replace the logo by copying your image to:
```bash
cp your-logo.png /home/bot/Air_Leakage_Test/logo.png
```

Recommended logo specifications:
- Format: PNG (recommended) or JPEG
- Size: 1920x1080 or similar (will be auto-scaled)
- Background: Transparent or black

### Disable Splash Screen

To disable splash screen entirely:

1. Disable early splash service:
   ```bash
   sudo systemctl disable air-leakage-early-splash.service
   ```

2. Modify main service to use `start-prod.sh` instead of `start-with-splash.sh`

### Modify Splash Duration

Edit `start-with-splash.sh` and adjust the wait times:
- Line 50: Initial splash display time
- Line 63-76: Wait time for Electron window

## Files Reference

```
/home/bot/Air_Leakage_Test/
├── logo.png                          # Logo image file
├── scripts/
│   ├── setup-splash-screen.sh       # Setup script
│   ├── show-splash.sh               # X11 splash control
│   ├── show-splash-fb.sh            # Framebuffer splash control
│   ├── start-with-splash.sh         # App startup with splash
│   └── early-splash.service         # Early boot service file
└── services/
    └── air-leakage-test.service     # Main app service (uses splash)
```

## Service Management

### Start/Stop Early Splash Service

```bash
# Start (for testing)
sudo systemctl start air-leakage-early-splash.service

# Stop
sudo systemctl stop air-leakage-early-splash.service

# Enable on boot
sudo systemctl enable air-leakage-early-splash.service

# Disable on boot
sudo systemctl disable air-leakage-early-splash.service
```

### View Service Status

```bash
# Early splash service
sudo systemctl status air-leakage-early-splash.service

# Main application service
sudo systemctl status air-leakage-test.service
```

## Reverting Changes

To revert all splash screen changes:

1. Disable early splash service:
   ```bash
   sudo systemctl disable air-leakage-early-splash.service
   sudo rm /etc/systemd/system/air-leakage-early-splash.service
   sudo systemctl daemon-reload
   ```

2. Restore boot config (if backed up):
   ```bash
   sudo cp /boot/config.txt.backup.* /boot/config.txt
   ```

3. Modify main service to remove splash if needed

