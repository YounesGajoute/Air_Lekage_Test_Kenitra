#!/bin/bash
# Check if printer permissions are set up correctly
# This script is run during build to verify permissions setup

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_ROOT"

# Get current user
CURRENT_USER="${USER:-$(whoami)}"

# Check if user is in lp group
if id -nG "$CURRENT_USER" 2>/dev/null | grep -qw "lp"; then
    echo "✓ User '$CURRENT_USER' is in the 'lp' group"
    IN_LP_GROUP=true
else
    echo "⚠️  User '$CURRENT_USER' is NOT in the 'lp' group"
    IN_LP_GROUP=false
fi

# Check if udev rule exists
UDEV_RULE="/etc/udev/rules.d/99-usb-printer-permissions.rules"
if [ -f "$UDEV_RULE" ]; then
    echo "✓ Printer udev rule exists: $UDEV_RULE"
    UDEV_RULE_EXISTS=true
else
    echo "⚠️  Printer udev rule not found: $UDEV_RULE"
    UDEV_RULE_EXISTS=false
fi

# Check permissions on existing printer devices
PRINTER_PATHS=("/dev/usb/lp0" "/dev/usb/lp1" "/dev/usblp0" "/dev/usblp1")
FOUND_DEVICE=false

for path in "${PRINTER_PATHS[@]}"; do
    if [ -c "$path" ]; then
        FOUND_DEVICE=true
        if [ -r "$path" ] && [ -w "$path" ]; then
            echo "✓ Printer device $path is readable and writable"
        else
            echo "⚠️  Printer device $path exists but is not accessible (permission denied)"
        fi
    fi
done

# Summary and instructions
if [ "$IN_LP_GROUP" = "true" ] && [ "$UDEV_RULE_EXISTS" = "true" ]; then
    echo ""
    echo "✅ Printer permissions appear to be configured correctly"
    exit 0
else
    echo ""
    echo "⚠️  Printer permissions may need to be configured"
    echo ""
    echo "To set up printer permissions, run:"
    echo "  sudo bash scripts/setup_printer_permissions.sh"
    echo ""
    echo "Or if the script is in dist:"
    echo "  sudo bash dist/scripts/setup_printer_permissions.sh"
    exit 0  # Don't fail the build, just warn
fi

