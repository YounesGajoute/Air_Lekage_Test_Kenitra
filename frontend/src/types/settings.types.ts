/**
 * Settings Types
 * 
 * Type definitions for all settings-related data structures
 */

// ==================== General Settings ====================

export interface SystemSettings {
  require_login: boolean
  session_timeout: number // seconds
  test_mode: 'manual' | 'reference' | 'sequential'
  test_duration: number // seconds
  calibration_method?: string
  quickpass?: boolean // QuickPass option: when enabled, admin password is "9012", when disabled it's "Techmac@@Gajoute"
  // Sequential mode specific
  enforce_sequential?: boolean
  block_duplicates?: boolean
  auto_reset?: boolean
  // Sequential mode barcode format configuration
  sequential_barcode_reference_id_length?: number // Length of reference ID part (3 to 10)
  sequential_barcode_counter_length?: number // Length of counter part (3 to 10)
  // Development mode only
  // Chamber configuration
  // NOTE: chamber_count is now a build-time constant (CHAMBER_COUNT) and is no longer 
  // exposed via API or stored in the database. It's configured in config/system.config.json 
  // at build time. Use the CHAMBER_COUNT constant imported from '../constants/chamberCount'
  // @deprecated - Use CHAMBER_COUNT constant instead. This field is kept for backward compatibility only.
  chamber_count?: number
  // Test phase timeouts (in seconds)
  filling_timeout?: number // Filling phase timeout (default: 30)
  regulation_timeout?: number // Regulation phase timeout (default: 30)
  stabilization_duration?: number // Stabilization phase duration (default: 15 seconds, 12 in fast mode)
  emptying_timeout?: number // Emptying phase timeout (default: 10)
  // Test phase thresholds (in mbar)
  stability_variation_threshold?: number // Maximum pressure variation during stabilization (default: 20 mbar)
  regulation_tolerance?: number // Regulation phase tolerance - acceptable pressure range (default: 2 mbar)
  // Valve timing settings (in milliseconds) - Development mode only
  valve_timing_fill_inlet_ms?: number // Maximum inlet valve open time during filling phase (default: 500ms)
  valve_timing_regulation_level1_ms?: number // Large adjustment valve timing for regulation (default: 150ms)
  valve_timing_regulation_level2_ms?: number // Medium adjustment valve timing for regulation (default: 100ms)
  valve_timing_regulation_level3_ms?: number // Small adjustment valve timing for regulation (default: 50ms)
  // Error magnitude thresholds for valve timing selection (in mbar) - Development mode only
  valve_timing_error_threshold_level1?: number // Threshold for Level 1 timing - errors above this use Level 1 (default: 10 mbar)
  valve_timing_error_threshold_level2?: number // Threshold for Level 2 timing - errors between this and level1 use Level 2 (default: 5 mbar)
  // Note: Errors below level2 threshold use Level 3 timing
  // Machine identification
  serial_number?: string // Machine serial number (e.g., "Leak-000-001")
}

// ==================== Chamber Configuration ====================

export interface ChamberConfiguration {
  chamber: number // 1-3 (1-based, matches database chamber_number)
  enabled: boolean
  pressure_target: number // mbar
  pressure_threshold: number // mbar
  pressure_tolerance: number // mbar
}

export interface ChamberSettingsResponse {
  status: string
  chambers: ChamberConfiguration[]
}

// ==================== User Management ====================

export type UserRole = 'OPERATOR' | 'MAINTENANCE' | 'ADMIN' | 'QUALITY'

export interface User {
  id: string
  username: string
  id_number: string
  role: UserRole
  is_active: boolean
  created_at: string
  last_login?: string | null
}

export interface CreateUserRequest {
  username: string
  id_number: string
  password: string
  role: UserRole
}

export interface UpdateUserRequest {
  id_number?: string
  role?: UserRole
  is_active?: boolean
  password?: string
}

export interface UsersResponse {
  status: string
  users: User[]
  count: number
}

export interface UserPermissions {
  user_id: string
  tab_access: {
    main: boolean
    reference: boolean
    calibration: boolean
    settings: boolean
    history: boolean
    diagnostics: boolean
  }
  quality_level: number // 0-3
}

// ==================== Test Mode ====================

export type TestMode = 'manual' | 'reference' | 'sequential'

export interface TestModeInfo {
  mode: TestMode
  name: string
  description: string
  enabled: boolean
}

// ==================== Scan Mode ====================

export type ScanMode = 'simple' | 'counter'

export interface CounterStatus {
  current_counter: number
  expected_counter: number
  last_scan: string | null
  status: 'sync' | 'out_of_sync' | 'error'
}

// ==================== Diagnostics ====================

export interface DiagnosticsInfo {
  system: {
    platform: string
    python_version?: string
    uptime: number
  }
  hardware: {
    valves: { [key: number]: boolean }
    pressure_sensors: { [key: number]: number }
    printer: {
      connected: boolean
      name?: string
      status?: string
    }
  }
  database: {
    path: string
    size: number
    last_backup?: string
  }
}

// ==================== Settings API Responses ====================

export interface SettingsResponse<T> {
  status: string
  settings?: T
  message?: string
}

export interface SystemSettingsResponse extends SettingsResponse<SystemSettings> {
  settings: SystemSettings
}

// ==================== Label Settings ====================

export interface LabelElement {
  id: string
  type: 'text' | 'barcode' | 'variable'
  content: string
  x: number
  y: number
  fontSize?: number
  fontWidth?: number
  enabled: boolean
  barcodeType?: 'BCR' | 'BCB'
  barcodeHeight?: number
  barcodeWidth?: number
  barcodeModuleWidth?: number
}

export interface LabelModeSettings {
  elements: LabelElement[]
  labelWidth: number
  labelHomeX: number
  labelHomeY: number
}

export interface LabelSettings {
  manual: LabelModeSettings
  reference: LabelModeSettings
  sequential: LabelModeSettings
}

export interface LabelSettingsResponse {
  status: string
  settings: LabelSettings
}

