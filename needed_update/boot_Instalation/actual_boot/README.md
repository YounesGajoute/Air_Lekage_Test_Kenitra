# Air Leakage Test System - Boot Configuration Setup Guide

This guide provides step-by-step instructions to configure the Raspberry Pi system for a seamless boot experience with:
- **Plymouth boot logo** visible until the application GUI is ready
- **No console output** during boot sequence
- **No desktop environment** visible - only the application GUI
- **Optimized boot time** with proper service dependencies

---

## 📋 Prerequisites

- Raspberry Pi running Raspberry Pi OS (or compatible Debian-based system)
- User `bot` exists and has sudo privileges
- Application located at `/home/bot/Air_Leakage_Test`
- Display manager (lightdm) installed and configured
- Plymouth installed and configured

---

## 🔧 Step-by-Step Installation

### Step 1: Install Required Packages

```bash
sudo apt-get update
sudo apt-get install -y \
    plymouth \
    plymouth-themes \
    xdotool \
    wmctrl \
    unclutter \
    x11-xserver-utils \
    xauth
```

### Step 2: Set Up User Permissions

Add the `bot` user to the `tty` group for X server access:

```bash
sudo usermod -aG tty bot
```

Set permissions on `/dev/tty7`:

```bash
sudo chmod 666 /dev/tty7
```

### Step 3: Copy Service Files

Copy all service files to their respective locations:

```bash
# Main application service
sudo cp services/airleakage.service /etc/systemd/system/
sudo cp services/plymouth-quit-on-ready.service /etc/systemd/system/

# Copy XAUTHORITY service
sudo cp systemd/copy-xauthority.service /etc/systemd/system/

# Copy scripts to application directory
sudo cp services/start-app.sh /home/bot/Air_Leakage_Test/services/
sudo cp services/plymouth-quit-on-ready.sh /home/bot/Air_Leakage_Test/services/
sudo cp services/copy-xauthority-from-display.sh /home/bot/Air_Leakage_Test/services/
sudo cp services/update-xauthority.sh /home/bot/Air_Leakage_Test/services/
sudo cp scripts/hide-desktop.sh /home/bot/Air_Leakage_Test/scripts/
```

Make scripts executable:

```bash
sudo chmod +x /home/bot/Air_Leakage_Test/services/*.sh
sudo chmod +x /home/bot/Air_Leakage_Test/scripts/*.sh
```

### Step 4: Configure Udev Rules

Copy the udev rule for persistent tty7 permissions:

```bash
sudo cp udev/99-tty-permissions.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules
sudo udevadm trigger
```

### Step 5: Configure Kernel Boot Parameters

**⚠️ IMPORTANT:** Backup your current `cmdline.txt` first:

```bash
sudo cp /boot/firmware/cmdline.txt /boot/firmware/cmdline.txt.backup
```

Then copy the new configuration:

```bash
sudo cp boot/cmdline.txt /boot/firmware/cmdline.txt
```

**Key parameters explained:**
- `console=tty3` - Redirects kernel messages to tty3 (hidden)
- `loglevel=0` - Complete silence (no kernel messages)
- `quiet` - Suppress boot messages
- `splash` - Show Plymouth splash screen
- `plymouth.ignore-serial-consoles` - Don't quit Plymouth on serial console
- `logo.nologo` - Hide kernel logo
- `vt.global_cursor_default=0` - Hide cursor
- `consoleblank=0` - Keep screen on

### Step 6: Configure Systemd Override for graphical.target

Create the override directory and file:

```bash
sudo mkdir -p /etc/systemd/system/graphical.target.d
sudo cp systemd/graphical.target.d-override.conf /etc/systemd/system/graphical.target.d/override.conf
```

This prevents `plymouth-quit-on-ready.service` from blocking the boot process.

### Step 7: Mask Default Plymouth Services

Prevent default Plymouth services from interfering:

```bash
sudo systemctl mask plymouth-quit.service
sudo systemctl mask plymouth-quit-wait.service
```

### Step 8: Enable and Start Services

Reload systemd and enable services:

```bash
sudo systemctl daemon-reload

# Enable services
sudo systemctl enable airleakage.service
sudo systemctl enable plymouth-quit-on-ready.service
sudo systemctl enable copy-xauthority.service
```

### Step 9: Verify Configuration

Check service status:

```bash
# Check if services are enabled
systemctl is-enabled airleakage.service
systemctl is-enabled plymouth-quit-on-ready.service
systemctl is-enabled copy-xauthority.service

# Check service status
sudo systemctl status airleakage.service
sudo systemctl status plymouth-quit-on-ready.service
sudo systemctl status copy-xauthority.service
```

Verify boot configuration:

```bash
# Check boot parameters
cat /boot/firmware/cmdline.txt

# Check udev rules
cat /etc/udev/rules.d/99-tty-permissions.rules

# Check systemd overrides
cat /etc/systemd/system/graphical.target.d/override.conf
```

### Step 10: Test Configuration

**Before rebooting**, test the services manually:

```bash
# Test XAUTHORITY setup
sudo systemctl start copy-xauthority.service
sudo systemctl status copy-xauthority.service

# Test application service (will start X server)
sudo systemctl start airleakage.service
sleep 5
sudo systemctl status airleakage.service

# Check if X server is running
DISPLAY=:0 xset q

# Check if application is running
ps aux | grep -E "(electron|npm)" | grep -v grep
```

If everything works, proceed to reboot:

```bash
sudo reboot
```

---

## 📁 File Structure

```
actual_boot/
├── README.md                          # This file
├── services/                          # Service files and scripts
│   ├── airleakage.service            # Main application service
│   ├── plymouth-quit-on-ready.service # Plymouth control service
│   ├── start-app.sh                  # Application startup script
│   ├── plymouth-quit-on-ready.sh     # Plymouth quit detection script
│   ├── copy-xauthority-from-display.sh # XAUTHORITY setup (root)
│   └── update-xauthority.sh          # XAUTHORITY verification (bot user)
├── scripts/
│   └── hide-desktop.sh               # Desktop hiding script
├── systemd/
│   ├── copy-xauthority.service       # XAUTHORITY service
│   └── graphical.target.d-override.conf # graphical.target override
├── udev/
│   └── 99-tty-permissions.rules      # tty7 permissions rule
└── boot/
    └── cmdline.txt                    # Kernel boot parameters
```

---

## 🔍 Troubleshooting

### Issue: X Server Fails to Start

**Symptoms:** `airleakage.service` shows "Cannot open virtual console 7 (Permission denied)"

**Solution:**
```bash
# Verify user is in tty group
id bot | grep tty

# Verify tty7 permissions
ls -la /dev/tty7

# Fix permissions
sudo chmod 666 /dev/tty7
sudo udevadm trigger
```

### Issue: Plymouth Quits Too Early

**Symptoms:** Plymouth logo disappears before GUI appears

**Solution:**
```bash
# Check if default Plymouth services are masked
systemctl is-enabled plymouth-quit.service
systemctl is-enabled plymouth-quit-wait.service

# Mask them if not already masked
sudo systemctl mask plymouth-quit.service
sudo systemctl mask plymouth-quit-wait.service
```

### Issue: Console Output Still Visible

**Symptoms:** Kernel messages appear during boot

**Solution:**
```bash
# Verify cmdline.txt has correct parameters
cat /boot/firmware/cmdline.txt | grep -E "(loglevel=0|quiet|console=tty3)"

# If missing, update cmdline.txt
sudo nano /boot/firmware/cmdline.txt
# Add: loglevel=0 quiet console=tty3
```

### Issue: Desktop Environment Still Visible

**Symptoms:** Desktop panels or file manager appear

**Solution:**
```bash
# Verify hide-desktop.sh is executable
ls -la /home/bot/Air_Leakage_Test/scripts/hide-desktop.sh

# Check if script is called in service
grep hide-desktop /etc/systemd/system/airleakage.service

# Manually test the script
sudo -u bot DISPLAY=:0 /home/bot/Air_Leakage_Test/scripts/hide-desktop.sh
```

### Issue: XAUTHORITY Errors

**Symptoms:** Application cannot access X server

**Solution:**
```bash
# Check XAUTHORITY file
ls -la /home/bot/.Xauthority

# Test XAUTHORITY
sudo -u bot DISPLAY=:0 XAUTHORITY=/home/bot/.Xauthority xset q

# Manually run copy script
sudo /home/bot/Air_Leakage_Test/services/copy-xauthority-from-display.sh

# Check service logs
journalctl -u copy-xauthority.service -n 50
```

### Issue: Boot Hangs

**Symptoms:** System hangs during boot, `graphical.target` never reaches active

**Solution:**
```bash
# Check for blocking jobs
systemctl list-jobs

# Verify graphical.target override
cat /etc/systemd/system/graphical.target.d/override.conf

# Check service dependencies
systemctl show graphical.target | grep -E "(Wants=|After=)"

# Verify plymouth-quit-on-ready doesn't block
systemctl show plymouth-quit-on-ready.service | grep TimeoutStartSec
```

---

## 📊 Expected Boot Sequence

1. **Boot starts**
   - Plymouth logo appears immediately
   - Console output hidden (redirected to tty3, loglevel=0)

2. **System boots**
   - `graphical.target` reaches active (no blocking)
   - `copy-xauthority.service` sets up XAUTHORITY
   - Plymouth logo stays visible

3. **X server starts**
   - `airleakage.service` starts X server
   - Desktop components killed/hidden
   - No terminal output visible

4. **Application starts**
   - Electron application launches
   - Plymouth still visible
   - `plymouth-quit-on-ready.service` monitors GUI

5. **GUI appears**
   - Window detection confirms GUI is ready
   - Plymouth quits automatically
   - Only application GUI visible

---

## 🔄 Service Dependencies

```
graphical.target
├── display-manager.service (lightdm)
├── copy-xauthority.service (sets up XAUTHORITY)
└── airleakage.service (starts application)
    └── plymouth-quit-on-ready.service (monitors GUI, quits Plymouth)
```

**Key points:**
- `plymouth-quit-on-ready.service` does NOT block `graphical.target`
- `copy-xauthority.service` runs before `airleakage.service`
- All services have proper timeouts to prevent boot hangs

---

## 📝 Configuration Files Reference

### `/etc/systemd/system/airleakage.service`
Main application service. Starts X server and Electron application.

### `/etc/systemd/system/plymouth-quit-on-ready.service`
Monitors Electron GUI and quits Plymouth when ready.

### `/etc/systemd/system/copy-xauthority.service`
Sets up XAUTHORITY for bot user before application starts.

### `/boot/firmware/cmdline.txt`
Kernel boot parameters for console suppression and Plymouth control.

### `/etc/udev/rules.d/99-tty-permissions.rules`
Persistent permissions for `/dev/tty7` to allow X server access.

### `/etc/systemd/system/graphical.target.d/override.conf`
Override to prevent `plymouth-quit-on-ready.service` from blocking boot.

---

## ✅ Verification Checklist

After installation, verify:

- [ ] All services are enabled and running
- [ ] X server starts successfully
- [ ] Application GUI appears
- [ ] Plymouth logo stays until GUI is ready
- [ ] No console output during boot
- [ ] No desktop environment visible
- [ ] Boot completes without hanging
- [ ] XAUTHORITY is correctly set up
- [ ] tty7 permissions are correct

---

## 🆘 Support

If you encounter issues:

1. Check service logs: `journalctl -u <service-name> -n 100`
2. Check boot logs: `journalctl -b -n 100`
3. Verify file permissions and ownership
4. Test services manually before rebooting
5. Review troubleshooting section above

---

## 📄 License

This configuration is part of the Air Leakage Test System project.

---

**Last Updated:** 2025-12-30  
**Version:** 1.0

