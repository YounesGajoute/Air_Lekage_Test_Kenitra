#!/bin/bash
# Fix all script permissions needed for production application
# This ensures all scripts are executable and have proper permissions

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_ROOT"

echo "============================================================"
echo "Fixing All Script Permissions for Production"
echo "============================================================"
echo ""

# Function to make file executable
make_executable() {
    local file="$1"
    if [ -f "$file" ]; then
        chmod +x "$file"
        echo "✓ Made executable: $file"
    else
        echo "⚠️  File not found: $file"
    fi
}

# Function to check and fix permissions
check_and_fix() {
    local file="$1"
    if [ -f "$file" ]; then
        if [ ! -x "$file" ]; then
            chmod +x "$file"
            echo "✓ Fixed: $file"
        else
            echo "✓ Already executable: $file"
        fi
    fi
}

echo "1. Fixing scripts in scripts/ directory..."
echo "-------------------------------------------"
# All shell scripts in scripts/
find "$PROJECT_ROOT/scripts" -type f -name "*.sh" -exec chmod +x {} \;
find "$PROJECT_ROOT/scripts" -type f -name "*.py" -exec chmod +x {} \;
echo "✓ Fixed all .sh and .py files in scripts/"

echo ""
echo "2. Fixing scripts in services/ directory..."
echo "-------------------------------------------"
# All shell scripts in services/
find "$PROJECT_ROOT/services" -type f -name "*.sh" -exec chmod +x {} \;
find "$PROJECT_ROOT/services" -type f -name "*.py" -exec chmod +x {} \;
echo "✓ Fixed all .sh and .py files in services/"

echo ""
echo "3. Fixing scripts in dist/scripts/ directory..."
echo "-------------------------------------------"
# All scripts in dist/scripts/ (copied during build)
if [ -d "$PROJECT_ROOT/dist/scripts" ]; then
    find "$PROJECT_ROOT/dist/scripts" -type f -name "*.sh" -exec chmod +x {} \;
    find "$PROJECT_ROOT/dist/scripts" -type f -name "*.py" -exec chmod +x {} \;
    echo "✓ Fixed all .sh and .py files in dist/scripts/"
else
    echo "⚠️  dist/scripts/ not found (run 'npm run build:main' first)"
fi

echo ""
echo "4. Fixing critical service scripts..."
echo "-------------------------------------------"
# Scripts directly referenced in systemd service
make_executable "$PROJECT_ROOT/services/health-check.sh"
make_executable "$PROJECT_ROOT/services/wait-and-quit-plymouth.sh"
make_executable "$PROJECT_ROOT/scripts/start-kiosk-prod.sh"
make_executable "$PROJECT_ROOT/scripts/start-prod.sh"
make_executable "$PROJECT_ROOT/scripts/start-kiosk-dev.sh"
make_executable "$PROJECT_ROOT/scripts/start-dev.sh"

echo ""
echo "5. Fixing hardware control scripts..."
echo "-------------------------------------------"
# EtherCAT and GPIO scripts
make_executable "$PROJECT_ROOT/scripts/ethercat_bridge.py"
make_executable "$PROJECT_ROOT/scripts/ethercat_bridge_sudo.sh"
make_executable "$PROJECT_ROOT/scripts/ethercat_python_wrapper.sh"
make_executable "$PROJECT_ROOT/scripts/gpio_bridge.py"
make_executable "$PROJECT_ROOT/scripts/gpio_manager.py"
make_executable "$PROJECT_ROOT/scripts/setup_ethercat_permissions.sh"
make_executable "$PROJECT_ROOT/scripts/setup_ethercat_venv.sh"

# Copy to dist if it exists
if [ -d "$PROJECT_ROOT/dist/scripts" ]; then
    make_executable "$PROJECT_ROOT/dist/scripts/ethercat_bridge.py"
    make_executable "$PROJECT_ROOT/dist/scripts/ethercat_bridge_sudo.sh"
    make_executable "$PROJECT_ROOT/dist/scripts/gpio_bridge.py"
    make_executable "$PROJECT_ROOT/dist/scripts/gpio_manager.py"
fi

echo ""
echo "6. Fixing printer scripts..."
echo "-------------------------------------------"
make_executable "$PROJECT_ROOT/scripts/setup_printer_permissions.sh"
make_executable "$PROJECT_ROOT/scripts/fix-printer-device.sh"
make_executable "$PROJECT_ROOT/scripts/check_printer_permissions.sh"

if [ -d "$PROJECT_ROOT/dist/scripts" ]; then
    make_executable "$PROJECT_ROOT/dist/scripts/setup_printer_permissions.sh"
    make_executable "$PROJECT_ROOT/dist/scripts/fix-printer-device.sh"
fi

echo ""
echo "7. Fixing USB and device scripts..."
echo "-------------------------------------------"
make_executable "$PROJECT_ROOT/services/device-path-validation.sh"
make_executable "$PROJECT_ROOT/services/usb-mount-handler.sh"
make_executable "$PROJECT_ROOT/services/fix-usb-permissions.sh"
make_executable "$PROJECT_ROOT/services/hwclock-restore-wrapper.sh"
make_executable "$PROJECT_ROOT/services/hwclock-save-wrapper.sh"

echo ""
echo "8. Fixing setup and utility scripts..."
echo "-------------------------------------------"
make_executable "$PROJECT_ROOT/scripts/setup_python_dependencies.sh"
make_executable "$PROJECT_ROOT/scripts/setup_udev_rules.sh"
make_executable "$PROJECT_ROOT/scripts/check_udev_rules.sh"
make_executable "$PROJECT_ROOT/scripts/generate-config-constants.js"

if [ -d "$PROJECT_ROOT/dist/scripts" ]; then
    make_executable "$PROJECT_ROOT/dist/scripts/setup_udev_rules.sh"
fi

echo ""
echo "9. Verifying critical scripts are executable..."
echo "-------------------------------------------"
CRITICAL_SCRIPTS=(
    "$PROJECT_ROOT/services/health-check.sh"
    "$PROJECT_ROOT/services/wait-and-quit-plymouth.sh"
    "$PROJECT_ROOT/scripts/start-kiosk-prod.sh"
    "$PROJECT_ROOT/scripts/ethercat_bridge.py"
    "$PROJECT_ROOT/scripts/gpio_bridge.py"
)

ALL_OK=true
for script in "${CRITICAL_SCRIPTS[@]}"; do
    if [ -f "$script" ]; then
        if [ -x "$script" ]; then
            echo "✓ $script"
        else
            echo "❌ NOT EXECUTABLE: $script"
            chmod +x "$script"
            echo "  → Fixed!"
            ALL_OK=false
        fi
    else
        echo "⚠️  NOT FOUND: $script"
    fi
done

echo ""
echo "============================================================"
if [ "$ALL_OK" = true ]; then
    echo "✅ All script permissions fixed successfully!"
else
    echo "✅ Script permissions fixed (some were missing)"
fi
echo "============================================================"
echo ""
echo "Summary:"
echo "  - All .sh and .py files in scripts/ are executable"
echo "  - All .sh and .py files in services/ are executable"
echo "  - All .sh and .py files in dist/scripts/ are executable"
echo "  - Critical service scripts are executable"
echo ""
echo "Next steps:"
echo "  1. Rebuild if needed: npm run build:main"
echo "  2. Restart service: sudo systemctl restart air-leakage-test.service"
echo ""

