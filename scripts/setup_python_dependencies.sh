#!/bin/bash
# Setup script for Python dependencies
# Handles externally-managed environment (PEP 668) on modern Linux systems

# Don't exit on error - we want to continue even if some packages fail
set -o pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
VENV_DIR="$PROJECT_ROOT/venv_python"
REQUIREMENTS_FILE="$PROJECT_ROOT/requirements.txt"

echo "=========================================="
echo "Python Dependencies Setup"
echo "=========================================="
echo ""

# Check if python3 is available
if ! command -v python3 &> /dev/null; then
    echo "ERROR: python3 not found. Please install Python 3."
    exit 1
fi

# Check if python3-venv is installed
if ! python3 -m venv --help &> /dev/null; then
    echo "ERROR: python3-venv not available."
    echo "Please install it with: sudo apt-get install python3-venv python3-full"
    exit 1
fi

# Check if requirements.txt exists
if [ ! -f "$REQUIREMENTS_FILE" ]; then
    echo "ERROR: requirements.txt not found at $REQUIREMENTS_FILE"
    exit 1
fi

# Check if EtherCAT venv already exists (we can use that instead)
if [ -d "$PROJECT_ROOT/venv_ethercat" ]; then
    echo "ℹ️  Found existing EtherCAT virtual environment at venv_ethercat"
    read -p "Use existing venv_ethercat? (y/n) [y]: " use_existing
    use_existing=${use_existing:-y}
    
    if [[ "$use_existing" =~ ^[Yy]$ ]]; then
        VENV_DIR="$PROJECT_ROOT/venv_ethercat"
        echo "Using existing virtual environment: $VENV_DIR"
    fi
fi

# Create virtual environment if it doesn't exist
if [ ! -d "$VENV_DIR" ]; then
    echo "Creating virtual environment at $VENV_DIR..."
    python3 -m venv "$VENV_DIR"
    echo "✅ Virtual environment created"
else
    echo "Virtual environment already exists at $VENV_DIR"
fi

# Activate virtual environment
echo ""
echo "Activating virtual environment..."
source "$VENV_DIR/bin/activate"

# Upgrade pip
echo "Upgrading pip..."
pip install --upgrade pip --quiet

# Install requirements
echo ""
echo "Installing Python dependencies from requirements.txt..."
echo ""

# Use pip to install requirements (it will handle platform markers automatically)
pip install -r "$REQUIREMENTS_FILE" || {
    echo ""
    echo "⚠️  Some packages may have failed to install."
    echo "   This is normal for platform-specific packages (e.g., RPi.GPIO on non-ARM systems)"
    echo "   Continuing with verification..."
}

# Verify installations
echo ""
echo "Verifying installations..."
echo ""

# Check pysoem
python3 -c "import pysoem; print(f'✅ pysoem {pysoem.__version__ if hasattr(pysoem, \"__version__\") else \"installed\"}')" 2>/dev/null || {
    echo "⚠️  pysoem not installed (required for EtherCAT mode)"
}

# Check pyserial
python3 -c "import serial; print('✅ pyserial installed')" 2>/dev/null || {
    echo "⚠️  pyserial not installed (required for UART/Arduino mode)"
}

# Check RPi.GPIO
python3 -c "import RPi.GPIO; print('✅ RPi.GPIO installed')" 2>/dev/null || {
    echo "ℹ️  RPi.GPIO not installed (OK if using Raspberry Pi 5 or non-Pi system)"
}

# Check selenium (optional)
python3 -c "import selenium; print('✅ selenium installed')" 2>/dev/null || {
    echo "ℹ️  selenium not installed (optional, only needed for screenshot scripts)"
}

echo ""
echo "=========================================="
echo "✅ Python dependencies setup complete!"
echo "=========================================="
echo ""
echo "Virtual environment location: $VENV_DIR"
echo ""
echo "To activate manually:"
echo "  source $VENV_DIR/bin/activate"
echo ""
echo "To install additional packages:"
echo "  source $VENV_DIR/bin/activate"
echo "  pip install <package-name>"
echo ""
echo "Note: The application scripts should automatically detect and use"
echo "      this virtual environment if it exists."

