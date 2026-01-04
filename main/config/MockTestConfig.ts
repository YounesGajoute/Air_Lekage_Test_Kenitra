/**
 * Mock Test Configuration Loader
 * 
 * Loads and validates mock test pass/fail configuration from JSON file
 */

import fs from 'fs';
import path from 'path';

export interface MockTestConfig {
  mock_test_config: {
    description: string;
    enabled: boolean;
    comment?: string;
    chambers: {
      [chamberNumber: string]: {
        description: string;
        pass_fail_by_phase: {
          filling: 'pass' | 'fail';
          regulating: 'pass' | 'fail';
          stabilizing: 'pass' | 'fail';
          testing: 'pass' | 'fail';
        };
      };
    };
  };
}

export type ChamberPhase = 'filling' | 'regulating' | 'stabilizing' | 'testing';
export type PassFail = 'pass' | 'fail';

export interface ChamberMockConfig {
  [phase: string]: PassFail;
}

export interface MockTestConfigData {
  enabled: boolean;
  chambers: Map<number, ChamberMockConfig>;
}

let cachedConfig: MockTestConfigData | null = null;

/**
 * Load mock test configuration from JSON file
 * @param configPath Optional path to config file (defaults to config/mock-test.config.json)
 * @returns Mock test configuration
 */
export function loadMockTestConfig(configPath?: string): MockTestConfigData {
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
    const projectRootPath = path.join(__dirname, '../../../config/mock-test.config.json');
    // Also try dist/config/ in case config files were copied there
    const distConfigPath = path.join(__dirname, '../../config/mock-test.config.json');
    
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
      console.warn(`⚠️  Mock test config file not found: ${filePath}`);
      console.warn('   Using default mock test configuration (all pass)');
      return getDefaultConfig();
    }

    // Read and parse config file
    const fileContent = fs.readFileSync(filePath, 'utf8');
    const config: MockTestConfig = JSON.parse(fileContent);

    // Validate and extract configuration
    const enabled = config.mock_test_config?.enabled ?? false;
    const chambers = new Map<number, ChamberMockConfig>();
    
    if (config.mock_test_config?.chambers) {
      for (const [chamberNumStr, chamberConfig] of Object.entries(config.mock_test_config.chambers)) {
        const chamberNum = parseInt(chamberNumStr, 10);
        if (chamberNum >= 1 && chamberNum <= 3 && chamberConfig.pass_fail_by_phase) {
          chambers.set(chamberNum - 1, { // Convert to 0-based index
            filling: chamberConfig.pass_fail_by_phase.filling || 'pass',
            regulating: chamberConfig.pass_fail_by_phase.regulating || 'pass',
            stabilizing: chamberConfig.pass_fail_by_phase.stabilizing || 'pass',
            testing: chamberConfig.pass_fail_by_phase.testing || 'pass',
          });
        }
      }
    }

    const mockConfig: MockTestConfigData = {
      enabled,
      chambers,
    };

    // Cache the config
    cachedConfig = mockConfig;

    console.log(`✓ Mock test configuration loaded from: ${filePath}`);
    console.log(`  → Enabled: ${enabled}`);
    if (enabled) {
      console.log(`  → Configured chambers: ${chambers.size}`);
      for (const [chamberIdx, phaseConfig] of chambers.entries()) {
        const phases = Object.entries(phaseConfig)
          .map(([phase, result]) => `${phase}=${result}`)
          .join(', ');
        console.log(`  → Chamber ${chamberIdx + 1}: ${phases}`);
      }
    }
    return mockConfig;
  } catch (error: any) {
    console.error(`❌ Error loading mock test config from ${filePath}:`, error?.message || error);
    console.warn('   Using default mock test configuration (all pass)');
    return getDefaultConfig();
  }
}

/**
 * Save mock test configuration to JSON file
 * @param config Mock test configuration to save
 * @param configPath Optional path to config file (defaults to config/mock-test.config.json)
 */
export function saveMockTestConfig(config: MockTestConfigData, configPath?: string): void {
  let filePath: string;
  
  if (configPath) {
    filePath = configPath;
  } else {
    // Use project root config/ path
    const projectRootPath = path.join(__dirname, '../../../config/mock-test.config.json');
    const distConfigPath = path.join(__dirname, '../../config/mock-test.config.json');
    
    // Prefer project root config/ over dist/config/
    if (fs.existsSync(projectRootPath) || !fs.existsSync(distConfigPath)) {
      filePath = projectRootPath;
    } else {
      filePath = distConfigPath;
    }
  }

  try {
    // Convert Map to object with string keys
    const chambersObj: any = {};
    for (const [chamberIdx, phaseConfig] of config.chambers.entries()) {
      const chamberNum = chamberIdx + 1; // Convert to 1-based
      chambersObj[chamberNum.toString()] = {
        description: `Chamber ${chamberNum} mock test configuration`,
        pass_fail_by_phase: phaseConfig,
      };
    }

    const mockConfig: MockTestConfig = {
      mock_test_config: {
        description: 'Configuration for mock test pass/fail behavior per chamber and phase',
        enabled: config.enabled,
        comment: 'When enabled, mock tests will respect the configured pass/fail settings. Each chamber can be configured to pass or fail during specific test phases.',
        chambers: chambersObj,
      },
    };

    // Write to file
    fs.writeFileSync(filePath, JSON.stringify(mockConfig, null, 2), 'utf8');
    
    // Clear cache to force reload
    cachedConfig = null;

    console.log(`✓ Mock test configuration saved to: ${filePath}`);
  } catch (error: any) {
    console.error(`❌ Error saving mock test config to ${filePath}:`, error?.message || error);
    throw error;
  }
}

/**
 * Get default mock test configuration (fallback)
 */
function getDefaultConfig(): MockTestConfigData {
  const chambers = new Map<number, ChamberMockConfig>();
  // Initialize all chambers (1-3) with all phases set to 'pass'
  for (let i = 0; i < 3; i++) {
    chambers.set(i, {
      filling: 'pass',
      regulating: 'pass',
      stabilizing: 'pass',
      testing: 'pass',
    });
  }
  
  return {
    enabled: false,
    chambers,
  };
}

/**
 * Clear cached configuration (useful for testing or reloading config)
 */
export function clearMockTestConfigCache(): void {
  cachedConfig = null;
}

/**
 * Get pass/fail setting for a specific chamber and phase
 * @param chamberIndex 0-based chamber index
 * @param phase Test phase
 * @returns 'pass' or 'fail', defaults to 'pass' if not configured
 */
export function getMockTestSetting(chamberIndex: number, phase: ChamberPhase): PassFail {
  const config = loadMockTestConfig();
  if (!config.enabled) {
    return 'pass'; // Default to pass if not enabled
  }
  
  const chamberConfig = config.chambers.get(chamberIndex);
  if (!chamberConfig) {
    return 'pass'; // Default to pass if chamber not configured
  }
  
  return chamberConfig[phase] || 'pass';
}

