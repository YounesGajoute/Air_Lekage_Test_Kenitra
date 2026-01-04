# Scripts Update Summary - Removal of 99-usb-air-leakage-test.rules

## Changes Made

Date: 2026-01-04

### Files Updated

1. **scripts/check_udev_rules.sh**
   - Removed `"99-usb-air-leakage-test.rules"` from the `UDEV_RULES` array
   - Script no longer checks for this file during build

2. **scripts/setup_udev_rules.sh**
   - Removed `"99-usb-air-leakage-test.rules"` from the `UDEV_RULES` array
   - Script no longer attempts to install this file

3. **package-for-installation.sh**
   - Removed the line that copied `99-usb-air-leakage-test.rules` to the package
   - Added comment explaining the file was replaced by `99-usb-storage-systemd.rules`

## Verification

After these changes:
- ✅ `npm run build` will no longer check for `99-usb-air-leakage-test.rules`
- ✅ `sudo bash dist/scripts/setup_udev_rules.sh` will no longer attempt to install it
- ✅ Package creation will not include the old rules file
- ✅ Build process completes successfully without errors

## Related Changes

These script updates are part of the broader cleanup that:
1. Removed the old rules file from source (`services/99-usb-air-leakage-test.rules`)
2. Removed disabled rules file from system (`/etc/udev/rules.d/99-usb-air-leakage-test.rules.disabled`)
3. Cleaned up redundant rules in the active rules file
4. Updated scripts to no longer reference the old file

## Current Active Rules

The system now uses only:
- `99-usb-storage-systemd.rules` - Main USB storage rules (systemd-based)
- `99-usb-printer-permissions.rules` - USB printer permissions
- `99-arduino-uart.rules` - Arduino/UART permissions
- `99-framebuffer-permissions.rules` - Framebuffer permissions

## Build Process

The `copy:services` script in `package.json` uses a wildcard pattern:
```bash
cp services/*.rules dist/services/
```

Since `99-usb-air-leakage-test.rules` no longer exists in the source directory, it will automatically be excluded from the build output.

