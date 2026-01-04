#!/bin/bash
# Fix broken printer device nodes and symlinks
# This script fixes common issues with USB printer devices

set -e

echo "============================================================"
echo "Fixing Printer Device Nodes and Symlinks"
echo "============================================================"
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  This script must be run with sudo"
    echo "   Usage: sudo bash scripts/fix-printer-device.sh"
    exit 1
fi

# Check if usblp module is loaded
if ! lsmod | grep -q "^usblp"; then
    echo "Loading usblp kernel module..."
    modprobe usblp || {
        echo "❌ Failed to load usblp module"
        exit 1
    }
    echo "✅ usblp module loaded"
    sleep 1  # Give udev time to create device nodes
fi

# Find printer devices from /sys/class/usbmisc
echo "Scanning for printer devices..."
PRINTER_FIXED=false

for sys_path in /sys/class/usbmisc/lp*; do
    if [ ! -L "$sys_path" ]; then
        continue
    fi
    
    device_name=$(basename "$sys_path")
    device_num=$(echo "$device_name" | sed 's/lp//')
    
    # Read major:minor from sysfs
    if [ ! -f "$sys_path/dev" ]; then
        continue
    fi
    
    IFS=':' read major minor < "$sys_path/dev"
    major=$((0x$major))
    minor=$((0x$minor))
    
    echo ""
    echo "Found printer device: $device_name (major: $major, minor: $minor)"
    
    # Device paths to check/fix
    # Udev can create the device at /dev/usb/lp* directly (based on DEVNAME in uevent)
    dev_usb_lp="/dev/usb/$device_name"  # Primary location (created by udev based on DEVNAME)
    dev_lp="/dev/$device_name"          # Alternative location (kernel default)
    dev_usblp="/dev/usblp$device_num"   # Alternative naming
    
    # Ensure /dev/usb directory exists
    mkdir -p /dev/usb
    chmod 755 /dev/usb
    
    # Remove any broken symlinks first
    if [ -L "$dev_usb_lp" ] && [ ! -e "$dev_usb_lp" ]; then
        echo "  Removing broken symlink: $dev_usb_lp"
        rm -f "$dev_usb_lp"
    fi
    
    # Trigger udev to create the device node properly
    # Udev will create it based on the DEVNAME from uevent (which is usb/lp0)
    if [ ! -c "$dev_usb_lp" ]; then
        echo "  Triggering udev to create device node: $dev_usb_lp"
        udevadm trigger --subsystem-match=usbmisc --action=add
        sleep 1
        
        # Also try forcing a change event on the device
        if [ -f "$sys_path/uevent" ]; then
            echo "add" > "$sys_path/uevent" 2>/dev/null || true
            sleep 0.5
        fi
    fi
    
    # First, ensure /dev/lp* exists (base device node)
    # This is required because /dev/usb/lp* is often a symlink to /dev/lp*
    if [ ! -c "$dev_lp" ]; then
        echo "  Creating base device node: $dev_lp (major: $major, minor: $minor)"
        # Remove any existing file/symlink that's not a character device
        if [ -e "$dev_lp" ] && [ ! -c "$dev_lp" ]; then
            rm -f "$dev_lp"
        fi
        # Create the character device node
        mknod "$dev_lp" c "$major" "$minor" || {
            echo "  ⚠️  Failed to create $dev_lp (may already exist or permissions issue)"
        }
        # Set permissions
        chmod 0666 "$dev_lp" || true
        chgrp lp "$dev_lp" 2>/dev/null || true
        echo "  ✅ Created base device node: $dev_lp"
    else
        echo "  ✅ Base device node $dev_lp already exists"
        # Verify it has correct major:minor
        current_major=$(stat -c '%t' "$dev_lp" 2>/dev/null || echo "")
        current_minor=$(stat -c '%T' "$dev_lp" 2>/dev/null || echo "")
        if [ -n "$current_major" ] && [ -n "$current_minor" ]; then
            current_major=$((0x$current_major))
            current_minor=$((0x$current_minor))
            if [ "$current_major" != "$major" ] || [ "$current_minor" != "$minor" ]; then
                echo "  ⚠️  Device $dev_lp has wrong major:minor ($current_major:$current_minor, expected $major:$minor)"
                echo "  Recreating device node..."
                rm -f "$dev_lp"
                mknod "$dev_lp" c "$major" "$minor"
                chmod 0666 "$dev_lp" || true
                chgrp lp "$dev_lp" 2>/dev/null || true
            fi
        fi
        # Ensure permissions are correct
        chmod 0666 "$dev_lp" || true
        chgrp lp "$dev_lp" 2>/dev/null || true
    fi
    
    # Now ensure /dev/usb/lp* exists (either as device or symlink)
    if [ ! -c "$dev_usb_lp" ] && [ ! -L "$dev_usb_lp" ]; then
        echo "  Creating symlink: $dev_usb_lp -> $dev_lp"
        ln -sf "$dev_lp" "$dev_usb_lp"
    elif [ -L "$dev_usb_lp" ]; then
        # Check if symlink is broken
        if [ ! -e "$dev_usb_lp" ]; then
            echo "  Fixing broken symlink: $dev_usb_lp -> $dev_lp"
            rm -f "$dev_usb_lp"
            ln -sf "$dev_lp" "$dev_usb_lp"
        else
            echo "  ✅ Symlink $dev_usb_lp already exists and is valid"
        fi
    elif [ -c "$dev_usb_lp" ]; then
        echo "  ✅ Device $dev_usb_lp exists as character device"
    fi
    
    # Set permissions on /dev/usb/lp* (if it's a character device, not a symlink)
    if [ -c "$dev_usb_lp" ]; then
        echo "  Setting permissions on $dev_usb_lp (0666)"
        chmod 0666 "$dev_usb_lp" || true
        chgrp lp "$dev_usb_lp" 2>/dev/null || true
        echo "  ✅ Device $dev_usb_lp is valid and accessible"
        PRINTER_FIXED=true
    elif [ -L "$dev_usb_lp" ] && [ -e "$dev_usb_lp" ]; then
        # Symlink exists and is valid - verify target is accessible
        target=$(readlink -f "$dev_usb_lp")
        if [ -c "$target" ]; then
            echo "  ✅ Symlink $dev_usb_lp -> $target is valid and accessible"
            PRINTER_FIXED=true
        else
            echo "  ⚠️  Symlink $dev_usb_lp points to invalid target: $target"
        fi
    fi
    
    # Also check /dev/usblp* (alternative naming)
    if [ -e "$dev_usblp" ] && [ -c "$dev_usblp" ]; then
        echo "  ✅ Device $dev_usblp exists and is valid"
        chmod 0666 "$dev_usblp" || true
        chgrp lp "$dev_usblp" 2>/dev/null || true
        PRINTER_FIXED=true
    fi
done

echo ""
if [ "$PRINTER_FIXED" = "true" ]; then
    echo "✅ Printer device nodes and symlinks fixed"
    echo ""
    echo "Current printer devices:"
    ls -la /dev/lp* /dev/usb/lp* /dev/usblp* 2>/dev/null || true
else
    echo "⚠️  No printer devices found in /sys/class/usbmisc"
    echo "   Make sure a USB printer is connected and usblp module is loaded"
fi

echo ""
echo "============================================================"

