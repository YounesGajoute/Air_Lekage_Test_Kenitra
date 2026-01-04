#!/bin/bash
# Capture current screen screenshot
# Usage: DISPLAY=:0 bash scripts/capture-current.sh <filename>
#   or:  DISPLAY=:0 bash scripts/capture-current.sh menu

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SCREENSHOTS_DIR="$PROJECT_ROOT/screenshots"

# Ensure screenshots directory exists
mkdir -p "$SCREENSHOTS_DIR"

# Check DISPLAY is set
if [ -z "$DISPLAY" ]; then
    echo "⚠️  DISPLAY environment variable not set"
    echo "   Usage: DISPLAY=:0 bash scripts/capture-current.sh <filename>"
    exit 1
fi

# Find available screenshot tool (prefer scrot as it works best with Electron)
SCREENSHOT_TOOL=""
if command -v scrot &> /dev/null; then
    SCREENSHOT_TOOL="scrot"
elif command -v gnome-screenshot &> /dev/null; then
    SCREENSHOT_TOOL="gnome-screenshot"
elif command -v maim &> /dev/null; then
    SCREENSHOT_TOOL="maim"
elif command -v import &> /dev/null; then
    SCREENSHOT_TOOL="import"
elif command -v xwd &> /dev/null && command -v convert &> /dev/null; then
    SCREENSHOT_TOOL="xwd"
else
    echo "❌ No screenshot tool found!"
    echo "   Please install scrot: sudo apt-get install scrot"
    exit 1
fi

echo "📸 Using screenshot tool: $SCREENSHOT_TOOL"

# Interactive menu function
show_menu() {
    echo ""
    echo "============================================================"
    echo "Screenshot Capture - Interactive Menu"
    echo "============================================================"
    echo ""
    echo "Main Navigation Pages:"
    echo "  1) login"
    echo "  2) main"
    echo "  3) reference"
    echo "  4) calibration"
    echo "  5) settings"
    echo "  6) error-history"
    echo ""
    echo "Settings Sub-tabs:"
    echo "  7) settings-general"
    echo "  8) settings-chambers"
    echo "  9) settings-users"
    echo " 10) settings-diagnostics"
    echo " 11) settings-history"
    echo " 12) settings-export"
    echo " 13) settings-labels"
    echo ""
    echo "Other:"
    echo " 14) Custom filename"
    echo "  0) Exit"
    echo ""
    read -p "Select option (0-14): " choice
    
    case $choice in
        1) FILENAME="login" ;;
        2) FILENAME="main" ;;
        3) FILENAME="reference" ;;
        4) FILENAME="calibration" ;;
        5) FILENAME="settings" ;;
        6) FILENAME="error-history" ;;
        7) FILENAME="settings-general" ;;
        8) FILENAME="settings-chambers" ;;
        9) FILENAME="settings-users" ;;
        10) FILENAME="settings-diagnostics" ;;
        11) FILENAME="settings-history" ;;
        12) FILENAME="settings-export" ;;
        13) FILENAME="settings-labels" ;;
        14) 
            read -p "Enter custom filename (without extension): " FILENAME
            if [ -z "$FILENAME" ]; then
                echo "❌ Filename cannot be empty"
                exit 1
            fi
            ;;
        0) 
            echo "Exiting..."
            exit 0
            ;;
        *)
            echo "❌ Invalid option"
            exit 1
            ;;
    esac
}

# Find Electron window ID (if available)
find_electron_window() {
    if command -v xdotool &> /dev/null; then
        # Try to find Electron window by class name (case insensitive)
        local window_id=$(xdotool search --class --classname "electron" 2>/dev/null | head -n 1)
        if [ -n "$window_id" ] && [ "$window_id" != "0" ]; then
            echo "$window_id"
            return 0
        fi
        # Try to find by window name containing "Air Leakage"
        window_id=$(xdotool search --name "Air Leakage" 2>/dev/null | head -n 1)
        if [ -n "$window_id" ] && [ "$window_id" != "0" ]; then
            echo "$window_id"
            return 0
        fi
        # Try to find any Electron process window
        window_id=$(xdotool search --onlyvisible --classname ".*electron.*" 2>/dev/null | head -n 1)
        if [ -n "$window_id" ] && [ "$window_id" != "0" ]; then
            echo "$window_id"
            return 0
        fi
    fi
    return 1
}

# Check if Electron app is running
check_electron_running() {
    if pgrep -f "electron.*Air_Leakage_Test" > /dev/null 2>&1 || pgrep -f "air-leakage-test" > /dev/null 2>&1; then
        return 0
    fi
    return 1
}

# Capture screenshot function
capture_screenshot() {
    local filename="$1"
    local output_path="$SCREENSHOTS_DIR/${filename}.png"
    local request_file="$PROJECT_ROOT/.screenshot-request.json"
    local response_file="$PROJECT_ROOT/.screenshot-response.json"
    
    echo ""
    echo "Capturing screenshot: ${filename}.png"
    echo "Output: $output_path"
    echo ""
    
    # Check if Electron app is running
    if ! check_electron_running; then
        echo "⚠️  Warning: Electron app doesn't appear to be running"
        echo "   Make sure the application is started before capturing"
        echo "   Falling back to X11 capture method..."
        # Fall through to X11 capture
    else
        # Try Electron's built-in capture API first (most reliable)
        echo "📱 Using Electron's built-in screenshot API..."
        echo "⏳ Waiting 3 seconds for page to fully render..."
        echo "   IMPORTANT: Make sure you've navigated to the desired page on the touchscreen"
        echo "   and the page is fully loaded."
        echo ""
        sleep 3
        
        # Clean up any old response file
        rm -f "$response_file"
        
        # Create request file
        echo "{\"filename\": \"$filename\"}" > "$request_file"
        
        # Wait for response (max 10 seconds)
        local waited=0
        while [ $waited -lt 10 ]; do
            if [ -f "$response_file" ]; then
                # Read response
                local success=$(grep -o '"success":true' "$response_file" 2>/dev/null || echo "")
                if [ -n "$success" ]; then
                    echo "✅ Screenshot captured using Electron's API"
                    rm -f "$request_file" "$response_file"
                    if [ -f "$output_path" ] && [ -s "$output_path" ]; then
                        local file_size=$(stat -f%z "$output_path" 2>/dev/null || stat -c%s "$output_path" 2>/dev/null)
                        echo "   Location: $output_path"
                        if [ -n "$file_size" ]; then
                            echo "   File size: $file_size bytes"
                        fi
                        return 0
                    fi
                else
                    local error=$(grep -o '"error":"[^"]*"' "$response_file" 2>/dev/null | cut -d'"' -f4 || echo "Unknown error")
                    echo "⚠️  Electron capture failed: $error"
                    echo "   Falling back to X11 capture method..."
                    rm -f "$request_file" "$response_file"
                    break
                fi
            fi
            sleep 0.5
            waited=$((waited + 1))
        done
        
        # Clean up if timeout
        rm -f "$request_file" "$response_file"
        
        if [ $waited -ge 10 ]; then
            echo "⚠️  Electron capture timeout. Falling back to X11 capture..."
        fi
    fi
    
    # Fallback to X11 capture method
    echo ""
    echo "📸 Using X11 capture method (scrot)..."
    echo "⏳ Waiting 5 seconds for page to fully render..."
    echo "   IMPORTANT: Make sure you've navigated to the desired page on the touchscreen"
    echo "   and the page is fully loaded before the capture starts."
    echo ""
    
    # Try to focus the Electron window if found
    local electron_window=""
    if electron_window=$(find_electron_window); then
        echo "📱 Found Electron window: $electron_window"
        if command -v xdotool &> /dev/null; then
            echo "   Focusing Electron window to ensure it's active..."
            xdotool windowactivate "$electron_window" 2>/dev/null || true
            sleep 1
        fi
    fi
    
    sleep 4  # Total 5 seconds wait time
    
    local capture_success=false
    
    case "$SCREENSHOT_TOOL" in
        gnome-screenshot)
            echo "   Capturing with gnome-screenshot..."
            # gnome-screenshot works well with Electron apps
            gnome-screenshot -f "$output_path" --delay=1 2>/dev/null && capture_success=true
            ;;
        maim)
            # Try capturing Electron window first if found
            if [ -n "$electron_window" ]; then
                echo "   Attempting to capture Electron window (ID: $electron_window)..."
                maim -i "$electron_window" "$output_path" 2>/dev/null && capture_success=true
            fi
            
            # Fallback to root window
            if [ "$capture_success" = false ]; then
                echo "   Capturing root window..."
                maim "$output_path" 2>/dev/null && capture_success=true
            fi
            ;;
        scrot)
            # For Electron in kiosk mode, root window capture usually works best
            # Electron kiosk mode covers the entire screen, so root capture is ideal
            echo "   Capturing root window (full screen) with 2 second delay..."
            # Use -d for delay, -q for quality, -b for borderless (though root has no border)
            # The delay gives Electron time to finish rendering
            scrot -d 2 -q 95 -b "$output_path" 2>&1
            if [ -f "$output_path" ] && [ -s "$output_path" ]; then
                capture_success=true
            else
                # Try without delay flag (some scrot versions handle delay differently)
                echo "   Retrying capture..."
                sleep 2
                scrot -q 95 "$output_path" 2>&1
                if [ -f "$output_path" ] && [ -s "$output_path" ]; then
                    capture_success=true
                fi
            fi
            ;;
        import)
            # Try capturing Electron window first if found
            if [ -n "$electron_window" ] && command -v xdotool &> /dev/null; then
                echo "   Attempting to capture Electron window..."
                import -window "$electron_window" "$output_path" 2>/dev/null && capture_success=true
            fi
            
            # Fallback to root window
            if [ "$capture_success" = false ]; then
                echo "   Capturing root window..."
                import -window root -delay 1 "$output_path" 2>/dev/null && capture_success=true
            fi
            ;;
        xwd)
            # Try capturing Electron window first if found
            if [ -n "$electron_window" ]; then
                echo "   Attempting to capture Electron window..."
                xwd -id "$electron_window" -out /tmp/screenshot.xwd 2>/dev/null
                if [ -f /tmp/screenshot.xwd ]; then
                    convert /tmp/screenshot.xwd "$output_path" 2>/dev/null && capture_success=true
                    rm -f /tmp/screenshot.xwd
                fi
            fi
            
            # Fallback to root window
            if [ "$capture_success" = false ]; then
                echo "   Capturing root window..."
                xwd -root -out /tmp/screenshot.xwd 2>/dev/null
                if [ -f /tmp/screenshot.xwd ]; then
                    convert /tmp/screenshot.xwd "$output_path" 2>/dev/null && capture_success=true
                    rm -f /tmp/screenshot.xwd
                fi
            fi
            ;;
    esac
    
    if [ -f "$output_path" ] && [ -s "$output_path" ]; then
        # Check if image is mostly black (likely a failed capture)
        local is_black=false
        if command -v identify &> /dev/null; then
            local mean=$(identify -format "%[mean]" "$output_path" 2>/dev/null | cut -d. -f1)
            if [ -n "$mean" ] && [ "$mean" -lt 100 ]; then
                is_black=true
                echo "⚠️  Warning: Screenshot appears to be mostly black (mean brightness: $mean)"
            fi
        else
            # Simple check: if file is very small, it might be black/empty
            local file_size=$(stat -f%z "$output_path" 2>/dev/null || stat -c%s "$output_path" 2>/dev/null)
            if [ -n "$file_size" ] && [ "$file_size" -lt 5000 ]; then
                echo "⚠️  Warning: Screenshot file is very small ($file_size bytes) - might be black/empty"
                is_black=true
            fi
        fi
        
        if [ "$is_black" = true ]; then
            echo "   Troubleshooting tips:"
            echo "   1. Make sure the application is fully visible on the screen"
            echo "   2. Wait 5-10 seconds after navigating to the page before capturing"
            echo "   3. Click somewhere on the page to ensure it's active/focused"
            echo "   4. Try capturing again with a longer delay"
            echo ""
            echo "   The screenshot file was created but may be black."
            echo "   You can check it manually: xdg-open $output_path"
        fi
        
        echo "✅ Screenshot saved: ${filename}.png"
        echo "   Location: $output_path"
        local file_size=$(stat -f%z "$output_path" 2>/dev/null || stat -c%s "$output_path" 2>/dev/null)
        if [ -n "$file_size" ]; then
            echo "   File size: $file_size bytes"
        fi
        return 0
    else
        echo "❌ Failed to capture screenshot"
        echo ""
        echo "   Troubleshooting:"
        echo "   1. Make sure DISPLAY=:0 is set"
        echo "   2. Verify the application is running and visible on screen"
        echo "   3. Wait for the page to fully load before capturing"
        echo "   4. If screenshot is black, try:"
        echo "      - Navigate to the page and wait 5+ seconds"
        echo "      - Click somewhere on the page to ensure it's active"
        echo "      - Make sure scrot is installed: sudo apt-get install scrot"
        echo ""
        echo "   Manual capture test:"
        echo "   DISPLAY=:0 scrot -d 2 screenshot.png"
        return 1
    fi
}

# Main logic
if [ "$1" = "menu" ]; then
    show_menu
    capture_screenshot "$FILENAME"
elif [ -z "$1" ]; then
    echo "⚠️  No filename provided"
    echo ""
    echo "Usage:"
    echo "  DISPLAY=:0 bash scripts/capture-current.sh <filename>"
    echo "  DISPLAY=:0 bash scripts/capture-current.sh menu"
    echo ""
    echo "Examples:"
    echo "  DISPLAY=:0 bash scripts/capture-current.sh login"
    echo "  DISPLAY=:0 bash scripts/capture-current.sh main"
    echo "  DISPLAY=:0 bash scripts/capture-current.sh settings-general"
    exit 1
else
    FILENAME="$1"
    capture_screenshot "$FILENAME"
fi

