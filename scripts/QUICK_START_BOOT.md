# Quick Start: Boot Setup

## Complete Boot Setup (Recommended)

Run the comprehensive setup script to install everything:

```bash
sudo bash services/setup-boot.sh
```

This will:
- Install all systemd services
- Set up USB device detection
- Configure splash screen
- Enable services to start on boot

## Manual Installation (Step-by-Step)

### 1. Setup Splash Screen

```bash
sudo bash scripts/setup-splash-screen.sh
```

### 2. Setup Services

```bash
sudo bash services/setup-boot.sh
```

### Alternative: Individual Setup

1. **Install splash screen dependencies**:
   ```bash
   sudo apt-get update
   sudo apt-get install feh fbi
   ```

2. **Install services**:
   ```bash
   sudo bash services/install-service.sh
   ```

3. **Install USB detection**:
   ```bash
   sudo bash services/install-usb-storage-rules.sh
   ```

That's it! The application will now start automatically on boot with the logo splash screen.

## Common Commands

```bash
# Check if service is running
sudo systemctl status air-leakage-test

# View logs
sudo journalctl -u air-leakage-test -f

# Stop service
sudo systemctl stop air-leakage-test

# Disable auto-start
sudo systemctl disable air-leakage-test

# Re-enable auto-start
sudo systemctl enable air-leakage-test
```

## Test Splash Screen Manually

```bash
# Show splash
bash scripts/show-splash.sh show

# Hide splash (after a few seconds)
bash scripts/show-splash.sh hide
```

## Troubleshooting

If the splash doesn't show, install `feh`:
```bash
sudo apt-get install feh
```

## Documentation

- [../services/BOOT_SETUP.md](../services/BOOT_SETUP.md) - Complete boot setup guide
- [SPLASH_SCREEN_SETUP.md](SPLASH_SCREEN_SETUP.md) - Splash screen setup details
- [../services/README.md](../services/README.md) - Services documentation

