#!/bin/bash
# Setup script for Arduino UART port
# This script:
# 1. Waits for Arduino device to be available (uses udev symlinks and caching)
# 2. Sets proper permissions
# 3. Creates environment file with ARDUINO_UART_PORT
# 4. Prevents Arduino from being treated as USB storage

set -euo pipefail  # Exit on error, undefined vars, pipe failures

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="/etc/systemd/system/arduino-uart.env"
CACHE_FILE="/tmp/arduino-device.cache"
LOG_TAG="arduino-uart-setup"

# Source validation functions (non-fatal if not found)
# Try multiple locations (services directory, /usr/local/bin, or current directory)
VALIDATION_LOADED=false
if [ -f "$SCRIPT_DIR/device-path-validation.sh" ]; then
    source "$SCRIPT_DIR/device-path-validation.sh" 2>/dev/null && VALIDATION_LOADED=true || true
elif [ -f "/usr/local/bin/device-path-validation.sh" ]; then
    source "/usr/local/bin/device-path-validation.sh" 2>/dev/null && VALIDATION_LOADED=true || true
elif [ -f "./device-path-validation.sh" ]; then
    source "./device-path-validation.sh" 2>/dev/null && VALIDATION_LOADED=true || true
fi

# Define minimal fallback validation if library not loaded
if [ "$VALIDATION_LOADED" = false ]; then
    validate_char_device() {
        local device_path="$1"
        [[ "$device_path" = /dev/* ]] && [[ -c "$device_path" ]] 2>/dev/null
    }
fi

log() {
    echo "[$LOG_TAG] $*" >&2
    logger -t "$LOG_TAG" "$*"
}

# Function to detect Arduino port (optimized with udev symlinks and caching)
detect_arduino_port() {
    local port=""
    
    # Check cache first (if device still exists)
    if [ -f "$CACHE_FILE" ]; then
        local cached_port=$(cat "$CACHE_FILE" 2>/dev/null || echo "")
        if [ -n "$cached_port" ] && [ -e "$cached_port" ]; then
            # Validate cached port (if validation function exists)
            local cache_valid=false
            if type validate_char_device >/dev/null 2>&1; then
                if validate_char_device "$cached_port" "$LOG_TAG" 2>/dev/null; then
                    cache_valid=true
                fi
            elif [[ "$cached_port" = /dev/* ]] && [[ -c "$cached_port" ]] 2>/dev/null; then
                cache_valid=true
            fi
            
            if [ "$cache_valid" = false ]; then
                rm -f "$CACHE_FILE"
            fi
            
            # Port is valid, check if it's still an Arduino
            if [ "$cache_valid" = true ]; then
                # Verify it's still an Arduino
                if command -v udevadm >/dev/null 2>&1; then
                    local dev_path=$(readlink -f "$cached_port" 2>/dev/null || echo "")
                    if [ -n "$dev_path" ]; then
                        local udev_info=$(udevadm info "$dev_path" 2>/dev/null || echo "")
                        local vendor_id=$(echo "$udev_info" | grep -i "ID_VENDOR_ID" | cut -d'=' -f2 | head -1)
                        if [[ "$vendor_id" == "2341" ]]; then
                            log "Using cached Arduino port: $cached_port"
                            echo "$cached_port"
                            return 0
                        fi
                    fi
                fi
                # Cache invalid (not Arduino), remove it
                rm -f "$CACHE_FILE"
            fi
        fi
    fi
    
    # Try udev symlinks first (faster than scanning /dev/)
    local udev_symlinks=(
        "/dev/arduino-uno"
        "/dev/arduino-mega"
        "/dev/arduino-ch340"
        "/dev/arduino-cp2102"
    )
    
    for symlink in "${udev_symlinks[@]}"; do
        if [ -e "$symlink" ]; then
                local real_path=$(readlink -f "$symlink" 2>/dev/null || echo "")
                # Validate path (if validation function exists)
                local path_valid=false
                if type validate_char_device >/dev/null 2>&1; then
                    if validate_char_device "$real_path" "$LOG_TAG" 2>/dev/null; then
                        path_valid=true
                    fi
                elif [[ "$real_path" = /dev/* ]] && [[ -c "$real_path" ]] 2>/dev/null; then
                    path_valid=true
                fi
                
                if [ "$path_valid" = true ] && [ -n "$real_path" ]; then
                # Verify it's an Arduino
                if command -v udevadm >/dev/null 2>&1; then
                    local udev_info=$(udevadm info "$real_path" 2>/dev/null || echo "")
                    local vendor_id=$(echo "$udev_info" | grep -i "ID_VENDOR_ID" | cut -d'=' -f2 | head -1)
                    if [[ "$vendor_id" == "2341" ]]; then
                        port="$real_path"
                        log "Found Arduino via udev symlink $symlink -> $port"
                        echo "$port" > "$CACHE_FILE"
                        echo "$port"
                        return 0
                    fi
                fi
            fi
        fi
    done
    
    # Fallback: Scan common ports (slower, but more compatible)
    local ports=("/dev/ttyACM0" "/dev/ttyACM1" "/dev/ttyUSB0" "/dev/ttyUSB1")
    
    # Wait up to 10 seconds for Arduino to appear
    for i in {1..20}; do
        for test_port in "${ports[@]}"; do
            # Validate path before checking (if validation function exists)
            if type validate_char_device >/dev/null 2>&1; then
                if ! validate_char_device "$test_port" "$LOG_TAG" 2>/dev/null; then
                    continue
                fi
            elif [[ "$test_port" != /dev/* ]] || [[ ! -c "$test_port" ]] 2>/dev/null; then
                continue
            fi
            
            if [ -e "$test_port" ]; then
                # Verify it's actually an Arduino by checking vendor/product IDs
                local vendor_id=""
                local product_id=""
                
                # Try to get vendor/product from udev
                if command -v udevadm >/dev/null 2>&1; then
                    local dev_path=$(readlink -f "$test_port" 2>/dev/null || echo "")
                    if [ -n "$dev_path" ]; then
                        local udev_info=$(udevadm info "$dev_path" 2>/dev/null || echo "")
                        vendor_id=$(echo "$udev_info" | grep -i "ID_VENDOR_ID" | cut -d'=' -f2 | head -1)
                        product_id=$(echo "$udev_info" | grep -i "ID_MODEL_ID" | cut -d'=' -f2 | head -1)
                    fi
                fi
                
                # Check if it matches Arduino vendor ID (2341)
                if [[ "$vendor_id" == "2341" ]]; then
                    port="$test_port"
                    log "Found Arduino at $port (Vendor: $vendor_id, Product: $product_id)"
                    # Cache the result
                    echo "$port" > "$CACHE_FILE"
                    break 2
                elif [ -z "$vendor_id" ]; then
                    # If we can't determine vendor, skip this port
                    log "Skipping $test_port (vendor info unavailable, not confirmed as Arduino)"
                fi
            fi
        done
        sleep 0.5
    done
    
    echo "$port"
}

# Function to set permissions
set_permissions() {
    local port="$1"
    if [ -n "$port" ] && [ -e "$port" ]; then
        log "Setting permissions for $port"
        chmod 666 "$port" 2>/dev/null || true
        # Ensure user is in dialout group (handled by air-leakage-test.service)
    fi
}

# Main execution
main() {
    log "Starting Arduino UART setup..."
    
    # Detect Arduino port
    ARDUINO_PORT=$(detect_arduino_port)
    
    if [ -z "$ARDUINO_PORT" ]; then
        log "WARNING: Arduino not detected. Application will use direct GPIO fallback."
        # Still create env file with default (allows manual override)
        ARDUINO_PORT="/dev/ttyACM0"
        echo "ARDUINO_UART_PORT=$ARDUINO_PORT" > "$ENV_FILE"
        chmod 644 "$ENV_FILE"
        exit 0  # Don't fail - allow fallback
    fi
    
    log "Arduino detected at: $ARDUINO_PORT"
    
    # Set permissions
    set_permissions "$ARDUINO_PORT"
    
    # Validate Arduino port before creating env file (if validation function exists)
    if type validate_char_device >/dev/null 2>&1; then
        if ! validate_char_device "$ARDUINO_PORT" "$LOG_TAG" 2>/dev/null; then
            log "ERROR: Invalid Arduino port: $ARDUINO_PORT"
            exit 1
        fi
    else
        # Fallback validation if validation function not available
        if [[ "$ARDUINO_PORT" != /dev/* ]] || [[ ! -c "$ARDUINO_PORT" ]] 2>/dev/null; then
            log "ERROR: Invalid Arduino port: $ARDUINO_PORT"
            exit 1
        fi
    fi
    
    # Create environment file for systemd
    log "Creating environment file: $ENV_FILE"
    echo "ARDUINO_UART_PORT=$ARDUINO_PORT" > "$ENV_FILE"
    chmod 644 "$ENV_FILE"
    chown root:root "$ENV_FILE"
    
    # Source the environment file so it's available to systemd
    # This allows air-leakage-test.service to use EnvironmentFile
    log "Arduino UART port configured: $ARDUINO_PORT"
    
    exit 0
}

main "$@"
