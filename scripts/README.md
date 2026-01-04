# Unified Start Scripts

This directory contains unified scripts to start both frontend and backend together.

## Quick Start

### Development Mode
```bash
npm run start:dev
```
or
```bash
./scripts/start-dev.sh
```

This will:
- ✅ Check for and start Python backend (if `backend/` directory exists)
- ✅ Build main process TypeScript
- ✅ Start frontend dev server (Vite on port 5174)
- ✅ Start main process TypeScript watcher
- ✅ Handle cleanup on Ctrl+C

### Production Mode
```bash
npm run start:prod
```
or
```bash
./scripts/start-prod.sh
```

This will:
- ✅ Check for and start Python backend (if `backend/` directory exists)
- ✅ Build frontend (if not already built)
- ✅ Build main process (if not already built)
- ✅ Start Electron app in production mode
- ✅ Handle cleanup on Ctrl+C

## What Gets Started

### If Backend Directory Exists (`backend/main.py`)
- Python FastAPI backend server on `http://localhost:8000`
- API docs available at `http://localhost:8000/docs`
- Auto-creates virtual environment if missing
- Auto-installs dependencies if needed

### Frontend
- **Dev mode**: Vite dev server on `http://localhost:5174` with hot reload
- **Prod mode**: Serves built files from `frontend/dist/`

### Electron Main Process
- **Dev mode**: TypeScript watcher with auto-rebuild
- **Prod mode**: Pre-built JavaScript from `dist/main/`

## Environment Detection

The scripts automatically detect:
- ✅ Presence of backend directory
- ✅ Virtual environment status
- ✅ Build status (frontend/main process)
- ✅ Missing dependencies

## Stopping Services

Press `Ctrl+C` to gracefully stop all services. The scripts will:
- Stop backend server (if running)
- Stop frontend dev server
- Stop TypeScript watcher
- Clean up process IDs

## Troubleshooting

### Backend Not Starting
- Check if `backend/main.py` exists
- Ensure Python 3 is installed: `python3 --version`
- Check virtual environment: `ls backend/venv/`

### Frontend Not Starting
- Check Node.js version: `node --version` (should be 18+)
- Install dependencies: `cd frontend && npm install`
- Check port 5174 is available: `lsof -i :5174`

### Electron Not Starting
- Build main process first: `npm run build:main`
- Check DISPLAY variable: `echo $DISPLAY`
- Rebuild native modules: `npm run rebuild`

## Splash Screen Setup

To set up the splash screen that displays during boot:

```bash
sudo bash scripts/setup-splash-screen.sh
```

This will:
- Install splash screen dependencies (feh, fbi)
- Install early boot splash service
- Configure boot settings
- Enable splash screen on system boot

For detailed information, see [SPLASH_SCREEN_SETUP.md](SPLASH_SCREEN_SETUP.md)

## Alternative Commands

If you prefer to start services separately:

```bash
# Terminal 1: Backend only
./start-backend.sh

# Terminal 2: Frontend only
npm run dev

# Terminal 3: Electron only (after frontend is ready)
npm start
```

