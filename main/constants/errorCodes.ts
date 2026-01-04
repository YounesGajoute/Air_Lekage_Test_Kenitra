export const HARDWARE_ERROR_CODES = {
  // Hardware Manager Errors (HW001-HW099)
  ETHERCAT_INIT_FAILED: 'HW001',
  ETHERCAT_OP_STATE_FAILED: 'HW002',
  UART_INIT_FAILED: 'HW003',
  UART_CONNECTION_LOST: 'HW004',
  GPIO_INIT_FAILED: 'HW005',
  GPIO_PERMISSION_DENIED: 'HW006',
  
  // Pressure Sensor Errors (HW100-HW199)
  PRESSURE_SENSOR_INIT_FAILED: 'HW100',
  PRESSURE_SENSOR_READ_ERROR: 'HW101',
  PRESSURE_SENSOR_CALIBRATION_ERROR: 'HW102',
  
  // Valve Controller Errors (HW200-HW299)
  VALVE_OPEN_FAILED: 'HW200',
  VALVE_CLOSE_FAILED: 'HW201',
  VALVE_STATE_UNKNOWN: 'HW202',
  
  // General Hardware Errors (HW900-HW999)
  HARDWARE_NOT_INITIALIZED: 'HW900',
  HARDWARE_TIMEOUT: 'HW901',
  HARDWARE_UNKNOWN_ERROR: 'HW999',
} as const

export type HardwareErrorCode = typeof HARDWARE_ERROR_CODES[keyof typeof HARDWARE_ERROR_CODES]

export interface ErrorCodeMapping {
  code: HardwareErrorCode
  title: string
  defaultMessage: string
  severity: 'error' | 'warning' | 'info'
  recoverable: boolean
}

export const ERROR_CODE_DETAILS: Record<HardwareErrorCode, Omit<ErrorCodeMapping, 'code'>> = {
  [HARDWARE_ERROR_CODES.ETHERCAT_INIT_FAILED]: {
    title: 'EtherCAT Initialization Failed',
    defaultMessage: 'Failed to initialize EtherCAT hardware. Check device connection and permissions.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.ETHERCAT_OP_STATE_FAILED]: {
    title: 'EtherCAT Operational State Failed',
    defaultMessage: 'EtherCAT device failed to enter operational state. Check device configuration and connection.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.UART_INIT_FAILED]: {
    title: 'UART Initialization Failed',
    defaultMessage: 'Failed to initialize UART communication. Check Arduino connection.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.UART_CONNECTION_LOST]: {
    title: 'UART Connection Lost',
    defaultMessage: 'Lost connection to UART device. Check Arduino connection and serial port.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.GPIO_INIT_FAILED]: {
    title: 'GPIO Initialization Failed',
    defaultMessage: 'Failed to initialize GPIO pins. Check permissions and pin availability.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.GPIO_PERMISSION_DENIED]: {
    title: 'GPIO Permission Denied',
    defaultMessage: 'Permission denied accessing GPIO pins. Check user permissions and group membership.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.PRESSURE_SENSOR_INIT_FAILED]: {
    title: 'Pressure Sensor Initialization Failed',
    defaultMessage: 'Failed to initialize pressure sensor. System will operate with limited functionality.',
    severity: 'warning',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.PRESSURE_SENSOR_READ_ERROR]: {
    title: 'Pressure Sensor Read Error',
    defaultMessage: 'Error reading from pressure sensor. Check I2C connection and device address.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.PRESSURE_SENSOR_CALIBRATION_ERROR]: {
    title: 'Pressure Sensor Calibration Error',
    defaultMessage: 'Pressure sensor calibration failed. Measurements may be inaccurate.',
    severity: 'warning',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.VALVE_OPEN_FAILED]: {
    title: 'Valve Open Failed',
    defaultMessage: 'Failed to open valve. Check valve controller connection and state.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.VALVE_CLOSE_FAILED]: {
    title: 'Valve Close Failed',
    defaultMessage: 'Failed to close valve. Check valve controller connection and state.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.VALVE_STATE_UNKNOWN]: {
    title: 'Valve State Unknown',
    defaultMessage: 'Unable to determine valve state. Check valve controller connection.',
    severity: 'warning',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.HARDWARE_NOT_INITIALIZED]: {
    title: 'Hardware Not Initialized',
    defaultMessage: 'Hardware has not been initialized. Please initialize hardware before use.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.HARDWARE_TIMEOUT]: {
    title: 'Hardware Timeout',
    defaultMessage: 'Hardware operation timed out. Check device connection and responsiveness.',
    severity: 'error',
    recoverable: true,
  },
  [HARDWARE_ERROR_CODES.HARDWARE_UNKNOWN_ERROR]: {
    title: 'Hardware Unknown Error',
    defaultMessage: 'An unknown hardware error occurred. Check system logs for details.',
    severity: 'error',
    recoverable: false,
  },
}

