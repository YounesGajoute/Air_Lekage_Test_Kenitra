# Air Leakage Test System - Electron Application

## Overview

Air Leakage Test System is an Electron-based desktop application for testing air leakage in multiple chambers. The application uses Electron IPC for communication between frontend and backend, eliminating the need for a separate HTTP server.

## Architecture

### Components

- **Frontend**: React + TypeScript + Vite (served on `http://localhost:5174` in development)
- **Backend**: Electron main process (`main/` directory) - NO HTTP server
- **Communication**: Electron IPC (Inter-Process Communication)
- **Database**: SQLite (via DatabaseManager)
- **Hardware**: Supports three modes - GPIO, UART (Arduino), or EtherCAT (via HardwareService)

### Architecture Diagram

```
Frontend Dev Server (Vite)
Port: 5174
URL: http://localhost:5174
Purpose: Serves React UI files
         │
         │ Loads in Electron window
         ▼
Electron Application
├── Renderer Process (Frontend UI)
│   - Loads from http://localhost:5174
│   - React components
│   - Uses window.electronAPI for IPC
│
└── Main Process (Backend)
    - DatabaseManager (SQLite)
    - HardwareService (GPIO, I2C, Serial)
    - TestManager (Test execution)
    - IPCBridge (IPC handlers)
    - Communication: IPC only (NOT HTTP)
```

### Important Notes

- ✅ **Backend runs in Electron main process** - NOT on HTTP
- ✅ **Frontend is served by Vite** on port 5174 (development)
- ✅ **Communication via IPC** - NOT HTTP/REST API
- ✅ **No separate backend server needed** - Everything runs in Electron

## Prerequisites

- Node.js 18+ installed
- npm installed
- Python 3.8+ installed
- Linux (Raspberry Pi recommended)
- Display server (X11) for GUI

### Hardware Mode Requirements

**GPIO Mode:**
- Raspberry Pi with GPIO pins
- `onoff` package (for Pi 4 and older) or `libgpiod` (for Pi 5)

**UART Mode:**
- Arduino Uno or Mega 2560 with firmware
- USB connection to Raspberry Pi
- `serialport` package

**EtherCAT Mode:**
- EtherCAT I/O module (e.g., XHS_ECT_MD1616_V2.0)
- Python 3 with pysoem library (installed via virtual environment)
- EtherCAT network interface (typically `eth0`)
- Device description XML file
- See [Python Dependencies Setup](#python-dependencies-setup) section

## Installation

### Quick Setup

```bash
# Install root dependencies
npm install

# Install frontend dependencies
cd frontend
npm install
cd ..

# Install Python dependencies (if using Python scripts)
bash scripts/setup_python_dependencies.sh

# Build main process (required before first run)
npm run build:main
```

### Python Dependencies Setup

The application uses Python scripts for hardware control (EtherCAT bridge, GPIO manager, Arduino UART testing). Modern Linux systems (Debian 12+, Ubuntu 23.04+) use externally-managed Python environments (PEP 668), so you **must** use a virtual environment.

**Quick Setup (Recommended):**

```bash
# Run the automated setup script
bash scripts/setup_python_dependencies.sh
```

This script will:
- Create a virtual environment (or use existing `venv_ethercat` if available)
- Install all required Python packages from `requirements.txt`
- Verify installations
- Handle platform-specific packages (e.g., RPi.GPIO for Raspberry Pi)

**Manual Setup:**

```bash
# Option 1: Use existing EtherCAT virtual environment
source venv_ethercat/bin/activate
pip install -r requirements.txt

# Option 2: Create a new virtual environment
python3 -m venv venv
source venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
```

**Required Python Packages:**

- `pysoem>=1.1.0` - EtherCAT communication (for EtherCAT mode)
- `pyserial>=3.5` - Serial communication (for Arduino UART mode)
- `RPi.GPIO>=0.7.1` - GPIO control (for Raspberry Pi 4 and older, ARM only)
- `selenium>=4.0.0` - Web automation (for screenshot capture script - see [Screenshot Capture Script](#screenshot-capture-script-selenium))

**Platform-Specific Notes:**

- **Raspberry Pi 5**: Use `lgpio` instead of RPi.GPIO (install via `sudo apt-get install python3-lgpio`)
- **Non-ARM systems**: RPi.GPIO will be skipped automatically
- **EtherCAT**: Requires raw socket access (see `scripts/setup_ethercat_permissions.sh`)
- **Selenium**: Requires Chrome/Chromium browser and ChromeDriver (see [Screenshot Capture Script](#screenshot-capture-script-selenium))

**Troubleshooting:**

- **"externally-managed-environment" error**: Use the setup script or create a virtual environment
- **RPi.GPIO installation fails on Pi 5**: This is normal - use `python3-lgpio` system package instead
- **pysoem not found**: Run `bash scripts/setup_ethercat_venv.sh` for EtherCAT-specific setup

See `requirements.txt` for complete dependency list and detailed installation instructions.

### Rebuild Native Modules (Required)

Native modules (better-sqlite3, i2c-bus, serialport, onoff) need to be rebuilt for Electron:

```bash
npm run rebuild
```

**Note:** This may take 5-10 minutes on Raspberry Pi. Ensure build tools are installed:
```bash
sudo apt-get install build-essential python3
```

### EtherCAT Setup (If Using EtherCAT Mode)

If you plan to use EtherCAT mode, set up the Python virtual environment:

```bash
# Option 1: Use general Python dependencies setup (recommended)
bash scripts/setup_python_dependencies.sh
# This will detect and use venv_ethercat if it exists, or create venv_python

# Option 2: Use EtherCAT-specific setup
bash scripts/setup_ethercat_venv.sh
```

The general setup script (`setup_python_dependencies.sh`) will automatically detect and reuse `venv_ethercat/` if it exists. See [EtherCAT Mode](#ethercat-mode) section for detailed setup instructions.

## Development

### Quick Start (Recommended)

```bash
# Start everything together
npm run start:dev
```

This will:
1. Build main process (if needed)
2. Start frontend dev server
3. Start TypeScript watcher (for backend)
4. Start Electron (backend + frontend together)

### Manual Development

**Terminal 1 - Start frontend and TypeScript watcher:**
```bash
npm run dev
```

**Terminal 2 - Start Electron (after frontend is ready):**
```bash
npm start
```

### Available Commands

#### Root Directory Scripts

**Start/Development:**
- `npm run start:dev` - Start development mode
- `npm run start:kiosk` - Start in kiosk mode (dev)
- `npm run start:kiosk:dev` - Start in kiosk mode (dev)
- `npm run dev:kiosk` - Start in kiosk mode (dev)
- `npm run start:prod` - Start production mode
- `npm run start:kiosk:prod` - Start in kiosk mode (production)
- `npm run dev` - Run main and renderer in dev mode concurrently
- `npm run dev:main` - Watch and compile main process
- `npm run dev:renderer` - Run frontend dev server
- `npm run dev:all` - Build main, then run all dev processes
- `npm start` - Start Electron in development (kiosk mode)
- `npm run start:electron` - Start Electron in production
- `npm run start:no-kiosk` - Start Electron without kiosk mode
- `npm run electron` - Run Electron directly

**Build:**
- `npm run build` - Build main, renderer, and check udev rules
- `npm run build:main` - Build main process (generate config, compile, copy files)
- `npm run build:renderer` - Build frontend
- `npm run build:check` - Type check and build frontend
- `npm run generate:config` - Generate config constants
- `npm run copy:config` - Copy config files to dist
- `npm run copy:scripts` - Copy scripts to dist
- `npm run copy:services` - Copy udev rules to dist

**Type Checking:**
- `npm run type-check` - Type check frontend
- `npm run type-check:main` - Type check main process

**Utilities:**
- `npm run check:udev-rules` - Check udev rules
- `npm run check:printer-permissions` - Check printer permissions
- `npm run package` - Package with electron-builder
- `npm run rebuild` - Rebuild native dependencies
- `npm run postinstall` - Post-install script (rebuild deps)
- `bash scripts/capture-current.sh <filename>` - Capture current screen manually (see [Manual Screenshot Capture](#manual-screenshot-capture))
- `bash scripts/capture-all-manual.sh` - Guided manual capture of all pages (see [Manual Screenshot Capture](#manual-screenshot-capture))
- `python3 scripts/capture-with-selenium.py` - Automated screenshot capture (requires Selenium - see [Screenshot Capture Script](#screenshot-capture-script-selenium))

**Testing:**
- `npm run test:pressure` - Run pressure test
- `npm run test:pressure:all` - Run all pressure tests
- `npm run test:pressure:channel` - Run channel pressure test
- `npm run test:pressure:monitor` - Run monitor pressure test

**Printing Utilities:**
- `node needed_update/print_cable_labels.js [page_number|all] [device_path]` - Print cable identification labels
- `node needed_update/print_barcodes.js [device_path]` - Print barcode labels (2 pages)

#### Printing Scripts

**print_cable_labels.js**

Prints cable identification labels from ZPL template. Supports printing individual pages or all pages.

Usage:
```bash
# Print a specific page (1-8)
node needed_update/print_cable_labels.js 1

# Print all pages
node needed_update/print_cable_labels.js all

# Specify printer device path
node needed_update/print_cable_labels.js 3 /dev/lp0
```

The script loads `Label_Cable_Identification.zpl` and supports:
- Page 1-6: Various cable labels (CH1-CH3 INLET/OUTLET, VALVE INLET/OUTLET, buttons, LEDs, sensors, etc.)
- Page 7: 10 labels of "0V"
- Page 8: 10 labels of "24V"

**print_barcodes.js**

Prints barcode labels in 2 pages:
- Page 1: A0B1C00001 to A0B1C00005 (5 barcodes)
- Page 2: A0B1C00006 to A0B1C00010 (5 barcodes) + Reference ID: A0B1C

Usage:
```bash
# Print barcodes (auto-detects printer device)
node needed_update/print_barcodes.js

# Specify printer device path
node needed_update/print_barcodes.js /dev/lp0
```

**Note:** Both scripts will attempt to use PrinterManager if available, otherwise fall back to direct ZPL printing to the printer device. If you encounter permission errors, run with `sudo`.

#### Screenshot Capture Script (Selenium)

**capture-with-selenium.py**

Automated screenshot capture tool using Selenium WebDriver. Captures screenshots of all application pages after logging in as admin.

**Prerequisites:**
- Python 3.8+ with virtual environment activated
- Selenium package installed (`pip install selenium`)
- Chrome/Chromium browser installed
- ChromeDriver installed (or use system Chrome/Chromium)
- Frontend dev server running on `http://localhost:5174`

**System Requirements:**

Install Chrome/Chromium and ChromeDriver:

```bash
# On Debian/Ubuntu/Raspberry Pi OS
sudo apt-get update
sudo apt-get install chromium chromium-driver

# Or install ChromeDriver separately
# Download from: https://chromedriver.chromium.org/
# Or use webdriver-manager: pip install webdriver-manager
```

**Installation:**

```bash
# Activate virtual environment
source venv_python/bin/activate  # or venv_ethercat/bin/activate

# Install selenium (if not already installed)
pip install selenium

# Or use the general setup script
bash scripts/setup_python_dependencies.sh
```

**Usage:**

```bash
# Make sure frontend dev server is running first
npm run dev:renderer

# In another terminal, run the capture script
cd scripts
python3 capture-with-selenium.py

# Or from project root
python3 scripts/capture-with-selenium.py
```

**What it captures:**

- Main navigation pages:
  - Login page
  - Main dashboard
  - References page
  - Calibration page
  - Settings page
  - Error history page

- Settings sub-sections:
  - General settings
  - Chambers settings
  - Users settings
  - Diagnostics settings
  - History settings
  - Export settings
  - Labels settings

**Output:**

Screenshots are saved to `screenshots/` directory in the project root:
```
screenshots/
├── login.png
├── main.png
├── reference.png
├── calibration.png
├── settings.png
├── error-history.png
├── settings-general.png
├── settings-chambers.png
├── settings-users.png
├── settings-diagnostics.png
├── settings-history.png
├── settings-export.png
└── settings-labels.png
```

**Configuration:**

Edit the script to customize:
- `BASE_URL` - Frontend URL (default: `http://localhost:5174`)
- `OUTPUT_DIR` - Screenshot output directory
- `ADMIN_USER` - Admin username (default: `admin`)
- `ADMIN_PASS` - Admin password (default: `1234`)

**Troubleshooting:**

- **"Selenium not installed"**: 
  ```bash
  source venv_python/bin/activate
  pip install selenium
  ```

- **"Chrome driver not found"**: 
  ```bash
  # Install ChromeDriver
  sudo apt-get install chromium-driver
  # Or download from https://chromedriver.chromium.org/
  ```

- **"Connection refused"**: 
  - Make sure frontend dev server is running: `npm run dev:renderer`
  - Verify it's accessible: `curl http://localhost:5174`

- **"Login failed"**: 
  - Check admin credentials in the script (default: `admin`/`1234`)
  - Verify user exists in database
  - Check if login page is accessible

- **Headless mode issues**: 
  - The script runs in headless mode by default
  - For debugging, edit the script and remove `--headless` from chrome_options
  - This will show the browser window during capture

- **Screenshots are blank or incomplete**: 
  - Increase wait times in the script (currently 3 seconds per page)
  - Check browser console for JavaScript errors
  - Verify frontend is fully loaded before capture

#### Manual Screenshot Capture

**capture-current.sh** and **capture-all-manual.sh**

Manual screenshot capture tools that allow you to navigate on the touchscreen and capture screenshots on demand. No browser automation required - perfect for capturing the actual running application.

**Prerequisites:**
- X11 display server running (typically `:0`)
- Screenshot tool installed (`scrot`, `import` from ImageMagick, or `xwd` + `convert`)
- Application running and visible on the display

**System Requirements:**

Install a screenshot tool:

```bash
# Option 1: scrot (lightweight, recommended)
sudo apt-get install scrot

# Option 2: ImageMagick (import command)
sudo apt-get install imagemagick

# Option 3: xwd + ImageMagick (fallback)
sudo apt-get install x11-apps imagemagick
```

**Single Page Capture:**

Navigate to the desired page on the touchscreen, then capture:

```bash
# Set display (if not already set)
export DISPLAY=:0

# Capture current screen
bash scripts/capture-current.sh <filename>

# Examples:
bash scripts/capture-current.sh login
bash scripts/capture-current.sh main
bash scripts/capture-current.sh settings-general
```

**Interactive Menu:**

Use the interactive menu for easy selection:

```bash
export DISPLAY=:0
bash scripts/capture-current.sh menu
```

The menu will show:
- Main Navigation pages (login, main, reference, calibration, settings, error-history)
- Settings Sub-tabs (general, chambers, users, diagnostics, history, export, labels)
- Custom filename option

**Guided Capture (All Pages):**

For step-by-step capture of all pages:

```bash
export DISPLAY=:0
bash scripts/capture-all-manual.sh
```

This script will:
1. Prompt you to navigate to each page on the touchscreen
2. Wait for you to press Enter when ready
3. Capture the screenshot
4. Move to the next page
5. Show a summary at the end

**Workflow:**

1. **Start the application** (if not already running):
   ```bash
   npm start
   ```

2. **In another terminal, start the capture guide**:
   ```bash
   export DISPLAY=:0
   bash scripts/capture-all-manual.sh
   ```

3. **Follow the prompts**:
   - Navigate to the requested page on the touchscreen
   - Press Enter in the terminal when ready
   - The script captures the screenshot
   - Repeat for all pages

**All Required Pages:**

**Main Navigation (6 pages):**
- `login` - Login page
- `main` - Main dashboard
- `reference` - Reference management
- `calibration` - Calibration page
- `settings` - Settings main page
- `error-history` - Error History page

**Settings Sub-tabs (7 pages):**
- `settings-general` - General Settings
- `settings-chambers` - Manual Configuration
- `settings-users` - User Management
- `settings-diagnostics` - Diagnostics
- `settings-history` - Test History
- `settings-export` - Data Export
- `settings-labels` - Label Settings

**Quick Reference Commands:**

```bash
# Set DISPLAY once
export DISPLAY=:0

# Capture each page individually:
bash scripts/capture-current.sh login
bash scripts/capture-current.sh main
bash scripts/capture-current.sh reference
bash scripts/capture-current.sh calibration
bash scripts/capture-current.sh settings
bash scripts/capture-current.sh error-history
bash scripts/capture-current.sh settings-general
bash scripts/capture-current.sh settings-chambers
bash scripts/capture-current.sh settings-users
bash scripts/capture-current.sh settings-diagnostics
bash scripts/capture-current.sh settings-history
bash scripts/capture-current.sh settings-export
bash scripts/capture-current.sh settings-labels
```

**Output:**

Screenshots are saved to `screenshots/` directory:
```
screenshots/
├── login.png
├── main.png
├── reference.png
├── calibration.png
├── settings.png
├── error-history.png
├── settings-general.png
├── settings-chambers.png
├── settings-users.png
├── settings-diagnostics.png
├── settings-history.png
├── settings-export.png
└── settings-labels.png
```

**Tips:**

1. **Navigate first**: Always navigate to the page on the touchscreen BEFORE running the capture command
2. **Wait for page load**: Make sure the page is fully loaded before capturing
3. **Check results**: Verify screenshots after capture to ensure they show the correct page
4. **Re-capture if needed**: If a screenshot is wrong, just navigate again and re-run the command
5. **Use guided mode**: The `capture-all-manual.sh` script helps ensure you don't miss any pages

**Troubleshooting:**

- **"Cannot access X server"**: 
  ```bash
  # Check if X server is running
  echo $DISPLAY  # Should show :0 or :0.0
  xset q  # Should show display info
  
  # Set DISPLAY if needed
  export DISPLAY=:0
  ```

- **"No screenshot tool found"**: 
  ```bash
  # Install scrot (recommended)
  sudo apt-get install scrot
  
  # Or ImageMagick
  sudo apt-get install imagemagick
  ```

- **Screenshot is blank**: 
  - Make sure the application window is visible and not minimized
  - Check if the correct display is set: `export DISPLAY=:0`
  - Verify the page is fully loaded before capturing

- **Permission denied**: 
  - Make sure you have access to the X server
  - Try running with the user that owns the display session
  - Check X11 permissions: `xhost +local:`

**Comparison: Manual vs Automated (Selenium)**

| Feature | Manual Capture | Selenium (Automated) |
|---------|---------------|---------------------|
| **Setup** | Simple (just screenshot tool) | Requires Selenium + ChromeDriver |
| **Control** | Full control over timing | Automated, may miss dynamic content |
| **Accuracy** | Captures actual running app | Captures via browser automation |
| **Speed** | Slower (manual navigation) | Faster (automated) |
| **Use Case** | Production screenshots, testing | Development, documentation |
| **Requirements** | Running application + X server | Dev server + browser automation |

#### Frontend Directory Scripts

From the `frontend/` directory:

- `npm run dev` - Start Vite dev server
- `npm run build` - Build for production
- `npm run build:check` - Type check and build
- `npm run preview` - Preview production build
- `npm run lint` - Run ESLint
- `npm run type-check` - Type check TypeScript

#### Usage Examples

```bash
# From root directory
npm run start:prod
npm run start:dev
npm run build
npm run dev

# From frontend directory
cd frontend
npm run dev
npm run build
npm run lint
```

### Startup Sequence

1. **Frontend dev server starts** → `http://localhost:5174` (Vite)
2. **TypeScript watcher starts** → Watches `main/` directory
3. **Electron starts** → Main process (backend) + Renderer process (frontend)
4. **Backend services initialize**:
   - DatabaseManager
   - HardwareService
   - TestManager
   - IPCBridge (IPC handlers)
5. **Window created** → Loads frontend from `http://localhost:5174`
6. **Frontend connects to backend** → Via IPC

## Project Structure

```
Air_Leakage_Test/
├── main/                  # Electron main process (Backend)
│   ├── main.ts           # Main entry point
│   ├── preload.ts        # Preload script for IPC
│   ├── services/         # Backend services
│   │   ├── IPCBridge.ts  # IPC handlers
│   │   ├── TestManager.ts
│   │   └── HardwareService.ts
│   ├── database/         # Database manager
│   └── hardware/         # Hardware drivers
├── frontend/             # React frontend
│   ├── src/
│   └── package.json
├── scripts/              # Startup scripts and utilities
│   ├── start-dev.sh      # Development startup
│   ├── start-prod.sh     # Production startup
│   ├── start-kiosk.sh    # Kiosk mode startup
│   ├── ethercat_bridge.py # EtherCAT Python bridge
│   ├── gpio_bridge.py    # GPIO Python bridge
│   ├── gpio_manager.py   # GPIO manager
│   ├── setup_ethercat_venv.sh # EtherCAT setup script
│   └── setup_python_dependencies.sh # Python dependencies setup
├── requirements.txt      # Python dependencies
├── config/               # Configuration files
│   ├── system.config.json # System configuration (build-time)
│   ├── gpio.config.json  # GPIO pin assignments
│   └── ethercat.config.json # EtherCAT pin assignments
├── main/constants/        # Generated build-time constants
│   ├── chamberCount.ts   # Chamber count constants
│   ├── hardwareConfig.ts # Hardware mode constants
│   └── gpioConfig.ts     # GPIO pin constants
├── dist/                 # Compiled output
│   └── main/             # Compiled main process
└── package.json          # Root scripts
```

## Hardware Modes

The system supports **three hardware control modes** with automatic fallback:

1. **GPIO Mode** - Direct Raspberry Pi GPIO pin control
2. **UART Mode** - Arduino Uno/Mega via USB serial communication
3. **EtherCAT Mode** - EtherCAT I/O modules via pysoem

### Configuration

Edit `config/system.config.json` to select the hardware mode:

```json
{
  "system": {
    "chamber_count": 1,
    "hardware_mode": "gpio",  // Options: "gpio", "uart", "ethercat"
    "hardware_settings": {
      "uart": {
        "baud_rate": 9600
      },
      "ethercat": {
        "interface": "eth0",
        "device_name": "XHS_ECT_MD1616_V2.0",
        "xml_path": "XHS_ECT_050_v2.0 2.xml"
      }
    }
  }
}
```

**Important:** After changing configuration, you must rebuild:
```bash
npm run generate:config
npm run build:main
```

### Mode Selection Priority

The system tries modes in this order:
1. **EtherCAT** (if `hardware_mode: "ethercat"` or `use_ethercat: true`)
2. **UART** (if `hardware_mode: "uart"` or `use_arduino_uart: true`)
3. **GPIO** (fallback/default)

### GPIO Mode

**Requirements:**
- Raspberry Pi with GPIO pins
- No additional hardware needed

**Features:**
- Direct pin control
- Lowest latency (<1ms)
- Local only (no isolation)

**Configuration:**
- Pin assignments in `config/gpio.config.json`
- Supports 1-3 chambers
- Automatically generated as build-time constants

### UART Mode (Arduino)

**Requirements:**
- Arduino Uno or Mega 2560 with firmware
- USB connection to Raspberry Pi
- Binary serial protocol (9600 baud default)

**Features:**
- USB isolation
- Medium latency (~10-50ms)
- Supports valve control, LED control, button monitoring
- Protocol includes checksums and error handling

**Arduino Firmware:**
- See `README_ARDUINO_IMPLEMENTATION.md` for complete protocol documentation
- Supports commands: PING, RESET, SET_VALVE, SET_LED, GET_BUTTON, etc.
- Button event monitoring with debouncing

**Configuration:**
- Set `hardware_mode: "uart"` in `system.config.json`
- Configure baud rate in `hardware_settings.uart.baud_rate`
- Arduino port auto-detected or set via `ARDUINO_UART_PORT` environment variable

### EtherCAT Mode

**Requirements:**
- EtherCAT I/O module (e.g., XHS_ECT_MD1616_V2.0 - 16DI/16DO)
- Python 3 with pysoem library
- EtherCAT network interface
- Device description XML file

**Features:**
- Network-based control (up to 100m distance)
- Low latency (~1-5ms)
- Industrial-grade reliability
- Supports multiple I/O modules
- Network isolation

**Setup:**

1. **Create Virtual Environment:**
   ```bash
   ./scripts/setup_ethercat_venv.sh
   ```

2. **Configure System:**
   ```json
   {
     "system": {
       "hardware_mode": "ethercat",
       "hardware_settings": {
         "ethercat": {
           "interface": "eth0",
           "device_name": "XHS_ECT_MD1616_V2.0",
           "xml_path": "XHS_ECT_050_v2.0 2.xml"
         }
       }
     }
   }
   ```

3. **Configure Pin Mapping:**
   - Edit `config/ethercat.config.json` for pin assignments
   - Pin arrays must match `chamber_count`

4. **Set Permissions (if needed):**
   ```bash
   sudo setcap cap_net_raw+ep venv_ethercat/bin/python3
   ```

5. **Rebuild and Start:**
   ```bash
   npm run generate:config
   npm run build:main
   npm start
   ```

**Pin Mapping:**
- Default configuration uses alternating pins (DO0, DO2, DO4 for inlet valves)
- Outlet and Empty valves share the same pin per chamber
- Buttons: DI0 (START), DI1 (STOP)
- LEDs: DO14 (Green), DO15 (Red), DO13 (Yellow)

**Documentation:**
- See `ETHERCAT_MODE_SETUP.md` for detailed setup guide
- See `ETHERCAT_PIN_MAPPING.md` for pin mapping details
- See `ETHERCAT_QUICK_START.md` for quick setup
- See `config/README_ETHERCAT_CONFIG.md` for configuration reference

**Troubleshooting:**
- **Virtual environment not found**: Run `./scripts/setup_ethercat_venv.sh`
- **pysoem import error**: Verify venv exists and pysoem is installed
- **Device not found**: Check EtherCAT network connection and interface name
- **Permission denied**: Set capabilities on Python executable (see setup guide)

### Mode Comparison

| Feature | GPIO Mode | UART Mode | EtherCAT Mode |
|---------|-----------|-----------|---------------|
| **Latency** | <1ms | ~10-50ms | ~1-5ms |
| **Hardware** | Raspberry Pi GPIO | Arduino Uno/Mega | EtherCAT I/O Module |
| **Isolation** | None | USB | Network |
| **Scalability** | Limited pins | Limited by Arduino | High (multiple modules) |
| **Distance** | Local | USB cable | Network (up to 100m) |
| **Cost** | Free | Low | Medium-High |
| **Complexity** | Low | Medium | High |

## Build-Time Configuration

The system uses **build-time configuration** for critical settings. Configuration values from `config/system.config.json` are baked into TypeScript constants during the build process.

### Benefits

- **Performance**: No file I/O at startup
- **Reliability**: Configuration validated at build time
- **Type Safety**: TypeScript constants with proper types
- **Simplicity**: No path resolution or error handling needed at runtime

### Configuration Workflow

1. **Edit `config/system.config.json`**
   ```json
   {
     "system": {
       "chamber_count": 3,
       "hardware_mode": "ethercat"
     }
   }
   ```

2. **Regenerate Constants**
   ```bash
   npm run generate:config
   ```

3. **Rebuild Application**
   ```bash
   npm run build:main
   ```

4. **Restart Application**

**Important:** Configuration changes require a rebuild. The application will not read these settings from JSON at runtime.

### Build-Time vs Runtime

**Build-Time (Requires Rebuild):**
- `chamber_count` - Number of chambers
- `hardware_mode` - GPIO/UART/EtherCAT mode
- `use_arduino_uart` - Auto-derived from hardware_mode
- `use_ethercat` - Auto-derived from hardware_mode
- `arduino_uart_baud` - Serial baud rate
- `ethercat_interface` - Network interface
- `ethercat_device_name` - Device name
- `ethercat_xml_path` - XML file path

**Runtime (Can Change Without Rebuild):**
- `ARDUINO_UART_PORT` - Environment variable (for systemd)
- Database settings (via API)
- User preferences (via API)

### Generated Constants

The build process generates:
- `main/constants/chamberCount.ts` - Chamber count constants
- `main/constants/hardwareConfig.ts` - Hardware mode constants
- `main/constants/gpioConfig.ts` - GPIO pin constants
- `main/constants/ethercatConfig.ts` - EtherCAT pin constants

See `BUILD_TIME_CONFIG.md` for complete documentation.

## Kiosk Mode

The application runs in kiosk mode by default (fullscreen, no frame, touch-optimized).

### Features

- Fullscreen window
- No window frame
- Touch-optimized UI
- Text selection disabled
- Context menu disabled
- Auto-restart on window close

### Exit Kiosk Mode

Press `Ctrl+Shift+K` to exit kiosk mode and open DevTools.

### Disable Kiosk Mode

```bash
export KIOSK_MODE=false
npm start
```

## Troubleshooting

### Frontend Not Showing

**Problem**: Frontend dev server is running, but Electron window is not started.

**Solutions**:

1. **Use unified startup script (Recommended)**:
   ```bash
   npm run start:dev
   ```

2. **Start Electron separately**:
   ```bash
   export DISPLAY=:0
   npm start
   ```

3. **Check DISPLAY variable**:
   ```bash
   echo $DISPLAY
   # Should show :0 or :0.0
   export DISPLAY=:0
   ```

4. **Verify frontend is running**:
   ```bash
   curl http://localhost:5174
   ```

5. **Check if main process is built**:
   ```bash
   ls -la dist/main/main.js
   npm run build:main  # Rebuild if needed
   ```

### Electron Window Not Appearing

1. **Check logs**:
   ```bash
   npm start 2>&1 | tee electron.log
   ```

2. **Verify DISPLAY**:
   ```bash
   echo $DISPLAY
   xset q
   ```

3. **Check if window is hidden**:
   - Look for Electron window in taskbar
   - Try Alt+Tab to switch windows
   - Check if window is minimized

4. **Check if Electron is running**:
   ```bash
   ps aux | grep electron
   ```

### Backend Not Starting

The backend runs in Electron main process - it's NOT a separate HTTP server.

- ✅ Backend initializes when Electron starts
- ✅ Services start automatically: DatabaseManager, HardwareService, TestManager, IPCBridge
- ✅ No HTTP port needed - uses IPC only
- ✅ Backend is part of Electron main process (`main/` directory)

**Note**: You DON'T need Google Chrome - Electron includes Chromium browser built-in!

### Native Module Rebuild Fails

1. **Install build tools**:
   ```bash
   sudo apt-get install build-essential python3
   ```

2. **Clear caches**:
   ```bash
   rm -rf ~/.electron-gyp
   rm -rf node_modules/.cache
   ```

3. **Try rebuilding**:
   ```bash
   npm run rebuild
   ```

4. **Check disk space**:
   ```bash
   df -h
   ```

### Port Already in Use

```bash
# Kill process on port 5174
lsof -ti:5174 | xargs kill -9

# Kill Electron processes
pkill -f electron

# Kill all related processes
pkill -f vite
pkill -f tsc
```

### Frontend Dev Server Connection Issues

If Electron can't connect to frontend dev server:

1. **Wait for frontend to be ready**:
   - The startup script waits automatically
   - Check logs: `tail -f /tmp/vite-dev.log`

2. **Verify frontend is responding**:
   ```bash
   curl http://localhost:5174
   ```

3. **Check frontend process**:
   ```bash
   ps aux | grep vite
   ```

### Python Dependencies Issues

**Problem**: Python scripts fail with import errors or "externally-managed-environment" error.

**Solutions**:

1. **Run the setup script**:
   ```bash
   bash scripts/setup_python_dependencies.sh
   ```

2. **Verify virtual environment is activated**:
   ```bash
   source venv_python/bin/activate  # or venv_ethercat/bin/activate
   python3 -c "import pysoem; print('OK')"
   ```

3. **Check if packages are installed**:
   ```bash
   source venv_python/bin/activate
   pip list | grep -E "(pysoem|pyserial|RPi|selenium)"
   ```

4. **Reinstall if needed**:
   ```bash
   source venv_python/bin/activate
   pip install -r requirements.txt
   ```

### Common Issues

- **"Missing script: build:main"**: Make sure you're in the ROOT directory, not `frontend/`
- **Window appears blank**: Frontend dev server may not be ready - wait a few seconds
- **IPC not working**: Ensure `preload.ts` is compiled and `dist/main/preload.js` exists
- **"externally-managed-environment" error**: Use `bash scripts/setup_python_dependencies.sh` to create a virtual environment

## Production Build

```bash
# Build both main and renderer
npm run build

# Package for distribution
npm run package
```

## Database

The system uses SQLite database (`techmac_unified.db`) for data storage.

### Database Structure

**Core Tables:**
- `test_runs` - Main test execution records
- `chamber_test_results` - Individual chamber performance data
- `test_references` - Test reference definitions
- `reference_chamber_settings` - Predefined test configurations
- `error_history` - System error logs
- `calibration_events` - Calibration records
- `chamber_offsets` - Pressure offset calibration values

**User Management:**
- `users` - User accounts
- `roles` - Role definitions (ADMIN, MAINTENANCE, QUALITY, OPERATOR, NONE)
- `role_permissions` - Role-based access control
- `sessions` - User session management
- `audit_log` - System audit trail

**Barcode & Counter:**
- `counter_state` - Current barcode counter state
- `scan_history` - Barcode scan history
- `counter_overrides` - Counter override records

**Configuration:**
- `chamber_configurations` - Chamber hardware configuration
- `system_settings` - Application configuration settings

### Database Location

Default location: `data/techmac_unified.db`

The database is automatically created and migrated on first run.

### Database Features

- **Referential Integrity**: Foreign key relationships enforced
- **Indexing**: Optimized indexes for query performance
- **Transactions**: ACID-compliant operations
- **Backup**: Manual backup recommended before major changes

See `DATABASE_ANALYSIS_REPORT.md` for detailed database structure and statistics.

## Communication Flow

### Frontend → Backend

```typescript
// Frontend calls backend via IPC
const result = await window.electronAPI.startTest(params)
const status = await window.electronAPI.getTestStatus()
```

### Backend → Frontend

```typescript
// Backend sends updates via IPC
ipcMain.handle('test:start', async (event, params) => {
  // Handle request
  return result
})

// Broadcast updates
mainWindow.webContents.send('test:status-update', data)
```

## Environment Variables

- `DISPLAY` - X11 display (default: `:0`)
- `KIOSK_MODE` - Enable kiosk mode (default: `true`)
- `NODE_ENV` - Environment mode (`development` or `production`)

## Ports

- **5174**: Frontend dev server (Vite) - Development only
- **No backend HTTP port** - Uses IPC only

## Additional Documentation

### Hardware Modes
- `THREE_MODES_IMPLEMENTATION.md` - Complete architecture details for all three modes
- `ETHERCAT_MODE_SETUP.md` - Detailed EtherCAT setup and troubleshooting
- `ETHERCAT_QUICK_START.md` - Quick start guide for EtherCAT mode
- `ETHERCAT_PIN_MAPPING.md` - EtherCAT pin mapping guide
- `config/README_ETHERCAT_CONFIG.md` - EtherCAT configuration reference
- `scripts/README_ETHERCAT_TEST.md` - EtherCAT testing guide
- `README_ARDUINO_IMPLEMENTATION.md` - Complete Arduino UART protocol documentation

### Configuration
- `BUILD_TIME_CONFIG.md` - Build-time configuration system documentation
- `BUILD_TIME_CONFIG_SUMMARY.md` - Configuration implementation summary
- `SIMPLIFIED_CONFIG_SUMMARY.md` - Simplified configuration guide

### System Analysis
- `DATABASE_ANALYSIS_REPORT.md` - Complete database structure and statistics
- `ETHERCAT_STARTUP_FIXES_APPLIED.md` - EtherCAT startup issue fixes

### Testing
- `scripts/README_ETHERCAT_TEST.md` - EtherCAT I/O testing guide

## License

[Your License Here]

## Support

For issues and questions, please check the troubleshooting section above or create an issue in the repository.
