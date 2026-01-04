#!/bin/bash
# Start Electron in kiosk mode with production build
# This script verifies production files exist and starts Electron (files must be built separately)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_ROOT"

echo "🚀 Starting Air Leakage Test System - Kiosk Mode (Production)"
echo "=============================================================="
echo ""

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Function to cleanup on exit
cleanup() {
    echo ""
    echo "🛑 Shutting down..."
    exit 0
}

# Trap Ctrl+C
trap cleanup SIGINT SIGTERM

# Verify frontend is built
if [ ! -d "$PROJECT_ROOT/frontend/dist" ] || [ ! -f "$PROJECT_ROOT/frontend/dist/index.html" ]; then
    echo -e "${RED}✗${NC} Frontend not built!"
    echo -e "${RED}   Please build frontend first: npm run build:renderer${NC}"
    exit 1
fi
echo -e "${GREEN}✓${NC} Frontend build found"

# Verify main process is built
if [ ! -f "$PROJECT_ROOT/dist/main/main.js" ]; then
    echo -e "${RED}✗${NC} Main process not built!"
    echo -e "${RED}   Please build main process first: npm run build:main${NC}"
    exit 1
fi
echo -e "${GREEN}✓${NC} Main process build found"

# Verify preload script exists
if [ ! -f "$PROJECT_ROOT/dist/main/preload.js" ]; then
    echo -e "${RED}✗${NC} Preload script not found!"
    echo -e "${RED}   Expected: $PROJECT_ROOT/dist/main/preload.js${NC}"
    echo -e "${RED}   Please build main process first: npm run build:main${NC}"
    exit 1
fi
echo -e "${GREEN}✓${NC} Preload script found"

# Verify config files are copied
if [ ! -d "$PROJECT_ROOT/dist/config" ]; then
    echo -e "${RED}✗${NC} Config directory not found!"
    echo -e "${RED}   Expected: $PROJECT_ROOT/dist/config${NC}"
    echo -e "${RED}   Please build main process first: npm run build:main${NC}"
    exit 1
fi
echo -e "${GREEN}✓${NC} Config files found"
echo ""

# Set environment variables for kiosk mode on touchscreen
export DISPLAY=${DISPLAY:-:0}
export KIOSK_MODE=true
export NODE_ENV=production
# DevTools disabled by default in production (can be enabled with ENABLE_DEVTOOLS=true)
export ENABLE_DEVTOOLS=${ENABLE_DEVTOOLS:-false}

# Set graphics environment variables for Raspberry Pi
export LIBGL_ALWAYS_SOFTWARE=1
export GALLIUM_DRIVER=llvmpipe
export GBM_BACKEND=null
export MESA_GL_VERSION_OVERRIDE=3.3

echo -e "${BLUE}Configuration:${NC}"
echo -e "  ${BLUE}DISPLAY:${NC} $DISPLAY"
echo -e "  ${BLUE}KIOSK_MODE:${NC} $KIOSK_MODE"
echo -e "  ${BLUE}NODE_ENV:${NC} $NODE_ENV"
echo -e "  ${BLUE}ENABLE_DEVTOOLS:${NC} $ENABLE_DEVTOOLS"
echo ""

# Verify display is accessible
if ! xset q &>/dev/null; then
    echo -e "${YELLOW}⚠${NC} Warning: Cannot access display $DISPLAY"
    echo "   Make sure X server is running"
    echo ""
else
    echo -e "${GREEN}✓${NC} Display is accessible"
    echo ""
fi

echo -e "${BLUE}Production files verified:${NC}"
echo -e "  Frontend: $PROJECT_ROOT/frontend/dist/index.html"
echo -e "  Main process: $PROJECT_ROOT/dist/main/main.js"
echo -e "  Preload: $PROJECT_ROOT/dist/main/preload.js"
echo ""

# Start Electron in kiosk mode
echo -e "${BLUE}Starting Electron in kiosk mode...${NC}"
echo ""
echo -e "${YELLOW}ℹ${NC} Kiosk mode features:"
echo -e "  - Fullscreen: Yes"
echo -e "  - Kiosk mode: Yes (no escape)"
echo -e "  - Frame: No (borderless)"
echo -e "  - DevTools: $([ "$ENABLE_DEVTOOLS" = "true" ] && echo "Enabled" || echo "Disabled")"
if [ "$ENABLE_DEVTOOLS" != "true" ]; then
    echo -e "  - Note: Enable DevTools with: ENABLE_DEVTOOLS=true npm run start:kiosk:prod"
fi
echo ""
echo "Press Ctrl+C to stop"
echo ""

# Filter Electron stderr output to suppress GBM wrapper and MESA loader errors
filter_gbm_errors() {
  while IFS= read -r line || [ -n "$line" ]; do
    # Filter out GBM wrapper errors, MESA loader errors, and similar harmless warnings
    if ! echo "$line" | grep -qE "(gbm_wrapper\.cc|Failed to export buffer to dma_buf|ERROR:gbm_wrapper|gbm_wrapper\.cc\(258\)|MESA-LOADER|null_gbm\.so|cannot open shared object file|libgbm|gbm/.*\.so|object_proxy\.cc.*freedesktop\.portal)"; then
      echo "$line"
    fi
  done
}

# Start Electron with error filtering
electron . 2>&1 | filter_gbm_errors
