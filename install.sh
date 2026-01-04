#!/bin/bash
# install.sh - Installation script for Air Leakage Test System
# Electron Application with EtherCAT Support

echo "============================================================"
echo "Air Leakage Test System - Installation"
echo "EtherCAT Support: XHS_ECT_MD1616_V2.0 Digital I/O Module"
echo "============================================================"
echo ""

# Check if running as root
if [[ $EUID -eq 0 ]]; then
   echo "⚠️  Please run this script as normal user (not root)"
   echo "   The script will use sudo when needed"
   exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# 1. Check and install Node.js
echo -e "${BLUE}1. Checking Node.js...${NC}"
if ! command -v node &> /dev/null; then
    echo "   Node.js not found. Installing..."
    curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
    sudo apt-get install -y nodejs
    echo -e "   ${GREEN}✓${NC} Node.js installed: $(node --version)"
else
    echo -e "   ${GREEN}✓${NC} Node.js already installed: $(node --version)"
fi

# 2. Check Python
echo ""
echo -e "${BLUE}2. Checking Python...${NC}"
if ! command -v python3 &> /dev/null; then
    echo -e "   ${RED}✗${NC} Python 3 not found. Installing..."
    sudo apt-get update
    sudo apt-get install -y python3 python3-venv python3-pip python3-full
    echo -e "   ${GREEN}✓${NC} Python installed: $(python3 --version)"
else
    echo -e "   ${GREEN}✓${NC} Python already installed: $(python3 --version)"
fi

# 3. Install Node.js dependencies
echo ""
echo -e "${BLUE}3. Installing Node.js dependencies...${NC}"
if [ ! -d "node_modules" ]; then
    echo "   Installing root dependencies..."
    npm install
    echo -e "   ${GREEN}✓${NC} Root dependencies installed"
else
    echo -e "   ${GREEN}✓${NC} Root dependencies already installed"
fi

# 4. Install frontend dependencies
echo ""
echo -e "${BLUE}4. Installing frontend dependencies...${NC}"
if [ ! -d "frontend/node_modules" ]; then
    echo "   Installing frontend dependencies..."
    cd frontend
    npm install
    cd ..
    echo -e "   ${GREEN}✓${NC} Frontend dependencies installed"
else
    echo -e "   ${GREEN}✓${NC} Frontend dependencies already installed"
fi

# 5. Setup Python virtual environment for EtherCAT
echo ""
echo -e "${BLUE}5. Setting up Python virtual environment for EtherCAT...${NC}"
if [ -d "venv_ethercat" ]; then
    echo -e "   ${YELLOW}⚠${NC} Virtual environment already exists at venv_ethercat"
    read -p "   Recreate virtual environment? (y/n) [n]: " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        rm -rf venv_ethercat
        bash scripts/setup_ethercat_venv.sh
    else
        echo "   Using existing virtual environment"
        source venv_ethercat/bin/activate
        if python3 -c "import pysoem" 2>/dev/null; then
            echo -e "   ${GREEN}✓${NC} pysoem already installed"
        else
            echo "   Installing pysoem..."
            pip install pysoem
            echo -e "   ${GREEN}✓${NC} pysoem installed"
        fi
        deactivate
    fi
else
    echo "   Creating EtherCAT virtual environment..."
    bash scripts/setup_ethercat_venv.sh
fi

# 6. Install additional Python dependencies (if needed)
echo ""
echo -e "${BLUE}6. Installing additional Python dependencies...${NC}"
if [ -f "requirements.txt" ]; then
    if [ -d "venv_ethercat" ] && [ -f "venv_ethercat/bin/activate" ]; then
        source venv_ethercat/bin/activate
        echo "   Installing from requirements.txt..."
        pip install -r requirements.txt 2>&1 | grep -v "already satisfied" || true
        deactivate
        echo -e "   ${GREEN}✓${NC} Python dependencies installed"
    else
        echo -e "   ${YELLOW}⚠${NC} venv_ethercat not found, skipping requirements.txt installation"
    fi
else
    echo -e "   ${YELLOW}⚠${NC} requirements.txt not found (optional)"
fi

# 7. Setup EtherCAT permissions
echo ""
echo -e "${BLUE}7. Setting up EtherCAT permissions...${NC}"
if [ -f "venv_ethercat/bin/python3" ]; then
    echo "   This requires sudo to set capabilities..."
    sudo bash scripts/setup_ethercat_permissions.sh
    echo -e "   ${GREEN}✓${NC} EtherCAT permissions configured"
else
    echo -e "   ${YELLOW}⚠${NC} Virtual environment not found, skipping permissions setup"
fi

# 8. Rebuild native modules for Electron
echo ""
echo -e "${BLUE}8. Rebuilding native modules for Electron...${NC}"
echo "   This may take 5-10 minutes on Raspberry Pi..."
npm run rebuild
echo -e "   ${GREEN}✓${NC} Native modules rebuilt"

# 9. Build the application
echo ""
echo -e "${BLUE}9. Building the application...${NC}"
echo "   Building main process..."
npm run build:main
echo "   Building frontend..."
npm run build:renderer
echo -e "   ${GREEN}✓${NC} Application built"

# 10. Summary
echo ""
echo "============================================================"
echo -e "${GREEN}Installation Complete!${NC}"
echo "============================================================"
echo ""
echo "The Air Leakage Test System is now installed."
echo ""
echo "Virtual environment location: $SCRIPT_DIR/venv_ethercat"
echo ""
echo "To start the application:"
echo "  npm start                    # Development mode"
echo "  npm run start:dev            # Development with hot reload"
echo "  npm run start:kiosk          # Kiosk mode"
echo ""
echo "EtherCAT Configuration:"
echo "  Edit config/system.config.json to enable EtherCAT:"
echo "    {"
echo "      \"system\": {"
echo "        \"hardware_mode\": \"ethercat\","
echo "        \"use_ethercat\": true,"
echo "        \"ethercat_interface\": \"eth0\""
echo "      }"
echo "    }"
echo ""
echo "Diagnostics:"
echo "  ./check_ethercat.sh           # Check EtherCAT setup"
echo "  ./check_ethercat.sh <interface>  # Test specific interface"
echo ""
echo "Documentation:"
echo "  See README.md for full documentation"
echo "  See ETHERCAT_QUICK_START.md for EtherCAT setup"
echo ""

