# Plymouth Theme Files

This directory contains the Plymouth theme files for the Air Leakage Test System boot splash screen.

## Files

- **plymouth.plymouth** - Theme metadata and configuration
- **plymouth.script** - Theme rendering script (controls visual appearance)
- **logo.png** - Logo image file (copy from `/home/bot/Air_Leakage_Test/logo.png`)

## Installation

These files are automatically copied to `/usr/share/plymouth/themes/air-leakage-logo/` by the setup script.

## Customization

### Changing the Logo

Replace `logo.png` with your custom logo. Recommended:
- Format: PNG (transparent background) or JPEG
- Size: 1920x1080 (Full HD) or 1280x720 (HD)
- Aspect Ratio: 16:9 works best

### Modifying the Script

Edit `plymouth.script` to:
- Change background color
- Adjust logo position
- Add animations
- Show/hide boot messages
- Add custom text or graphics

See Plymouth scripting documentation for more options:
https://www.freedesktop.org/wiki/Software/Plymouth/Scripts/


