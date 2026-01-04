#!/bin/bash
# Unified production start script - Starts both frontend and backend

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_ROOT"

echo "🚀 Starting Air Leakage Test System - Production Mode"
echo "=================================================="
echo ""

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Check if backend directory exists
BACKEND_EXISTS=false
if [ -d "$PROJECT_ROOT/backend" ] && [ -f "$PROJECT_ROOT/backend/main.py" ]; then
    BACKEND_EXISTS=true
    echo -e "${GREEN}✓${NC} Backend directory found"
else
    echo -e "${YELLOW}⚠${NC} No separate backend found (using Electron IPC)"
fi

# Check if frontend is built
if [ ! -d "$PROJECT_ROOT/frontend/dist" ]; then
    echo -e "${RED}✗${NC} Frontend not built. Building now..."
    npm run build:renderer
    if [ $? -ne 0 ]; then
        echo -e "${RED}✗${NC} Frontend build failed!"
        exit 1
    fi
fi

# Verify frontend index.html exists
if [ ! -f "$PROJECT_ROOT/frontend/dist/index.html" ]; then
    echo -e "${RED}✗${NC} Frontend index.html not found after build!"
    echo -e "${RED}   Expected: $PROJECT_ROOT/frontend/dist/index.html${NC}"
    exit 1
fi

# Check if main process is built
if [ ! -f "$PROJECT_ROOT/dist/main/main.js" ]; then
    echo -e "${RED}✗${NC} Main process not built. Building now..."
    npm run build:main
    if [ $? -ne 0 ]; then
        echo -e "${RED}✗${NC} Main process build failed!"
        exit 1
    fi
fi

# Verify preload script exists
if [ ! -f "$PROJECT_ROOT/dist/main/preload.js" ]; then
    echo -e "${RED}✗${NC} Preload script not found after build!"
    echo -e "${RED}   Expected: $PROJECT_ROOT/dist/main/preload.js${NC}"
    exit 1
fi

echo -e "${GREEN}✓${NC} All production files verified"

# Function to start backend
start_backend() {
    if [ "$BACKEND_EXISTS" = true ]; then
        echo ""
        echo -e "${BLUE}Starting Backend Server (Production)...${NC}"
        cd "$PROJECT_ROOT/backend"
        
        # Activate virtual environment
        if [ ! -d "venv" ]; then
            echo -e "${RED}✗${NC} Virtual environment not found!"
            echo "Please create it first:"
            echo "  cd backend && python3 -m venv venv && source venv/bin/activate && pip install -r requirements.txt"
            exit 1
        fi
        
        source venv/bin/activate
        
        # Check if requirements are installed
        if ! python -c "import fastapi" 2>/dev/null; then
            echo -e "${YELLOW}⚠${NC} Dependencies not installed. Installing..."
            pip install --upgrade pip
            if [ -f "requirements.txt" ]; then
                pip install -r requirements.txt
            else
                pip install fastapi uvicorn[standard] python-multipart
            fi
        fi
        
        echo -e "${GREEN}✓${NC} Backend will be available at: http://localhost:8000"
        
        # Start backend with production settings (multiple workers)
        python -m uvicorn main:app --host 0.0.0.0 --port 8000 --workers 2 --log-level info &
        BACKEND_PID=$!
        echo $BACKEND_PID > /tmp/air-leakage-backend.pid
        cd "$PROJECT_ROOT"
    fi
}

# Function to cleanup on exit
cleanup() {
    echo ""
    echo "🛑 Shutting down services..."
    
    # Kill backend if it was started
    if [ -f /tmp/air-leakage-backend.pid ]; then
        BACKEND_PID=$(cat /tmp/air-leakage-backend.pid)
        if ps -p $BACKEND_PID > /dev/null 2>&1; then
            kill $BACKEND_PID 2>/dev/null || true
            echo "✓ Backend stopped"
        fi
        rm -f /tmp/air-leakage-backend.pid
    fi
    
    echo "✓ All services stopped"
    exit 0
}

# Trap Ctrl+C
trap cleanup SIGINT SIGTERM

# Start backend if it exists
if [ "$BACKEND_EXISTS" = true ]; then
    start_backend
    sleep 2  # Give backend time to start
fi

# Start Electron app
echo ""
echo -e "${BLUE}Starting Electron Application (Kiosk Mode)...${NC}"
echo ""
echo "Press Ctrl+C to stop all services"
echo ""
echo -e "${YELLOW}ℹ${NC} To exit kiosk mode, press Ctrl+Shift+K"
echo ""

export DISPLAY=${DISPLAY:-:0}
export NODE_ENV=production
export KIOSK_MODE=true
# Enable DevTools for debugging white screen issues by default
# Comment out the next line to disable DevTools in production
# Set to false to disable: export ENABLE_DEVTOOLS=false
export ENABLE_DEVTOOLS=${ENABLE_DEVTOOLS:-true}

echo -e "${BLUE}Environment:${NC}"
echo -e "  ${BLUE}NODE_ENV:${NC} ${NODE_ENV}"
echo -e "  ${BLUE}KIOSK_MODE:${NC} ${KIOSK_MODE}"
echo -e "  ${BLUE}ENABLE_DEVTOOLS:${NC} ${ENABLE_DEVTOOLS}"
echo -e "  ${BLUE}DISPLAY:${NC} ${DISPLAY}"
echo ""

# Set environment variables to suppress GBM/DMA buffer errors
export LIBGL_ALWAYS_SOFTWARE=1
export GALLIUM_DRIVER=llvmpipe
export GBM_BACKEND=null
export MESA_GL_VERSION_OVERRIDE=3.3

# Filter Electron stderr output to suppress GBM wrapper and MESA loader errors
filter_gbm_errors() {
  while IFS= read -r line || [ -n "$line" ]; do
    # Filter out GBM wrapper errors, MESA loader errors, and similar harmless warnings
    if ! echo "$line" | grep -qE "(gbm_wrapper\.cc|Failed to export buffer to dma_buf|ERROR:gbm_wrapper|gbm_wrapper\.cc\(258\)|MESA-LOADER|null_gbm\.so|cannot open shared object file|libgbm|gbm/.*\.so)"; then
      echo "$line"
    fi
  done
}

# Use start:electron or directly call electron with production environment
# npm start sets NODE_ENV=development, so we need to override it
bash -c 'export DISPLAY=${DISPLAY:-:0} && export KIOSK_MODE=${KIOSK_MODE:-true} && NODE_ENV=production electron .' 2>&1 | filter_gbm_errors

