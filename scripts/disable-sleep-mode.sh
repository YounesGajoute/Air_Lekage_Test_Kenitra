#!/bin/bash
# Disable sleep mode on Raspberry Pi - prevents screen blanking and system sleep

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "================================================================"
echo "Disabling Sleep Mode - Raspberry Pi"
echo "================================================================"
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "❌ This script must be run as root (use sudo)"
    exit 1
fi

# Step 1: Disable systemd sleep targets
echo "Step 1: Disabling systemd sleep targets..."
echo "------------------------------------------------"
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target 2>/dev/null || true
echo "✓ System sleep targets masked"

# Step 2: Configure X11 to prevent screen blanking
echo ""
echo "Step 2: Configuring X11 to prevent screen blanking..."
echo "------------------------------------------------"

# Create X11 configuration to disable DPMS and screen blanking
X11_CONFIG_DIR="/etc/X11/xorg.conf.d"
mkdir -p "$X11_CONFIG_DIR"

cat > "$X11_CONFIG_DIR/99-disable-sleep.conf" <<'EOF'
Section "ServerFlags"
    Option "BlankTime" "0"
    Option "StandbyTime" "0"
    Option "SuspendTime" "0"
    Option "OffTime" "0"
EndSection

Section "Monitor"
    Option "DPMS" "false"
EndSection
EOF
echo "✓ X11 configuration created: $X11_CONFIG_DIR/99-disable-sleep.conf"

# Step 3: Configure LightDM to disable screen blanking
echo ""
echo "Step 3: Configuring LightDM to disable screen blanking..."
echo "------------------------------------------------"

LIGHTDM_CONF="/etc/lightdm/lightdm.conf"
if [ -f "$LIGHTDM_CONF" ]; then
    # Check if xserver-command already exists
    if grep -q "^xserver-command=" "$LIGHTDM_CONF"; then
        # Update existing xserver-command
        sed -i 's|^xserver-command=.*|xserver-command=X -s 0 -dpms|' "$LIGHTDM_CONF"
    else
        # Add xserver-command to [Seat:*] section
        if grep -q "^\[Seat:\*\]" "$LIGHTDM_CONF"; then
            sed -i '/^\[Seat:\*\]/a xserver-command=X -s 0 -dpms' "$LIGHTDM_CONF"
        else
            echo "" >> "$LIGHTDM_CONF"
            echo "[Seat:*]" >> "$LIGHTDM_CONF"
            echo "xserver-command=X -s 0 -dpms" >> "$LIGHTDM_CONF"
        fi
    fi
    echo "✓ LightDM configured to disable screen blanking"
else
    echo "⚠ Warning: LightDM config not found"
fi

# Step 4: Create systemd service to disable sleep on boot
echo ""
echo "Step 4: Creating systemd service to disable sleep..."
echo "------------------------------------------------"

cat > /etc/systemd/system/disable-sleep.service <<'EOF'
[Unit]
Description=Disable Sleep Mode and Screen Blanking
After=graphical.target

[Service]
Type=oneshot
ExecStart=/bin/bash -c 'export DISPLAY=:0; xset s off; xset -dpms; xset s noblank'
RemainAfterExit=yes

[Install]
WantedBy=graphical.target
EOF

systemctl daemon-reload
systemctl enable disable-sleep.service
echo "✓ Systemd service created and enabled"

# Step 5: Add to user's .xprofile (runs when X starts)
echo ""
echo "Step 5: Configuring user .xprofile..."
echo "------------------------------------------------"

USER_HOME="/home/bot"
XPROFILE="$USER_HOME/.xprofile"

# Create or update .xprofile
if [ -f "$XPROFILE" ]; then
    # Remove old sleep prevention commands if they exist
    sed -i '/xset s off/d' "$XPROFILE"
    sed -i '/xset -dpms/d' "$XPROFILE"
    sed -i '/xset s noblank/d' "$XPROFILE"
fi

# Add sleep prevention commands
cat >> "$XPROFILE" <<'XPROFILE_EOF'

# Disable screen blanking and sleep mode
export DISPLAY=:0
xset s off 2>/dev/null || true
xset -dpms 2>/dev/null || true
xset s noblank 2>/dev/null || true
XPROFILE_EOF

chown bot:bot "$XPROFILE" 2>/dev/null || true
chmod 644 "$XPROFILE"
echo "✓ User .xprofile configured"

# Step 6: Add to .xsessionrc (alternative location)
echo ""
echo "Step 6: Configuring .xsessionrc..."
echo "------------------------------------------------"

XSESSIONRC="$USER_HOME/.xsessionrc"
cat > "$XSESSIONRC" <<'XSESSIONRC_EOF'
#!/bin/bash
# Disable screen blanking and sleep mode
export DISPLAY=:0
xset s off 2>/dev/null || true
xset -dpms 2>/dev/null || true
xset s noblank 2>/dev/null || true
XSESSIONRC_EOF

chown bot:bot "$XSESSIONRC" 2>/dev/null || true
chmod 755 "$XSESSIONRC"
echo "✓ .xsessionrc configured"

# Step 7: Apply settings immediately if X is running
echo ""
echo "Step 7: Applying settings immediately (if X is running)..."
echo "------------------------------------------------"

if export DISPLAY=:0 && xset q >/dev/null 2>&1; then
    export DISPLAY=:0
    xset s off 2>/dev/null && echo "  ✓ Screen saver disabled"
    xset -dpms 2>/dev/null && echo "  ✓ DPMS disabled"
    xset s noblank 2>/dev/null && echo "  ✓ Screen blanking disabled"
else
    echo "  ℹ X server not running (settings will apply on next boot/login)"
fi

# Step 8: Disable RPI-specific sleep settings
echo ""
echo "Step 8: Disabling RPI-specific sleep settings..."
echo "------------------------------------------------"

CONFIG_FILE=""
if [ -f /boot/firmware/config.txt ]; then
    CONFIG_FILE="/boot/firmware/config.txt"
elif [ -f /boot/config.txt ]; then
    CONFIG_FILE="/boot/config.txt"
fi

if [ -n "$CONFIG_FILE" ]; then
    # Remove any existing blank_timeout settings
    sed -i '/^blank_timeout=/d' "$CONFIG_FILE" 2>/dev/null || true
    # Add setting to disable blanking
    if ! grep -q "^# Disable screen blanking" "$CONFIG_FILE"; then
        echo "" >> "$CONFIG_FILE"
        echo "# Disable screen blanking" >> "$CONFIG_FILE"
        echo "blank_timeout=0" >> "$CONFIG_FILE"
    fi
    echo "✓ RPI config.txt updated"
else
    echo "⚠ Warning: Could not find config.txt"
fi

echo ""
echo "================================================================"
echo "✅ Sleep mode disabled!"
echo "================================================================"
echo ""
echo "Configuration summary:"
echo "  ✓ System sleep targets masked"
echo "  ✓ X11 screen blanking disabled"
echo "  ✓ LightDM configured to prevent blanking"
echo "  ✓ Systemd service created (runs on boot)"
echo "  ✓ User .xprofile configured"
echo "  ✓ User .xsessionrc configured"
echo "  ✓ RPI config.txt updated"
echo ""
echo "⚠️  REBOOT REQUIRED for all changes to take effect:"
echo "   sudo reboot"
echo ""
echo "After reboot, the Raspberry Pi will never go to sleep or blank the screen."
echo ""

