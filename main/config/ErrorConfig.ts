/**
 * Error Configuration Loader
 * 
 * Loads and validates error configuration from JSON file
 */

import fs from 'fs';
import path from 'path';

export interface ErrorConfig {
  error_config: {
    description: string;
    version: string;
    last_updated: string;
    error_categories: {
      test_execution?: {
        errors: Record<string, ErrorDefinition>;
      };
      hardware?: {
        errors: Record<string, ErrorDefinition>;
      };
      database?: {
        errors: Record<string, ErrorDefinition>;
      };
      system?: {
        errors: Record<string, ErrorDefinition>;
      };
      configuration?: {
        errors: Record<string, ErrorDefinition>;
      };
    };
  };
}

export interface ErrorDefinition {
  code: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  message: string;
  description: string;
  error_message_format?: string;
  display_message_format?: string;
  possible_causes?: string[];
  troubleshooting?: string[];
  ui_display?: {
    status_control?: {
      main_message?: string;
      status_message?: string;
      color?: string;
      show_during_phase?: string[];
    };
  };
  recovery?: {
    action?: string;
    retry?: boolean;
    notify_operator?: boolean;
    log_to_database?: boolean;
  };
}

let cachedConfig: ErrorConfig | null = null;

/**
 * Load error configuration from JSON file
 * @param configPath Optional path to config file (defaults to config/error.config.json)
 * @returns Error configuration
 */
export function loadErrorConfig(configPath?: string): ErrorConfig {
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
    const projectRootPath = path.join(__dirname, '../../../config/error.config.json');
    // Also try dist/config/ in case config files were copied there
    const distConfigPath = path.join(__dirname, '../../config/error.config.json');
    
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
      console.warn(`⚠️  Error config file not found: ${filePath}`);
      console.warn('   Using default error configuration');
      // For default config, use system time as fallback (not critical timestamp)
      return {
        error_config: {
          description: 'Default Error Configuration',
          version: '1.0.0',
          last_updated: new Date().toISOString(),
          error_categories: {},
        },
      };
    }

    // Read and parse config file
    const fileContent = fs.readFileSync(filePath, 'utf8');
    const config: ErrorConfig = JSON.parse(fileContent);

    // Cache the config
    cachedConfig = config;

    console.log(`✓ Error configuration loaded from: ${filePath}`);
    return config;
  } catch (error: any) {
    console.error(`❌ Error loading error config from ${filePath}:`, error?.message || error);
    console.warn('   Using default error configuration');
    // For default config, use system time as fallback (not critical timestamp)
    return {
      error_config: {
        description: 'Default Error Configuration',
        version: '1.0.0',
        last_updated: new Date().toISOString(),
        error_categories: {},
      },
    };
  }
}


/**
 * Find error definition by matching error message patterns
 */
export function findErrorDefinition(
  errorMessage: string,
  config: ErrorConfig
): ErrorDefinition | null {
  if (!errorMessage) return null;

  const lowerMessage = errorMessage.toLowerCase();
  const categories = config.error_config.error_categories;

  // Search through all error categories
  for (const category of Object.values(categories)) {
    if (!category?.errors) continue;

    for (const [errorKey, errorDef] of Object.entries(category.errors)) {
      // Check if error message matches common patterns
      const errorKeyLower = errorKey.toLowerCase().replace(/_/g, ' ');
      const messageLower = errorDef.message.toLowerCase();

      // Match by error key name (e.g., FILL_TIMEOUT matches "fill timeout")
      if (lowerMessage.includes(errorKeyLower) || lowerMessage.includes(messageLower)) {
        return errorDef;
      }

      // Match by code (e.g., TEST_001)
      if (errorDef.code && lowerMessage.includes(errorDef.code.toLowerCase())) {
        return errorDef;
      }

      // Match by common error patterns
      if (errorKey === 'FILL_TIMEOUT' && (lowerMessage.includes('fill timeout') || lowerMessage.includes('fill timeout exceeded'))) {
        return errorDef;
      }
      if (errorKey === 'REGULATION_TIMEOUT' && (lowerMessage.includes('regulation timeout') || lowerMessage.includes('regulation timeout exceeded'))) {
        return errorDef;
      }
      if (errorKey === 'STABILITY_FAILURE' && (lowerMessage.includes('stability variation') || lowerMessage.includes('stability failure'))) {
        return errorDef;
      }
      if (errorKey === 'PRESSURE_BELOW_THRESHOLD' && lowerMessage.includes('pressure below threshold')) {
        return errorDef;
      }
      if (errorKey.includes('PHASE_ERROR') || errorKey.includes('_PHASE_ERROR')) {
        const phase = errorKey.replace('_PHASE_ERROR', '').toLowerCase();
        if (lowerMessage.includes(`${phase} phase error`)) {
          return errorDef;
        }
      }
    }
  }

  return null;
}

/**
 * Clear cached configuration (useful for testing or reloading config)
 */
export function clearErrorConfigCache(): void {
  cachedConfig = null;
}

