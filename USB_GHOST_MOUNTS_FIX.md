# USB Ghost Mounts Fix

## Problem Description

When only ONE USB key is physically plugged in, the system was creating **4 GHOST MOUNTS** instead of a single mount. This was causing:
- Multiple mount points for the same device
- Confusion in device detection
- Potential data corruption risks
- System performance issues

## Root Cause Analysis

The issue was in `/etc/udev/rules.d/99-usb-storage-systemd.rules`. The udev rules were triggering systemd services in multiple ways:

### Issue 1: Both "add" and "change" Actions Triggering Services
- The rules triggered systemd services on both `ACTION=="add"` and `ACTION=="change"`
- Change events fire repeatedly (during mount/unmount operations, filesystem changes, etc.)
- Each change event created a new service instance, causing duplicate mounts

### Issue 2: Both Disk-Level and Partition-Level Rules
- Rules existed for both disk devices (`sd[a-z]`) and partition devices (`sd[a-z][0-9]*`)
- When a USB device with partitions is inserted, udev fires events for BOTH:
  - The disk device (e.g., `sdc`)
  - The partition device (e.g., `sdc1`)
- Since we only mount partitions, triggering services for disks caused duplicate service instances

### Example of the Problem
When a USB device `sdc1` was inserted:
1. Disk event `sdc` → triggers `usb-storage@sdc.service`
2. Partition event `sdc1` → triggers `usb-storage@sdc1.service`
3. Change event on `sdc` → triggers `usb-storage@sdc.service` again
4. Change event on `sdc1` → triggers `usb-storage@sdc1.service` again

Result: 4 service instances for 1 physical device!

## Solution

The fix involves modifying `/home/bot/Air_Leakage_Test/services/99-usb-storage-systemd.rules`:

### Changes Made:

1. **Removed "change" action triggers** (lines 22-26, 43-45)
   - Only trigger on `ACTION=="add"` for partitions
   - Change events are no longer processed

2. **Removed disk-level rules** (lines 34-49)
   - Removed rules for `sd[a-z]` (whole disks)
   - Only partition-level rules (`sd[a-z][0-9]*`) remain active
   - USB devices without partitions still appear as `sd[a-z][0-9]*` (partition numbering starts at 1)

3. **Added explanatory comments**
   - Documented why these rules were removed
   - Explained the rationale to prevent future regressions

## Applying the Fix

To apply this fix to your system:

```bash
# 1. Copy the fixed rules file to /etc/udev/rules.d/
sudo cp /home/bot/Air_Leakage_Test/services/99-usb-storage-systemd.rules /etc/udev/rules.d/

# 2. Reload udev rules
sudo udevadm control --reload-rules

# 3. Reload systemd
sudo systemctl daemon-reload

# 4. Clean up any existing ghost mounts (optional but recommended)
# Unmount any duplicate mounts manually if they exist
sudo umount /media/bot/* 2>/dev/null || true

# 5. Trigger udev events to test (optional)
# Unplug and replug your USB device to test
```

## Verification

After applying the fix, verify that only one mount is created per USB device:

```bash
# Check current mounts
findmnt -n -o SOURCE,TARGET --list | grep -E "^/dev/sd"

# Check systemd services
systemctl list-units --all --type=service | grep -E "usb-storage@"

# Check udev rules are correct
grep -E "(ACTION|KERNEL)" /etc/udev/rules.d/99-usb-storage-systemd.rules | grep -v "^#"
```

You should see:
- Only ONE mount per USB device (partition level only)
- Only ONE systemd service per USB device partition
- No "change" action triggers in the rules
- No disk-level (sd[a-z]) rules active

## Additional Notes

### Legacy Rules File
The file `99-usb-air-leakage-test.rules` should be disabled by the install script. If it's still active, you can disable it:

```bash
sudo mv /etc/udev/rules.d/99-usb-air-leakage-test.rules /etc/udev/rules.d/99-usb-air-leakage-test.rules.disabled
sudo udevadm control --reload-rules
```

This legacy file uses direct mount commands in udev rules, which can conflict with the systemd service approach.

### Testing
1. Unplug all USB devices
2. Apply the fix
3. Plug in ONE USB device
4. Verify only ONE mount appears
5. Check systemd services - should see only one service instance for the partition

## Files Modified

- `/home/bot/Air_Leakage_Test/services/99-usb-storage-systemd.rules`

## Related Files

- `/etc/udev/rules.d/99-usb-storage-systemd.rules` (installed copy)
- `/etc/systemd/system/usb-storage@.service` (systemd service template)
- `/usr/local/bin/usb-mount-handler.sh` (mount handler script)

## Date

Fixed: 2026-01-04 19:25:17

