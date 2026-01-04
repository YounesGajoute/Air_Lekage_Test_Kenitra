# Python Packages from requirements.txt

This directory contains `.deb` packages corresponding to the Python packages listed in `requirements.txt`.

## Available Packages (as .deb files)

The following packages from `requirements.txt` are available as `.deb` files and have been downloaded:

1. **python3-serial** (for `pyserial>=3.5`)
   - Package: `python3-serial_3.5-1.1_all.deb`
   - Provides: `pyserial` module for serial communication

2. **python3-rpi.gpio** (for `RPi.GPIO>=0.7.1`)
   - Package: `python3-rpi.gpio_0.7.1~a4-1+b4_arm64.deb`
   - Provides: `RPi.GPIO` module for Raspberry Pi GPIO control
   - Note: Only needed for Raspberry Pi 4 and older. Raspberry Pi 5 uses `lgpio` instead.

3. **python3-selenium** (for `selenium>=4.0.0`)
   - Package: `python3-selenium_4.8.3+dfsg-1_all.deb`
   - Provides: `selenium` module for web automation
   - Note: Optional, only needed for screenshot capture scripts

## Missing Package (must be installed via pip)

The following package from `requirements.txt` is **NOT available** as a `.deb` package and must be installed via pip:

1. **pysoem** (for `pysoem>=1.1.0`)
   - **Not available as .deb package**
   - **Must be installed via pip in a virtual environment**
   - Required for EtherCAT communication
   - Installation: See `requirements.txt` for instructions

## Installation

### Installing .deb packages:

```bash
cd /home/bot/Air_Leakage_Test/needed_update/boot_Instalation/actual_boot/packages
sudo ./install
```

Or install individually:
```bash
sudo dpkg -i python3-serial_*.deb
sudo dpkg -i python3-rpi.gpio_*.deb
sudo dpkg -i python3-selenium_*.deb
```

### Installing pysoem (via pip):

Since `pysoem` is not available as a `.deb` package, it must be installed via pip in a virtual environment:

```bash
# Activate virtual environment
source /home/bot/Air_Leakage_Test/venv_ethercat/bin/activate

# Install pysoem
pip install pysoem>=1.1.0
```

Or use the setup script:
```bash
bash /home/bot/Air_Leakage_Test/scripts/setup_python_dependencies.sh
```

## Downloading Packages

To re-download or update these packages, run:

```bash
cd /home/bot/Air_Leakage_Test/needed_update/boot_Instalation/actual_boot/packages
sudo bash download_python_packages.sh
```

This script will:
- Check for available Python packages from `requirements.txt`
- Download them and their dependencies
- Copy all `.deb` files to the packages directory

## Verification

After installation, verify packages are installed:

```bash
# Check installed Python packages
dpkg -l | grep -E "python3-(serial|rpi\.gpio|selenium)"

# Test Python imports
python3 -c "import serial; print('pyserial OK')"
python3 -c "import RPi.GPIO; print('RPi.GPIO OK')"
python3 -c "import selenium; print('selenium OK')"
python3 -c "import pysoem; print('pysoem OK')"  # Only if installed via pip
```

## Notes

- These `.deb` packages can be installed offline once downloaded
- Dependencies are automatically resolved during installation
- If installation fails due to missing dependencies, download them separately and add to this directory
- `pysoem` must always be installed via pip, not as a `.deb` package

