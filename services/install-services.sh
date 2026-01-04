#!/bin/bash
# Quick script to install/update Air Leakage Test services
# This installs the updated services with all improvements

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
SERVICES_DIR="$SCRIPT_DIR"
SYSTEMD_DIR="/etc/systemd/system"

echo "================================================================"
echo "Installing/Updating Air Leakage Test Services"
echo "================================================================"
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "This script must be run as root (use sudo)"
    exit 1
fi

cd "$PROJECT_ROOT"

# Install arduino-uart.service
echo "Installing arduino-uart.service..."
if [ -f "$SERVICES_DIR/arduino-uart.service" ]; then
    cp "$SERVICES_DIR/arduino-uart.service" "$SYSTEMD_DIR/"
    echo "✓ arduino-uart.service installed"
else
    echo "⚠ Warning: arduino-uart.service not found"
fi

# Install usb-monitor.service
echo "Installing usb-monitor.service..."
if [ -f "$SERVICES_DIR/usb-monitor.service" ]; then
    cp "$SERVICES_DIR/usb-monitor.service" "$SYSTEMD_DIR/"
    echo "✓ usb-monitor.service installed"
else
    echo "⚠ Warning: usb-monitor.service not found"
fi

# Install hwclock services for RTC save/restore
echo "Installing/updating RTC hwclock services..."
if [ -f "$SERVICES_DIR/hwclock-restore.service" ]; then
    cp "$SERVICES_DIR/hwclock-restore.service" "$SYSTEMD_DIR/"
    echo "✓ hwclock-restore.service installed/updated"
else
    echo "⚠ Warning: hwclock-restore.service not found"
fi

if [ -f "$SERVICES_DIR/hwclock-save.service" ]; then
    cp "$SERVICES_DIR/hwclock-save.service" "$SYSTEMD_DIR/"
    echo "✓ hwclock-save.service installed/updated"
else
    echo "⚠ Warning: hwclock-save.service not found"
fi

# Ensure RTC wrapper scripts are executable (they're already in the right location)
echo "Ensuring RTC wrapper scripts are executable..."
if [ -f "$SERVICES_DIR/hwclock-restore-wrapper.sh" ]; then
    chmod +x "$SERVICES_DIR/hwclock-restore-wrapper.sh"
    echo "✓ hwclock-restore-wrapper.sh is executable"
else
    echo "⚠ Warning: hwclock-restore-wrapper.sh not found"
fi

if [ -f "$SERVICES_DIR/hwclock-save-wrapper.sh" ]; then
    chmod +x "$SERVICES_DIR/hwclock-save-wrapper.sh"
    echo "✓ hwclock-save-wrapper.sh is executable"
else
    echo "⚠ Warning: hwclock-save-wrapper.sh not found"
fi

# Disable fake-hwclock if it exists (conflicts with real RTC)
if systemctl list-unit-files | grep -q "fake-hwclock.service"; then
    if systemctl is-enabled fake-hwclock.service >/dev/null 2>&1; then
        systemctl stop fake-hwclock.service 2>/dev/null || true
        systemctl disable fake-hwclock.service
        echo "✓ fake-hwclock.service disabled (conflicts with real RTC)"
    fi
fi

# Install device-path-validation.sh
echo "Installing device-path-validation.sh..."
if [ -f "$SERVICES_DIR/device-path-validation.sh" ]; then
    cp "$SERVICES_DIR/device-path-validation.sh" /usr/local/bin/
    chmod +x /usr/local/bin/device-path-validation.sh
    echo "✓ device-path-validation.sh installed"
else
    echo "⚠ Warning: device-path-validation.sh not found"
fi

# Install udev rules
echo ""
echo "Installing udev rules..."
UDEV_RULES_DIR="/etc/udev/rules.d"

# Install Arduino UART rules
if [ -f "$SERVICES_DIR/99-arduino-uart.rules" ]; then
    cp "$SERVICES_DIR/99-arduino-uart.rules" "$UDEV_RULES_DIR/"
    echo "✓ 99-arduino-uart.rules installed"
else
    echo "⚠ Warning: 99-arduino-uart.rules not found"
fi

# Install USB storage systemd rules
if [ -f "$SERVICES_DIR/99-usb-storage-systemd.rules" ]; then
    cp "$SERVICES_DIR/99-usb-storage-systemd.rules" "$UDEV_RULES_DIR/"
    echo "✓ 99-usb-storage-systemd.rules installed"
else
    echo "⚠ Warning: 99-usb-storage-systemd.rules not found"
fi

# Disable legacy USB rules if they exist
if [ -f "$UDEV_RULES_DIR/99-usb-air-leakage-test.rules" ]; then
    if [ ! -f "$UDEV_RULES_DIR/99-usb-air-leakage-test.rules.disabled" ]; then
        mv "$UDEV_RULES_DIR/99-usb-air-leakage-test.rules" "$UDEV_RULES_DIR/99-usb-air-leakage-test.rules.disabled"
        echo "✓ Disabled legacy 99-usb-air-leakage-test.rules (conflicts with systemd rules)"
    fi
fi

# Reload udev rules
echo "Reloading udev rules..."
udevadm control --reload-rules
udevadm trigger --subsystem-match=block --subsystem-match=usbmisc
echo "✓ Udev rules reloaded"

# Reload systemd
echo ""
echo "Reloading systemd..."
systemctl daemon-reload
echo "✓ Systemd daemon reloaded"

# Enable services
echo ""
echo "Enabling services for boot..."
if systemctl list-unit-files | grep -q "arduino-uart.service"; then
    systemctl enable arduino-uart.service
    echo "✓ arduino-uart.service enabled"
fi

if systemctl list-unit-files | grep -q "usb-monitor.service"; then
    systemctl enable usb-monitor.service
    echo "✓ usb-monitor.service enabled"
fi

if systemctl list-unit-files | grep -q "hwclock-restore.service"; then
    systemctl enable hwclock-restore.service
    echo "✓ hwclock-restore.service enabled"
fi

if systemctl list-unit-files | grep -q "hwclock-save.service"; then
    systemctl enable hwclock-save.service
    echo "✓ hwclock-save.service enabled"
fi

# Install main application service (if not already installed)
echo ""
echo "Installing main application service..."
if [ -f "$SERVICES_DIR/air-leakage-test.service" ]; then
    cp "$SERVICES_DIR/air-leakage-test.service" "$SYSTEMD_DIR/"
    echo "✓ air-leakage-test.service installed"
else
    echo "⚠ Warning: air-leakage-test.service not found"
fi

# Install boot splash service
echo "Installing boot splash service..."
if [ -f "$SERVICES_DIR/boot-splash.service" ]; then
    cp "$SERVICES_DIR/boot-splash.service" "$SYSTEMD_DIR/"
    echo "✓ boot-splash.service installed"
else
    echo "⚠ Warning: boot-splash.service not found"
fi

# Install hide-desktop service (prevents desktop from showing between splash and app)
echo "Installing hide-desktop service..."
if [ -f "$SERVICES_DIR/hide-desktop.service" ]; then
    cp "$SERVICES_DIR/hide-desktop.service" "$SYSTEMD_DIR/"
    echo "✓ hide-desktop.service installed"
else
    echo "⚠ Warning: hide-desktop.service not found"
fi

# Install USB template services (event-driven)
echo "Installing USB template services..."
if [ -f "$SERVICES_DIR/usb-storage@.service" ]; then
    cp "$SERVICES_DIR/usb-storage@.service" "$SYSTEMD_DIR/"
    echo "✓ usb-storage@.service installed"
fi

if [ -f "$SERVICES_DIR/usb-printer@.service" ]; then
    cp "$SERVICES_DIR/usb-printer@.service" "$SYSTEMD_DIR/"
    echo "✓ usb-printer@.service installed"
fi

# Install USB mount handler script
echo "Installing USB mount handler script..."
if [ -f "$SERVICES_DIR/usb-mount-handler.sh" ]; then
    cp "$SERVICES_DIR/usb-mount-handler.sh" /usr/local/bin/
    chmod +x /usr/local/bin/usb-mount-handler.sh
    echo "✓ usb-mount-handler.sh installed"
else
    echo "⚠ Warning: usb-mount-handler.sh not found"
fi

# Install USB permissions fix script
echo "Installing USB permissions fix script..."
if [ -f "$SERVICES_DIR/fix-usb-permissions.sh" ]; then
    cp "$SERVICES_DIR/fix-usb-permissions.sh" /usr/local/bin/
    chmod +x /usr/local/bin/fix-usb-permissions.sh
    echo "✓ fix-usb-permissions.sh installed"
else
    echo "⚠ Warning: fix-usb-permissions.sh not found"
fi

# Install set-time service (for system time setting without sudo)
echo "Installing set-time service..."
if [ -f "$SERVICES_DIR/set-time@.service" ]; then
    cp "$SERVICES_DIR/set-time@.service" "$SYSTEMD_DIR/"
    chmod 644 "$SYSTEMD_DIR/set-time@.service"
    echo "✓ set-time@.service installed"
else
    echo "⚠ Warning: set-time@.service not found"
fi

# Note: set-time.service (non-template) is deprecated - use set-time@.service instead
# system-time-set.service is also deprecated (has template syntax issues)

# Install usb-check.service (optional periodic USB monitoring)
echo "Installing usb-check.service (optional)..."
if [ -f "$SERVICES_DIR/usb-check.service" ]; then
    cp "$SERVICES_DIR/usb-check.service" "$SYSTEMD_DIR/"
    chmod 644 "$SYSTEMD_DIR/usb-check.service"
    echo "✓ usb-check.service installed (optional - can be enabled if needed)"
    # Don't enable by default - it's optional
else
    echo "⚠ Warning: usb-check.service not found"
fi

# Install polkit rule for set-time service
echo "Installing polkit rule for set-time service..."
POLKIT_DIR="/etc/polkit-1/rules.d"
if [ -f "$SERVICES_DIR/10-set-time-service.rules" ]; then
    cp "$SERVICES_DIR/10-set-time-service.rules" "$POLKIT_DIR/"
    chmod 644 "$POLKIT_DIR/10-set-time-service.rules"
    echo "✓ 10-set-time-service.rules installed"
    # Restart polkit to load new rules
    systemctl restart polkit.service 2>/dev/null || systemctl restart polkit 2>/dev/null || true
    echo "✓ Polkit reloaded"
else
    echo "⚠ Warning: 10-set-time-service.rules not found"
fi

# Reload systemd again for new services
systemctl daemon-reload
echo "✓ Systemd daemon reloaded"

# Enable main application service
if systemctl list-unit-files | grep -q "air-leakage-test.service"; then
    systemctl enable air-leakage-test.service
    echo "✓ air-leakage-test.service enabled"
fi

# Enable boot splash service
if systemctl list-unit-files | grep -q "boot-splash.service"; then
    systemctl enable boot-splash.service
    echo "✓ boot-splash.service enabled"
fi

# Enable hide-desktop service
if systemctl list-unit-files | grep -q "hide-desktop.service"; then
    systemctl enable hide-desktop.service
    echo "✓ hide-desktop.service enabled"
fi

# Disable old early-splash service if it exists (replaced by boot-splash.service)
if systemctl list-unit-files | grep -q "air-leakage-early-splash.service"; then
    systemctl disable air-leakage-early-splash.service 2>/dev/null || true
    echo "✓ air-leakage-early-splash.service disabled (replaced by boot-splash.service)"
fi

echo ""
echo "================================================================"
echo "✓ All services and udev rules installed and enabled successfully!"
echo "================================================================"
echo ""
echo "Installed components:"
echo "  ✓ arduino-uart.service"
echo "  ✓ usb-monitor.service"
echo "  ✓ hwclock-restore.service (RTC time restore at boot)"
echo "  ✓ hwclock-restore-wrapper.sh (RTC restore with error handling)"
echo "  ✓ hwclock-save.service (RTC time save on shutdown)"
echo "  ✓ hwclock-save-wrapper.sh (RTC save with retry logic)"
echo "  ✓ air-leakage-test.service (main application)"
echo "  ✓ boot-splash.service (boot logo)"
echo "  ✓ hide-desktop.service (prevents desktop from showing)"
echo "  ✓ usb-storage@.service (event-driven USB storage)"
echo "  ✓ usb-printer@.service (event-driven USB printer)"
echo "  ✓ set-time@.service (system time setting without sudo)"
echo "  ✓ 10-set-time-service.rules (polkit authorization)"
echo "  ✓ usb-check.service (optional periodic USB monitoring)"
echo "  ✓ 99-arduino-uart.rules"
echo "  ✓ 99-usb-storage-systemd.rules"
echo "  ✓ device-path-validation.sh"
echo "  ✓ usb-mount-handler.sh"
echo "  ✓ fix-usb-permissions.sh"
echo ""
echo "Service status:"
systemctl status arduino-uart.service --no-pager -l | head -3 || true
systemctl status usb-monitor.service --no-pager -l | head -3 || true
systemctl status air-leakage-test.service --no-pager -l | head -3 || true
echo ""
echo "Udev rules status:"
ls -la /etc/udev/rules.d/99-* | grep -E "arduino|usb" || true
echo ""
echo "Next steps:"
echo "  1. Setup splash screen requirements: sudo bash /home/bot/Air_Leakage_Test/services/setup-splash-requirements.sh"
echo "  2. Verify logo file exists: ls -la /home/bot/Air_Leakage_Test/logo.png"
echo "  3. Test services: sudo systemctl restart air-leakage-test.service"
echo "  4. Test set-time service: sudo -u bot systemctl start set-time@\$(date +\"%Y-%m-%d_%H:%M:%S\")"
echo "  5. Verify RTC services: /home/bot/Air_Leakage_Test/services/verify-rtc-status.sh"
echo "  6. Reboot to test full boot sequence: sudo reboot"
echo ""
echo "To test services:"
echo "  sudo systemctl restart arduino-uart.service"
echo "  sudo systemctl restart usb-monitor.service"
echo "  sudo systemctl restart air-leakage-test.service"
echo "  sudo journalctl -u air-leakage-test.service -f"
echo ""
echo "To test udev rules:"
echo "  # Monitor udev events"
echo "  sudo udevadm monitor"
echo "  # Trigger udev rules (plug/unplug USB device)"
echo "  sudo udevadm trigger --subsystem-match=block"
echo ""
