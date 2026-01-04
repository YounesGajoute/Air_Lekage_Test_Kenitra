# Plymouth Boot Splash Configuration

This directory contains all files necessary for setting up Plymouth boot splash screen with custom logo for the Air Leakage Test System.

## Overview

Plymouth provides a graphical boot splash screen that displays from the very early stages of boot (initramfs) until the application GUI is ready. This creates a seamless boot experience with your custom logo.

## Directory Structure

```
plymouth/
├── PLYMOUTH_SETUP.md           # This file - comprehensive setup guide
├── setup-plymouth-theme.sh     # Installation script
├── theme/                      # Plymouth theme files
│   ├── air-leakage-logo/       # Theme directory
│   │   ├── plymouth.plymouth   # Theme configuration
│   │   ├── plymouth.script     # Theme rendering script
│   │   └── logo.png            # Logo image (copy from project root)
│   └── README.md               # Theme structure documentation
├── initramfs/                  # Initramfs configuration files
│   ├── splash.conf             # Splash configuration
│   └── plymouth.hook           # Plymouth hook script
└── boot-config/                # Boot configuration updates
    └── config.txt.diff         # config.txt changes needed
```

## Quick Installation

Run the setup script as root:

```bash
cd /home/bot/Air_Leakage_Test/needed_update/boot_Instalation/actual_boot/plymouth
sudo bash setup-plymouth-theme.sh
```

This will:
1. Install Plymouth package if not present
2. Copy theme files to `/usr/share/plymouth/themes/air-leakage-logo`
3. Set the theme as default
4. Configure initramfs for Plymouth
5. Update boot configuration
6. Regenerate initramfs

## Manual Installation

### Step 1: Install Dependencies

```bash
sudo apt-get update
sudo apt-get install -y plymouth plymouth-themes plymouth-x11
```

### Step 2: Copy Theme Files

```bash
THEME_DIR="/usr/share/plymouth/themes/air-leakage-logo"
sudo mkdir -p "$THEME_DIR"

# Copy theme files
sudo cp theme/air-leakage-logo/plymouth.plymouth "$THEME_DIR/"
sudo cp theme/air-leakage-logo/plymouth.script "$THEME_DIR/"
sudo chmod +x "$THEME_DIR/plymouth.script"

# Copy logo image (from project root)
sudo cp /home/bot/Air_Leakage_Test/logo.png "$THEME_DIR/logo.png"

# Ensure correct permissions
sudo chmod 644 "$THEME_DIR"/*.png
sudo chmod 644 "$THEME_DIR"/*.plymouth
```

### Step 3: Set Default Theme

```bash
sudo plymouth-set-default-theme air-leakage-logo
```

### Step 4: Configure Initramfs

```bash
# Create splash configuration
sudo mkdir -p /etc/initramfs-tools/conf.d
sudo cp initramfs/splash.conf /etc/initramfs-tools/conf.d/splash

# Copy Plymouth hook
sudo cp initramfs/plymouth.hook /etc/initramfs-tools/hooks/plymouth
sudo chmod +x /etc/initramfs-tools/hooks/plymouth
```

### Step 5: Update Boot Configuration

Edit `/boot/firmware/config.txt` (or `/boot/config.txt` on older systems):

```ini
# Disable Raspberry Pi rainbow splash (allows Plymouth to show)
disable_splash=0
disable_rainbow=1
```

**Note:** `disable_splash=0` is critical - Plymouth needs splash enabled to work.

### Step 6: Update Kernel Command Line

Edit `/boot/firmware/cmdline.txt` (or `/boot/cmdline.txt`):

Ensure these parameters are present:
- `quiet` - Suppresses kernel messages
- `splash` - Enables splash screen
- `plymouth.ignore-serial-consoles` - Prevents Plymouth from interfering with serial console

Example:
```
console=serial0,115200 console=tty3 root=PARTUUID=... rootfstype=ext4 fsck.repair=yes rootwait quiet splash plymouth.ignore-serial-consoles
```

### Step 7: Regenerate Initramfs

```bash
sudo update-initramfs -u
```

### Step 8: Reboot

```bash
sudo reboot
```

## Logo Image Requirements

- **Format**: PNG (recommended) or JPEG
- **Recommended Size**: 1920x1080 (Full HD) or 1280x720 (HD)
- **Aspect Ratio**: 16:9 works best for most displays
- **Background**: Transparent background recommended for PNG
- **File Size**: Keep under 500KB for faster boot
- **Location**: Place `logo.png` in project root: `/home/bot/Air_Leakage_Test/logo.png`

The setup script will copy the logo from the project root to the theme directory.

## Theme Configuration

### plymouth.plymouth

This file defines the theme metadata:
- Theme name and description
- Script module configuration
- File paths

### plymouth.script

This file controls the visual rendering:
- Background color (black)
- Logo positioning (centered)
- Animation (if desired)
- Message handling

The script uses Plymouth's scripting language to:
1. Set black background
2. Load and display logo image
3. Center logo on screen
4. Handle boot messages (optional)

## Boot Sequence

When configured correctly, the boot sequence is:

1. **Kernel loads** → Plymouth starts immediately
2. **Initramfs** → Plymouth shows logo
3. **Root filesystem mounts** → Logo continues
4. **Systemd starts** → Logo continues
5. **X server starts** → Logo continues
6. **Application starts** → Logo continues
7. **Application GUI ready** → `plymouth-quit-on-ready.service` quits Plymouth

## Troubleshooting

### Logo Not Showing

1. **Check theme is installed**:
   ```bash
   ls -la /usr/share/plymouth/themes/air-leakage-logo/
   ```

2. **Verify default theme**:
   ```bash
   plymouth-set-default-theme
   ```

3. **Check initramfs**:
   ```bash
   lsinitramfs /boot/initrd.img-* | grep plymouth
   ```

4. **Verify boot configuration**:
   ```bash
   grep -E "disable_splash|splash" /boot/firmware/config.txt
   grep splash /boot/firmware/cmdline.txt
   ```

### Logo Shows but Flickers

- This is normal during boot stages
- Ensure `quiet` is in cmdline.txt to reduce console output

### Plymouth Quits Too Early

- Check `plymouth-quit-on-ready.service` is configured correctly
- Verify the service waits for application window properly

### Testing Without Reboot

To test Plymouth without rebooting:

```bash
# Start Plymouth manually (requires root)
sudo plymouthd --mode=boot --attach-to-session
sudo plymouth show-splash
sleep 5
sudo plymouth quit
sudo plymouth quit --retain-splash
```

**Warning**: Manual testing can interfere with the display, only use when not running X server.

## Integration with Services

Plymouth integrates with these services:

1. **plymouth-quit-on-ready.service** - Quits Plymouth when application GUI is ready
2. **airleakage.service** - Main application service
3. **Boot configuration** - Kernel parameters for splash

## Files Reference

- **Theme Directory**: `/usr/share/plymouth/themes/air-leakage-logo/`
- **Initramfs Config**: `/etc/initramfs-tools/conf.d/splash`
- **Initramfs Hook**: `/etc/initramfs-tools/hooks/plymouth`
- **Boot Config**: `/boot/firmware/config.txt` or `/boot/config.txt`
- **Kernel Cmdline**: `/boot/firmware/cmdline.txt` or `/boot/cmdline.txt`

## Additional Resources

- Plymouth Documentation: https://www.freedesktop.org/wiki/Software/Plymouth/
- Plymouth Scripting: https://www.freedesktop.org/wiki/Software/Plymouth/Scripts/
- Initramfs Tools: https://wiki.debian.org/initramfs


