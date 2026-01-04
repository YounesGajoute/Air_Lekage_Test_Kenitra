# Screenshot Capture Guide

## Quick Capture (Single Page)

Navigate to the desired page on the touchscreen, then run:

```bash
DISPLAY=:0 /home/bot/Air_Leakage_Test/scripts/capture-current.sh <filename>
```

### Examples:
```bash
# Capture login page
DISPLAY=:0 /home/bot/Air_Leakage_Test/scripts/capture-current.sh login

# Capture main page
DISPLAY=:0 /home/bot/Air_Leakage_Test/scripts/capture-current.sh main

# Capture settings-general
DISPLAY=:0 /home/bot/Air_Leakage_Test/scripts/capture-current.sh settings-general
```

### Interactive Menu:
```bash
DISPLAY=:0 /home/bot/Air_Leakage_Test/scripts/capture-current.sh menu
```

## Guided Capture (All Pages)

For capturing all pages with step-by-step guidance:

```bash
DISPLAY=:0 /home/bot/Air_Leakage_Test/scripts/capture-all-manual.sh
```

This script will:
1. Prompt you to navigate to each page on the touchscreen
2. Wait for you to press Enter when ready
3. Capture the screenshot
4. Move to the next page

## All Required Pages

### Main Navigation (6 pages):
1. `login` - Login page
2. `main` - Main page
3. `reference` - Reference management
4. `calibration` - Calibration page
5. `settings` - Settings main page
6. `error-history` - Error History page

### Settings Sub-tabs (7 pages):
7. `settings-general` - General Settings
8. `settings-chambers` - Manual Configuration
9. `settings-users` - User Management
10. `settings-diagnostics` - Diagnostics
11. `settings-history` - Test History
12. `settings-export` - Data Export
13. `settings-labels` - Label Settings

## Quick Reference Commands

```bash
# Set DISPLAY once
export DISPLAY=:0

# Then capture each page:
./scripts/capture-current.sh login
./scripts/capture-current.sh main
./scripts/capture-current.sh reference
./scripts/capture-current.sh calibration
./scripts/capture-current.sh settings
./scripts/capture-current.sh error-history
./scripts/capture-current.sh settings-general
./scripts/capture-current.sh settings-chambers
./scripts/capture-current.sh settings-users
./scripts/capture-current.sh settings-diagnostics
./scripts/capture-current.sh settings-history
./scripts/capture-current.sh settings-export
./scripts/capture-current.sh settings-labels
```

## Output Location

All screenshots are saved to: `/home/bot/Air_Leakage_Test/screenshots/`

## Tips

1. **Navigate first**: Always navigate to the page on the touchscreen BEFORE running the capture command
2. **Wait for page load**: Make sure the page is fully loaded before capturing
3. **Check results**: Verify screenshots after capture to ensure they show the correct page
4. **Re-capture if needed**: If a screenshot is wrong, just navigate again and re-run the command

