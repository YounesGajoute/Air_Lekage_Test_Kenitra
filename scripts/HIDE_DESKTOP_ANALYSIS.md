# Analysis of hide-desktop.sh Script

## Current Script Overview

The script is designed to hide desktop environment components (panels, file managers, etc.) to create a clean kiosk mode experience.

## Script Analysis

### ✅ Good Practices
1. **Waits for X server** - Checks if X is ready before proceeding
2. **Comprehensive process killing** - Targets multiple desktop environments (LXDE, XFCE, MATE, etc.)
3. **Error handling** - Uses `|| true` to prevent failures
4. **Tool availability checks** - Checks for `xdotool` and `wmctrl` before using them

### ⚠️ Potential Issues

#### 1. **Timeout Conflict**
- **Service file**: Uses `timeout 5` (5 seconds max)
- **Script**: Waits up to 30 seconds for X server
- **Issue**: The 5-second timeout in the service will kill the script before it finishes waiting for X
- **Impact**: Script might exit before X is ready, processes might not be killed

#### 2. **Background Execution**
- Script runs in background (`&`) with `exit 0` immediately
- The service doesn't wait for the script to complete
- **Impact**: Desktop components might not be fully hidden before the app starts

#### 3. **Redundant X Server Check**
- Service already waits for X server (120 seconds) before calling this script
- Script waits again (30 seconds)
- **Impact**: Unnecessary delay, but shouldn't cause issues since X is already ready

#### 4. **Missing Tools**
- `xdotool` and `wmctrl` might not be installed
- Script handles this gracefully, but window hiding won't work

#### 5. **Process Killing Order**
- Kills processes without checking if they exist first
- Uses `pkill` which might be too aggressive
- **Impact**: Might kill processes that aren't desktop-related if names match

## Current Usage in Service

```bash
ExecStartPre=-/bin/bash -c 'export DISPLAY=:0; timeout 5 /bin/bash /home/bot/Air_Leakage_Test/scripts/hide-desktop.sh 2>/dev/null & exit 0'
```

**Issues:**
- `timeout 5` is too short if X server check takes time
- Background execution (`&`) means service doesn't wait
- `exit 0` immediately returns success without waiting

## Recommendations

### Option 1: Remove Redundant X Wait (Recommended)
Since the service already waits for X, remove the wait from the script:

```bash
#!/bin/bash
# Hide desktop environment windows and panels
# Note: X server is already verified by the service before this runs

export DISPLAY=${DISPLAY:-:0}

# Quick verification that X is ready (should already be ready)
if ! xset q >/dev/null 2>&1; then
    exit 0  # X not ready, but don't fail
fi

# ... rest of script
```

### Option 2: Run Synchronously
Remove background execution and let it run normally:

```bash
ExecStartPre=-/bin/bash /home/bot/Air_Leakage_Test/scripts/hide-desktop.sh
```

### Option 3: Increase Timeout
If keeping background execution, increase timeout:

```bash
ExecStartPre=-/bin/bash -c 'export DISPLAY=:0; timeout 30 /bin/bash /home/bot/Air_Leakage_Test/scripts/hide-desktop.sh 2>/dev/null & exit 0'
```

## Testing

To test if the script is working:

```bash
# Check if desktop processes are running
ps aux | grep -E "(lxpanel|pcmanfm|openbox)"

# Run the script manually
export DISPLAY=:0
bash /home/bot/Air_Leakage_Test/scripts/hide-desktop.sh

# Check logs
sudo journalctl -u air-leakage-test.service | grep -i "hide-desktop"
```

## Conclusion

The script is functional but has timing issues. The main problem is the 5-second timeout combined with a 30-second X server wait, which means the script might be killed before it completes.

**Recommended fix**: Remove the X server wait from the script since the service already handles it.
