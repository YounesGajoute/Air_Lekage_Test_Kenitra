/**
 * Test Timeouts Configuration Loader
 * 
 * Loads and validates test timeout configuration from JSON file
 */

import fs from 'fs';
import path from 'path';

export interface TestTimeoutsConfig {
  test_timeouts: {
    description: string;
    filling_timeout: number;
    regulation_timeout: number;
    emptying_timeout: number;
    comment?: string;
  };
  test_thresholds?: {
    description?: string;
    stability_variation_threshold: number;
    regulation_tolerance: number;
    comment?: string;
  };
}

let cachedConfig: { filling_timeout: number; regulation_timeout: number; emptying_timeout: number; stability_variation_threshold: number; regulation_tolerance: number } | null = null;

/**
 * Load test timeouts configuration from JSON file
 * @param configPath Optional path to config file (defaults to config/test-timeouts.config.json)
 * @returns Test timeouts configuration
 */
export function loadTestTimeoutsConfig(configPath?: string): { filling_timeout: number; regulation_timeout: number; emptying_timeout: number; stability_variation_threshold: number; regulation_tolerance: number } {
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
    const projectRootPath = path.join(__dirname, '../../../config/test-timeouts.config.json');
    // Also try dist/config/ in case config files were copied there
    const distConfigPath = path.join(__dirname, '../../config/test-timeouts.config.json');
    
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
      console.warn(`⚠️  Test timeouts config file not found: ${filePath}`);
      console.warn('   Using default test timeout configuration');
      return getDefaultConfig();
    }

    // Read and parse config file
    const fileContent = fs.readFileSync(filePath, 'utf8');
    const config: TestTimeoutsConfig = JSON.parse(fileContent);

    // Validate and extract configuration
    const fillingTimeout = config.test_timeouts?.filling_timeout;
    const regulationTimeout = config.test_timeouts?.regulation_timeout;
    const emptyingTimeout = config.test_timeouts?.emptying_timeout;
    const stabilityVariationThreshold = config.test_thresholds?.stability_variation_threshold;
    const regulationTolerance = config.test_thresholds?.regulation_tolerance;
    
    if (fillingTimeout === undefined || fillingTimeout < 1 || fillingTimeout > 300) {
      console.warn(`⚠️  Invalid filling_timeout in config file: ${fillingTimeout}. Using default (50)`);
      return getDefaultConfig();
    }
    
    if (regulationTimeout === undefined || regulationTimeout < 1 || regulationTimeout > 300) {
      console.warn(`⚠️  Invalid regulation_timeout in config file: ${regulationTimeout}. Using default (30)`);
      return getDefaultConfig();
    }
    
    if (emptyingTimeout === undefined || emptyingTimeout < 1 || emptyingTimeout > 300) {
      console.warn(`⚠️  Invalid emptying_timeout in config file: ${emptyingTimeout}. Using default (15)`);
      return getDefaultConfig();
    }
    
    if (stabilityVariationThreshold === undefined || stabilityVariationThreshold < 0 || stabilityVariationThreshold > 100) {
      console.warn(`⚠️  Invalid stability_variation_threshold in config file: ${stabilityVariationThreshold}. Using default (20)`);
      return getDefaultConfig();
    }
    
    if (regulationTolerance === undefined || regulationTolerance < 0 || regulationTolerance > 100) {
      console.warn(`⚠️  Invalid regulation_tolerance in config file: ${regulationTolerance}. Using default (20)`);
      return getDefaultConfig();
    }

    const timeoutsConfig = {
      filling_timeout: fillingTimeout,
      regulation_timeout: regulationTimeout,
      emptying_timeout: emptyingTimeout,
      stability_variation_threshold: stabilityVariationThreshold,
      regulation_tolerance: regulationTolerance,
    };

    // Cache the config
    cachedConfig = timeoutsConfig;

    console.log(`✓ Test timeouts configuration loaded from: ${filePath}`);
    console.log(`  → Filling timeout: ${fillingTimeout}s`);
    console.log(`  → Regulation timeout: ${regulationTimeout}s`);
    console.log(`  → Emptying timeout: ${emptyingTimeout}s`);
    console.log(`  → Stability variation threshold: ${stabilityVariationThreshold} mbar`);
    console.log(`  → Regulation tolerance: ${regulationTolerance} mbar`);
    return timeoutsConfig;
  } catch (error: any) {
    console.error(`❌ Error loading test timeouts config from ${filePath}:`, error?.message || error);
    console.warn('   Using default test timeout configuration');
    return getDefaultConfig();
  }
}

/**
 * Get default test timeouts configuration (fallback)
 */
function getDefaultConfig(): { filling_timeout: number; regulation_timeout: number; emptying_timeout: number; stability_variation_threshold: number; regulation_tolerance: number } {
  return {
    filling_timeout: 50, // Default: 50 seconds (matches UI configuration)
    regulation_timeout: 30, // Default: 30 seconds (matches UI configuration)
    emptying_timeout: 15, // Default: 15 seconds (matches UI configuration)
    stability_variation_threshold: 20, // Default: 20 mbar (matches UI configuration)
    regulation_tolerance: 20, // Default: 20 mbar (matches UI configuration)
  };
}

/**
 * Clear cached configuration (useful for testing or reloading config)
 */
export function clearTestTimeoutsConfigCache(): void {
  cachedConfig = null;
}

