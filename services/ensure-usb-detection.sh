#!/bin/bash
# USB Device Detection Script for Air Leakage Test System
# Ensures USB devices are properly detected and accessible with correct permissions
# This script is called by usb-monitor.service
# OPTIMIZED: Uses batch operations for better performance

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_FILE="/var/log/air-leakage-usb-detection.log"
MEDIA_DIR="/media"
BOT_MEDIA_DIR="/media/bot"
USER_ID="1000"
GROUP_ID="1000"
LOG_TAG="usb-detection"

# Source validation functions (non-fatal if not found)
VALIDATION_LOADED=false
if [ -f "$SCRIPT_DIR/device-path-validation.sh" ]; then
    source "$SCRIPT_DIR/device-path-validation.sh" 2>/dev/null && VALIDATION_LOADED=true || true
elif [ -f "/usr/local/bin/device-path-validation.sh" ]; then
    source "/usr/local/bin/device-path-validation.sh" 2>/dev/null && VALIDATION_LOADED=true || true
fi

# Define minimal fallback validation if library not loaded
if [ "$VALIDATION_LOADED" = false ]; then
    validate_block_device() {
        local device_path="$1"
        [[ "$device_path" = /dev/* ]] && [[ -b "$device_path" ]] 2>/dev/null
    }
fi

# Logging function (improved error logging)
log() {
    local level="${2:-INFO}"
    local message="[$level] $1"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $message" | tee -a "$LOG_FILE"
    logger -t "$LOG_TAG" "$message"
}

log_error() {
    log "$1" "ERROR"
}

log_warning() {
    log "$1" "WARNING"
}

# Ensure media directories exist with correct permissions
ensure_media_directories() {
    log "Ensuring media directories exist..."
    
    # Create media directory if it doesn't exist
    if [ ! -d "$MEDIA_DIR" ]; then
        mkdir -p "$MEDIA_DIR"
        chmod 755 "$MEDIA_DIR"
        log "Created $MEDIA_DIR directory"
    fi
    
    # Create bot media directory if it doesn't exist
    if [ ! -d "$BOT_MEDIA_DIR" ]; then
        mkdir -p "$BOT_MEDIA_DIR"
        chown bot:bot "$BOT_MEDIA_DIR"
        chmod 755 "$BOT_MEDIA_DIR"
        log "Created $BOT_MEDIA_DIR directory"
    else
        # Ensure correct ownership
        chown bot:bot "$BOT_MEDIA_DIR" 2>/dev/null || true
        chmod 755 "$BOT_MEDIA_DIR"
    fi
    
    log "Set permissions on media directories"
}

# Fix permissions on all mounted USB devices (OPTIMIZED: batch operations)
fix_existing_usb_mounts() {
    log "Checking for existing USB mounts and fixing permissions..."
    
    # Find all USB block devices (optimized query)
    USB_DEVICES=$(lsblk -rno NAME,MOUNTPOINT,TYPE 2>/dev/null | grep -E "sd[a-z][0-9]*|part" | awk '{print $1}' | sort -u || echo "")
    
    if [ -z "$USB_DEVICES" ]; then
        log "No USB block devices found"
        return 0
    fi
    
    # Batch fix: Collect all mount points first, then fix in batch
    MOUNT_POINTS_TO_FIX=""
    DEVICES_TO_FIX=""
    
    # Check each device
    for device in $USB_DEVICES; do
        local device_path="/dev/$device"
        
        # Validate device path (if validation function exists)
        local device_valid=false
        if type validate_block_device >/dev/null 2>&1; then
            if validate_block_device "$device_path" "$LOG_TAG" 2>/dev/null; then
                device_valid=true
            fi
        elif [[ "$device_path" = /dev/* ]] && [[ -b "$device_path" ]] 2>/dev/null; then
            device_valid=true
        fi
        
        if [ "$device_valid" = false ]; then
            log_warning "Skipping invalid device path: $device_path"
            continue
        fi
        
        # Check if it's actually a USB device
        if ! udevadm info "$device_path" 2>/dev/null | grep -q "ID_BUS=usb"; then
            continue
        fi
        
        # Check if device is mounted
        MOUNT_POINT=$(findmnt -n -o TARGET "$device_path" 2>/dev/null || echo "")
        if [ -z "$MOUNT_POINT" ]; then
            continue
        fi
        
        log "Found USB device $device_path mounted at $MOUNT_POINT"
        DEVICES_TO_FIX="$DEVICES_TO_FIX $device_path"
        MOUNT_POINTS_TO_FIX="$MOUNT_POINTS_TO_FIX $MOUNT_POINT"
    done
    
    # Batch fix mount point permissions
    if [ -n "$MOUNT_POINTS_TO_FIX" ]; then
        for mount_point in $MOUNT_POINTS_TO_FIX; do
            if [ -d "$mount_point" ]; then
                # Batch chown for mount point and immediate children
                if ! chown bot:bot "$mount_point" 2>/dev/null; then
                    log_error "Failed to chown mount point: $mount_point"
                fi
                # Batch fix files in mount point (maxdepth 1 for performance)
                if ! find "$mount_point" -maxdepth 1 -user root -exec chown bot:bot {} + 2>/dev/null; then
                    log_warning "Some files in $mount_point could not be chowned"
                fi
            fi
        done
    fi
    
    # Use fix script for each device (handles remounting if needed)
    for device_path in $DEVICES_TO_FIX; do
        if [ -f "/usr/local/bin/fix-usb-permissions.sh" ]; then
            if ! /usr/local/bin/fix-usb-permissions.sh "$device_path" >> "$LOG_FILE" 2>&1; then
                log_error "Failed to fix permissions for $device_path"
            fi
        else
            log_warning "fix-usb-permissions.sh not found, skipping permission fix for $device_path"
        fi
    done
    
    log "Finished checking USB mount permissions"
}

# Verify USB detection
verify_usb_detection() {
    log "Verifying USB device detection..."
    
    # Count mounted USB devices
    MOUNTED_USB=$(mount | grep -E "^/dev/sd[a-z][0-9]+" | grep -E "$MEDIA_DIR|/mnt" | grep -v " / " || true)
    MOUNTED_COUNT=$(echo "$MOUNTED_USB" | grep -v "^$" | wc -l)
    
    if [ "$MOUNTED_COUNT" -gt 0 ]; then
        log "Found $MOUNTED_COUNT USB device(s) mounted:"
        echo "$MOUNTED_USB" | while read line; do
            if [ -n "$line" ]; then
                log "  $line"
            fi
        done
        
        # Check if they're accessible
        echo "$MOUNTED_USB" | while read mount_line; do
            MOUNT_POINT=$(echo "$mount_line" | awk '{print $3}')
            if [ -n "$MOUNT_POINT" ] && [ -d "$MOUNT_POINT" ]; then
                # Check if bot user can access it
                if sudo -u bot test -w "$MOUNT_POINT" 2>/dev/null; then
                    log "  ✓ $MOUNT_POINT is writable by bot user"
                else
                    log "  ⚠ $MOUNT_POINT is NOT writable by bot user"
                fi
            fi
        done
        
        return 0
    else
        log "No USB devices currently mounted (this is normal if no USB drive is inserted)"
        return 0
    fi
}

# Main execution
main() {
    log "=== USB Detection Script Started ==="
    
    # Ensure media directories exist
    ensure_media_directories || {
        log "ERROR: Failed to ensure media directories"
        exit 1
    }
    
    # Fix permissions on any existing USB mounts
    if ! fix_existing_usb_mounts; then
        log_error "Failed to fix some USB mount permissions, but continuing..."
    fi
    
    # Verify USB detection
    if ! verify_usb_detection; then
        log_warning "USB verification encountered issues"
    fi
    
    log "=== USB Detection Script Completed ==="
}

# Run main function with error handling
if ! main; then
    log "ERROR: USB detection script failed"
    exit 1
fi

exit 0

