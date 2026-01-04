# Plymouth Quit Service Override Analysis

## Current Configuration

### Override File Location
```
/usr/lib/systemd/system/plymouth-quit.service.d/override.conf
```

### Current Content
```ini
[Service]
ExecStartPost=/bin/sleep 1
```

## Analysis

### 1. Override Purpose
The override adds a 1-second delay after Plymouth quits. This is likely to:
- Allow smooth transition from Plymouth to application
- Prevent flickering during display handoff
- Give the system time to complete Plymouth cleanup

### 2. Service Status
- **plymouth-quit.service**: MASKED (disabled)
- **plymouth-quit-wait.service**: MASKED (disabled)
- **plymouth-quit-on-ready.service**: Custom service (active)

### 3. Service Dependencies

#### Original plymouth-quit.service
```ini
[Unit]
Description=Terminate Plymouth Boot Screen
After=rc-local.service plymouth-start.service systemd-user-sessions.service

[Service]
ExecStart=-/usr/bin/plymouth quit
Type=oneshot
RemainAfterExit=yes
TimeoutSec=20
```

#### With Override Applied
```ini
[Service]
ExecStart=-/usr/bin/plymouth quit
ExecStartPost=/bin/sleep 1
Type=oneshot
RemainAfterExit=yes
TimeoutSec=20
```

### 4. Integration with Air Leakage Service

The `airleakage.service` currently references:
```ini
After=network.target plymouth-quit.service
Wants=plymouth-quit.service
```

**Issue**: Since `plymouth-quit.service` is masked, this dependency will:
- Not block the service (Wants is non-blocking)
- But may cause confusion in logs
- The actual Plymouth quit is handled by `plymouth-quit-on-ready.service`

### 5. Custom Service

The system uses a custom service instead:
```ini
/etc/systemd/system/plymouth-quit-on-ready.service
```

This service:
- Waits for the application GUI to be ready
- Quits Plymouth when the application window appears
- Does not block boot process
- Runs in background until GUI is ready

## Recommendations

### Option 1: Keep Current Setup (Recommended)
- Keep `plymouth-quit.service` masked
- Use `plymouth-quit-on-ready.service` for controlled quit
- Remove `plymouth-quit.service` references from `airleakage.service`

### Option 2: Use Standard Service
- Unmask `plymouth-quit.service`
- Remove custom `plymouth-quit-on-ready.service`
- Update `airleakage.service` to properly wait for Plymouth quit

### Option 3: Hybrid Approach
- Keep override for delay
- Use custom service for application-specific quit timing
- Keep standard service masked

## Current Override Analysis

### What the Override Does
```ini
ExecStartPost=/bin/sleep 1
```

This adds a 1-second delay **after** Plymouth quits. However, since the service is masked, this override is not currently active.

### When It Would Be Used
If `plymouth-quit.service` were unmasked and started, the override would:
1. Execute `plymouth quit` command
2. Wait 1 second after quit completes
3. Then mark service as complete

### Impact Assessment
- **Current State**: Override exists but service is masked, so no effect
- **If Unmasked**: Would add 1-second delay after Plymouth quits
- **Recommendation**: Keep service masked, override is harmless but unused

## Verification Commands

```bash
# Check override file
cat /usr/lib/systemd/system/plymouth-quit.service.d/override.conf

# Check service status
systemctl status plymouth-quit.service

# Check if masked
systemctl is-masked plymouth-quit.service

# Check custom service
systemctl status plymouth-quit-on-ready.service

# Check dependencies
systemctl show airleakage.service | grep -i plymouth
```

## Conclusion

The override configuration is correct but currently unused because:
1. `plymouth-quit.service` is masked
2. System uses custom `plymouth-quit-on-ready.service` instead
3. Override would only take effect if service is unmasked

**Recommendation**: 
- Keep current setup (service masked, custom service active)
- Override can remain as-is (harmless when service is masked)
- Consider removing `plymouth-quit.service` references from `airleakage.service` to avoid confusion

