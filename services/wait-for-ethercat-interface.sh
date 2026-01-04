#!/bin/bash
# Wait for EtherCAT network interface to be ready before starting application
# This ensures the interface is UP and stable before EtherCAT initialization
# CRITICAL: This script must not fail the service - it's advisory only

# Don't use strict error handling - we want to continue even if some checks fail
set +euo pipefail

INTERFACE="${ETHERCAT_INTERFACE:-eth0}"
MAX_WAIT=${ETHERCAT_MAX_WAIT:-60}  # Increased to 60 seconds for slow boot systems
CHECK_INTERVAL=2  # Check every 2 seconds (less frequent, more stable)
STABILIZATION_DELAY=3  # Wait 3 seconds after interface is UP before considering it ready

echo "[wait-for-ethercat] Waiting for interface $INTERFACE to be ready (max ${MAX_WAIT}s)..."

# Wait for interface to exist
INTERFACE_EXISTS=false
for i in $(seq 1 $MAX_WAIT); do
    if [ -d "/sys/class/net/$INTERFACE" ]; then
        echo "[wait-for-ethercat] ✓ Interface $INTERFACE exists"
        INTERFACE_EXISTS=true
        break
    fi
    if [ $((i % 5)) -eq 0 ]; then
        echo "[wait-for-ethercat] Waiting for interface $INTERFACE to appear... ($i/${MAX_WAIT}s)"
    fi
    sleep $CHECK_INTERVAL
done

if [ "$INTERFACE_EXISTS" = "false" ]; then
    echo "[wait-for-ethercat] ⚠️  WARNING: Interface $INTERFACE not found after ${MAX_WAIT}s"
    echo "[wait-for-ethercat] Available interfaces: $(ls /sys/class/net/ 2>/dev/null | tr '\n' ' ' || echo 'none')"
    echo "[wait-for-ethercat] Service will start anyway - interface may be configured later"
    exit 0
fi

# Wait for interface to be UP and disable PROMISC mode (required for EtherCAT)
INTERFACE_UP=false
ATTEMPTED_BRING_UP=false
HELPER_SCRIPT="/home/bot/Air_Leakage_Test/scripts/ethercat_interface_up.sh"

for i in $(seq 1 $MAX_WAIT); do
    if ip link show "$INTERFACE" 2>/dev/null | grep -q "state UP"; then
        # Check if interface is in PROMISC mode (EtherCAT doesn't work with PROMISC)
        if ip link show "$INTERFACE" 2>/dev/null | grep -q "PROMISC"; then
            echo "[wait-for-ethercat] ⚠️  Interface $INTERFACE is in PROMISC mode (disabling for EtherCAT)..."
            sudo ip link set "$INTERFACE" promisc off 2>/dev/null || true
            sleep 1
        fi
        echo "[wait-for-ethercat] ✓ Interface $INTERFACE is UP"
        INTERFACE_UP=true
        break
    fi
    
    # Try to bring interface up proactively after 3 attempts (6 seconds) or at the end
    if [ "$ATTEMPTED_BRING_UP" = "false" ] && ([ $i -ge 3 ] || [ $i -eq $MAX_WAIT ]); then
        echo "[wait-for-ethercat] Interface $INTERFACE is DOWN, attempting to bring it up..."
        ATTEMPTED_BRING_UP=true
        
        # Try using helper script if available (uses sudo)
        if [ -f "$HELPER_SCRIPT" ]; then
            echo "[wait-for-ethercat] Using helper script to bring interface up..."
            bash "$HELPER_SCRIPT" "$INTERFACE" promisc_off 2>&1 | while IFS= read -r line; do
                echo "[wait-for-ethercat] $line"
            done || true
        else
            # Fallback: try with sudo directly
            echo "[wait-for-ethercat] Bringing interface up with sudo..."
            sudo ip link set "$INTERFACE" promisc off 2>/dev/null || true
            sudo ip link set "$INTERFACE" up 2>/dev/null || true
        fi
        
        # Wait a bit longer after attempting to bring it up
        sleep 3
        
        # Check again after bringing it up
        if ip link show "$INTERFACE" 2>/dev/null | grep -q "state UP"; then
            echo "[wait-for-ethercat] ✓ Interface $INTERFACE is now UP (after manual bring-up)"
            INTERFACE_UP=true
            break
        else
            echo "[wait-for-ethercat] Interface bring-up attempted, waiting for it to stabilize..."
        fi
    fi
    
    if [ $((i % 5)) -eq 0 ]; then
        echo "[wait-for-ethercat] Waiting for interface $INTERFACE to be UP... ($i/${MAX_WAIT}s)"
    fi
    sleep $CHECK_INTERVAL
done

if [ "$INTERFACE_UP" = "false" ]; then
    echo "[wait-for-ethercat] ⚠️  WARNING: Interface $INTERFACE could not be brought UP"
    echo "[wait-for-ethercat] Service will start anyway - EtherCAT may fail"
    exit 0
fi

# Check carrier status BEFORE cycling (to avoid disrupting working connection)
CARRIER_FILE="/sys/class/net/$INTERFACE/carrier"
HAS_CARRIER=false
if [ -r "$CARRIER_FILE" ]; then
    CARRIER=$(cat "$CARRIER_FILE" 2>/dev/null || echo "0")
    if [ "$CARRIER" = "1" ]; then
        echo "[wait-for-ethercat] ✓ Interface $INTERFACE has carrier signal (device connected)"
        HAS_CARRIER=true
    else
        echo "[wait-for-ethercat] ⚠️  Interface $INTERFACE has NO-CARRIER (device may not be connected)"
        echo "[wait-for-ethercat]    This is OK - device may connect later"
    fi
else
    echo "[wait-for-ethercat] ⚠️  Cannot read carrier status for $INTERFACE (may be virtual interface)"
fi

# CRITICAL: Only cycle interface if it doesn't have carrier
# Cycling a working interface can disrupt EtherCAT communication
if [ "$HAS_CARRIER" = "false" ]; then
    echo "[wait-for-ethercat] Interface has no carrier - cycling to ensure EtherCAT readiness..."
    # Try using helper script if available (uses sudo)
    HELPER_SCRIPT="/home/bot/Air_Leakage_Test/scripts/ethercat_interface_up.sh"
    if [ -f "$HELPER_SCRIPT" ]; then
        sudo ip link set "$INTERFACE" down 2>/dev/null || true
        bash "$HELPER_SCRIPT" "$INTERFACE" promisc_off 2>/dev/null || true
    else
        # Fallback: try with sudo directly
        sudo ip link set "$INTERFACE" down 2>/dev/null || true
        sudo ip link set "$INTERFACE" promisc off 2>/dev/null || true
        sudo ip link set "$INTERFACE" up 2>/dev/null || true
    fi
    sleep 2
    sleep $STABILIZATION_DELAY
    echo "[wait-for-ethercat] Interface cycled (down/up, PROMISC disabled)"
    
    # Check carrier again after cycling
    if [ -r "$CARRIER_FILE" ]; then
        CARRIER=$(cat "$CARRIER_FILE" 2>/dev/null || echo "0")
        if [ "$CARRIER" = "1" ]; then
            echo "[wait-for-ethercat] ✓ Interface $INTERFACE now has carrier signal after cycling"
        fi
    fi
else
    echo "[wait-for-ethercat] Interface already has carrier - skipping cycle to avoid disruption"
    # Still wait a bit for interface to stabilize
    sleep $STABILIZATION_DELAY
fi

# Final verification: ensure interface is still UP
if ip link show "$INTERFACE" 2>/dev/null | grep -q "state UP"; then
    echo "[wait-for-ethercat] ✅ Interface $INTERFACE is ready for EtherCAT"
else
    echo "[wait-for-ethercat] ⚠️  WARNING: Interface $INTERFACE is not UP after preparation"
fi

exit 0

