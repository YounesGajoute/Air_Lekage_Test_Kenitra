#!/bin/bash
# View application logs - convenient script to see all logs

echo "================================================================"
echo "Air Leakage Test - Application Logs Viewer"
echo "================================================================"
echo ""

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Check which log to show
LOG_TYPE=${1:-all}

case "$LOG_TYPE" in
    systemd|sd|system)
        echo -e "${BLUE}=== Systemd Service Logs ===${NC}"
        echo ""
        echo "Press Ctrl+C to exit"
        echo ""
        sudo journalctl -u air-leakage-test.service -f
        ;;
    app|startup|application)
        echo -e "${BLUE}=== Application Startup Log ===${NC}"
        echo ""
        echo "Press Ctrl+C to exit"
        echo ""
        tail -f /home/bot/air-leakage-startup.log 2>/dev/null || echo "Log file not found: /home/bot/air-leakage-startup.log"
        ;;
    usb|usbsb|usb-detection|usbdetection)
        echo -e "${BLUE}=== USB Detection Log ===${NC}"
        echo ""
        echo "Press Ctrl+C to exit"
        echo ""
        sudo tail -f /var/log/air-leakage-usb-detection.log 2>/dev/null || echo "Log file not found: /var/log/air-leakage-usb-detection.log"
        ;;
    recent|last)
        LINES=${2:-50}
        echo -e "${BLUE}=== Recent Systemd Logs (last $LINES lines) ===${NC}"
        echo ""
        sudo journalctl -u air-leakage-test.service -n "$LINES" --no-pager
        echo ""
        echo -e "${BLUE}=== Recent Application Log (last $LINES lines) ===${NC}"
        echo ""
        tail -n "$LINES" /home/bot/air-leakage-startup.log 2>/dev/null || echo "Log file not found"
        ;;
    other|others|all-services|allservices)
        LINES=${2:-100}
        SINCE=${3:-"1 hour ago"}
        echo -e "${BLUE}=== All Service Logs (excluding air-leakage-test.service) ===${NC}"
        echo -e "${YELLOW}Showing last $LINES lines since $SINCE${NC}"
        echo ""
        echo "Press Ctrl+C to exit (if following)"
        echo ""
        if [ "$4" = "follow" ] || [ "$4" = "-f" ]; then
            sudo journalctl -f --no-pager | grep -v "air-leakage-test" --line-buffered
        else
            sudo journalctl --since "$SINCE" -n "$LINES" --no-pager | grep -v "air-leakage-test"
        fi
        ;;
    analyze|analysis|issues)
        LINES=${2:-200}
        echo -e "${BLUE}=== Log Analysis - Identifying Issues ===${NC}"
        echo ""
        echo -e "${YELLOW}Analyzing last $LINES lines...${NC}"
        echo ""
        
        # Get logs
        LOGS=$(sudo journalctl -u air-leakage-test.service -n "$LINES" --no-pager)
        
        # Count printer errors
        PRINTER_ERRORS=$(echo "$LOGS" | grep -c "Printer reinitialization: Printer not available" || echo "0")
        PRINTER_DETECTIONS=$(echo "$LOGS" | grep -c "Printer device detected" || echo "0")
        
        # Count GeneralSettings warnings
        SETTINGS_WARNINGS=$(echo "$LOGS" | grep -c "GeneralSettings.*shouldShow" || echo "0")
        
        # Count ZPL generations
        ZPL_COUNT=$(echo "$LOGS" | grep -c "Generated ZPL" || echo "0")
        
        # Show summary
        echo -e "${GREEN}=== Summary ===${NC}"
        echo "  Printer detections: $PRINTER_DETECTIONS"
        echo "  Printer errors: $PRINTER_ERRORS"
        echo "  GeneralSettings warnings: $SETTINGS_WARNINGS"
        echo "  ZPL print jobs: $ZPL_COUNT"
        echo ""
        
        if [ "$PRINTER_ERRORS" -gt 10 ]; then
            echo -e "${YELLOW}⚠ WARNING: High number of printer errors detected!${NC}"
            echo "   The printer at /dev/usb/lp0 is being detected but reinitialization keeps failing."
            echo "   This suggests a printer communication issue."
            echo ""
        fi
        
        if [ "$SETTINGS_WARNINGS" -gt 50 ]; then
            echo -e "${YELLOW}⚠ WARNING: Excessive GeneralSettings warnings!${NC}"
            echo "   The settings component is logging warnings repeatedly."
            echo "   This may indicate a rendering loop or unnecessary re-renders."
            echo ""
        fi
        
        # Show recent errors
        echo -e "${BLUE}=== Recent Printer Errors ===${NC}"
        echo "$LOGS" | grep "Printer reinitialization: Printer not available" | tail -5 || echo "No recent printer errors"
        echo ""
        
        # Show recent warnings
        echo -e "${BLUE}=== Recent GeneralSettings Warnings (sample) ===${NC}"
        echo "$LOGS" | grep "GeneralSettings.*shouldShow" | tail -3 || echo "No recent settings warnings"
        ;;
    printer|printer-errors)
        LINES=${2:-100}
        echo -e "${BLUE}=== Printer-Related Logs ===${NC}"
        echo ""
        if [ "$3" = "follow" ] || [ "$3" = "-f" ]; then
            echo "Press Ctrl+C to exit"
            echo ""
            sudo journalctl -u air-leakage-test.service -f --no-pager | grep --line-buffered -i "printer\|zpl"
        else
            sudo journalctl -u air-leakage-test.service -n "$LINES" --no-pager | grep -i "printer\|zpl"
        fi
        ;;
    warnings|warn)
        LINES=${2:-100}
        echo -e "${BLUE}=== Warning Messages Only ===${NC}"
        echo ""
        if [ "$3" = "follow" ] || [ "$3" = "-f" ]; then
            echo "Press Ctrl+C to exit"
            echo ""
            sudo journalctl -u air-leakage-test.service -f --no-pager | grep --line-buffered -i "warn\|error\|fail"
        else
            sudo journalctl -u air-leakage-test.service -n "$LINES" --no-pager | grep -i "warn\|error\|fail"
        fi
        ;;
    all|*)
        echo -e "${GREEN}Available log commands:${NC}"
        echo ""
        echo "  ${YELLOW}Systemd logs (real-time):${NC}"
        echo "    $0 systemd"
        echo "    or: sudo journalctl -u air-leakage-test.service -f"
        echo ""
        echo "  ${YELLOW}Application startup log (real-time):${NC}"
        echo "    $0 app"
        echo "    or: tail -f /home/bot/air-leakage-startup.log"
        echo ""
        echo "  ${YELLOW}USB detection log (real-time):${NC}"
        echo "    $0 usb"
        echo "    or: sudo tail -f /var/log/air-leakage-usb-detection.log"
        echo ""
        echo "  ${YELLOW}Recent logs (last N lines, default 50):${NC}"
        echo "    $0 recent [N]"
        echo "    or: sudo journalctl -u air-leakage-test.service -n 50"
        echo ""
        echo "  ${YELLOW}All service logs (excluding air-leakage-test.service):${NC}"
        echo "    $0 other [LINES] [SINCE] [follow]"
        echo "    Example: $0 other 100 \"1 hour ago\""
        echo "    Example: $0 other 50 \"30 minutes ago\" follow"
        echo "    or: sudo journalctl --since \"1 hour ago\" | grep -v \"air-leakage-test\""
        echo ""
        echo "  ${YELLOW}Log analysis (identify issues):${NC}"
        echo "    $0 analyze [LINES]"
        echo "    Example: $0 analyze 200"
        echo ""
        echo "  ${YELLOW}Printer-related logs:${NC}"
        echo "    $0 printer [LINES] [follow]"
        echo "    Example: $0 printer 50"
        echo "    Example: $0 printer 50 follow"
        echo ""
        echo "  ${YELLOW}Warnings and errors only:${NC}"
        echo "    $0 warnings [LINES] [follow]"
        echo "    Example: $0 warnings 100"
        echo ""
        echo -e "${GREEN}Quick commands:${NC}"
        echo "  sudo journalctl -u air-leakage-test.service -f          # Follow systemd logs"
        echo "  tail -f /home/bot/air-leakage-startup.log              # Follow app log"
        echo "  sudo journalctl -u air-leakage-test.service -n 100      # Last 100 lines"
        echo "  sudo journalctl -u air-leakage-test.service --since boot  # All since boot"
        echo ""
        echo -e "${BLUE}Showing recent logs now...${NC}"
        echo ""
        echo -e "${BLUE}=== Systemd Logs (last 30 lines) ===${NC}"
        sudo journalctl -u air-leakage-test.service -n 30 --no-pager
        echo ""
        echo -e "${BLUE}=== Application Log (last 30 lines) ===${NC}"
        tail -n 30 /home/bot/air-leakage-startup.log 2>/dev/null || echo "Log file not found"
        ;;
esac

