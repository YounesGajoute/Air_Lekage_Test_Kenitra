# Troubleshooting Guide: Systemd Services & Udev Rules

## Table of Contents

1. [Service Failures](#service-failures)
2. [USB Device Detection Issues](#usb-device-detection-issues)
3. [Arduino Connection Problems](#arduino-connection-problems)
4. [Boot Sequence Problems](#boot-sequence-problems)
5. [Log Analysis Techniques](#log-analysis-techniques)
6. [Common Error Messages](#common-error-messages)

---

## Service Failures

### Service Won't Start

**Symptoms**: Service fails to start or immediately stops

**Diagnosis**:
```bash
# Check service status
sudo systemctl status <service-name>

# Check recent logs
sudo journalctl -u <service-name> -n 50 --no-pager

# Check if service is enabled
systemctl is-enabled <service-name>
```

**Common Causes**:
1. Missing dependencies
2. Script errors
3. Permission issues
4. Resource constraints

**Solutions**:
```bash
# Check dependencies
systemctl list-dependencies <service-name>

# Verify script exists and is executable
ls -la /path/to/script.sh
chmod +x /path/to/script.sh

# Check permissions
sudo -u <user> /path/to/script.sh

# Reload systemd after changes
sudo systemctl daemon-reload
```

### Service Keeps Restarting

**Symptoms**: Service starts but immediately fails and restarts in a loop

**Diagnosis**:
```bash
# Check restart count
systemctl show <service-name> | grep Restart

# Check logs for errors
sudo journalctl -u <service-name> -f

# Check rate limiting
systemctl show <service-name} | grep StartLimit
```

**Solutions**:
```bash
# Temporarily stop service to investigate
sudo systemctl stop <service-name>

# Check script for errors
bash -x /path/to/script.sh

# Increase restart delay
# Edit service file and increase RestartSec
```

---

## USB Device Detection Issues

### USB Storage Not Detected

**Symptoms**: USB drive plugged in but not mounted or accessible

**Diagnosis**:
```bash
# Check if device is detected by kernel
lsblk
dmesg | tail -20

# Check udev rules
sudo udevadm test /dev/sda1

# Check systemd service
systemctl status usb-storage@sda1.service

# Monitor udev events
sudo udevadm monitor --property
```

**Solutions**:
```bash
# Reload udev rules
sudo udevadm control --reload-rules
sudo udevadm trigger --subsystem-match=block

# Manually trigger service
sudo systemctl start usb-storage@sda1.service

# Check mount points
mount | grep /media
ls -la /media/bot/

# Fix permissions manually
sudo /usr/local/bin/fix-usb-permissions.sh /dev/sda1
```

### USB Printer Not Detected

**Symptoms**: USB printer plugged in but not accessible

**Diagnosis**:
```bash
# Check if printer device exists
ls -la /dev/usb/lp*
ls -la /dev/lp*

# Check usblp module
lsmod | grep usblp

# Check systemd service
systemctl status usb-printer@lp0.service

# Check udev rules
sudo udevadm test /dev/usb/lp0
```

**Solutions**:
```bash
# Load usblp module
sudo modprobe usblp

# Reload udev rules
sudo udevadm control --reload-rules
sudo udevadm trigger --subsystem-match=usbmisc

# Manually trigger service
sudo systemctl start usb-printer@lp0.service

# Check detection script
sudo /home/bot/Air_Leakage_Test/scripts/detect-usb-devices.sh
```

### USB Device Mounted with Wrong Permissions

**Symptoms**: USB device mounted but bot user cannot write

**Diagnosis**:
```bash
# Check mount options
findmnt /dev/sda1

# Check ownership
ls -ld /media/bot/*

# Check permissions
stat /media/bot/<mount-point>
```

**Solutions**:
```bash
# Fix permissions
sudo /usr/local/bin/fix-usb-permissions.sh /dev/sda1

# Or remount manually
sudo umount /dev/sda1
sudo /usr/local/bin/usb-mount-handler.sh /dev/sda1
```

---

## Arduino Connection Problems

### Arduino Not Detected

**Symptoms**: Application cannot find Arduino port

**Diagnosis**:
```bash
# Check Arduino service
sudo systemctl status arduino-uart.service
sudo journalctl -u arduino-uart.service

# Check environment file
cat /etc/systemd/system/arduino-uart.env

# List serial devices
ls -la /dev/ttyACM* /dev/ttyUSB*

# Check udev rules
sudo udevadm test /dev/ttyACM0
```

**Solutions**:
```bash
# Restart Arduino service
sudo systemctl restart arduino-uart.service

# Check if Arduino is connected
dmesg | grep -i arduino
lsusb | grep -i arduino

# Verify permissions
ls -la /dev/ttyACM*
# Should show dialout group

# Manually run setup script
sudo /home/bot/Air_Leakage_Test/services/setup-arduino-uart.sh
```

### Arduino Port Wrong or Changes

**Symptoms**: Arduino port changes between reboots

**Diagnosis**:
```bash
# Check current port
cat /etc/systemd/system/arduino-uart.env

# Check all available ports
ls -la /dev/ttyACM* /dev/ttyUSB*
```

**Solutions**:
```bash
# Restart service to re-detect
sudo systemctl restart arduino-uart.service

# Or manually set port in env file
echo "ARDUINO_UART_PORT=/dev/ttyACM0" | sudo tee /etc/systemd/system/arduino-uart.env
sudo systemctl restart arduino-uart.service
```

---

## Boot Sequence Problems

### Services Start in Wrong Order

**Symptoms**: Application starts before dependencies are ready

**Diagnosis**:
```bash
# Analyze boot sequence
systemd-analyze
systemd-analyze blame
systemd-analyze critical-chain

# Check service dependencies
systemctl list-dependencies air-leakage-test.service
```

**Solutions**:
```bash
# Verify service dependencies in service files
# Ensure After= and Before= are correct

# Check if services are enabled
systemctl list-unit-files | grep enabled

# Reload systemd
sudo systemctl daemon-reload
```

### Boot Takes Too Long

**Symptoms**: System takes excessive time to boot

**Diagnosis**:
```bash
# Analyze boot time
systemd-analyze
systemd-analyze blame
systemd-analyze critical-chain

# Check for hanging services
systemctl list-jobs
```

**Solutions**:
```bash
# Check service timeouts
# Services should have TimeoutStartSec set

# Disable unnecessary services
sudo systemctl disable <unnecessary-service>

# Check for script errors causing delays
sudo journalctl -b | grep -i error
```

---

## Log Analysis Techniques

### View Service Logs

```bash
# Real-time logs
sudo journalctl -u <service-name> -f

# Last 50 lines
sudo journalctl -u <service-name> -n 50

# Since boot
sudo journalctl -u <service-name> -b

# With timestamps
sudo journalctl -u <service-name> -o short-precise

# Errors only
sudo journalctl -u <service-name> -p err
```

### View All Service Logs

```bash
# Multiple services
sudo journalctl -u air-leakage-test.service -u arduino-uart.service -u usb-monitor.service

# All services
sudo journalctl -u '*'
```

### Filter Logs

```bash
# By time
sudo journalctl --since "1 hour ago"
sudo journalctl --since "2024-01-01 12:00:00"

# By priority
sudo journalctl -p warning
sudo journalctl -p err..crit

# By keyword
sudo journalctl | grep -i "error"
sudo journalctl | grep -i "usb"
```

### Export Logs

```bash
# To file
sudo journalctl -u <service-name> > service.log

# Boot analysis
systemd-analyze plot > boot.svg
```

---

## Common Error Messages

### "Failed to start service"

**Cause**: Service script failed or dependency missing

**Solution**:
```bash
# Check service status
sudo systemctl status <service-name>

# Check script manually
sudo -u <user> /path/to/script.sh

# Check dependencies
systemctl list-dependencies <service-name>
```

### "Device not found"

**Cause**: Device not connected or udev rules not working

**Solution**:
```bash
# Check if device exists
ls -la /dev/<device>

# Reload udev rules
sudo udevadm control --reload-rules
sudo udevadm trigger

# Check udev rules
sudo udevadm test /dev/<device>
```

### "Permission denied"

**Cause**: User doesn't have access to device or file

**Solution**:
```bash
# Check permissions
ls -la /dev/<device>
ls -la /path/to/file

# Check user groups
groups <user>

# Fix permissions
sudo chmod 664 /dev/<device>
sudo chgrp <group> /dev/<device>
```

### "Timeout waiting for service"

**Cause**: Service taking too long to start

**Solution**:
```bash
# Check service timeout
systemctl show <service-name> | grep Timeout

# Increase timeout in service file
# Add: TimeoutStartSec=60

# Check for hanging operations
sudo journalctl -u <service-name> -f
```

### "Resource limit exceeded"

**Cause**: Service using too much CPU or memory

**Solution**:
```bash
# Check resource usage
systemctl status <service-name>
top -p $(pgrep -f <service-name>)

# Check resource limits
systemctl show <service-name> | grep Limit

# Adjust limits in service file if needed
```

---

## Quick Diagnostic Commands

```bash
# Service status overview
systemctl list-units --type=service --state=failed

# Check all enabled services
systemctl list-unit-files | grep enabled

# Boot time analysis
systemd-analyze
systemd-analyze blame

# Recent errors
sudo journalctl -p err -b

# USB devices
lsblk
lsusb
ls -la /dev/usb/

# Arduino
cat /etc/systemd/system/arduino-uart.env
ls -la /dev/ttyACM* /dev/ttyUSB*

# Mount points
mount | grep /media
df -h
```

---

## Getting Help

If issues persist:

1. **Collect Information**:
   ```bash
   # Service status
   systemctl status <service-name> > service-status.txt
   
   # Recent logs
   sudo journalctl -u <service-name> -n 100 > service-logs.txt
   
   # Boot analysis
   systemd-analyze > boot-analysis.txt
   ```

2. **Check Documentation**:
   - `/home/bot/Air_Leakage_Test/services/README.md`
   - `/home/bot/Air_Leakage_Test/services/DEEP_ANALYSIS_SYSTEMD_UDEV.md`

3. **Review Service Files**:
   - Check service definitions in `/home/bot/Air_Leakage_Test/services/`
   - Verify script paths and permissions

---

**Last Updated**: $(date)  
**Version**: 1.0
