#!/bin/bash
# Start application script - hides desktop and shows only application GUI

# Wait for X server to be ready
for i in {1..30}; do
    xset q >/dev/null 2>&1 && break
    sleep 1
done

# Hide desktop components immediately
export DISPLAY=${DISPLAY:-:0}
pkill -x lxpanel 2>/dev/null || true
pkill -x pcmanfm 2>/dev/null || true
pkill -f "lxsession.*openbox" 2>/dev/null || true
pkill -x lxpolkit 2>/dev/null || true

# Set black background (no desktop visible)
xsetroot -solid black

# Disable screen blanking and power saving
xset s off
xset -dpms
xset s noblank

# Hide cursor completely
unclutter -idle 0.1 -root -noevents 2>/dev/null || true

# Hide any remaining desktop windows using xdotool if available
if command -v xdotool >/dev/null 2>&1; then
    # Hide desktop panels and file managers
    xdotool search --class "lxpanel" windowunmap 2>/dev/null || true
    xdotool search --class "pcmanfm" windowunmap 2>/dev/null || true
    xdotool search --class "Desktop" windowunmap 2>/dev/null || true
fi

# Launch the application
cd /home/bot/Air_Leakage_Test
exec npm run start:prod

