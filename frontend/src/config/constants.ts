/**
 * Application Constants
 */

export const API_CONFIG = {
  BASE_URL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000',
  WS_URL: import.meta.env.VITE_WS_BASE_URL || 'ws://localhost:8000',
  TIMEOUT: 30000, // 30 seconds
}

export const TOUCH_TARGETS = {
  MIN_SIZE: 50, // px
  PREFERRED_SIZE: 60, // px
  MIN_SPACING: 20, // px
}

export const TEST_DEFAULTS = {
  DURATION: 30, // seconds
  PRESSURE_TARGET: 2.5, // bar
  PRESSURE_THRESHOLD: 2.0, // bar
  PRESSURE_TOLERANCE: 0.1, // bar
}

export const MOTOR_CONFIG = {
  MIN_POSITION: 65, // mm
  MAX_POSITION: 200, // mm
  DEFAULT_SPEED: 1000, // steps/second
}

export const COUNTER_CONFIG = {
  MIN_VALUE: 1,
  MAX_VALUE: 99999,
  RESET_VALUE: 1,
}

export const ROLES = {
  ADMIN: 'ADMIN',
  MAINTENANCE: 'MAINTENANCE',
  OPERATOR: 'OPERATOR',
  QUALITY: 'QUALITY',
  NONE: 'NONE',
} as const

export const PERMISSIONS = {
  TEST_START: 'test_start',
  TEST_STOP: 'test_stop',
  CALIBRATION: 'calibration',
  SETTINGS: 'settings',
  REFERENCE: 'reference',
  COUNTER_OVERRIDE: 'counter_override',
  USER_MANAGEMENT: 'user_management',
} as const

