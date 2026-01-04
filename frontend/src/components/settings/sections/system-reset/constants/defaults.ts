/**
 * Default values and constants
 */

export const DEFAULT_RESET_OPTIONS = {
  all: false,
  testData: false,
  calibration: false,
  state: false,
  config: false,
  disableMock: false,
  dryRun: false,
  noBackup: false,
  dbPath: '',
  keepUsers: '',
  removeUsers: '',
  enableLogin: false,
}

export const DEFAULT_TIMEOUTS = {
  fillTimeout: 30000,
  regulateTimeout: 30000,
  stabilizeTimeout: 30000,
  testDuration: 60000,
  emptyTimeout: 30000,
}

export const RATE_LIMIT_CONFIG = {
  reset: { maxRequests: 5, windowMs: 60000 },      // 5 resets per minute
  archive: { maxRequests: 3, windowMs: 300000 },   // 3 archives per 5 minutes
  service: { maxRequests: 20, windowMs: 60000 },   // 20 service ops per minute
}

export const MAX_FILE_SIZE = 1024 * 1024 * 1024 // 1GB

export const MAX_OUTPUT_LENGTH = 10000 // Max characters for output display

export const DEFAULT_PAGE_SIZE = 50

