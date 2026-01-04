/**
 * SystemResetSection reducer
 * Replaces 45+ useState hooks with centralized state management
 * This is the CORE of the refactoring
 */

import type { SystemResetState, SystemResetAction } from '../types'
import { initialState } from './initialState'

export { initialState }

export function systemResetReducer(
  state: SystemResetState,
  action: SystemResetAction
): SystemResetState {
  switch (action.type) {
    case 'SET_ACTIVE_TAB':
      return {
        ...state,
        ui: { ...state.ui, activeTab: action.payload },
      }

    case 'SET_LOADING':
      return {
        ...state,
        ui: { ...state.ui, loading: action.payload },
      }

    case 'SET_ERROR':
      return {
        ...state,
        ui: { ...state.ui, error: action.payload },
      }

    case 'SET_SUCCESS':
      return {
        ...state,
        ui: { ...state.ui, success: action.payload },
      }

    case 'UPDATE_RESET_OPTIONS':
      return {
        ...state,
        reset: {
          ...state.reset,
          options: { ...state.reset.options, ...action.payload },
        },
      }

    case 'SET_RESET_RESULT':
      return {
        ...state,
        reset: { ...state.reset, result: action.payload },
      }

    case 'SET_RESET_OUTPUT':
      return {
        ...state,
        reset: { ...state.reset, output: action.payload },
      }

    case 'SET_USB_CONNECTED':
      return {
        ...state,
        usb: { ...state.usb, connected: action.payload },
      }

    case 'SET_USB_DEVICES':
      return {
        ...state,
        usb: { ...state.usb, devices: action.payload },
      }

    case 'SET_USB_SELECTED_PATH':
      return {
        ...state,
        usb: { ...state.usb, selectedPath: action.payload },
      }

    case 'SET_SERVICES_LIST':
      return {
        ...state,
        services: { ...state.services, list: action.payload },
      }

    case 'SET_SELECTED_SERVICE':
      return {
        ...state,
        services: { ...state.services, selected: action.payload },
      }

    case 'SET_SERVICE_DETAILS':
      return {
        ...state,
        services: { ...state.services, details: action.payload },
      }

    case 'SET_SERVICES_LOADING':
      return {
        ...state,
        services: { ...state.services, loading: action.payload },
      }

    case 'SET_ARCHIVE_CREATING':
      return {
        ...state,
        archive: { ...state.archive, creating: action.payload },
      }

    case 'SET_ARCHIVE_EXPORTING':
      return {
        ...state,
        archive: { ...state.archive, exporting: action.payload },
      }

    case 'SET_ARCHIVE_RESTORING':
      return {
        ...state,
        archive: { ...state.archive, restoring: action.payload },
      }

    case 'SET_SELECTED_RESTORE_FILE':
      return {
        ...state,
        archive: { ...state.archive, selectedRestoreFile: action.payload },
      }

    case 'SET_SYSTEM_CONFIG':
      return {
        ...state,
        config: { ...state.config, system: action.payload },
      }

    case 'SET_TIMEOUT_CONFIG':
      return {
        ...state,
        config: { ...state.config, testTimeouts: action.payload },
      }

    case 'SET_GPIO_CONFIG':
      return {
        ...state,
        config: { ...state.config, gpio: action.payload },
      }

    case 'SET_ETHERCAT_CONFIG':
      return {
        ...state,
        config: { ...state.config, ethercat: action.payload },
      }

    case 'SET_DATABASE_BACKUPS':
      return {
        ...state,
        database: { ...state.database, backups: action.payload },
      }

    case 'SET_DATABASE_LOADING':
      return {
        ...state,
        database: { ...state.database, loading: action.payload },
      }

    case 'OPEN_MODAL':
      return {
        ...state,
        ui: {
          ...state.ui,
          modals: {
            ...state.ui.modals,
            [action.payload]: true,
          },
        },
      }

    case 'CLOSE_MODAL':
      return {
        ...state,
        ui: {
          ...state.ui,
          modals: {
            ...state.ui.modals,
            [action.payload]: false,
          },
        },
      }

    case 'CLOSE_ALL_MODALS':
      return {
        ...state,
        ui: {
          ...state.ui,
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
      }

    case 'RESET_STATE':
      return initialState

    default:
      return state
  }
}

