/**
 * Type definitions for Diagnostics components
 * Centralized type definitions for better maintainability and type safety
 */

import { 
  ValveStatusResponse, 
  PressureReading, 
  GPIOSetResponse,
  GPIOReadResponse,
  HardwareStatusResponse 
} from '../../services/hardwareApi'

// ==================== Core State Types ====================

export interface ValveStates {
  inlet: boolean[]
  outlet: boolean[]
  empty: boolean[]
}

export interface GPIOConfig {
  startButton: number
  stopButton: number
  statusLedGreen: number
  statusLedRed: number
  statusLedYellow: number
}

// Re-export SystemSettings from settings types to avoid duplication
export type { SystemSettings } from '../../types/settings.types'

// ==================== Pressure Types ====================

export type PressureStatus = 
  | 'Idle'
  | 'Reading...'
  | 'Connected'
  | 'Partial'
  | 'Error'
  | 'Hardware Unavailable'

export interface PressureReadingResult {
  chamber: number
  pressure: number
  success: boolean
  error?: string
}

export interface PressureState {
  pressures: number[]
  status: PressureStatus
  isMonitoring: boolean
  isLoading: boolean
  errors: Record<number, string>
}

// ==================== LED Types ====================

export type LEDType = 'start' | 'stop' | 'status'

export interface LEDStates {
  start: boolean
  stop: boolean
  status: boolean
}

export interface LEDConfig {
  id: LEDType
  pin: number
  label: string
  color: string
}

// ==================== Button Types ====================

export type ButtonState = 'Pressed' | 'Released'

export interface ButtonStates {
  start: ButtonState
  stop: ButtonState
}

export interface ButtonConfig {
  id: 'start' | 'stop'
  label: string
  color: string
}

// ==================== Valve Types ====================

export type ValveType = 'inlet' | 'outlet'

export interface ValveTestState {
  states: ValveStates
  loading: Record<string, boolean>
  testingValve: string | null
}

// ==================== Sensor Data Types ====================

export interface SensorData {
  chamber: number
  pressure: number
  status: 'normal' | 'error'
}

// ==================== API Response Types ====================

export type DiagnosticValveStatusResponse = ValveStatusResponse
export type DiagnosticPressureReading = PressureReading
export type DiagnosticGPIOReadResponse = GPIOReadResponse
export type DiagnosticGPIOSetResponse = GPIOSetResponse
export type DiagnosticHardwareStatusResponse = HardwareStatusResponse

// ==================== Component Props Types ====================

export interface ValveControlPanelProps {
  valveStates: ValveStates
  valveLoading: Record<string, boolean>
  testingValve: string | null
  chamberCount: number
  onTestValve: (chamber: number, valveType: ValveType) => Promise<void>
}

export interface LEDControlPanelProps {
  ledStates: LEDStates
  ledLoading: Record<string, boolean>
  gpioPins: GPIOConfig
  onToggleLED: (ledType: LEDType) => Promise<void>
}

export interface PressureSensorPanelProps {
  pressures: number[]
  pressureStatus: PressureStatus
  pressureErrors: Record<number, string>
  pressureMonitoring: boolean
  pressureLoading: boolean
  chamberCount: number
  onStartMonitoring: () => void
  onStopMonitoring: () => void
}

export interface ButtonMonitoringPanelProps {
  buttonStates: ButtonStates
  buttonMonitoring: boolean
  gpioPins: GPIOConfig
  onStartMonitoring: () => Promise<void>
  onStopMonitoring: () => void
}

export interface ErrorBannerProps {
  error: string | null
  onDismiss: () => void
}

export interface DiagnosticsHeaderProps {
  loading: boolean
}

// ==================== Hook Return Types ====================

export interface UseValveControlReturn {
  valveStates: ValveStates
  valveLoading: Record<string, boolean>
  testingValve: string | null
  testValve: (chamber: number, valveType: ValveType) => Promise<void>
  loadValveStatus: () => Promise<void>
}

export interface UsePressureMonitoringReturn {
  pressures: number[]
  pressureStatus: PressureStatus
  pressureMonitoring: boolean
  pressureLoading: boolean
  pressureErrors: Record<number, string>
  startMonitoring: () => void
  stopMonitoring: () => void
  loadPressures: () => Promise<void>
}

export interface UseLEDControlReturn {
  ledStates: LEDStates
  ledLoading: Record<string, boolean>
  toggleLED: (ledType: LEDType) => Promise<void>
  loadLEDStates: () => Promise<void>
}

export interface UseButtonMonitoringReturn {
  buttonStates: ButtonStates
  buttonMonitoring: boolean
  startMonitoring: () => Promise<void>
  stopMonitoring: () => void
}

// ==================== Utility Types ====================

export type ChamberIndex = number
export type ADCChannel = number

