# Plymouth Boot Splash Configuration

Complete Plymouth configuration for Air Leakage Test System boot splash screen.

## Quick Start

```bash
cd /home/bot/Air_Leakage_Test/needed_update/boot_Instalation/actual_boot/plymouth
sudo bash setup-plymouth-theme.sh
sudo reboot
```

## Directory Structure

```
plymouth/
├── README.md                    # This file - quick reference
├── PLYMOUTH_SETUP.md            # Comprehensive setup guide
├── setup-plymouth-theme.sh     # Installation script (run as root)
├── theme/                       # Plymouth theme files
│   ├── air-leakage-logo/       # Theme directory
│   │   ├── plymouth.plymouth   # Theme configuration
│   │   ├── plymouth.script     # Theme rendering script
│   │   └── logo.png            # Logo image
│   └── README.md               # Theme documentation
├── initramfs/                  # Initramfs configuration
│   ├── splash.conf             # Splash configuration
│   └── plymouth.hook           # Plymouth hook script
└── boot-config/                # Boot configuration examples
    ├── config.txt.example      # config.txt changes
    └── cmdline.txt.example     # cmdline.txt changes
```

## What This Does

1. **Installs Plymouth** - Boot splash screen system
2. **Creates Custom Theme** - Theme with your logo
3. **Configures Initramfs** - Shows logo from earliest boot stage
4. **Updates Boot Files** - config.txt and cmdline.txt
5. **Integrates with System** - Works with systemd services

## Requirements

- Logo image at: `/home/bot/Air_Leakage_Test/logo.png`
- Root/sudo access for installation
- Raspberry Pi or compatible system
- Kernel with framebuffer support

## Files Created During Installation

- Theme: `/usr/share/plymouth/themes/air-leakage-logo/`
- Config: `/etc/plymouth/plymouth.conf`
- Initramfs: `/etc/initramfs-tools/conf.d/splash`
- Hook: `/etc/initramfs-tools/hooks/plymouth`

## Boot Sequence

1. **Kernel loads** → Plymouth starts
2. **Initramfs** → Logo shows
3. **Root mounts** → Logo continues
4. **Systemd starts** → Logo continues
5. **X server starts** → Logo continues
6. **App starts** → Logo continues
7. **App GUI ready** → Plymouth quits

## Integration

Works with:
- `plymouth-quit-on-ready.service` - Quits Plymouth when app ready
- `airleakage.service` - Main application service
- Boot configuration files

## Documentation

- **PLYMOUTH_SETUP.md** - Complete setup guide and troubleshooting
- **theme/README.md** - Theme customization guide

## Support

For detailed instructions, troubleshooting, and customization, see:
- `PLYMOUTH_SETUP.md` - Comprehensive documentation


