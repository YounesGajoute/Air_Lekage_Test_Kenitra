/**
 * System Configuration Loader
 * 
 * Loads and validates system configuration from JSON file
 */

import fs from 'fs';
import path from 'path';

export interface SystemConfig {
  system: {
    description: string;
    version: string;
    chamber_count: number;
    comment?: string;
  };
}

let cachedConfig: { chamber_count: number } | null = null;

/**
 * Load system configuration from JSON file
 * @param configPath Optional path to config file (defaults to config/system.config.json)
 * @returns System configuration
 */
export function loadSystemConfig(configPath?: string): { chamber_count: number } {
  // Return cached config if available
  if (cachedConfig) {
    return cachedConfig;
  }

  // Try multiple possible paths:
  // 1. Custom path if provided
  // 2. Project root config/ (for compiled code in dist/main/config/)
  // 3. Same directory config/ (for development/debugging)
  let filePath: string;
  
  if (configPath) {
    filePath = configPath;
  } else {
    // From dist/main/config/, go up 3 levels to project root, then to config/
    const projectRootPath = path.join(__dirname, '../../../config/system.config.json');
    // Also try dist/config/ in case config files were copied there
    const distConfigPath = path.join(__dirname, '../../config/system.config.json');
    
    // Prefer project root config/ over dist/config/
    if (fs.existsSync(projectRootPath)) {
      filePath = projectRootPath;
    } else if (fs.existsSync(distConfigPath)) {
      filePath = distConfigPath;
    } else {
      filePath = projectRootPath; // Use this as default for error message
    }
  }

  try {
    // Check if file exists
    if (!fs.existsSync(filePath)) {
      console.warn(`⚠️  System config file not found: ${filePath}`);
      console.warn('   Using default system configuration (1 chamber)');
      return getDefaultConfig();
    }

    // Read and parse config file
    const fileContent = fs.readFileSync(filePath, 'utf8');
    const config: SystemConfig = JSON.parse(fileContent);

    // Validate and extract configuration
    const chamberCount = config.system?.chamber_count;
    
    if (chamberCount === undefined || chamberCount < 1 || chamberCount > 3) {
      console.warn(`⚠️  Invalid chamber_count in config file: ${chamberCount}. Using default (1)`);
      return getDefaultConfig();
    }

    const systemConfig = {
      chamber_count: chamberCount,
    };

    // Cache the config
    cachedConfig = systemConfig;

    console.log(`✓ System configuration loaded from: ${filePath}`);
    console.log(`  → Chamber count: ${chamberCount}`);
    return systemConfig;
  } catch (error: any) {
    console.error(`❌ Error loading system config from ${filePath}:`, error?.message || error);
    console.warn('   Using default system configuration (1 chamber)');
    return getDefaultConfig();
  }
}

/**
 * Get default system configuration (fallback)
 */
function getDefaultConfig(): { chamber_count: number } {
  return {
    chamber_count: 1,
  };
}

/**
 * Clear cached configuration (useful for testing or reloading config)
 */
export function clearSystemConfigCache(): void {
  cachedConfig = null;
}

