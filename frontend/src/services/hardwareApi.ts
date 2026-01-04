/**
 * Hardware API Service
 * Handles hardware control and diagnostics endpoints
 * Only uses Electron IPC - no Python backend API
 */
import ipcClient from './ipcClient'
import { cacheService } from './cacheService'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

// Request deduplication: track pending requests to prevent duplicate API calls
const pendingRequests = new Map<string, Promise<any>>()

export interface ValveStates {
  inlet: boolean[]
  outlet: boolean[]
  empty: boolean[]
}

export interface ValveStatusResponse {
  status: string
  valves: ValveStates
}

export interface ValveControlRequest {
  state: boolean
  confirm: boolean
  auto_close_seconds?: number
}

export interface ValveControlResponse {
  status: string
  chamber: number
  valve_type: string
  state: boolean
  message: string
}

export interface PressureReading {
  status: string
  chamber: number
  pressure: number
  offset: number
  raw_pressure: number
  timestamp: string
}

export interface PrinterStatusResponse {
  status: string
  available: boolean
  device_path: string | null
  connected: boolean
}

export interface GPIOReadResponse {
  status: string
  pin: number
  value: boolean
  state: string
}

export interface GPIOSetRequest {
  value: boolean
  confirm: boolean
}

export interface GPIOSetResponse {
  status: string
  pin: number
  value: boolean
  message: string
}

export interface HardwareStatusResponse {
  status: string
  hardware: {
    gpio: {
      available: boolean
      initialized: boolean
      registered_pins_count: number
    }
    pressure_sensor: {
      available: boolean
      channels: number
      initialized: boolean
    }
    valves: {
      available: boolean
      chambers: number
    }
    printer: {
      available: boolean
      device_path: string | null
    }
  }
}

export const hardwareApi = {
  // ==================== Hardware Status ====================
  
  /**
   * Get comprehensive hardware status
   * Only uses Electron IPC - no Python backend API
   */
  getHardwareStatus: async (): Promise<HardwareStatusResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getHardwareStatus() as HardwareStatusResponse
  },

  // ==================== Valve Control ====================
  
  /**
   * Get current state of all valves
   * Only uses Electron IPC - no Python backend API
   */
  getValveStatus: async (): Promise<ValveStatusResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getValveStatus() as ValveStatusResponse
  },

  /**
   * Get valve states for specific chamber
   * Only uses Electron IPC - no Python backend API
   */
  getChamberValveStatus: async (chamber: number): Promise<{ status: string; chamber: number; valves: { inlet: boolean; outlet: boolean; empty: boolean } }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getChamberValveStatus(chamber)
  },

  /**
   * Control inlet valve for a chamber
   * Only uses Electron IPC - no Python backend API
   */
  controlInletValve: async (chamber: number, state: boolean): Promise<ValveControlResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.controlValve(chamber, 'inlet', state) as ValveControlResponse
  },

  /**
   * Control outlet valve for a chamber
   * Only uses Electron IPC - no Python backend API
   */
  controlOutletValve: async (chamber: number, state: boolean): Promise<ValveControlResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.controlValve(chamber, 'outlet', state) as ValveControlResponse
  },

  /**
   * Control empty valve for a chamber
   * Only uses Electron IPC - no Python backend API
   */
  controlEmptyValve: async (chamber: number, state: boolean): Promise<ValveControlResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.controlValve(chamber, 'empty', state) as ValveControlResponse
  },

  /**
   * Close all valves for a chamber
   * Only uses Electron IPC - no Python backend API
   */
  closeChamberValves: async (chamber: number): Promise<{ status: string; chamber: number; message: string }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.closeChamberValves(chamber)
  },

  /**
   * Close all valves in all chambers
   * Only uses Electron IPC - no Python backend API
   */
  closeAllValves: async (): Promise<{ status: string; message: string }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.closeAllValves()
  },

  // ==================== Pressure Sensors ====================
  
  /**
   * Get pressure reading for specific chamber
   * Only uses Electron IPC - no Python backend API
   */
  getChamberPressure: async (chamber: number): Promise<PressureReading> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getChamberPressure(chamber) as PressureReading
  },

  /**
   * Get pressure readings from all channels
   * Only uses Electron IPC - no Python backend API
   */
  getAllPressureChannels: async (): Promise<{ status: string; channels: any[]; timestamp: string }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getAllPressureChannels()
  },

  /**
   * Get pressure sensor error state
   */
  getPressureSensorErrorState: async (): Promise<{
    hasErrors: boolean;
    errorCodes: string[];
    isInitialized: boolean;
    isMock: boolean;
    busNumber: number;
    lastError: string | null;
  }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getPressureSensorErrorState()
  },

  // ==================== GPIO Control ====================
  
  /**
   * Read GPIO pin state
   * Only uses Electron IPC - no Python backend API
   */
  readGPIOPin: async (pin: number): Promise<GPIOReadResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.readGPIOPin(pin) as GPIOReadResponse
  },

  /**
   * Set GPIO pin state (for LEDs)
   * Only uses Electron IPC - no Python backend API
   */
  setGPIOPin: async (pin: number, value: boolean): Promise<GPIOSetResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.setGPIOPin(pin, value) as GPIOSetResponse
  },

  /**
   * Get GPIO status
   * Only uses Electron IPC - no Python backend API
   */
  getGPIOStatus: async (): Promise<{ status: string; initialized: boolean; available: boolean; registered_pins: number[] }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getGPIOStatus()
  },

  /**
   * Get GPIO pin configuration (with caching and request deduplication)
   * Only uses Electron IPC - no Python backend API
   */
  /**
   * Get GPIO error state
   */
  getGPIOErrorState: async (): Promise<{
    hasErrors: boolean;
    errorCodes: string[];
    isInitialized: boolean;
    library: string;
    connectionHealthy?: boolean;
    reconnectionAttempts?: number;
    pendingCommands?: number;
    isReconnecting?: boolean;
    lastError?: string | null;
  }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getGPIOErrorState()
  },

  getGPIOConfig: async (forceRefresh = false): Promise<{
    startButton: number;
    stopButton: number;
    statusLedGreen: number;
    statusLedRed: number;
    statusLedYellow: number;
    inletPins: number[];
    outletPins: number[];
    emptyTankPins: number[];
  }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    
    // Check cache first unless force refresh is requested
    if (!forceRefresh) {
      const cached = cacheService.get<{
        startButton: number;
        stopButton: number;
        statusLedGreen: number;
        statusLedRed: number;
        statusLedYellow: number;
        inletPins: number[];
        outletPins: number[];
        emptyTankPins: number[];
      }>(cacheService.KEYS.GPIO_CONFIG)
      if (cached) {
        return cached
      }
    }
    
    // Check if there's already a pending request for GPIO config
    const requestKey = 'gpio_config'
    const pendingRequest = pendingRequests.get(requestKey)
    if (pendingRequest) {
      // Return the existing pending request instead of making a new one
      return pendingRequest
    }
    
    // Create new request
    const requestPromise = (async () => {
      try {
        // Fetch from API
        const config = await ipcClient.getGPIOConfig()
        
        // Cache the result
        cacheService.setGPIOConfig(config)
        return config
      } finally {
        // Remove from pending requests when done
        pendingRequests.delete(requestKey)
      }
    })()
    
    // Store pending request
    pendingRequests.set(requestKey, requestPromise)
    
    return requestPromise
  },

  // ==================== Printer Control ====================
  
  /**
   * Get printer status
   * Only uses Electron IPC - no Python backend API
   */
  getPrinterStatus: async (): Promise<PrinterStatusResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getPrinterStatus() as PrinterStatusResponse
  },

  /**
   * Print test page
   * Only uses Electron IPC - no Python backend API
   */
  printTestPage: async (): Promise<{ status: string; message: string }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.printTestPage()
  },

  /**
   * Print custom ZPL label
   * Only uses Electron IPC - no Python backend API
   */
  printCustomZPL: async (zpl: string): Promise<{ status: string; success: boolean; message: string }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.printCustomZPL(zpl)
  },

  /**
   * Get printer device path
   * Only uses Electron IPC - no Python backend API
   */
  getPrinterDevice: async (): Promise<{ status: string; device_path: string | null; available: boolean }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getPrinterDevice()
  },

  // ==================== Diagnostic Hardware (Real Hardware Only) ====================
  // These methods always use real hardware, ignoring mock settings
  // Use these for System Diagnostics page to test actual hardware
  
  /**
   * Get diagnostic hardware status (real hardware only)
   */
  getDiagnosticHardwareStatus: async (): Promise<HardwareStatusResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getDiagnosticHardwareStatus() as HardwareStatusResponse
  },

  /**
   * Get diagnostic pressure reading (real hardware only)
   */
  getDiagnosticChamberPressure: async (chamber: number): Promise<PressureReading> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getDiagnosticChamberPressure(chamber) as PressureReading
  },

  /**
   * Get diagnostic valve status (real hardware only)
   */
  getDiagnosticValveStatus: async (): Promise<ValveStatusResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getDiagnosticValveStatus() as ValveStatusResponse
  },

  /**
   * Control diagnostic valve (real hardware only)
   */
  controlDiagnosticValve: async (chamber: number, valveType: 'inlet' | 'outlet', state: boolean): Promise<ValveControlResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.controlDiagnosticValve(chamber, valveType, state) as ValveControlResponse
  },

  /**
   * Read diagnostic GPIO pin (real hardware only)
   */
  readDiagnosticGPIOPin: async (pin: number): Promise<GPIOReadResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.readDiagnosticGPIOPin(pin) as GPIOReadResponse
  },

  /**
   * Set diagnostic GPIO pin (real hardware only)
   */
  setDiagnosticGPIOPin: async (pin: number, value: boolean): Promise<GPIOSetResponse> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.setDiagnosticGPIOPin(pin, value) as GPIOSetResponse
  },

  /**
   * Get diagnostic GPIO status (real hardware only)
   */
  getDiagnosticGPIOStatus: async (): Promise<{ status: string; initialized: boolean; available: boolean; registered_pins: number[] }> => {
    if (!isElectron) {
      throw new Error('Hardware API requires Electron IPC. Not available in browser mode.')
    }
    return await ipcClient.getDiagnosticGPIOStatus()
  },
}

