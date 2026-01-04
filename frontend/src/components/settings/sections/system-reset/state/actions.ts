/**
 * Action creators for SystemResetSection
 * Provides type-safe action creators
 */

import type { SystemResetAction, SystemTab, ResetOptions, ResetResult, USBDevice, ServiceInfo, ServiceDetails, SystemConfig, TimeoutConfig, GPIOConfig, EtherCATConfig, DatabaseBackup, SystemResetState } from '../types'

export const actions = {
  setActiveTab: (tab: SystemTab): SystemResetAction => ({
    type: 'SET_ACTIVE_TAB',
    payload: tab,
  }),

  setLoading: (loading: boolean): SystemResetAction => ({
    type: 'SET_LOADING',
    payload: loading,
  }),

  setError: (error: string | null): SystemResetAction => ({
    type: 'SET_ERROR',
    payload: error,
  }),

  setSuccess: (success: string | null): SystemResetAction => ({
    type: 'SET_SUCCESS',
    payload: success,
  }),

  updateResetOptions: (options: Partial<ResetOptions>): SystemResetAction => ({
    type: 'UPDATE_RESET_OPTIONS',
    payload: options,
  }),

  setResetResult: (result: ResetResult | null): SystemResetAction => ({
    type: 'SET_RESET_RESULT',
    payload: result,
  }),

  setResetOutput: (output: string): SystemResetAction => ({
    type: 'SET_RESET_OUTPUT',
    payload: output,
  }),

  setUSBConnected: (connected: boolean): SystemResetAction => ({
    type: 'SET_USB_CONNECTED',
    payload: connected,
  }),

  setUSBDevices: (devices: USBDevice[]): SystemResetAction => ({
    type: 'SET_USB_DEVICES',
    payload: devices,
  }),

  setUSBSelectedPath: (path: string | null): SystemResetAction => ({
    type: 'SET_USB_SELECTED_PATH',
    payload: path,
  }),

  setServicesList: (services: ServiceInfo[]): SystemResetAction => ({
    type: 'SET_SERVICES_LIST',
    payload: services,
  }),

  setSelectedService: (name: string | null): SystemResetAction => ({
    type: 'SET_SELECTED_SERVICE',
    payload: name,
  }),

  setServiceDetails: (details: ServiceDetails | null): SystemResetAction => ({
    type: 'SET_SERVICE_DETAILS',
    payload: details,
  }),

  setServicesLoading: (loading: boolean): SystemResetAction => ({
    type: 'SET_SERVICES_LOADING',
    payload: loading,
  }),

  setArchiveCreating: (creating: boolean): SystemResetAction => ({
    type: 'SET_ARCHIVE_CREATING',
    payload: creating,
  }),

  setArchiveExporting: (exporting: boolean): SystemResetAction => ({
    type: 'SET_ARCHIVE_EXPORTING',
    payload: exporting,
  }),

  setArchiveRestoring: (restoring: boolean): SystemResetAction => ({
    type: 'SET_ARCHIVE_RESTORING',
    payload: restoring,
  }),

  setSelectedRestoreFile: (file: { path: string; name: string } | null): SystemResetAction => ({
    type: 'SET_SELECTED_RESTORE_FILE',
    payload: file,
  }),

  setSystemConfig: (config: SystemConfig | null): SystemResetAction => ({
    type: 'SET_SYSTEM_CONFIG',
    payload: config,
  }),

  setTimeoutConfig: (config: TimeoutConfig | null): SystemResetAction => ({
    type: 'SET_TIMEOUT_CONFIG',
    payload: config,
  }),

  setGPIOConfig: (config: GPIOConfig | null): SystemResetAction => ({
    type: 'SET_GPIO_CONFIG',
    payload: config,
  }),

  setEtherCATConfig: (config: EtherCATConfig | null): SystemResetAction => ({
    type: 'SET_ETHERCAT_CONFIG',
    payload: config,
  }),

  setDatabaseBackups: (backups: DatabaseBackup[]): SystemResetAction => ({
    type: 'SET_DATABASE_BACKUPS',
    payload: backups,
  }),

  setDatabaseLoading: (loading: boolean): SystemResetAction => ({
    type: 'SET_DATABASE_LOADING',
    payload: loading,
  }),

  openModal: (modal: keyof SystemResetState['ui']['modals']): SystemResetAction => ({
    type: 'OPEN_MODAL',
    payload: modal,
  }),

  closeModal: (modal: keyof SystemResetState['ui']['modals']): SystemResetAction => ({
    type: 'CLOSE_MODAL',
    payload: modal,
  }),

  closeAllModals: (): SystemResetAction => ({
    type: 'CLOSE_ALL_MODALS',
  }),

  resetState: (): SystemResetAction => ({
    type: 'RESET_STATE',
  }),
}

