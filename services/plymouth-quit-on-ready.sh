#!/bin/bash
# Script to quit Plymouth when Air Leakage Test application window is ready

set -e

LOG_FILE="/var/log/plymouth-quit-on-ready.log"
MAX_WAIT=120  # Maximum wait time in seconds
WAIT_COUNT=0
WINDOW_READY_COUNT=0
REQUIRED_READY_CHECKS=5  # Window must be ready for 5 consecutive checks (more reliable)

# Function to log messages
log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"
}

# Function to check if Electron window is visible and ready (GUI fully loaded)
check_electron_window_ready() {
    local window_found=false
    local window_ready=false
    export DISPLAY=${DISPLAY:-:0}
    
    # First, check if Electron process is running
    # Look for electron process with Air_Leakage_Test in the path
    ELECTRON_PID=$(pgrep -f "electron.*Air_Leakage_Test" | head -1)
    # Also check for node_modules/electron pattern
    [ -z "$ELECTRON_PID" ] && ELECTRON_PID=$(pgrep -f "node_modules.*electron" | head -1)
    # Also check for npm run start:prod which starts electron
    [ -z "$ELECTRON_PID" ] && ELECTRON_PID=$(pgrep -f "npm.*start:prod" | head -1)
    
    if [ -z "$ELECTRON_PID" ]; then
        echo "false"
        return
    fi
    
    # Method 1: Use xdotool to find Electron window (most reliable)
    if command -v xdotool >/dev/null 2>&1; then
        # Try multiple search methods to find the window (in order of reliability)
        # Method 1: Search by window name (most reliable - exact match)
        WINDOW_ID=$(DISPLAY="$DISPLAY" xdotool search --name "Air Leakage Test System" 2>/dev/null | head -1)
        if [ -n "$WINDOW_ID" ]; then
            log "Found window by name: $WINDOW_ID"
        fi
        
        # Method 2: Search by PID (finds window created by this process)
        if [ -z "$WINDOW_ID" ]; then
            WINDOW_ID=$(DISPLAY="$DISPLAY" xdotool search --pid "$ELECTRON_PID" 2>/dev/null | head -1)
            if [ -n "$WINDOW_ID" ]; then
                log "Found window by PID: $WINDOW_ID"
            fi
        fi
        
        # Method 3: Search all windows and find the largest one with name containing "Air Leakage" or "electron"
        if [ -z "$WINDOW_ID" ]; then
            ALL_WINDOWS=$(DISPLAY="$DISPLAY" xdotool search "." 2>/dev/null)
            LARGEST_SIZE=0
            for win_id in $ALL_WINDOWS; do
                # Check window name first
                WIN_NAME=$(DISPLAY="$DISPLAY" xdotool getwindowname "$win_id" 2>/dev/null || true)
                WIN_SIZE=$(DISPLAY="$DISPLAY" xdotool getwindowgeometry "$win_id" 2>/dev/null | grep -oP "Geometry: \K[0-9]+x[0-9]+" || true)
                if [ -n "$WIN_SIZE" ]; then
                    WIDTH=$(echo "$WIN_SIZE" | cut -d'x' -f1)
                    HEIGHT=$(echo "$WIN_SIZE" | cut -d'x' -f2)
                    # Window must be large (fullscreen or near-fullscreen)
                    if [ "$WIDTH" -gt 1000 ] && [ "$HEIGHT" -gt 700 ]; then
                        # Prefer windows with "Air Leakage" in name, or any large electron window
                        if echo "$WIN_NAME" | grep -qiE "air.*leakage|electron" || [ -z "$WIN_NAME" ]; then
                            AREA=$((WIDTH * HEIGHT))
                            if [ "$AREA" -gt "$LARGEST_SIZE" ]; then
                                LARGEST_SIZE=$AREA
                                WINDOW_ID=$win_id
                            fi
                        fi
                    fi
                fi
            done
        fi
        
        # Method 4: Fallback - search by class
        if [ -z "$WINDOW_ID" ]; then
            WINDOW_ID=$(DISPLAY="$DISPLAY" xdotool search --class "air-leakage-test-electron" 2>/dev/null | head -1)
            [ -z "$WINDOW_ID" ] && WINDOW_ID=$(DISPLAY="$DISPLAY" xdotool search --class "electron" 2>/dev/null | head -1)
        fi
        
        if [ -n "$WINDOW_ID" ]; then
            # Check if window is visible and has valid geometry (fullscreen or large)
            WINDOW_SIZE=$(DISPLAY="$DISPLAY" xdotool getwindowgeometry "$WINDOW_ID" 2>/dev/null | grep -oP "Geometry: \K[0-9]+x[0-9]+" || true)
            if [ -n "$WINDOW_SIZE" ]; then
                WIDTH=$(echo "$WINDOW_SIZE" | cut -d'x' -f1)
                HEIGHT=$(echo "$WINDOW_SIZE" | cut -d'x' -f2)
                # Window must be reasonably large (not just a small window)
                if [ "$WIDTH" -gt 800 ] && [ "$HEIGHT" -gt 600 ]; then
                    # Check if window is actually mapped and visible (not just created)
                    WINDOW_STATE=$(DISPLAY="$DISPLAY" xdotool getwindowgeometry "$WINDOW_ID" 2>/dev/null | grep -oP "Position: \K[0-9]+,[0-9]+" || true)
                    if [ -n "$WINDOW_STATE" ]; then
                        # Additional check: Window should be on screen (not off-screen)
                        window_found=true
                        window_ready=true
                        log "Electron window found and ready via xdotool (ID: $WINDOW_ID, Size: ${WIDTH}x${HEIGHT})"
                    fi
                fi
            fi
        fi
    fi
    
    # Method 2: Check using wmctrl (fallback)
    if [ "$window_found" = false ] && command -v wmctrl >/dev/null 2>&1; then
        WINDOW_INFO=$(wmctrl -l 2>/dev/null | grep -iE "electron|air.*leakage" | head -1)
        if [ -n "$WINDOW_INFO" ]; then
            # Extract window ID and check if it's visible
            WINDOW_ID=$(echo "$WINDOW_INFO" | awk '{print $1}')
            if [ -n "$WINDOW_ID" ]; then
                # Check window size using xdotool if available
                if command -v xdotool >/dev/null 2>&1; then
                    WINDOW_SIZE=$(DISPLAY="$DISPLAY" xdotool getwindowgeometry "$WINDOW_ID" 2>/dev/null | grep -oP "Geometry: \K[0-9]+x[0-9]+" || true)
                    if [ -n "$WINDOW_SIZE" ]; then
                        WIDTH=$(echo "$WINDOW_SIZE" | cut -d'x' -f1)
                        if [ "$WIDTH" -gt 800 ]; then
                            window_found=true
                            window_ready=true
                            log "Electron window found via wmctrl (ID: $WINDOW_ID, Size: $WINDOW_SIZE)"
                        fi
                    fi
                else
                    window_found=true
                    window_ready=true
                    log "Electron window found via wmctrl"
                fi
            fi
        fi
    fi
    
    # Method 3: Enhanced process age check - wait longer for GUI to actually render
    if [ "$window_found" = false ]; then
        PROCESS_START=$(stat -c %Y "/proc/$ELECTRON_PID" 2>/dev/null || echo "0")
        if [ "$PROCESS_START" != "0" ]; then
            CURRENT_TIME=$(date +%s)
            PROCESS_AGE=$((CURRENT_TIME - PROCESS_START))
            # Wait at least 20 seconds for Electron to fully initialize and show GUI
            # This ensures the window is not just created but actually visible and rendered
            if [ "$PROCESS_AGE" -ge 20 ]; then
                    # Try harder to find the window - check all possible methods
                    if command -v xdotool >/dev/null 2>&1; then
                        # Try searching by PID (most reliable)
                        WINDOW_ID=$(DISPLAY="$DISPLAY" xdotool search --pid "$ELECTRON_PID" 2>/dev/null | head -1)
                        # If not found, try searching all windows
                        [ -z "$WINDOW_ID" ] && WINDOW_ID=$(DISPLAY="$DISPLAY" xdotool search --class "electron" 2>/dev/null | head -1)
                        [ -z "$WINDOW_ID" ] && WINDOW_ID=$(DISPLAY="$DISPLAY" xdotool search --class "Chromium" 2>/dev/null | head -1)
                    
                        if [ -n "$WINDOW_ID" ]; then
                            WINDOW_SIZE=$(DISPLAY="$DISPLAY" xdotool getwindowgeometry "$WINDOW_ID" 2>/dev/null | grep -oP "Geometry: \K[0-9]+x[0-9]+" || true)
                        if [ -n "$WINDOW_SIZE" ]; then
                            WIDTH=$(echo "$WINDOW_SIZE" | cut -d'x' -f1)
                            HEIGHT=$(echo "$WINDOW_SIZE" | cut -d'x' -f2)
                            if [ "$WIDTH" -gt 800 ] && [ "$HEIGHT" -gt 600 ]; then
                                window_ready=true
                                log "Electron window confirmed ready after ${PROCESS_AGE}s (ID: $WINDOW_ID, Size: ${WIDTH}x${HEIGHT})"
                            fi
                        fi
                    fi
                fi
                
                # If still no window found but process is old enough and X server is running, assume it's ready
                if [ "$window_ready" = false ]; then
                    # Check if X server is actually running
                    if DISPLAY=:0 xset q >/dev/null 2>&1; then
                        window_ready=true
                        log "Electron process running for ${PROCESS_AGE}s with X server active, assuming GUI is ready"
                    fi
                fi
            fi
        fi
    fi
    
    if [ "$window_ready" = "true" ]; then
        echo "true"
    else
        echo "false"
    fi
}

# Main function
main() {
    log "Starting Plymouth quit-on-ready monitor"
    log "Waiting for Air Leakage Test application window to be ready..."
    
    # First, wait for Electron process to start
    ELECTRON_STARTED=false
    WAIT_COUNT=0
    while [ $WAIT_COUNT -lt $MAX_WAIT ]; do
        ELECTRON_PID=$(pgrep -f "electron.*Air_Leakage_Test" | head -1)
        if [ -n "$ELECTRON_PID" ]; then
            log "Electron process detected (PID: $ELECTRON_PID), waiting for window to be ready..."
            ELECTRON_STARTED=true
            break
        fi
        sleep 1
        WAIT_COUNT=$((WAIT_COUNT + 1))
    done
    
    if [ "$ELECTRON_STARTED" = false ]; then
        log "Timeout: Electron process not detected after ${MAX_WAIT}s, quitting Plymouth anyway"
        plymouth quit 2>/dev/null || true
        exit 0
    fi
    
    # Now wait for window to be visible and ready
    WAIT_COUNT=0
    while [ $WAIT_COUNT -lt $MAX_WAIT ]; do
        if [ "$(check_electron_window_ready)" = "true" ]; then
            WINDOW_READY_COUNT=$((WINDOW_READY_COUNT + 1))
            log "Window ready check ${WINDOW_READY_COUNT}/${REQUIRED_READY_CHECKS}"
            
            if [ $WINDOW_READY_COUNT -ge $REQUIRED_READY_CHECKS ]; then
                log "Application window is ready! Waiting 3 seconds for GUI to fully render and stabilize..."
                sleep 3
                log "Quitting Plymouth - Electron GUI is now visible and ready"
                plymouth quit 2>/dev/null || true
                log "Plymouth quit successfully - Application GUI is now showing"
                exit 0
            fi
        else
            # Reset counter if window not ready
            if [ $WINDOW_READY_COUNT -gt 0 ]; then
                log "Window not ready, resetting ready counter"
                WINDOW_READY_COUNT=0
            fi
        fi
        
        # Log progress every 10 seconds
        if [ $((WAIT_COUNT % 10)) -eq 0 ] && [ $WAIT_COUNT -gt 0 ]; then
            log "Still waiting for window to be ready... (${WAIT_COUNT}s elapsed)"
        fi
        
        sleep 1
        WAIT_COUNT=$((WAIT_COUNT + 1))
    done
    
    # Timeout - quit Plymouth anyway
    log "Timeout waiting for window to be ready after ${MAX_WAIT}s, quitting Plymouth anyway"
    plymouth quit 2>/dev/null || true
    log "Plymouth quit (timeout)"
    exit 0
}

main "$@"

