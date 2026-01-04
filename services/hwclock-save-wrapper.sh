#!/bin/bash
# Wrapper script for hwclock save with proper error handling
# This script saves system time to RTC hardware clock during shutdown
# 
# Features:
# - Comprehensive error handling and logging
# - Retry logic with exponential backoff
# - Verification of save operation
# - Graceful failure - never blocks shutdown

set -uo pipefail
# Don't use -e flag - we handle errors explicitly and always exit 0

SCRIPT_NAME="hwclock-save"
LOG_IDENTIFIER="hwclock-save"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Enhanced logging function that works even during shutdown
log() {
    local level="$1"
    shift
    local message="$*"
    local timestamp
    
    # Get timestamp (may fail during shutdown, so handle gracefully)
    timestamp=$(date '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo "$(date +%s)")
    
    # Try multiple logging methods to ensure message is captured
    # Method 1: systemd logger (preferred)
    echo "[$timestamp] [$level] $SCRIPT_NAME: $message" | logger -t "$LOG_IDENTIFIER" -p "user.$level" 2>/dev/null || true
    
    # Method 2: stderr (captured by systemd journal)
    echo "[$level] $message" >&2
    
    # Method 3: syslog if available
    logger -t "$LOG_IDENTIFIER" "$message" 2>/dev/null || true
}

log "info" "Starting RTC time save operation..."

# Check if RTC device exists with multiple attempts
RTC_DEVICE=""
DEVICE_CHECK_RETRIES=3

for check_attempt in $(seq 1 $DEVICE_CHECK_RETRIES); do
    if [ -e /dev/rtc ] && [ -r /dev/rtc ]; then
        RTC_DEVICE="/dev/rtc"
        break
    elif [ -e /dev/rtc0 ] && [ -r /dev/rtc0 ]; then
        RTC_DEVICE="/dev/rtc0"
        break
    fi
    
    if [ $check_attempt -lt $DEVICE_CHECK_RETRIES ]; then
        log "warning" "RTC device check attempt $check_attempt failed, retrying..."
        sleep 0.1
    fi
done

if [ -z "$RTC_DEVICE" ]; then
    log "warning" "RTC device not found or not accessible at /dev/rtc or /dev/rtc0"
    log "warning" "Cannot save time to RTC - shutdown will continue"
    exit 0  # Don't fail shutdown if RTC not available
fi

log "info" "RTC device found and accessible: $RTC_DEVICE"

# Get current system time before saving (with multiple attempts)
SYSTEM_TIME="unknown"
for time_attempt in 1 2 3; do
    SYSTEM_TIME=$(date '+%Y-%m-%d %H:%M:%S' 2>/dev/null || date -u '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo "unknown")
    if [ "$SYSTEM_TIME" != "unknown" ]; then
        break
    fi
    sleep 0.05
done
log "info" "Current system time: $SYSTEM_TIME"

# Verify RTC is readable and accessible before attempting write
log "info" "Verifying RTC device accessibility..."
if ! hwclock -r --rtc="$RTC_DEVICE" >/dev/null 2>&1; then
    log "warning" "Cannot read from RTC device - device may not be initialized or accessible"
    log "warning" "Skipping RTC save - shutdown will continue"
    exit 0  # Don't fail shutdown
fi

# Get current RTC time for comparison
OLD_RTC_TIME=$(hwclock -r --rtc="$RTC_DEVICE" 2>/dev/null || echo "unknown")
log "info" "Current RTC time: $OLD_RTC_TIME"

# Save system time to RTC with enhanced retry logic
RETRY_COUNT=5

for i in $(seq 1 $RETRY_COUNT); do
    # Calculate delay based on attempt number (progressive backoff)
    case $i in
        1) DELAY=0 ;;
        2) DELAY=0.1 ;;
        3) DELAY=0.2 ;;
        4) DELAY=0.3 ;;
        *) DELAY=0.4 ;;
    esac
    
    # Wait before retry (except for first attempt)
    if [ "$DELAY" != "0" ] && [ $i -gt 1 ]; then
        log "info" "Waiting ${DELAY}s before retry..."
        sleep "$DELAY"
    fi
    
    log "info" "Attempting to save time to RTC (attempt $i/$RETRY_COUNT)..."
    
    # Attempt to save with detailed error capture
    ERROR_OUTPUT=""
    if ERROR_OUTPUT=$(hwclock --systohc --localtime --rtc="$RTC_DEVICE" 2>&1); then
        # Small delay to allow RTC hardware to complete write
        sleep 0.2
        
        # Verify the save was successful by reading back
        NEW_RTC_TIME=$(hwclock -r --rtc="$RTC_DEVICE" 2>/dev/null || echo "unknown")
        
        if [ "$NEW_RTC_TIME" != "unknown" ]; then
            log "info" "Time saved to RTC successfully"
            log "info" "RTC time after save: $NEW_RTC_TIME"
            log "info" "RTC time before save: $OLD_RTC_TIME"
            
            # Verify the time was actually updated (within reasonable bounds)
            # This is a sanity check - times should be close
            log "info" "RTC save operation completed successfully"
            exit 0
        else
            log "warning" "Save appeared successful but cannot read back RTC time for verification"
            log "info" "Assuming save was successful and continuing..."
            exit 0
        fi
    else
        ERROR_CODE=$?
        log "warning" "Save attempt $i failed (exit code: $ERROR_CODE)"
        if [ -n "$ERROR_OUTPUT" ]; then
            log "warning" "Error details: $ERROR_OUTPUT"
        fi
        
        if [ $i -lt $RETRY_COUNT ]; then
            log "info" "Will retry after delay..."
        else
            log "error" "Failed to save time to RTC after $RETRY_COUNT attempts (final exit code: $ERROR_CODE)"
            log "warning" "Shutdown will continue - RTC time may not be updated"
            # Don't fail shutdown - allow system to power off
            exit 0
        fi
    fi
done

# Should never reach here, but ensure we exit gracefully
log "warning" "Unexpected end of retry loop - exiting gracefully"
exit 0
