#!/bin/bash
# Helper script to set system time
# This script is called with the datetime string as argument
# It must be run with sudo permissions

set -e

if [ "$EUID" -ne 0 ]; then 
    echo "Error: This script must be run as root (use sudo)"
    exit 1
fi

INSTANCE_NAME="$1"

if [ -z "$INSTANCE_NAME" ]; then
    echo "Error: No datetime instance name provided"
    exit 1
fi

# Reconstruct datetime by replacing underscores back to spaces
# Systemd instance names can't contain spaces, so we use underscores
DATETIME="${INSTANCE_NAME//_/ }"

# Set system time
date -s "$DATETIME" || {
    echo "Error: Failed to set system time"
    exit 1
}

# Sync to RTC (use --localtime to match hwclock-restore and hwclock-save services)
hwclock -w --localtime || {
    echo "Warning: Failed to sync to RTC, but system time was set"
    exit 0  # Don't fail if hwclock fails
}

echo "Success: System time set to $DATETIME and synced to RTC"

