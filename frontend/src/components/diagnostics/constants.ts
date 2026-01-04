/**
 * Constants for Diagnostics components
 * Centralized constants for better maintainability
 */

// ==================== Polling Intervals ====================

/** Pressure sensor polling interval in milliseconds */
export const PRESSURE_POLL_INTERVAL = 500

/** Button monitoring polling interval in milliseconds */
export const BUTTON_POLL_INTERVAL = 200

/** Printer status polling interval in milliseconds */
export const PRINTER_POLL_INTERVAL = 3000

/** Valve status polling interval in milliseconds */
export const VALVE_STATUS_POLL_INTERVAL = 1000

// ==================== Timeouts ====================

/** Valve test duration in milliseconds */
export const VALVE_TEST_DURATION = 300

/** Delay between ADC channel reads in milliseconds */
export const ADC_CHANNEL_READ_DELAY = 10

/** Swipe gesture threshold in pixels */
export const SWIPE_THRESHOLD = 50

/** Swipe gesture timeout in milliseconds */
export const SWIPE_TIMEOUT = 300

// ==================== ADC Channel Mapping ====================

/**
 * Map chamber index to ADC channel
 * Chamber 0 → A0 (channel 0)
 * Chamber 1 → A1 (channel 1)
 * Chamber 2 → A2 (channel 2)
 */
export const ADC_CHANNEL_MAP: readonly number[] = [0, 1, 2] as const

// ==================== Default GPIO Pins ====================

export const DEFAULT_GPIO_PINS = {
  START_BTN: 22,
  STOP_BTN: 10,
  STATUS_LED_GREEN: 17,
  STATUS_LED_RED: 27,
  STATUS_LED_YELLOW: -1,
} as const

// ==================== Animation Durations ====================

export const ANIMATION_DURATION = {
  SLIDE_IN: 0.6,
  PULSE: 2,
  SPIN: 0.6,
} as const

// ==================== Status Messages ====================

export const PRESSURE_STATUS = {
  IDLE: 'Idle',
  READING: 'Reading...',
  CONNECTED: 'Connected',
  PARTIAL: 'Partial',
  ERROR: 'Error',
  HARDWARE_UNAVAILABLE: 'Hardware Unavailable',
} as const

export const BUTTON_STATE = {
  PRESSED: 'Pressed',
  RELEASED: 'Released',
} as const

// ==================== Error Messages ====================

export const ERROR_MESSAGES = {
  FAILED_TO_LOAD_DIAGNOSTICS: 'Failed to load diagnostics',
  FAILED_TO_TEST_VALVE: 'Failed to test valve',
  FAILED_TO_CONTROL_LED: 'Failed to control LED',
  FAILED_TO_START_BUTTON_MONITORING: 'Failed to start button monitoring',
  HARDWARE_UNAVAILABLE: 'Hardware Unavailable',
  INVALID_PRESSURE_VALUE: 'Invalid pressure value',
} as const

// ==================== Style Constants ====================

export const LAYOUT = {
  MAX_WIDTH: '1400px',
  CONTAINER_PADDING: '2rem',
  CARD_PADDING: '2rem',
  CARD_BORDER_RADIUS: '12px',
  GRID_GAP: '1.5rem',
} as const

export const COLORS = {
  BACKGROUND: '#f5f7fa',
  TEXT_PRIMARY: '#0f172a',
  TEXT_SECONDARY: '#64748b',
  CARD_BACKGROUND: 'white',
  CARD_BORDER: '#e2e8f0',
  ERROR_BACKGROUND: '#fee2e2',
  SUCCESS_BACKGROUND: '#dcfce7',
  SUCCESS_BORDER: '#86efac',
} as const

