#!/bin/bash
# Wrapper script for hwclock restore with proper error handling
# This script restores system time from RTC hardware clock

set -uo pipefail
# Don't use -e flag - we handle errors explicitly and always exit 0

SCRIPT_NAME="hwclock-restore"
LOG_IDENTIFIER="hwclock-restore"

log() {
    local level="$1"
    shift
    echo "[$level] $SCRIPT_NAME: $*" | logger -t "$LOG_IDENTIFIER" -p "user.$level" 2>/dev/null || true
    echo "[$level] $*"
}

log "info" "Starting RTC time restore..."

# Check if RTC device exists
RTC_DEVICE=""
if [ -e /dev/rtc ]; then
    RTC_DEVICE="/dev/rtc"
elif [ -e /dev/rtc0 ]; then
    RTC_DEVICE="/dev/rtc0"
else
    log "warning" "RTC device not found at /dev/rtc or /dev/rtc0"
    log "warning" "Skipping RTC restore - system will use default time or NTP"
    exit 0  # Don't fail boot if RTC not available
fi

log "info" "RTC device found: $RTC_DEVICE"

# Wait a moment for RTC to be fully initialized (if needed)
sleep 0.5

# Try to read RTC time first to verify it's accessible
if ! hwclock -r --rtc="$RTC_DEVICE" >/dev/null 2>&1; then
    log "warning" "Cannot read from RTC device - may not be initialized"
    log "warning" "Skipping RTC restore"
    exit 0  # Don't fail boot
fi

# Restore system time from RTC
log "info" "Restoring system time from RTC (using localtime)..."
if hwclock --hctosys --localtime --rtc="$RTC_DEVICE" 2>&1; then
    RTC_TIME=$(hwclock -r --rtc="$RTC_DEVICE" 2>/dev/null || echo "unknown")
    SYSTEM_TIME=$(date '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo "unknown")
    log "info" "RTC time restored successfully"
    log "info" "RTC time: $RTC_TIME"
    log "info" "System time: $SYSTEM_TIME"
    exit 0
else
    ERROR_CODE=$?
    log "error" "Failed to restore time from RTC (exit code: $ERROR_CODE)"
    log "warning" "System will continue boot with current time"
    # Don't fail boot - allow system to continue
    exit 0
fi
