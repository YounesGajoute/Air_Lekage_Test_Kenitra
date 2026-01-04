#!/bin/bash
# Start Electron in kiosk mode with development frontend
# This script ensures the frontend dev server is ready before starting Electron

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_ROOT"

echo "🚀 Starting Air Leakage Test System - Kiosk Mode (Development)"
echo "================================================================"
echo ""

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Check if main process needs to be built
if [ ! -f "$PROJECT_ROOT/dist/main/main.js" ]; then
    echo -e "${YELLOW}⚠${NC} Main process not built. Building now..."
    npm run build:main
    if [ $? -ne 0 ]; then
        echo -e "${RED}✗${NC} Main process build failed!"
        exit 1
    fi
    echo -e "${GREEN}✓${NC} Main process built successfully"
fi

# Set environment variables for kiosk mode on touchscreen
export DISPLAY=${DISPLAY:-:0}
export KIOSK_MODE=true
export NODE_ENV=development

# Set graphics environment variables for Raspberry Pi
export LIBGL_ALWAYS_SOFTWARE=1
export GALLIUM_DRIVER=llvmpipe
export GBM_BACKEND=null
export MESA_GL_VERSION_OVERRIDE=3.3

echo -e "${BLUE}Configuration:${NC}"
echo -e "  ${BLUE}DISPLAY:${NC} $DISPLAY"
echo -e "  ${BLUE}KIOSK_MODE:${NC} $KIOSK_MODE"
echo -e "  ${BLUE}NODE_ENV:${NC} $NODE_ENV"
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

# Function to cleanup on exit
cleanup() {
    echo ""
    echo "🛑 Shutting down services..."
    
    # Kill any remaining npm/node processes from this session
    pkill -f "npm run dev:renderer" 2>/dev/null || true
    pkill -f "vite" 2>/dev/null || true
    pkill -f "electron ." 2>/dev/null || true
    
    echo "✓ All services stopped"
    exit 0
}

# Trap Ctrl+C
trap cleanup SIGINT SIGTERM

# Start frontend dev server in background if not already running
if ! curl -s http://localhost:5174 > /dev/null 2>&1; then
    echo -e "${BLUE}Starting frontend dev server...${NC}"
    cd "$PROJECT_ROOT/frontend"
    npm run dev > /tmp/vite-dev-server.log 2>&1 &
    FRONTEND_PID=$!
    cd "$PROJECT_ROOT"
    
    echo -e "${YELLOW}Waiting for frontend dev server to start...${NC}"
    
    # Wait for frontend server to be ready (with timeout)
    MAX_WAIT=30
    WAIT_COUNT=0
    while ! curl -s http://localhost:5174 > /dev/null 2>&1; do
        if [ $WAIT_COUNT -ge $MAX_WAIT ]; then
            echo -e "${RED}✗${NC} Frontend dev server failed to start within ${MAX_WAIT} seconds"
            echo "   Check logs: /tmp/vite-dev-server.log"
            kill $FRONTEND_PID 2>/dev/null || true
            exit 1
        fi
        sleep 1
        WAIT_COUNT=$((WAIT_COUNT + 1))
        echo -n "."
    done
    echo ""
    echo -e "${GREEN}✓${NC} Frontend dev server is ready at http://localhost:5174"
    echo ""
else
    echo -e "${GREEN}✓${NC} Frontend dev server is already running at http://localhost:5174"
    echo ""
fi

# Start Electron in kiosk mode
echo -e "${BLUE}Starting Electron in kiosk mode...${NC}"
echo ""
echo -e "${YELLOW}ℹ${NC} Kiosk mode features:"
echo -e "  - Fullscreen: Yes"
echo -e "  - Kiosk mode: Yes (no escape)"
echo -e "  - Frame: No (borderless)"
echo -e "  - DevTools: Enabled (detached, development mode)"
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
