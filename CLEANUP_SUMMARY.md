# USB Ghost Mounts Cleanup Summary

## Actions Performed

Date: 2026-01-04 19:28

### 1. Disabled Old Rules File ✓
- Disabled `/etc/udev/rules.d/99-usb-air-leakage-test.rules`
- Renamed to `99-usb-air-leakage-test.rules.disabled`
- This file was using direct mount commands that conflicted with systemd services

### 2. Removed Stale Mount ✓
- Unmounted `/dev/sda1` from `/media/bot/8AC5-BF1B`
- Device `/dev/sda1` no longer exists (stale/orphaned mount)

### 3. Stopped Disk-Level Service ✓
- Stopped `usb-storage@sdc.service` (disk-level service)
- Only partition-level service `usb-storage@sdc1.service` remains active
- Disk-level services are no longer triggered by the fixed rules

### 4. Applied Fixed Rules ✓
- Copied fixed `99-usb-storage-systemd.rules` to `/etc/udev/rules.d/`
- Reloaded udev rules and systemd daemon
- Rules now only trigger on `ACTION=="add"` for partitions (not disks, not "change" events)

## Result

**Before:**
- 2 mounts: `/dev/sda1` (stale) and `/dev/sdc1`
- 2 services: `usb-storage@sdc.service` (disk) and `usb-storage@sdc1.service` (partition)
- Old rules file still active

**After:**
- 1 mount: `/dev/sdc1` at `/media/bot/8AC5-BF1B1` ✓
- 1 active service: `usb-storage@sdc1.service` (partition only) ✓
- Old rules file disabled ✓
- Fixed rules applied ✓

## Verification

To verify the fix is working correctly:

```bash
# Check mounts (should show only one per USB device)
findmnt -n -o SOURCE,TARGET --list | grep -E "^/dev/sd"

# Check active services (should show only partition-level services)
systemctl list-units --type=service --state=active | grep -E "usb-storage@"

# Check rules status
ls -la /etc/udev/rules.d/99-usb*
```

## Next Steps

1. **Test with a new USB device:**
   - Unplug current USB device
   - Plug in a new USB device
   - Verify only ONE mount is created
   - Verify only ONE service is active (partition-level only)

2. **Monitor for future issues:**
   - Run `bash diagnose_usb_mounts.sh` periodically to check for issues
   - The diagnostic script should now show no warnings

## Files Modified

- `/etc/udev/rules.d/99-usb-air-leakage-test.rules` → `.disabled`
- `/etc/udev/rules.d/99-usb-storage-systemd.rules` → Updated with fix

## Related Documentation

- See `USB_GHOST_MOUNTS_FIX.md` for details about the fix
- See `services/99-usb-storage-systemd.rules` for the corrected rules file

