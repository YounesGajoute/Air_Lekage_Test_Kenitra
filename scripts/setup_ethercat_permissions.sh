#!/bin/bash
# Setup EtherCAT permissions for Python bridge
# This sets capabilities on the Python executable to allow raw socket access

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_ROOT"

echo "============================================================"
echo "EtherCAT Permissions Setup"
echo "============================================================"
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then 
    echo "⚠️  This script must be run with sudo"
    echo "   Usage: sudo bash scripts/setup_ethercat_permissions.sh"
    exit 1
fi

# Check if venv exists
if [ ! -f "venv_ethercat/bin/python3" ]; then
    echo "❌ Virtual environment not found at venv_ethercat/bin/python3"
    echo "   Please run: ./scripts/setup_ethercat_venv.sh first"
    exit 1
fi

PYTHON_PATH="$PROJECT_ROOT/venv_ethercat/bin/python3"

# Resolve symlink to actual executable
if [ -L "$PYTHON_PATH" ]; then
    ACTUAL_PYTHON=$(readlink -f "$PYTHON_PATH")
    echo "Python executable is a symlink:"
    echo "  Symlink: $PYTHON_PATH"
    echo "  Target:  $ACTUAL_PYTHON"
    PYTHON_PATH="$ACTUAL_PYTHON"
else
    echo "Python executable: $PYTHON_PATH"
fi

echo ""
echo "Setting capabilities on Python executable..."
echo "  Path: $PYTHON_PATH"

# Verify the file exists and is executable
if [ ! -f "$PYTHON_PATH" ]; then
    echo "❌ Python executable not found: $PYTHON_PATH"
    exit 1
fi

if [ ! -x "$PYTHON_PATH" ]; then
    echo "❌ Python executable is not executable: $PYTHON_PATH"
    exit 1
fi

# Set capabilities for raw socket access on Python executable
setcap cap_net_raw+ep "$PYTHON_PATH"

if [ $? -eq 0 ]; then
    echo "✅ Capabilities set on Python executable"
    echo ""
    echo "Verifying Python capabilities..."
    getcap "$PYTHON_PATH"
    echo ""
    
    # Also set capabilities on wrapper scripts if they exist (both source and dist)
    WRAPPER_SCRIPTS=(
        "$PROJECT_ROOT/scripts/ethercat_python_wrapper.sh"
        "$PROJECT_ROOT/dist/scripts/ethercat_python_wrapper.sh"
    )
    
    for WRAPPER_SCRIPT in "${WRAPPER_SCRIPTS[@]}"; do
        if [ -f "$WRAPPER_SCRIPT" ]; then
            echo "Setting capabilities on wrapper script: $(basename "$WRAPPER_SCRIPT")"
            setcap cap_net_raw+ep "$WRAPPER_SCRIPT"
            if [ $? -eq 0 ]; then
                echo "✅ Capabilities set on wrapper script: $WRAPPER_SCRIPT"
                getcap "$WRAPPER_SCRIPT"
            else
                echo "⚠️  Could not set capabilities on wrapper script: $WRAPPER_SCRIPT"
            fi
        fi
    done
    echo ""
    
    echo "✅ EtherCAT permissions configured"
    echo ""
    echo "The Python bridge can now access EtherCAT interfaces without sudo."
    echo ""
    if [ -L "$PROJECT_ROOT/venv_ethercat/bin/python3" ]; then
        echo "⚠️  Note: Capabilities were set on the system Python executable"
        echo "   ($PYTHON_PATH)"
        echo "   This is safe and allows EtherCAT access for all Python processes."
    fi
    echo ""
    echo "Note: Capabilities need to be set again after Python updates."
else
    echo "❌ Failed to set capabilities"
    echo "   Make sure you're running with sudo"
    echo "   If the error persists, check that the file exists and is executable"
    exit 1
fi

