#!/bin/bash
# Setup script for EtherCAT Python virtual environment

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
VENV_DIR="$PROJECT_ROOT/venv_ethercat"

echo "Setting up EtherCAT Python virtual environment..."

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

# Create virtual environment
if [ -d "$VENV_DIR" ]; then
    echo "Virtual environment already exists at $VENV_DIR"
    echo "Removing old virtual environment..."
    rm -rf "$VENV_DIR"
fi

echo "Creating virtual environment at $VENV_DIR..."
python3 -m venv "$VENV_DIR"

# Activate virtual environment
echo "Activating virtual environment..."
source "$VENV_DIR/bin/activate"

# Upgrade pip
echo "Upgrading pip..."
pip install --upgrade pip

# Install pysoem
echo "Installing pysoem..."
pip install pysoem

# Verify installation
echo ""
echo "Verifying pysoem installation..."
python3 -c "import pysoem; print(f'✅ pysoem {pysoem.__version__ if hasattr(pysoem, \"__version__\") else \"installed\"}')" || {
    echo "❌ Failed to import pysoem"
    exit 1
}

echo ""
echo "✅ EtherCAT virtual environment setup complete!"
echo ""
echo "Virtual environment location: $VENV_DIR"
echo ""
echo "To activate manually:"
echo "  source $VENV_DIR/bin/activate"
echo ""
echo "The application will automatically use this virtual environment."

