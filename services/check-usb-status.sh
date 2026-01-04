#!/bin/bash
# USB Status Check Script for Air Leakage Test System
# This script periodically checks USB device status and logs it
# Called by usb-check.service every 30 seconds

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_TAG="usb-check"
LOG_FILE="/var/log/air-leakage-usb-check.log"

# Logging function
log() {
    local level="${2:-INFO}"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] [$level] $*" | tee -a "$LOG_FILE" 2>/dev/null || true
    logger -t "$LOG_TAG" "$*" 2>/dev/null || true
}

# Function to check USB device status
check_usb_status() {
    local status_summary=""
    local device_count=0
    local mounted_count=0
    local writable_count=0
    
    # Check for USB block devices
    if command -v lsblk >/dev/null 2>&1; then
        # Find USB block devices
        local usb_devices=$(lsblk -rno NAME,TYPE,MOUNTPOINT,RM 2>/dev/null | grep -E "disk|part" | grep "1$" | awk '{print $1}' || echo "")
        
        if [ -n "$usb_devices" ]; then
            device_count=$(echo "$usb_devices" | wc -l)
            
            # Check each device
            echo "$usb_devices" | while read -r device; do
                if [ -z "$device" ]; then
                    continue
                fi
                
                # Check if device is mounted
                local mount_point=$(findmnt -n -o TARGET "/dev/$device" 2>/dev/null || echo "")
                if [ -n "$mount_point" ]; then
                    mounted_count=$((mounted_count + 1))
                    
                    # Check if mount point is writable
                    if [ -w "$mount_point" ] 2>/dev/null; then
                        writable_count=$((writable_count + 1))
                        log "USB device /dev/$device mounted at $mount_point (writable)"
                    else
                        log "USB device /dev/$device mounted at $mount_point (read-only or not writable)"
                    fi
                else
                    log "USB device /dev/$device detected but not mounted"
                fi
            done
        fi
    fi
    
    # Check for USB printers
    local printer_count=0
    if [ -d "/dev/usb" ]; then
        printer_count=$(ls -1 /dev/usb/lp* 2>/dev/null | wc -l || echo "0")
        if [ "$printer_count" -gt 0 ]; then
            log "USB printers detected: $printer_count"
        fi
    fi
    
    # Summary
    status_summary="USB Status: $device_count device(s) detected, $mounted_count mounted, $writable_count writable, $printer_count printer(s)"
    log "$status_summary"
    
    # Check if application service is running
    if systemctl is-active --quiet air-leakage-test.service 2>/dev/null; then
        log "Application service is running"
    else
        log "WARNING: Application service is not running" "WARN"
    fi
    
    return 0
}

# Function to verify USB detection script exists
verify_dependencies() {
    local detect_script="$SCRIPT_DIR/../scripts/detect-usb-devices.sh"
    
    if [ ! -f "$detect_script" ]; then
        log "WARNING: detect-usb-devices.sh not found at $detect_script" "WARN"
        return 1
    fi
    
    if [ ! -x "$detect_script" ]; then
        log "WARNING: detect-usb-devices.sh is not executable" "WARN"
        return 1
    fi
    
    return 0
}

# Main execution
main() {
    log "=== USB Status Check Started ==="
    
    # Verify dependencies
    if ! verify_dependencies; then
        log "ERROR: Dependencies not met, but continuing with status check" "ERROR"
    fi
    
    # Check USB status
    if ! check_usb_status; then
        log "ERROR: USB status check failed" "ERROR"
        exit 1
    fi
    
    log "=== USB Status Check Completed ==="
    return 0
}

# Handle script execution
if [ "${BASH_SOURCE[0]}" = "${0}" ]; then
    # Script is being executed directly
    main "$@"
else
    # Script is being sourced
    log "Script sourced, USB check functionality available"
fi

exit 0
