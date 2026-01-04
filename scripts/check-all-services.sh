#!/bin/bash
# Check status of all services related to Air Leakage Test

echo "================================================================"
echo "Air Leakage Test - All Services Status Check"
echo "================================================================"
echo ""

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

# List of services to check
SERVICES=(
    "air-leakage-test.service"
    "air-leakage-test-bulletproof.service"
    "boot-splash.service"
    "hide-desktop.service"
    "hwclock-save.service"
    "arduino-uart.service"
    "usb-monitor.service"
    "usb-check.service"
    "set-time.service"
    "system-time-set.service"
)

# Function to check service status
check_service() {
    local service=$1
    local description=$2
    
    echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "${YELLOW}$service${NC}"
    if [ -n "$description" ]; then
        echo -e "   ${BLUE}$description${NC}"
    fi
    echo ""
    
    # Check if service file exists
    if systemctl list-unit-files "$service" >/dev/null 2>&1; then
        # Get status
        local is_active=$(systemctl is-active "$service" 2>/dev/null)
        local is_enabled=$(systemctl is-enabled "$service" 2>/dev/null)
        
        if [ "$is_active" = "active" ]; then
            echo -e "   Status: ${GREEN}ACTIVE${NC}"
        elif [ "$is_active" = "inactive" ]; then
            echo -e "   Status: ${YELLOW}INACTIVE${NC}"
        elif [ "$is_active" = "failed" ]; then
            echo -e "   Status: ${RED}FAILED${NC}"
        else
            echo -e "   Status: ${YELLOW}$is_active${NC}"
        fi
        
        if [ "$is_enabled" = "enabled" ]; then
            echo -e "   Enabled: ${GREEN}YES${NC}"
        elif [ "$is_enabled" = "disabled" ]; then
            echo -e "   Enabled: ${RED}NO${NC}"
        else
            echo -e "   Enabled: ${YELLOW}$is_enabled${NC}"
        fi
        
        # Get detailed state
        echo -e "   ${BLUE}Details:${NC}"
        systemctl show "$service" -p ActiveState,SubState,LoadState,UnitFileState,MainPID --no-pager 2>/dev/null | sed 's/^/      /' || true
        
        # Show last few log lines if active
        if [ "$is_active" = "active" ] || [ "$is_active" = "failed" ]; then
            echo -e "   ${BLUE}Recent activity:${NC}"
            journalctl -u "$service" -n 3 --no-pager 2>/dev/null | sed 's/^/      /' || true
        fi
    else
        echo -e "   ${RED}Service not found or not installed${NC}"
    fi
    echo ""
}

echo -e "${BLUE}=== Main Application Services ===${NC}"
echo ""
check_service "air-leakage-test.service" "Main Electron application in kiosk mode"
# air-leakage-test-bulletproof.service is an alternative version
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${YELLOW}air-leakage-test-bulletproof.service${NC}"
echo -e "   ${BLUE}Alternative bulletproof version of main service${NC}"
echo ""
if systemctl list-unit-files "air-leakage-test-bulletproof.service" >/dev/null 2>&1; then
    is_active=$(systemctl is-active "air-leakage-test-bulletproof.service" 2>/dev/null || echo "inactive")
    is_enabled=$(systemctl is-enabled "air-leakage-test-bulletproof.service" 2>/dev/null || echo "disabled")
    if [ "$is_active" = "active" ]; then
        echo -e "   Status: ${GREEN}ACTIVE${NC}"
    else
        echo -e "   Status: ${YELLOW}INACTIVE${NC} (${YELLOW}OPTIONAL${NC})"
    fi
    if [ "$is_enabled" = "enabled" ]; then
        echo -e "   Enabled: ${GREEN}YES${NC}"
    else
        echo -e "   Enabled: ${YELLOW}NO${NC} (${YELLOW}OPTIONAL${NC})"
    fi
    echo -e "   ${BLUE}Note: This is an alternative version. Main service is air-leakage-test.service${NC}"
else
    echo -e "   Status: ${YELLOW}NOT INSTALLED${NC} (${YELLOW}OPTIONAL${NC})"
    echo -e "   ${BLUE}Note: This is an optional alternative version. Not required if main service works.${NC}"
fi
echo ""

echo -e "${BLUE}=== Boot & Display Services ===${NC}"
echo ""
check_service "boot-splash.service" "Boot splash screen display"
check_service "hide-desktop.service" "Hide desktop environment"

echo -e "${BLUE}=== Hardware & RTC Services ===${NC}"
echo ""
check_service "hwclock-save.service" "Save system time to RTC on shutdown (oneshot)"
check_service "arduino-uart.service" "Arduino UART device detection and setup"

echo -e "${BLUE}=== USB Services ===${NC}"
echo ""
check_service "usb-monitor.service" "USB device monitoring"
check_service "usb-check.service" "Periodic USB device status check (optional monitoring)"

echo -e "${BLUE}=== Time Management Services ===${NC}"
echo ""
# Check for template service (set-time@.service) - this is the correct one
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${YELLOW}set-time@.service${NC}"
echo -e "   ${BLUE}Template service for setting system time (on-demand)${NC}"
echo ""
if systemctl list-unit-files "set-time@.service" >/dev/null 2>&1; then
    is_enabled=$(systemctl is-enabled "set-time@.service" 2>/dev/null || echo "disabled")
    if [ "$is_enabled" = "enabled" ] || [ "$is_enabled" = "static" ] || [ "$is_enabled" = "indirect" ]; then
        echo -e "   Status: ${GREEN}AVAILABLE (template service)${NC}"
        echo -e "   Enabled: ${GREEN}YES${NC}"
    else
        echo -e "   Status: ${GREEN}AVAILABLE (template service)${NC}"
        echo -e "   Enabled: ${YELLOW}$is_enabled${NC}"
    fi
    echo -e "   ${BLUE}Usage:${NC} systemctl start set-time@'2025-12-05_10:30:00'"
else
    echo -e "   Status: ${RED}Template service not found or not installed${NC}"
fi
echo ""

# Check legacy set-time.service (non-template, may be old)
check_service "set-time.service" "Set system time from RTC (legacy, non-template)"

# system-time-set.service has issues (uses template syntax but not a template)
# Mark as deprecated/unused
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${YELLOW}system-time-set.service${NC}"
echo -e "   ${BLUE}Deprecated service (uses template syntax but not a template)${NC}"
echo ""
if systemctl list-unit-files "system-time-set.service" >/dev/null 2>&1; then
    is_active=$(systemctl is-active "system-time-set.service" 2>/dev/null || echo "inactive")
    is_enabled=$(systemctl is-enabled "system-time-set.service" 2>/dev/null || echo "disabled")
    echo -e "   Status: ${YELLOW}$is_active${NC} (${YELLOW}DEPRECATED${NC})"
    echo -e "   Enabled: ${YELLOW}$is_enabled${NC}"
    echo -e "   ${YELLOW}Note: This service has template syntax issues. Use set-time@.service instead.${NC}"
else
    echo -e "   Status: ${YELLOW}NOT INSTALLED${NC} (${YELLOW}DEPRECATED${NC})"
    echo -e "   ${YELLOW}Note: This service is deprecated. Use set-time@.service instead.${NC}"
fi
echo ""

echo -e "${BLUE}=== Failed Services Summary ===${NC}"
echo ""
# Get failed services - handle both with and without legend
FAILED=$(systemctl list-units --type=service --state=failed --no-pager 2>/dev/null | grep -E "^\s+[a-zA-Z0-9@._-]+\.service" | awk '{print $1}' | grep -v "^$" || true)
if [ -z "$FAILED" ]; then
    echo -e "${GREEN}✓ No failed services found${NC}"
else
    echo -e "${RED}✗ Failed services:${NC}"
    echo "$FAILED" | while read service; do
        if [ -n "$service" ] && [ "$service" != "●" ]; then
            echo -e "   ${RED}$service${NC}"
        fi
    done
    echo ""
    echo -e "${YELLOW}To investigate failed services:${NC}"
    echo "$FAILED" | while read service; do
        if [ -n "$service" ] && [ "$service" != "●" ]; then
            echo "  sudo systemctl status $service"
            echo "  sudo journalctl -u $service -n 50"
        fi
    done
fi
echo ""

echo -e "${BLUE}=== Quick Commands Reference ===${NC}"
echo ""
echo -e "${CYAN}View detailed status:${NC}"
echo "  sudo systemctl status <service-name>"
echo ""
echo -e "${CYAN}View logs:${NC}"
echo "  bash /home/bot/Air_Leakage_Test/scripts/view-logs.sh systemd"
echo "  bash /home/bot/Air_Leakage_Test/scripts/view-logs.sh recent 100"
echo ""
echo -e "${CYAN}Start/Stop/Restart service:${NC}"
echo "  sudo systemctl start <service-name>"
echo "  sudo systemctl stop <service-name>"
echo "  sudo systemctl restart <service-name>"
echo ""
echo -e "${CYAN}Enable/Disable service:${NC}"
echo "  sudo systemctl enable <service-name>"
echo "  sudo systemctl disable <service-name>"
echo ""
echo -e "${CYAN}Check all service logs:${NC}"
echo "  bash /home/bot/Air_Leakage_Test/services/check-all-service-logs.sh"
echo ""
echo "================================================================"
echo -e "${GREEN}Service status check complete${NC}"
echo "================================================================"
