# Air Leakage Test System - Complete Setup Guide

## Quick Start

```bash
# 1. Install all dependencies
npm install
cd frontend && npm install && cd ..

# 2. Rebuild native modules (REQUIRED)
npm run rebuild

# 3. Build the application
npm run build

# 4. Run in development mode
npm run start:dev
```

## Detailed Setup Instructions

### Prerequisites

#### 1. System Requirements
- **OS**: Linux (Raspberry Pi OS recommended)
- **Node.js**: Version 18 or higher
- **npm**: Version 9 or higher
- **Display**: X11 display server (for GUI)

#### 2. Install System Dependencies

```bash
# Update package list
sudo apt-get update

# Install build tools (required for native modules)
sudo apt-get install -y build-essential python3

# Install libudev development headers (required for usb-detection)
sudo apt-get install -y libudev-dev

# Verify Node.js and npm
node --version  # Should be 18+
npm --version   # Should be 9+
```

#### 3. Verify Display Server

```bash
# Check if DISPLAY is set
echo $DISPLAY

# If not set, set it (usually :0 for default display)
export DISPLAY=:0

# Verify X11 is running
xset q
```

### Installation Steps

#### Step 1: Install Root Dependencies

```bash
cd /home/bot/Air_Leakage_Test
npm install
```

**What this does:**
- Installs Electron and all production dependencies
- Installs development dependencies (TypeScript, build tools)
- Runs `postinstall` hook (installs Electron app dependencies)
- **Time**: 2-5 minutes

**Expected output:**
```
added 1234 packages in 2m
```

#### Step 2: Install Frontend Dependencies

```bash
cd frontend
npm install
cd ..
```

**What this does:**
- Installs React, Vite, and all frontend dependencies
- **Time**: 1-3 minutes

**Expected output:**
```
added 567 packages in 1m
```

#### Step 3: Rebuild Native Modules ⚠️ CRITICAL

```bash
npm run rebuild
```

**What this does:**
- Rebuilds all native modules (C/C++ bindings) for Electron
- Compiles: better-sqlite3, i2c-bus, onoff, serialport, usb-detection
- **Time**: 5-10 minutes on Raspberry Pi
- **Required**: Must complete successfully before running the app

**Expected output:**
```
> @electron/rebuild -f -w electron
...
✓ Rebuild Complete
```

**If this fails:**
1. Ensure build tools and required libraries are installed: 
   ```bash
   sudo apt-get install build-essential python3 libudev-dev
   ```
2. Check disk space: `df -h`
3. Clear caches and retry:
   ```bash
   rm -rf ~/.electron-gyp
   rm -rf node_modules/.cache
   npm run rebuild
   ```

#### Step 4: Generate Config Constants

```bash
npm run generate:config
```

**What this does:**
- Generates TypeScript constants from JSON config files
- Creates: `main/constants/chamberCount.ts`
- Creates: `main/constants/gpioConfig.ts`
- Creates: `frontend/src/constants/chamberCount.ts`

**Expected output:**
```
Generating config constants...
  Chamber count: 3
✓ Generated: main/constants/chamberCount.ts
✓ Generated: frontend/src/constants/chamberCount.ts
✓ Generated: main/constants/gpioConfig.ts
✓ Config constants generated successfully!
```

#### Step 5: Build Main Process

```bash
npm run build:main
```

**What this does:**
1. Generates config constants (if not already done)
2. Compiles TypeScript main process
3. Copies config JSON files to dist/

**Expected output:**
```
> tsc -p tsconfig.main.json
✓ Compiled successfully
```

**Verify build:**
```bash
ls -la dist/main/main.js      # Should exist
ls -la dist/main/preload.js   # Should exist
ls -la dist/config/           # Should contain JSON files
```

#### Step 6: Build Frontend

```bash
npm run build:renderer
```

**What this does:**
1. Type checks TypeScript
2. Builds React app with Vite
3. Outputs to `frontend/dist/`

**Expected output:**
```
> vite build
vite v5.x.x building for production...
✓ built in 15s
```

**Verify build:**
```bash
ls -la frontend/dist/index.html  # Should exist
ls -la frontend/dist/assets/      # Should contain JS/CSS files
```

#### Step 7: Full Build (Alternative)

Instead of steps 4-6, you can run:

```bash
npm run build
```

This runs:
- `npm run build:main` (includes generate:config)
- `npm run build:renderer`

## Running the Application

### Development Mode

```bash
npm run start:dev
```

**What this does:**
1. Builds main process (if needed)
2. Starts TypeScript watcher (auto-rebuilds on changes)
3. Starts Vite dev server on port 5174
4. Waits for frontend, then starts Electron
5. Opens window with DevTools

**Features:**
- Hot module replacement (HMR)
- Auto-rebuild on file changes
- DevTools enabled
- Kiosk mode disabled (windowed mode)

**Stop:** Press `Ctrl+C`

### Production Mode

```bash
# First, build the application
npm run build

# Then run in production mode
npm run start:prod
```

**What this does:**
- Loads from built files (`frontend/dist/`)
- Uses file:// protocol
- Kiosk mode enabled (fullscreen)
- No dev server needed

### Manual Start

```bash
# Set environment variables
export DISPLAY=:0
export NODE_ENV=development  # or production
export KIOSK_MODE=false      # or true

# Start Electron
npm start
```

## Verification Checklist

After installation, verify everything is set up correctly:

### ✅ Dependencies Installed

```bash
# Check root dependencies
ls node_modules/electron
ls node_modules/better-sqlite3

# Check frontend dependencies
ls frontend/node_modules/react
ls frontend/node_modules/vite
```

### ✅ Native Modules Rebuilt

```bash
# Check if native modules have Electron-specific builds
ls node_modules/better-sqlite3/build/Release/
ls node_modules/i2c-bus/build/Release/
ls node_modules/onoff/build/Release/
```

### ✅ Config Constants Generated

```bash
# Check generated constants
ls main/constants/chamberCount.ts
ls main/constants/gpioConfig.ts
ls frontend/src/constants/chamberCount.ts
```

### ✅ Main Process Built

```bash
# Check compiled files
ls dist/main/main.js
ls dist/main/preload.js
ls dist/config/system.config.json
```

### ✅ Frontend Built

```bash
# Check built frontend
ls frontend/dist/index.html
ls frontend/dist/assets/
```

## Troubleshooting

### Issue: npm install fails

**Symptoms:**
- Network errors
- Permission errors
- Package not found

**Solutions:**
1. Check internet connection
2. Clear npm cache: `npm cache clean --force`
3. Try with different registry: `npm install --registry https://registry.npmjs.org/`
4. Check disk space: `df -h`

### Issue: npm run rebuild fails

**Symptoms:**
- Compilation errors
- Missing headers
- Module not found

**Solutions:**
1. Install build tools:
   ```bash
   sudo apt-get install build-essential python3
   ```

2. Clear caches:
   ```bash
   rm -rf ~/.electron-gyp
   rm -rf node_modules/.cache
   ```

3. Reinstall and rebuild:
   ```bash
   rm -rf node_modules
   npm install
   npm run rebuild
   ```

### Issue: generate:config fails

**Symptoms:**
- Config file not found
- JSON parse error

**Solutions:**
1. Check config files exist:
   ```bash
   ls config/system.config.json
   ls config/gpio.config.json
   ```

2. Validate JSON syntax:
   ```bash
   cat config/system.config.json | python3 -m json.tool
   ```

3. Run script manually:
   ```bash
   node scripts/generate-config-constants.js
   ```

### Issue: TypeScript compilation fails

**Symptoms:**
- Type errors
- Module not found
- Syntax errors

**Solutions:**
1. Check TypeScript version: `npx tsc --version`
2. Check for type errors:
   ```bash
   npm run build:main 2>&1 | grep error
   ```

3. Fix type errors or update types:
   ```bash
   npm install --save-dev @types/node@latest
   ```

### Issue: Frontend build fails

**Symptoms:**
- Vite errors
- TypeScript errors
- Module resolution errors

**Solutions:**
1. Check frontend dependencies:
   ```bash
   cd frontend
   npm install
   ```

2. Check TypeScript errors:
   ```bash
   cd frontend
   npm run type-check
   ```

3. Clear Vite cache:
   ```bash
   rm -rf frontend/node_modules/.vite
   ```

### Issue: Electron window doesn't appear

**Symptoms:**
- Process starts but no window
- Blank screen
- Window appears off-screen

**Solutions:**
1. Check DISPLAY variable:
   ```bash
   echo $DISPLAY
   export DISPLAY=:0
   ```

2. Verify X11 is running:
   ```bash
   xset q
   ```

3. Check if window is hidden:
   - Look in taskbar
   - Try Alt+Tab
   - Check if minimized

4. Check logs:
   ```bash
   npm start 2>&1 | tee electron.log
   ```

### Issue: Frontend not loading

**Symptoms:**
- White screen
- 404 errors
- Dev server not responding

**Solutions:**
1. Check if frontend is built (production):
   ```bash
   ls frontend/dist/index.html
   ```

2. Check if dev server is running (development):
   ```bash
   curl http://localhost:5174
   ps aux | grep vite
   ```

3. Check port is not in use:
   ```bash
   lsof -ti:5174
   # Kill if needed: lsof -ti:5174 | xargs kill -9
   ```

## Environment Variables

### Development

```bash
export DISPLAY=:0
export NODE_ENV=development
export KIOSK_MODE=false
```

### Production

```bash
export DISPLAY=:0
export NODE_ENV=production
export KIOSK_MODE=true
```

### Debugging

```bash
export DISPLAY=:0
export NODE_ENV=production
export KIOSK_MODE=true
export ENABLE_DEVTOOLS=true  # Enable DevTools in production
```

## File Structure After Build

```
Air_Leakage_Test/
├── dist/                    # Compiled main process
│   ├── main/
│   │   ├── main.js         # Compiled main process
│   │   └── preload.js      # Compiled preload script
│   └── config/             # Copied config files
│       ├── system.config.json
│       └── ...
├── frontend/
│   └── dist/               # Built frontend
│       ├── index.html
│       └── assets/
│           ├── index-*.js
│           └── index-*.css
└── main/
    └── constants/          # Generated constants
        ├── chamberCount.ts
        └── gpioConfig.ts
```

## Next Steps

After successful installation:

1. **Test the application:**
   ```bash
   npm run start:dev
   ```

2. **Verify functionality:**
   - Login screen appears
   - Main view loads
   - Hardware connections work (if hardware available)

3. **Configure system:**
   - Edit `config/system.config.json` for chamber count
   - Edit `config/gpio.config.json` for GPIO pins
   - Rebuild after config changes: `npm run build:main`

4. **Production deployment:**
   ```bash
   npm run build
   npm run package  # Creates distributable package
   ```

## Support

For issues:
1. Check this guide's troubleshooting section
2. Check `SETUP_ANALYSIS.md` for detailed analysis
3. Review application logs
4. Check system requirements

## Summary

**Complete Installation Command Sequence:**

```bash
# 1. Install dependencies
npm install
cd frontend && npm install && cd ..

# 2. Rebuild native modules (CRITICAL)
npm run rebuild

# 3. Build application
npm run build

# 4. Run in development
npm run start:dev
```

**Total Time:** 15-25 minutes (depending on system speed)

**Critical Steps:**
1. ✅ Install dependencies
2. ⚠️ **Rebuild native modules** (REQUIRED)
3. ✅ Generate config constants
4. ✅ Build main process
5. ✅ Build frontend
6. ✅ Test run
