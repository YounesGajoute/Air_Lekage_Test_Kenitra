#!/bin/bash
# USB Device Detection Script for Air Leakage Test System
# This script is called by udev rules and systemd services when USB devices are detected/removed
# It triggers USB device detection and notifies the application

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_TAG="usb-detection"

# Logging function
log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] [$LOG_TAG] $*" | tee -a /var/log/air-leakage-usb.log 2>/dev/null || true
    logger -t "$LOG_TAG" "$*" 2>/dev/null || true
}

# Function to check if USB device is actually mounted
check_usb_mounts() {
    local mounted_devices=0
    
    # Check for mounted USB devices in /media directories
    if command -v findmnt >/dev/null 2>&1; then
        mounted_devices=$(findmnt -n -o TARGET --list | grep -E "^/media/" | wc -l 2>/dev/null || echo "0")
    else
        # Fallback: check /proc/mounts
        mounted_devices=$(grep -E "^/dev/sd[a-z][0-9]+" /proc/mounts 2>/dev/null | grep -E "/media/" | wc -l 2>/dev/null || echo "0")
    fi
    
    # Strip whitespace and ensure it's a valid integer
    mounted_devices=$(echo "$mounted_devices" | tr -d '[:space:]')
    [ -z "$mounted_devices" ] && mounted_devices=0
    
    echo "$mounted_devices"
}

# Function to trigger USB detection in the application
# This can be done by:
# 1. Sending a signal to the application (if it supports it)
# 2. Writing to a notification file
# 3. Using systemd to notify the service
trigger_application_detection() {
    # Method 1: Try to notify via systemd if the service is running
    if systemctl is-active --quiet air-leakage-test.service 2>/dev/null; then
        # Send a signal via systemd to trigger USB re-detection
        # The application should monitor for USB events via udevadm/systemd
        log "Application service is running, USB detection will be handled by event monitoring"
        return 0
    fi
    
    # Method 2: Create a notification file that the application can monitor
    NOTIFY_FILE="/tmp/usb-device-change.notify"
    echo "$(date '+%s')" > "$NOTIFY_FILE" 2>/dev/null || true
    chmod 666 "$NOTIFY_FILE" 2>/dev/null || true
    
    # Method 3: Log the event for application monitoring
    log "USB device change detected - application should re-check USB status"
}

# Main execution
main() {
    local action="${1:-unknown}"
    
    log "USB device event: $action"
    
    # Count current USB mounts
    local mount_count=$(check_usb_mounts)
    # Ensure mount_count is a valid integer
    mount_count=$(echo "$mount_count" | tr -d '[:space:]')
    [ -z "$mount_count" ] && mount_count=0
    [ -z "${mount_count##*[!0-9]*}" ] && mount_count=0  # Check if it's all digits
    log "Currently mounted USB devices: $mount_count"
    
    # List mounted USB devices for debugging
    if [ "$mount_count" -gt 0 ] 2>/dev/null; then
        log "Mounted USB devices:"
        if command -v findmnt >/dev/null 2>&1; then
            findmnt -n -o SOURCE,TARGET --list | grep -E "^/dev/sd[a-z][0-9]+" | grep -E "/media/" | while read -r line; do
                log "  $line"
            done || true
        fi
    fi
    
    # Trigger application detection
    trigger_application_detection
    
    # Clean up stale mount points (optional, handled by udev rules)
    # This is a safety measure in case udev rules don't handle cleanup
    
    log "USB detection script completed"
    return 0
}

# Handle script execution
if [ "${BASH_SOURCE[0]}" = "${0}" ]; then
    # Script is being executed directly
    main "$@"
else
    # Script is being sourced
    log "Script sourced, USB detection functionality available"
fi

exit 0
