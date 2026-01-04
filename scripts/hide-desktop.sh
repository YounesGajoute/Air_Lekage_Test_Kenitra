#!/bin/bash
# Hide desktop environment windows and panels
# Note: X server is already verified by the service before this script runs

export DISPLAY=${DISPLAY:-:0}

# Quick verification that X is ready (should already be ready from service)
# If not ready, exit gracefully without failing
if ! xset q >/dev/null 2>&1; then
    exit 0  # X not ready, but don't fail the service
fi

# Kill desktop components (more comprehensive list)
pkill -x lxpanel 2>/dev/null || true
pkill -x pcmanfm 2>/dev/null || true
pkill -f "lxsession.*openbox" 2>/dev/null || true
pkill -f "openbox.*menu" 2>/dev/null || true
pkill -x lxpolkit 2>/dev/null || true
pkill -x lxqt-panel 2>/dev/null || true
pkill -x xfce4-panel 2>/dev/null || true
pkill -x mate-panel 2>/dev/null || true
# Kill any file manager instances
pkill -x nautilus 2>/dev/null || true
pkill -x thunar 2>/dev/null || true
# Kill desktop background processes
pkill -f "pcmanfm.*--desktop" 2>/dev/null || true
pkill -f "nautilus.*--no-desktop" 2>/dev/null || true

# Hide desktop windows using xdotool if available
if command -v xdotool >/dev/null 2>&1; then
    # Find and hide desktop panels
    xdotool search --class "lxpanel" set_window --overrideredirect 1 2>/dev/null || true
    xdotool search --class "pcmanfm" windowunmap 2>/dev/null || true
fi

# Hide desktop windows using wmctrl if available
if command -v wmctrl >/dev/null 2>&1; then
    # Hide panels and file manager windows
    wmctrl -c "Desktop" 2>/dev/null || true
    wmctrl -c "PCManFM" 2>/dev/null || true
fi

exit 0
