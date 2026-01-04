# Service Testing Guide

## Quick Test Commands

### 1. Test Arduino Service

```bash
cd /home/bot/Air_Leakage_Test

# Update validation library first (if needed)
sudo bash services/update-validation-library.sh

# Test the service
sudo systemctl restart arduino-uart.service
sudo systemctl status arduino-uart.service
sudo journalctl -u arduino-uart.service -n 20

# Check environment file
cat /etc/systemd/system/arduino-uart.env
ls -la /etc/systemd/system/arduino-uart.env
```

**Expected Results**:
- ✅ Service starts successfully
- ✅ Environment file created with correct permissions (644)
- ✅ Arduino detected (if connected) or graceful fallback message

---

### 2. Test USB Monitor Service

```bash
cd /home/bot/Air_Leakage_Test

# Run comprehensive test
sudo bash services/test-usb-monitor.sh

# Or test manually
sudo systemctl restart usb-monitor.service
sudo systemctl status usb-monitor.service
sudo journalctl -u usb-monitor.service -n 20

# Check media directory
ls -la /media/bot
```

**Expected Results**:
- ✅ Service starts successfully
- ✅ `/media/bot` directory created with correct permissions
- ✅ USB devices detected (if any connected)
- ✅ Permissions fixed on existing mounts

---

### 3. Test RTC Service

```bash
# Test the service
sudo systemctl restart hwclock-restore.service
sudo systemctl status hwclock-restore.service

# Verify timeout is set
systemctl show hwclock-restore.service | grep TimeoutStartSec

# Check logs
sudo journalctl -u hwclock-restore.service -n 10
```

**Expected Results**:
- ✅ Service starts successfully
- ✅ Timeout is set: `TimeoutStartSec=5s`
- ✅ RTC time restored (or graceful failure if RTC unavailable)

---

## All Services Test

```bash
cd /home/bot/Air_Leakage_Test

# Test all services
echo "Testing arduino-uart.service..."
sudo systemctl restart arduino-uart.service && echo "✓" || echo "✗"

echo "Testing usb-monitor.service..."
sudo systemctl restart usb-monitor.service && echo "✓" || echo "✗"

echo "Testing hwclock-restore.service..."
sudo systemctl restart hwclock-restore.service && echo "✓" || echo "✗"

# Check all statuses
echo ""
echo "Service Status:"
systemctl status arduino-uart.service --no-pager | head -3
systemctl status usb-monitor.service --no-pager | head -3
systemctl status hwclock-restore.service --no-pager | head -3
```

---

## Troubleshooting

### If arduino-uart.service fails:

1. **Update validation library**:
   ```bash
   sudo bash services/update-validation-library.sh
   ```

2. **Check script syntax**:
   ```bash
   bash -n services/setup-arduino-uart.sh
   ```

3. **Run script manually**:
   ```bash
   sudo bash services/setup-arduino-uart.sh
   ```

4. **Check logs**:
   ```bash
   sudo journalctl -u arduino-uart.service -n 30
   ```

### If usb-monitor.service fails:

1. **Check script syntax**:
   ```bash
   bash -n services/ensure-usb-detection.sh
   ```

2. **Run script manually**:
   ```bash
   sudo bash services/ensure-usb-detection.sh
   ```

3. **Check logs**:
   ```bash
   sudo journalctl -u usb-monitor.service -n 30
   cat /var/log/air-leakage-usb-detection.log
   ```

---

## Verification Checklist

After testing all services:

- [ ] arduino-uart.service starts successfully
- [ ] usb-monitor.service starts successfully
- [ ] hwclock-restore.service starts successfully
- [ ] Environment file has correct permissions (644)
- [ ] Media directory exists with correct permissions
- [ ] Validation library loads without errors
- [ ] All services are enabled for boot
- [ ] No syntax errors in scripts
- [ ] Logs show no critical errors

---

*Last Updated: After service implementation*
