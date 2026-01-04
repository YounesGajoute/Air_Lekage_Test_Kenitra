#!/bin/bash
# Check if all udev rules are installed correctly
# This script is run during build to verify udev rules setup

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SERVICES_DIR="$PROJECT_ROOT/services"

cd "$PROJECT_ROOT"

# Get current user
CURRENT_USER="${USER:-$(whoami)}"

UDEV_RULES_DIR="/etc/udev/rules.d"
POLKIT_RULES_DIR="/etc/polkit-1/rules.d"

# List of udev rules files to check
UDEV_RULES=(
    "99-arduino-uart.rules"
    "99-usb-printer-permissions.rules"
    "99-usb-storage-systemd.rules"
    "99-usb-air-leakage-test.rules"
    "99-framebuffer-permissions.rules"
)

POLKIT_RULES=(
    "10-set-time-service.rules"
)

ALL_OK=true

# Function to extract functional content from udev rules (strips comments and normalizes whitespace)
extract_udev_functional() {
    local file="$1"
    # Strip lines that are only comments (starting with #), blank lines, then normalize whitespace
    grep -v '^[[:space:]]*#' "$file" 2>/dev/null | \
    grep -v '^[[:space:]]*$' | \
    sed 's/[[:space:]]*$//' | \
    sed 's/[[:space:]]\+/ /g' || true
}

# Function to extract functional content from polkit rules (strips comments and normalizes whitespace)
extract_polkit_functional() {
    local file="$1"
    # Strip lines that are only comments (starting with //), blank lines, then normalize whitespace
    grep -v '^[[:space:]]*//' "$file" 2>/dev/null | \
    grep -v '^[[:space:]]*$' | \
    sed 's/[[:space:]]*$//' | \
    sed 's/[[:space:]]\+/ /g' || true
}

echo "Checking udev rules and permissions..."
echo ""

# Check udev rules
for rule_file in "${UDEV_RULES[@]}"; do
    target_file="$UDEV_RULES_DIR/$rule_file"
    source_file="$SERVICES_DIR/$rule_file"
    
    if [ -f "$target_file" ]; then
        if [ -f "$source_file" ]; then
            # Compare files - diff returns 0 if identical, non-zero if different or error
            if diff -q "$source_file" "$target_file" > /dev/null 2>&1; then
                echo "✓ $rule_file installed and up to date"
            else
                # Check if differences are only in comments (non-critical)
                # Extract functional content (strips comments, normalizes whitespace)
                source_func=$(extract_udev_functional "$source_file")
                target_func=$(extract_udev_functional "$target_file")
                
                if [ "$source_func" = "$target_func" ]; then
                    # Only comments differ - non-critical, but still worth noting
                    echo "ℹ️  $rule_file installed (differs only in comments/documentation)"
                    echo "    (Run 'sudo bash scripts/setup_udev_rules.sh' to sync comments)"
                else
                    # Functional differences exist - this is important
                    echo "❌ $rule_file installed but differs from source (functional differences)"
                    ALL_OK=false
                fi
            fi
        else
            echo "✓ $rule_file installed (source not found, cannot verify)"
        fi
    else
        echo "❌ $rule_file not installed: $target_file"
        ALL_OK=false
    fi
done

# Check polkit rules (requires root to read, so check if we can access)
echo ""
for rule_file in "${POLKIT_RULES[@]}"; do
    target_file="$POLKIT_RULES_DIR/$rule_file"
    source_file="$SERVICES_DIR/$rule_file"
    
    # Check if directory is accessible (polkit rules directory is often 700, restricting access)
    # Need both read and execute permissions to access files within the directory
    if [ ! -r "$POLKIT_RULES_DIR" ] || [ ! -x "$POLKIT_RULES_DIR" ]; then
        # Cannot access directory - cannot verify without sudo
        echo "ℹ️  $rule_file (polkit) cannot be verified: directory $POLKIT_RULES_DIR is restricted (requires sudo)"
        echo "    (Note: Run 'sudo cat $target_file' to verify installation)"
        # Don't mark as failed since we can't verify without sudo
        continue
    fi
    
    # Check if file exists and is readable
    if [ -f "$target_file" ] && [ -r "$target_file" ]; then
        # We can read it, so verify content if source exists
        if [ -f "$source_file" ]; then
            if diff -q "$source_file" "$target_file" > /dev/null 2>&1; then
                echo "✓ $rule_file (polkit) installed and up to date"
            else
                # Check if differences are only in comments (non-critical)
                # Extract functional content (strips comments, normalizes whitespace)
                source_func=$(extract_polkit_functional "$source_file")
                target_func=$(extract_polkit_functional "$target_file")
                
                if [ "$source_func" = "$target_func" ]; then
                    # Only comments differ - non-critical
                    echo "ℹ️  $rule_file (polkit) installed (differs only in comments/documentation)"
                    echo "    (Run 'sudo bash scripts/setup_udev_rules.sh' to sync comments)"
                else
                    # Functional differences exist - this is important
                    echo "❌ $rule_file (polkit) installed but differs from source (functional differences)"
                    ALL_OK=false
                fi
            fi
        else
            echo "✓ $rule_file (polkit) installed (source not found, cannot verify content)"
        fi
    elif [ -f "$target_file" ]; then
        # File exists but we can't read it (permission issue, but file is present)
        echo "ℹ️  $rule_file (polkit) installed (requires sudo to verify content)"
    else
        # File doesn't exist (we can access directory, so this check is reliable)
        echo "❌ $rule_file (polkit) not found: $target_file"
        echo "    (Note: Run 'sudo ls $target_file' to verify)"
        ALL_OK=false
    fi
done

# Check user groups
echo ""
echo "Checking user groups..."

# Get user groups once and check membership
USER_GROUPS=$(id -nG "$CURRENT_USER" 2>/dev/null)
if [ $? -ne 0 ] || [ -z "$USER_GROUPS" ]; then
    echo "  ❌ Could not determine groups for user '$CURRENT_USER'"
    ALL_OK=false
else
    if echo "$USER_GROUPS" | grep -qw "lp"; then
        echo "  ✓ User '$CURRENT_USER' is in the 'lp' group"
    else
        echo "  ❌ User '$CURRENT_USER' is NOT in the 'lp' group"
        ALL_OK=false
    fi
    
    if echo "$USER_GROUPS" | grep -qw "dialout"; then
        echo "  ✓ User '$CURRENT_USER' is in the 'dialout' group"
    else
        echo "  ❌ User '$CURRENT_USER' is NOT in the 'dialout' group"
        ALL_OK=false
    fi
    
    if echo "$USER_GROUPS" | grep -qw "video"; then
        echo "  ✓ User '$CURRENT_USER' is in the 'video' group"
    else
        echo "  ❌ User '$CURRENT_USER' is NOT in the 'video' group"
        ALL_OK=false
    fi
fi

# Check device permissions
echo ""
echo "Checking device permissions..."

# Printer devices
PRINTER_PATHS=("/dev/usb/lp0" "/dev/usb/lp1" "/dev/usblp0" "/dev/usblp1")
DEVICE_OK=true
for path in "${PRINTER_PATHS[@]}"; do
    if [ -c "$path" ]; then
        if [ -r "$path" ] && [ -w "$path" ]; then
            echo "  ✓ Printer device $path is accessible"
        else
            echo "  ❌ Printer device $path exists but is not accessible"
            DEVICE_OK=false
            ALL_OK=false
        fi
    fi
done

# Framebuffer devices
if [ -c "/dev/fb0" ]; then
    if [ -r "/dev/fb0" ] && [ -w "/dev/fb0" ]; then
        echo "  ✓ Framebuffer device /dev/fb0 is accessible"
    else
        echo "  ❌ Framebuffer device /dev/fb0 exists but is not accessible"
        DEVICE_OK=false
        ALL_OK=false
    fi
fi

# Summary
echo ""
if [ "$ALL_OK" = "true" ]; then
    echo "✅ All udev rules and permissions appear to be configured correctly"
    exit 0
else
    echo "❌ Some udev rules or permissions need to be configured"
    echo ""
    echo "To set up all udev rules and permissions, run:"
    echo "  sudo bash scripts/setup_udev_rules.sh"
    echo ""
    echo "Or if the script is in dist:"
    echo "  sudo bash dist/scripts/setup_udev_rules.sh"
    echo ""
    echo "Note: This will update files that differ (including comment-only differences)"
    echo "      to keep installed files in sync with source files."
    exit 0  # Don't fail the build, just warn
fi

