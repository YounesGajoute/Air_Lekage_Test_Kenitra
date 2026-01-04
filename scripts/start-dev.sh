#!/bin/bash
# Unified development start script - Starts both frontend and backend in dev mode

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_ROOT"

echo "🚀 Starting Air Leakage Test System - Development Mode"
echo "====================================================="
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

# Check if main process needs to be built (for initial build)
if [ ! -f "$PROJECT_ROOT/dist/main/main.js" ]; then
    echo -e "${YELLOW}⚠${NC} Main process not built. Building now..."
    npm run build:main
    if [ $? -ne 0 ]; then
        echo -e "${RED}✗${NC} Main process build failed!"
        exit 1
    fi
fi

echo -e "${GREEN}✓${NC} Development environment ready"

# Function to start backend
start_backend() {
    if [ "$BACKEND_EXISTS" = true ]; then
        echo ""
        echo -e "${BLUE}Starting Backend Server (Development)...${NC}"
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
        
        # Start backend with development settings (single worker, auto-reload)
        python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload --log-level debug &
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
    
    # Kill any remaining npm/node processes from this session
    pkill -f "npm run dev:main" 2>/dev/null || true
    pkill -f "npm run dev:renderer" 2>/dev/null || true
    pkill -f "tsc -w" 2>/dev/null || true
    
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

# Start Electron app in development mode
echo ""
echo -e "${BLUE}Starting Electron Application (Development Mode)...${NC}"
echo ""
echo "Press Ctrl+C to stop all services"
echo ""
echo -e "${YELLOW}ℹ${NC} Development mode features:"
echo -e "  - Frontend dev server: http://localhost:5174"
echo -e "  - TypeScript watcher: Auto-rebuilds main process"
echo -e "  - DevTools: Enabled (detached)"
echo -e "  - Kiosk mode: Disabled (windowed)"
echo ""

export DISPLAY=${DISPLAY:-:0}
export NODE_ENV=development
export KIOSK_MODE=false

echo -e "${BLUE}Environment:${NC}"
echo -e "  ${BLUE}NODE_ENV:${NC} ${NODE_ENV}"
echo -e "  ${BLUE}KIOSK_MODE:${NC} ${KIOSK_MODE}"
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

# Start development servers and Electron using concurrently
# This will:
# 1. Start TypeScript watcher for main process (dev:main)
# 2. Start frontend dev server (dev:renderer)
# 3. Wait for frontend to be ready, then start Electron
echo -e "${BLUE}Starting development servers...${NC}"
echo ""

# Build main process first (needed for initial startup)
npm run build:main

# Start all dev services concurrently
# Export environment variables and run concurrently with proper command structure
export DISPLAY=${DISPLAY:-:0}
export KIOSK_MODE=false
export NODE_ENV=development

# Use concurrently to run all dev services
# -k flag kills all processes when one exits
concurrently -k \
  --names "TS,FRONTEND,ELECTRON" \
  --prefix-colors "blue,green,yellow" \
  "npm run dev:main" \
  "npm run dev:renderer" \
  "wait-on http://localhost:5174 && bash -c 'export DISPLAY=${DISPLAY:-:0} && export KIOSK_MODE=false && export NODE_ENV=development && electron .'" \
  2>&1 | filter_gbm_errors

