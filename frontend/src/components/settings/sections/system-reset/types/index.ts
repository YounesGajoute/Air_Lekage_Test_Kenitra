/**
 * Main type definitions for SystemResetSection
 * Central export for all types
 */

// Import types for use in this file
import type { ResetOptions, ResetResult, DatabaseBackup } from './resetTypes'
import type { ServiceInfo, ServiceDetails } from './serviceTypes'
import type { SystemConfig, TimeoutConfig, GPIOConfig, EtherCATConfig } from './configTypes'

// Tab types
export type SystemTab = 
  | 'system-reset'
  | 'system-config'
  | 'test-timeouts'
  | 'gpio-config'
  | 'ethercat-config'
  | 'service-status'
  | 'service-control'
  | 'shell-scripts'

// Export all types
export * from './resetTypes'
export * from './serviceTypes'
export * from './configTypes'

// USB types
export interface USBDevice {
  id: string
  name: string
  path: string
  mountPoint?: string
  size?: number
  vendor?: string
  model?: string
}

// Archive types
export interface ArchiveInfo {
  id: string
  path: string
  name: string
  createdAt: string
  size: number
  includesBackup?: boolean
}

// State types
export interface SystemResetState {
  ui: {
    activeTab: SystemTab
    loading: boolean
    error: string | null
    success: string | null
    modals: {
      showConfirmation: boolean
      showUpdateFileBrowser: boolean
      showUpdateConfirmation: boolean
      showRestoreFileBrowser: boolean
      showRestoreFileBrowserLocal: boolean
      showRestoreConfirmation: boolean
      mockTestConfigDialog: boolean
    }
  }
  reset: {
    options: ResetOptions
    result: ResetResult | null
    output: string
  }
  archive: {
    creating: boolean
    exporting: boolean
    restoring: boolean
    selectedRestoreFile: { path: string; name: string } | null
  }
  usb: {
    connected: boolean
    devices: USBDevice[]
    selectedPath: string | null
  }
  config: {
    system: SystemConfig | null
    testTimeouts: TimeoutConfig | null
    gpio: GPIOConfig | null
    ethercat: EtherCATConfig | null
  }
  services: {
    list: ServiceInfo[]
    selected: string | null
    details: ServiceDetails | null
    loading: boolean
  }
  database: {
    backups: DatabaseBackup[]
    loading: boolean
  }
}

// Action types
export type SystemResetAction =
  | { type: 'SET_ACTIVE_TAB'; payload: SystemTab }
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_ERROR'; payload: string | null }
  | { type: 'SET_SUCCESS'; payload: string | null }
  | { type: 'UPDATE_RESET_OPTIONS'; payload: Partial<ResetOptions> }
  | { type: 'SET_RESET_RESULT'; payload: ResetResult | null }
  | { type: 'SET_RESET_OUTPUT'; payload: string }
  | { type: 'SET_USB_CONNECTED'; payload: boolean }
  | { type: 'SET_USB_DEVICES'; payload: USBDevice[] }
  | { type: 'SET_USB_SELECTED_PATH'; payload: string | null }
  | { type: 'SET_SERVICES_LIST'; payload: ServiceInfo[] }
  | { type: 'SET_SELECTED_SERVICE'; payload: string | null }
  | { type: 'SET_SERVICE_DETAILS'; payload: ServiceDetails | null }
  | { type: 'SET_SERVICES_LOADING'; payload: boolean }
  | { type: 'SET_ARCHIVE_CREATING'; payload: boolean }
  | { type: 'SET_ARCHIVE_EXPORTING'; payload: boolean }
  | { type: 'SET_ARCHIVE_RESTORING'; payload: boolean }
  | { type: 'SET_SELECTED_RESTORE_FILE'; payload: { path: string; name: string } | null }
  | { type: 'SET_SYSTEM_CONFIG'; payload: SystemConfig | null }
  | { type: 'SET_TIMEOUT_CONFIG'; payload: TimeoutConfig | null }
  | { type: 'SET_GPIO_CONFIG'; payload: GPIOConfig | null }
  | { type: 'SET_ETHERCAT_CONFIG'; payload: EtherCATConfig | null }
  | { type: 'SET_DATABASE_BACKUPS'; payload: DatabaseBackup[] }
  | { type: 'SET_DATABASE_LOADING'; payload: boolean }
  | { type: 'OPEN_MODAL'; payload: keyof SystemResetState['ui']['modals'] }
  | { type: 'CLOSE_MODAL'; payload: keyof SystemResetState['ui']['modals'] }
  | { type: 'CLOSE_ALL_MODALS' }
  | { type: 'RESET_STATE' }

