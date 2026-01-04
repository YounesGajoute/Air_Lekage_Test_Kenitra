# EtherCAT I/O Test Script Usage

## Quick Start

The test script requires **root privileges** for raw socket access to the EtherCAT interface.

### Option 1: Use Sudo Wrapper (Recommended)

```bash
bash scripts/test_ethercat_io_sudo.sh eth0
```

### Option 2: Run with Sudo Directly

```bash
sudo python3 scripts/test_ethercat_io.py eth0
```

Or with virtual environment:

```bash
sudo venv_ethercat/bin/python3 scripts/test_ethercat_io.py eth0
```

### Option 3: Set Capabilities (Alternative to sudo)

If you don't want to use sudo every time, you can set capabilities:

```bash
# Set capabilities on Python executable
sudo setcap cap_net_raw+ep $(which python3)

# Or on venv Python
sudo setcap cap_net_raw+ep venv_ethercat/bin/python3

# Then run without sudo
python3 scripts/test_ethercat_io.py eth0
```

**Note:** Capabilities need to be set again after Python updates.

## Troubleshooting

### Error: "could not open interface eth0"

**Causes:**
1. **Permissions**: Raw socket access requires root or capabilities
2. **Wrong interface name**: Check with `ip link show`
3. **Interface not UP**: Check with `ip link show eth0`

**Solutions:**
1. Run with sudo: `sudo python3 scripts/test_ethercat_io.py eth0`
2. Check interface: `ip link show | grep eth`
3. Bring interface up: `sudo ip link set eth0 up`
4. Verify interface exists: `ifconfig eth0`

### Error: "No slaves found"

**Causes:**
1. EtherCAT device not connected
2. Device not powered
3. Wrong network interface
4. Device not in EtherCAT mode

**Solutions:**
1. Check physical connection
2. Verify device power
3. Try different interface: `eth1`, `enp0s3`, etc.
4. Check device configuration

### Error: "Device not in OP state"

**Causes:**
1. Device configuration issue
2. PDO mapping problem
3. Device hardware fault

**Solutions:**
1. Check device power and connections
2. Verify XML file matches device
3. Check device status LEDs
4. Review initialization logs

## Test Menu Options

1. **Test all outputs** - Cycles all outputs ON then OFF
2. **Test individual output** - Control single DO channel
3. **Test valve control** - Control inlet/outlet valves
4. **Test LED control** - Control status LEDs
5. **Read all inputs** - Display all DI channel states
6. **Monitor buttons** - Continuous button monitoring
7. **Set output pattern** - Set custom hex pattern
8. **Run cycle test** - Continuous process data cycle
9. **Show I/O status** - Current input/output status

## Device Configuration

Based on `XHS_ECT_MD1616_V2.0` XML:
- **16 Digital Outputs** (DO0-DO15)
- **16 Digital Inputs** (DI0-DI15)
- **Buttons**: DI0 (Start), DI1 (Stop) - active LOW
- **LEDs**: DO13 (Yellow), DO14 (Green), DO15 (Red)
- **Valves**: DO0 (Inlet Ch0), DO1 (Outlet/Empty Ch0)

