/**
 * Initial state for SystemResetSection reducer
 * Centralized state initialization replacing 45+ useState hooks
 */

import type { SystemResetState } from '../types'

export const initialState: SystemResetState = {
  ui: {
    activeTab: 'system-reset',
    loading: false,
    error: null,
    success: null,
    modals: {
      showConfirmation: false,
      showUpdateFileBrowser: false,
      showUpdateConfirmation: false,
      showRestoreFileBrowser: false,
      showRestoreFileBrowserLocal: false,
      showRestoreConfirmation: false,
      mockTestConfigDialog: false,
    },
  },
  reset: {
    options: {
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
    },
    result: null,
    output: '',
  },
  archive: {
    creating: false,
    exporting: false,
    restoring: false,
    selectedRestoreFile: null,
  },
  usb: {
    connected: false,
    devices: [],
    selectedPath: null,
  },
  config: {
    system: null,
    testTimeouts: null,
    gpio: null,
    ethercat: null,
  },
  services: {
    list: [],
    selected: null,
    details: null,
    loading: false,
  },
  database: {
    backups: [],
    loading: false,
  },
}

