#!/bin/bash
# Periodic RTC sync script
# Syncs system time to RTC to minimize time loss during power loss
# This script is called by rtc-sync.timer (systemd timer)

set -uo pipefail

SCRIPT_NAME="rtc-sync-periodic"
LOG_IDENTIFIER="rtc-sync"

log() {
    local level="$1"
    shift
    echo "[$level] $SCRIPT_NAME: $*" | logger -t "$LOG_IDENTIFIER" -p "user.$level" 2>/dev/null || true
    echo "[$level] $*"
}

log "info" "Starting periodic RTC sync..."

# Check if RTC device exists
RTC_DEVICE=""
if [ -e /dev/rtc ]; then
    RTC_DEVICE="/dev/rtc"
elif [ -e /dev/rtc0 ]; then
    RTC_DEVICE="/dev/rtc0"
else
    log "warning" "RTC device not found - skipping sync"
    exit 0
fi

log "info" "RTC device found: $RTC_DEVICE"

# Get current system time
SYSTEM_TIME=$(date '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo "unknown")
log "info" "Current system time: $SYSTEM_TIME"

# Sync system time to RTC
log "info" "Syncing system time to RTC..."
if hwclock --systohc --localtime --rtc="$RTC_DEVICE" 2>&1; then
    RTC_TIME=$(hwclock -r --rtc="$RTC_DEVICE" 2>/dev/null || echo "unknown")
    log "info" "RTC sync successful"
    log "info" "RTC time after sync: $RTC_TIME"
    exit 0
else
    ERROR_CODE=$?
    log "warning" "RTC sync failed (exit code: $ERROR_CODE)"
    # Don't fail - this is a background sync, system continues normally
    exit 0
fi

