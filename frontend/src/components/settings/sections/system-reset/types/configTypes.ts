/**
 * Configuration-related type definitions
 */

export interface SystemConfig {
  version: string
  environment: 'development' | 'production'
  features: {
    mockTesting: boolean
    ethercat: boolean
    usb: boolean
    printer: boolean
  }
  chambers: ChamberConfig[]
  timeouts: TimeoutConfig
}

export interface ChamberConfig {
  id: number
  name: string
  enabled: boolean
  pressureTarget: number
  toleranceLow: number
  toleranceHigh: number
  calibrationOffset: number
}

export interface TimeoutConfig {
  fillTimeout: number
  regulateTimeout: number
  stabilizeTimeout: number
  testDuration: number
  emptyTimeout: number
}

export interface GPIOConfig {
  [key: string]: {
    pin: number
    mode: 'input' | 'output'
    initialValue?: boolean
    description?: string
  }
}

export interface EtherCATConfig {
  enabled: boolean
  interface: string
  slaveCount?: number
  cycleTime?: number
  deviceDescriptionFile?: string
}

