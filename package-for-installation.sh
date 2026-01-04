#!/bin/bash
# ============================================================================
# Package Air Leakage Test System for Installation on Another Raspberry Pi
# ============================================================================
# This script creates a tarball containing ONLY the necessary source files
# for installation on another Raspberry Pi.
#
# Usage:
#   bash package-for-installation.sh [output-file.tar.gz]
#
# Default output: air-leakage-test-source.tar.gz
# ============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$SCRIPT_DIR"
OUTPUT_FILE="${1:-air-leakage-test-source.tar.gz}"

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}📦 Packaging Air Leakage Test System for Installation${NC}"
echo ""

cd "$PROJECT_ROOT"

# Create temporary directory for packaging
TEMP_DIR=$(mktemp -d)
echo -e "${YELLOW}Creating package in temporary directory...${NC}"

# Copy root configuration files
echo -e "${YELLOW}Copying root configuration files...${NC}"
cp package.json "$TEMP_DIR/" 2>/dev/null || echo "⚠️  package.json not found"
cp package-lock.json "$TEMP_DIR/" 2>/dev/null || echo "⚠️  package-lock.json not found"
cp tsconfig.main.json "$TEMP_DIR/" 2>/dev/null || echo "⚠️  tsconfig.main.json not found"
cp .gitignore "$TEMP_DIR/" 2>/dev/null || echo "⚠️  .gitignore not found"
cp README.md "$TEMP_DIR/" 2>/dev/null || echo "⚠️  README.md not found"
cp pyrightconfig.json "$TEMP_DIR/" 2>/dev/null || echo "⚠️  pyrightconfig.json not found (optional)"

# Copy main process (excluding compiled .js files)
echo -e "${YELLOW}Copying main process source files...${NC}"
mkdir -p "$TEMP_DIR/main"
rsync -av --include='*.ts' --include='*.zpl' --exclude='*.js' --exclude='*.js.map' \
  main/ "$TEMP_DIR/main/" 2>/dev/null || echo "⚠️  Error copying main/"

# Copy frontend configuration
echo -e "${YELLOW}Copying frontend configuration...${NC}"
mkdir -p "$TEMP_DIR/frontend"
cp frontend/package.json "$TEMP_DIR/frontend/" 2>/dev/null || echo "⚠️  frontend/package.json not found"
cp frontend/package-lock.json "$TEMP_DIR/frontend/" 2>/dev/null || echo "⚠️  frontend/package-lock.json not found"
cp frontend/tsconfig.json "$TEMP_DIR/frontend/" 2>/dev/null || echo "⚠️  frontend/tsconfig.json not found"
cp frontend/tsconfig.node.json "$TEMP_DIR/frontend/" 2>/dev/null || echo "⚠️  frontend/tsconfig.node.json not found"
cp frontend/vite.config.ts "$TEMP_DIR/frontend/" 2>/dev/null || echo "⚠️  frontend/vite.config.ts not found"
cp frontend/tailwind.config.ts "$TEMP_DIR/frontend/" 2>/dev/null || echo "⚠️  frontend/tailwind.config.ts not found"
cp frontend/postcss.config.js "$TEMP_DIR/frontend/" 2>/dev/null || echo "⚠️  frontend/postcss.config.js not found"
cp frontend/index.html "$TEMP_DIR/frontend/" 2>/dev/null || echo "⚠️  frontend/index.html not found"

# Copy frontend source (excluding compiled files)
echo -e "${YELLOW}Copying frontend source files...${NC}"
rsync -av --exclude='*.js' --exclude='*.js.map' --exclude='node_modules' --exclude='dist' \
  frontend/src/ "$TEMP_DIR/frontend/src/" 2>/dev/null || echo "⚠️  Error copying frontend/src/"

# Copy frontend public assets
echo -e "${YELLOW}Copying frontend public assets...${NC}"
rsync -av frontend/public/ "$TEMP_DIR/frontend/public/" 2>/dev/null || echo "⚠️  Error copying frontend/public/"

# Copy configuration files
echo -e "${YELLOW}Copying configuration files...${NC}"
mkdir -p "$TEMP_DIR/config"
rsync -av config/ "$TEMP_DIR/config/" 2>/dev/null || echo "⚠️  Error copying config/"

# Copy essential startup scripts
echo -e "${YELLOW}Copying startup scripts...${NC}"
mkdir -p "$TEMP_DIR/scripts"
cp scripts/start-dev.sh "$TEMP_DIR/scripts/" 2>/dev/null || echo "⚠️  scripts/start-dev.sh not found"
cp scripts/start-prod.sh "$TEMP_DIR/scripts/" 2>/dev/null || echo "⚠️  scripts/start-prod.sh not found"
cp scripts/start-kiosk.sh "$TEMP_DIR/scripts/" 2>/dev/null || echo "⚠️  scripts/start-kiosk.sh not found"
cp scripts/start-with-splash.sh "$TEMP_DIR/scripts/" 2>/dev/null || echo "⚠️  scripts/start-with-splash.sh not found"

# Copy system services and USB rules
echo -e "${YELLOW}Copying system services and USB rules...${NC}"
mkdir -p "$TEMP_DIR/services"
cp services/usb-monitor.service "$TEMP_DIR/services/" 2>/dev/null || echo "⚠️  services/usb-monitor.service not found"
cp services/usb-check.service "$TEMP_DIR/services/" 2>/dev/null || echo "⚠️  services/usb-check.service not found"
cp services/99-usb-air-leakage-test.rules "$TEMP_DIR/services/" 2>/dev/null || echo "⚠️  services/99-usb-air-leakage-test.rules not found"
cp services/check-usb-status.sh "$TEMP_DIR/services/" 2>/dev/null || echo "⚠️  services/check-usb-status.sh not found"
cp services/ensure-usb-detection.sh "$TEMP_DIR/services/" 2>/dev/null || echo "⚠️  services/ensure-usb-detection.sh not found"

# Copy documentation files
echo -e "${YELLOW}Copying documentation...${NC}"
cp FILES_TO_COPY.md "$TEMP_DIR/" 2>/dev/null || echo "⚠️  FILES_TO_COPY.md not found (optional)"
cp ALL_NECESSARY_FILES.txt "$TEMP_DIR/" 2>/dev/null || echo "⚠️  ALL_NECESSARY_FILES.txt not found (optional)"

# Create tarball
echo ""
echo -e "${YELLOW}Creating tarball: $OUTPUT_FILE${NC}"
cd "$TEMP_DIR"
tar -czf "$PROJECT_ROOT/$OUTPUT_FILE" .

# Cleanup
cd "$PROJECT_ROOT"
rm -rf "$TEMP_DIR"

# Get file size
FILE_SIZE=$(du -h "$OUTPUT_FILE" | cut -f1)

echo ""
echo -e "${GREEN}✅ Package created successfully!${NC}"
echo -e "${GREEN}   File: $OUTPUT_FILE${NC}"
echo -e "${GREEN}   Size: $FILE_SIZE${NC}"
echo ""
echo -e "${BLUE}📋 To install on another Raspberry Pi:${NC}"
echo "   1. Copy $OUTPUT_FILE to the target Raspberry Pi"
echo "   2. Extract: tar -xzf $OUTPUT_FILE -C /home/user/Air_Leakage_Test"
echo "   3. Install dependencies: cd /home/user/Air_Leakage_Test && npm install && cd frontend && npm install"
echo "   4. Rebuild native modules: cd /home/user/Air_Leakage_Test && npm run rebuild"
echo "   5. Build application: npm run build:main && npm run build:renderer"
echo ""

