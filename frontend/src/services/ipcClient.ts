/**
 * IPC Client Service
 * 
 * Handles IPC communication with Electron main process
 * Primary communication method between main and renderer processes
 */

declare global {
  interface Window {
    electronAPI: {
      // Test control
      startTest: (params: any) => Promise<any>;
      stopTest: () => Promise<any>;
      getTestStatus: () => Promise<any>;
      clearErrorState: () => Promise<any>;
      
      // Settings
      getSystemSettings: () => Promise<any>;
      getChamberSettings: () => Promise<any>;
      updateSystemSettings: (settings: any) => Promise<any>;
      updateChamberSettings: (chambers: any) => Promise<any>;
      
      // References
      getReference: (id: string) => Promise<any>;
      getAllReferences: () => Promise<any>;
      createReference: (reference: any) => Promise<any>;
      updateReference: (id: string, reference: any) => Promise<any>;
      deleteReference: (id: string) => Promise<any>;
      
      // Counter
      getCounterStatus: () => Promise<any>;
      resetCounter: (reason?: string) => Promise<any>;
      checkCounterPermission: (userId: string) => Promise<any>;
      applyCounterOverride: (request: any) => Promise<any>;
      
      // Hardware
      getHardwareStatus: () => Promise<any>;
      controlHardware: (action: string, params: any) => Promise<any>;
      
      // Calibration
      getCalibration: () => Promise<any>;
      updateCalibration: (calibration: any) => Promise<any>;
      
      // History
      getTestHistory: (params: any) => Promise<any>;
      getErrorHistory: (filters: any) => Promise<any>;
      getErrorHistoryCount: (filters: any) => Promise<number>;
      saveErrorToHistory: (errorData: any) => Promise<any>;
      
      // Auth
      login: (username: string, password: string) => Promise<any>;
      logout: () => Promise<any>;
      getCurrentUser: () => Promise<any>;
      
      // Users
      getUsers: () => Promise<any>;
      createUser: (userData: any) => Promise<any>;
      updateUser: (userId: string, updates: any) => Promise<any>;
      deleteUser: (userId: string) => Promise<any>;
      changePassword: (currentPassword: string, newPassword: string, userId?: string) => Promise<any>;
      
      // Roles
      getRoles: () => Promise<any>;
      getRoleTabAccess: () => Promise<any>;
      updateRoleTabAccess: (role: string, tabs: string[]) => Promise<any>;
      
      // Settings extended
      getDiagnostics: () => Promise<any>;
      getSystemTime: () => Promise<any>;
      setSystemTime: (datetime: string) => Promise<any>;
      backupDatabase: () => Promise<any>;
      restoreDatabase: (backupPath: string) => Promise<any>;
      listDatabaseBackups: () => Promise<any>;
      getSerialNumber: () => Promise<any>;
      systemReset: (options: any) => Promise<any>;
      createArchive: () => Promise<any>;
      exportArchiveToUSB: (usbPath: string) => Promise<any>;
      createAndExportArchiveToUSB: (usbPath: string) => Promise<any>;
      systemUpdateFromUSB: (usbPath: string, filePath: string, postUpdateAction?: 'reboot' | 'build' | 'build-reboot') => Promise<any>;
      onArchiveProgress: (callback: (progress: any) => void) => (() => void);
      getLabelSettings: () => Promise<any>;
      updateLabelSettings: (settings: any) => Promise<any>;
      restoreLabelZPLFiles: () => Promise<any>;
      getErrorConfig: () => Promise<any>;
      
      // Mock Test Configuration
      getMockTestConfig: () => Promise<any>;
      updateMockTestConfig: (config: any) => Promise<any>;
      
      // System service management
      listServices: () => Promise<any>;
      getServiceStatus: (serviceName: string) => Promise<any>;
      controlService: (serviceName: string, action: 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'reload') => Promise<any>;
      executeShellScript: (scriptPath: string, args?: string[]) => Promise<any>;
      readConfigFile: (filePath: string) => Promise<any>;
      writeConfigFile: (filePath: string, content: string) => Promise<any>;
      installService: (serviceFilePath: string) => Promise<any>;
      reloadSystemd: () => Promise<any>;
      installUdevRules: (rulesFilePath: string) => Promise<any>;
      buildAndStart: () => Promise<any>;
      
      // Barcode
      validateBarcode: (barcode: string, testMode: string, userId?: string, username?: string) => Promise<any>;
      scanBarcode: (barcode: string, testMode: string, userId?: string, username?: string) => Promise<any>;
      
      // Hardware - Valves
      getValveStatus: () => Promise<any>;
      getChamberValveStatus: (chamber: number) => Promise<any>;
      controlValve: (chamber: number, valveType: string, state: boolean) => Promise<any>;
      closeChamberValves: (chamber: number) => Promise<any>;
      closeAllValves: () => Promise<any>;
      
      // Hardware - Pressure
      getChamberPressure: (chamber: number) => Promise<any>;
      getAllPressureChannels: () => Promise<any>;
      getPressureSensorErrorState: () => Promise<any>;
      clearPressureSensorError: (errorCode: string) => Promise<any>;
      reinitializePressureSensor: () => Promise<any>;
      
      // Hardware - GPIO
      readGPIOPin: (pin: number) => Promise<any>;
      setGPIOPin: (pin: number, value: boolean) => Promise<any>;
      getGPIOStatus: () => Promise<any>;
      getGPIOConfig: () => Promise<any>;
      getGPIOErrorState: () => Promise<any>;
      clearGPIOError: (errorCode: string) => Promise<any>;
      reinitializeGPIO: () => Promise<any>;
      
      // Hardware - Printer
      getPrinterStatus: () => Promise<any>;
      printTestPage: () => Promise<any>;
      printCustomZPL: (zpl: string) => Promise<any>;
      getPrinterDevice: () => Promise<any>;
      reinitializePrinter: () => Promise<any>;
      
      // Hardware - Diagnostic
      getDiagnosticHardwareStatus: () => Promise<any>;
      getDiagnosticChamberPressure: (chamber: number) => Promise<any>;
      getDiagnosticValveStatus: () => Promise<any>;
      controlDiagnosticValve: (chamber: number, valveType: string, state: boolean) => Promise<any>;
      readDiagnosticGPIOPin: (pin: number) => Promise<any>;
      setDiagnosticGPIOPin: (pin: number, value: boolean) => Promise<any>;
      getDiagnosticGPIOStatus: () => Promise<any>;
      
      // Calibration extended
      getCalibrationChambers: () => Promise<any>;
      setChamberOffset: (chamberId: number, offset: number, knownPressure?: number) => Promise<any>;
      getCalibrationHistory: (limit?: number, chamber?: number) => Promise<any>;
      
      // History extended
      getTestDetails: (testId: string) => Promise<any>;
      exportHistoryToCSV: (filters: any) => Promise<any>;
      exportHistoryToExcel: (filters: any) => Promise<any>;
      exportTestToPDF: (testId: string) => Promise<any>;
      
      // USB
      getUSBStatus: () => Promise<any>;
      exportToUSB: (usbPath: string, data: string, filename: string) => Promise<any>;
      exportHistoryToUSB: (usbPath: string, filters: any) => Promise<any>;
      exportHistoryToUSBExcel: (usbPath: string, filters: any) => Promise<any>;
      listUSBFiles: (usbPath: string, fileExtension?: string) => Promise<any>;
      readUSBFile: (usbPath: string, filePath: string) => Promise<any>;
      listLocalFiles: (directoryPath: string, fileExtension?: string) => Promise<any>;
      
      // Route tracking for LED control
      setCurrentPage: (page: 'main' | 'other') => Promise<any>;
      setStartButtonDisabled: (disabled: boolean) => Promise<any>;
      setLoadedReference: (referenceId: string | null, barcode?: string | null, counter?: number | null) => Promise<any>;
      clearLoadedReference: () => Promise<any>;
      setTestMode: (mode: 'manual' | 'reference' | 'sequential') => Promise<any>;
      
      // Real-time events
      onTestStatusUpdate: (callback: (status: any) => void) => void;
      onPressureUpdate: (callback: (data: any) => void) => void;
      onCounterUpdate: (callback: (data: any) => void) => void;
      onSettingsUpdate: (callback: (settings: any) => void) => void;
      onUSBStatusUpdate: (callback: (status: any) => void) => void;
      removeAllListeners: (channel: string) => void;
    };
  }
}

export type IPCEventType =
  | 'test_status'
  | 'pressure'
  | 'counter_status'
  | 'settings_update'
  | 'usb_status'

export interface IPCMessage {
  type: IPCEventType
  timestamp: string
  [key: string]: unknown
}

export type IPCCallback = (message: IPCMessage) => void

class IPCClient {
  private isElectron: boolean = false
  private callbacks: Map<IPCEventType, Set<IPCCallback>> = new Map()

  constructor() {
    // Check if running in Electron
    this.isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
    
    if (this.isElectron) {
      this.setupEventListeners()
    } else {
      console.warn('Not running in Electron, IPC client will use fallback/mock mode')
    }
  }

  private setupEventListeners() {
    if (!this.isElectron) return

    // Setup test status updates
    window.electronAPI.onTestStatusUpdate((status) => {
      this.handleMessage({
        type: 'test_status',
        ...status,
        timestamp: status.timestamp || new Date().toISOString(),
      })
    })

    // Setup pressure updates
    window.electronAPI.onPressureUpdate((data) => {
      this.handleMessage({
        type: 'pressure',
        ...data,
        timestamp: data.timestamp || new Date().toISOString(),
      })
    })

    // Setup counter updates
    window.electronAPI.onCounterUpdate((data) => {
      this.handleMessage({
        type: 'counter_status',
        ...data,
        timestamp: data.timestamp || new Date().toISOString(),
      })
    })

    // Setup settings updates
    window.electronAPI.onSettingsUpdate((settings) => {
      this.handleMessage({
        type: 'settings_update',
        ...settings,
        timestamp: new Date().toISOString(),
      })
    })

    // Setup USB status updates
    window.electronAPI.onUSBStatusUpdate((status) => {
      this.handleMessage({
        type: 'usb_status',
        ...status,
        timestamp: new Date().toISOString(),
      })
    })

    // Setup archive progress updates
    if (window.electronAPI.onArchiveProgress) {
      window.electronAPI.onArchiveProgress((progress) => {
        this.handleMessage({
          type: 'archive_progress',
          ...progress,
          timestamp: new Date().toISOString(),
        })
      })
    }
  }

  private handleMessage(message: IPCMessage) {
    const callbacks = this.callbacks.get(message.type)
    if (callbacks) {
      callbacks.forEach((callback) => {
        try {
          callback(message)
        } catch (error) {
          console.error('Error in IPC callback:', error)
        }
      })
    }
  }

  // Test control
  async startTest(params: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.startTest(params)
    }
    throw new Error('Not running in Electron')
  }

  async stopTest(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.stopTest()
    }
    throw new Error('Not running in Electron')
  }

  async getTestStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getTestStatus()
    }
    throw new Error('Not running in Electron')
  }

  async clearErrorState(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.clearErrorState()
    }
    throw new Error('Not running in Electron')
  }

  // Settings
  async getSystemSettings(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getSystemSettings()
    }
    throw new Error('Not running in Electron')
  }

  async getChamberSettings(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getChamberSettings()
    }
    throw new Error('Not running in Electron')
  }

  async updateSystemSettings(settings: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.updateSystemSettings(settings)
    }
    throw new Error('Not running in Electron')
  }

  async updateChamberSettings(chambers: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.updateChamberSettings(chambers)
    }
    throw new Error('Not running in Electron')
  }

  async getLabelSettings(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getLabelSettings()
    }
    throw new Error('Not running in Electron')
  }

  async updateLabelSettings(settings: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.updateLabelSettings(settings)
    }
    throw new Error('Not running in Electron')
  }

  async restoreLabelZPLFiles(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.restoreLabelZPLFiles()
    }
    throw new Error('Not running in Electron')
  }


  // References
  async getReference(id: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getReference(id)
    }
    throw new Error('Not running in Electron')
  }

  async getAllReferences(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getAllReferences()
    }
    throw new Error('Not running in Electron')
  }

  async createReference(reference: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.createReference(reference)
    }
    throw new Error('Not running in Electron')
  }

  async updateReference(id: string, reference: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.updateReference(id, reference)
    }
    throw new Error('Not running in Electron')
  }

  async deleteReference(id: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.deleteReference(id)
    }
    throw new Error('Not running in Electron')
  }

  // Counter
  async getCounterStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getCounterStatus()
    }
    throw new Error('Not running in Electron')
  }

  async resetCounter(reason?: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.resetCounter(reason)
    }
    throw new Error('Not running in Electron')
  }

  async checkCounterPermission(userId: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.checkCounterPermission(userId)
    }
    throw new Error('Not running in Electron')
  }

  async applyCounterOverride(request: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.applyCounterOverride(request)
    }
    throw new Error('Not running in Electron')
  }

  // Hardware
  async getHardwareStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getHardwareStatus()
    }
    throw new Error('Not running in Electron')
  }

  async controlHardware(action: string, params: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.controlHardware(action, params)
    }
    throw new Error('Not running in Electron')
  }

  // Calibration
  async getCalibration(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getCalibration()
    }
    throw new Error('Not running in Electron')
  }

  async updateCalibration(calibration: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.updateCalibration(calibration)
    }
    throw new Error('Not running in Electron')
  }

  // History
  async getTestHistory(params: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getTestHistory(params)
    }
    throw new Error('Not running in Electron')
  }

  async getErrorHistory(filters: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getErrorHistory(filters)
    }
    throw new Error('Not running in Electron')
  }

  async getErrorHistoryCount(filters: any): Promise<number> {
    if (this.isElectron) {
      return window.electronAPI.getErrorHistoryCount(filters)
    }
    throw new Error('Not running in Electron')
  }

  async saveErrorToHistory(errorData: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.saveErrorToHistory(errorData)
    }
    throw new Error('Not running in Electron')
  }

  // Auth
  async login(username: string, password: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.login(username, password)
    }
    throw new Error('Not running in Electron')
  }

  async logout(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.logout()
    }
    throw new Error('Not running in Electron')
  }

  async getCurrentUser(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getCurrentUser()
    }
    throw new Error('Not running in Electron')
  }

  // Users
  async getUsers(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getUsers()
    }
    throw new Error('Not running in Electron')
  }

  async createUser(userData: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.createUser(userData)
    }
    throw new Error('Not running in Electron')
  }

  async updateUser(userId: string, updates: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.updateUser(userId, updates)
    }
    throw new Error('Not running in Electron')
  }

  async deleteUser(userId: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.deleteUser(userId)
    }
    throw new Error('Not running in Electron')
  }

  async changePassword(currentPassword: string, newPassword: string, userId?: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.changePassword(currentPassword, newPassword, userId)
    }
    throw new Error('Not running in Electron')
  }

  // Roles
  async getRoles(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getRoles()
    }
    throw new Error('Not running in Electron')
  }

  async getRoleTabAccess(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getRoleTabAccess()
    }
    throw new Error('Not running in Electron')
  }

  async updateRoleTabAccess(role: string, tabs: string[]): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.updateRoleTabAccess(role, tabs)
    }
    throw new Error('Not running in Electron')
  }

  // Settings extended
  async getDiagnostics(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getDiagnostics()
    }
    throw new Error('Not running in Electron')
  }

  async getSystemTime(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getSystemTime()
    }
    throw new Error('Not running in Electron')
  }

  async setSystemTime(datetime: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.setSystemTime(datetime)
    }
    throw new Error('Not running in Electron')
  }

  async backupDatabase(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.backupDatabase()
    }
    throw new Error('Not running in Electron')
  }

  async restoreDatabase(backupPath: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.restoreDatabase(backupPath)
    }
    throw new Error('Not running in Electron')
  }

  async listDatabaseBackups(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.listDatabaseBackups()
    }
    throw new Error('Not running in Electron')
  }

  async getSerialNumber(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getSerialNumber()
    }
    throw new Error('Not running in Electron')
  }

  async systemReset(options: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.systemReset(options)
    }
    throw new Error('Not running in Electron')
  }

  async createArchive(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.createArchive()
    }
    throw new Error('Not running in Electron')
  }

  async exportArchiveToUSB(usbPath: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.exportArchiveToUSB(usbPath)
    }
    throw new Error('Not running in Electron')
  }

  async createAndExportArchiveToUSB(usbPath: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.createAndExportArchiveToUSB(usbPath)
    }
    throw new Error('Not running in Electron')
  }

  async systemUpdateFromUSB(usbPath: string, filePath: string, postUpdateAction: 'reboot' | 'build' | 'build-reboot' = 'reboot'): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.systemUpdateFromUSB(usbPath, filePath, postUpdateAction)
    }
    throw new Error('Not running in Electron')
  }

  async getErrorConfig(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getErrorConfig()
    }
    throw new Error('Not running in Electron')
  }

  async getMockTestConfig(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getMockTestConfig()
    }
    throw new Error('Not running in Electron')
  }

  async updateMockTestConfig(config: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.updateMockTestConfig(config)
    }
    throw new Error('Not running in Electron')
  }

  async listServices(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.listServices()
    }
    throw new Error('Not running in Electron')
  }

  async getServiceStatus(serviceName: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getServiceStatus(serviceName)
    }
    throw new Error('Not running in Electron')
  }

  async controlService(serviceName: string, action: 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'reload'): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.controlService(serviceName, action)
    }
    throw new Error('Not running in Electron')
  }

  async executeShellScript(scriptPath: string, args?: string[]): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.executeShellScript(scriptPath, args)
    }
    throw new Error('Not running in Electron')
  }

  async readConfigFile(filePath: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.readConfigFile(filePath)
    }
    throw new Error('Not running in Electron')
  }

  async writeConfigFile(filePath: string, content: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.writeConfigFile(filePath, content)
    }
    throw new Error('Not running in Electron')
  }

  async installService(serviceFilePath: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.installService(serviceFilePath)
    }
    throw new Error('Not running in Electron')
  }

  async reloadSystemd(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.reloadSystemd()
    }
    throw new Error('Not running in Electron')
  }

  async installUdevRules(rulesFilePath: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.installUdevRules(rulesFilePath)
    }
    throw new Error('Not running in Electron')
  }

  async buildAndStart(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.buildAndStart()
    }
    throw new Error('Not running in Electron')
  }

  // Barcode
  async validateBarcode(barcode: string, testMode: string, userId?: string, username?: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.validateBarcode(barcode, testMode, userId, username)
    }
    throw new Error('Not running in Electron')
  }

  async scanBarcode(barcode: string, testMode: string, userId?: string, username?: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.scanBarcode(barcode, testMode, userId, username)
    }
    throw new Error('Not running in Electron')
  }

  // Hardware - Valves
  async getValveStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getValveStatus()
    }
    throw new Error('Not running in Electron')
  }

  async getChamberValveStatus(chamber: number): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getChamberValveStatus(chamber)
    }
    throw new Error('Not running in Electron')
  }

  async controlValve(chamber: number, valveType: string, state: boolean): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.controlValve(chamber, valveType, state)
    }
    throw new Error('Not running in Electron')
  }

  async closeChamberValves(chamber: number): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.closeChamberValves(chamber)
    }
    throw new Error('Not running in Electron')
  }

  async closeAllValves(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.closeAllValves()
    }
    throw new Error('Not running in Electron')
  }

  // Hardware - Pressure
  async getChamberPressure(chamber: number): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getChamberPressure(chamber)
    }
    throw new Error('Not running in Electron')
  }

  async getAllPressureChannels(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getAllPressureChannels()
    }
    throw new Error('Not running in Electron')
  }

  async getPressureSensorErrorState(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getPressureSensorErrorState()
    }
    throw new Error('Not running in Electron')
  }

  async clearPressureSensorError(errorCode: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.clearPressureSensorError(errorCode)
    }
    throw new Error('Not running in Electron')
  }

  async reinitializePressureSensor(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.reinitializePressureSensor()
    }
    throw new Error('Not running in Electron')
  }

  // Hardware - GPIO
  async readGPIOPin(pin: number): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.readGPIOPin(pin)
    }
    throw new Error('Not running in Electron')
  }

  async setGPIOPin(pin: number, value: boolean): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.setGPIOPin(pin, value)
    }
    throw new Error('Not running in Electron')
  }

  async getGPIOStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getGPIOStatus()
    }
    throw new Error('Not running in Electron')
  }

  async getGPIOConfig(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getGPIOConfig()
    }
    throw new Error('Not running in Electron')
  }

  async getGPIOErrorState(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getGPIOErrorState()
    }
    throw new Error('Not running in Electron')
  }

  async clearGPIOError(errorCode: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.clearGPIOError(errorCode)
    }
    throw new Error('Not running in Electron')
  }

  async reinitializeGPIO(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.reinitializeGPIO()
    }
    throw new Error('Not running in Electron')
  }

  // Hardware - Printer
  async getPrinterStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getPrinterStatus()
    }
    throw new Error('Not running in Electron')
  }

  async printTestPage(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.printTestPage()
    }
    throw new Error('Not running in Electron')
  }

  async printCustomZPL(zpl: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.printCustomZPL(zpl)
    }
    throw new Error('Not running in Electron')
  }

  async getPrinterDevice(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getPrinterDevice()
    }
    throw new Error('Not running in Electron')
  }

  async reinitializePrinter(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.reinitializePrinter()
    }
    throw new Error('Not running in Electron')
  }

  // Hardware - Diagnostic (always uses real hardware, ignores mock settings)
  async getDiagnosticHardwareStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getDiagnosticHardwareStatus()
    }
    throw new Error('Not running in Electron')
  }

  async getDiagnosticChamberPressure(chamber: number): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getDiagnosticChamberPressure(chamber)
    }
    throw new Error('Not running in Electron')
  }

  async getDiagnosticValveStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getDiagnosticValveStatus()
    }
    throw new Error('Not running in Electron')
  }

  async controlDiagnosticValve(chamber: number, valveType: string, state: boolean): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.controlDiagnosticValve(chamber, valveType, state)
    }
    throw new Error('Not running in Electron')
  }

  async readDiagnosticGPIOPin(pin: number): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.readDiagnosticGPIOPin(pin)
    }
    throw new Error('Not running in Electron')
  }

  async setDiagnosticGPIOPin(pin: number, value: boolean): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.setDiagnosticGPIOPin(pin, value)
    }
    throw new Error('Not running in Electron')
  }

  async getDiagnosticGPIOStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getDiagnosticGPIOStatus()
    }
    throw new Error('Not running in Electron')
  }

  // Calibration extended
  async getCalibrationChambers(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getCalibrationChambers()
    }
    throw new Error('Not running in Electron')
  }

  async setChamberOffset(chamberId: number, offset: number, knownPressure?: number): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.setChamberOffset(chamberId, offset, knownPressure)
    }
    throw new Error('Not running in Electron')
  }

  async getCalibrationHistory(limit?: number, chamber?: number): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getCalibrationHistory(limit, chamber)
    }
    throw new Error('Not running in Electron')
  }

  // History extended
  async getTestDetails(testId: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getTestDetails(testId)
    }
    throw new Error('Not running in Electron')
  }

  async exportHistoryToCSV(filters: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.exportHistoryToCSV(filters)
    }
    throw new Error('Not running in Electron')
  }

  async exportHistoryToExcel(filters: any): Promise<any> {
    if (this.isElectron) {
      const base64Data = await window.electronAPI.exportHistoryToExcel(filters)
      // Convert base64 to ArrayBuffer for Blob creation
      const binaryString = atob(base64Data)
      const bytes = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i)
      }
      return bytes.buffer
    }
    throw new Error('Not running in Electron')
  }

  async exportTestToPDF(testId: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.exportTestToPDF(testId)
    }
    throw new Error('Not running in Electron')
  }

  // USB
  async getUSBStatus(): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.getUSBStatus()
    }
    throw new Error('Not running in Electron')
  }

  async exportToUSB(usbPath: string, data: string, filename: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.exportToUSB(usbPath, data, filename)
    }
    throw new Error('Not running in Electron')
  }

  async exportHistoryToUSB(usbPath: string, filters: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.exportHistoryToUSB(usbPath, filters)
    }
    throw new Error('Not running in Electron')
  }

  async exportHistoryToUSBExcel(usbPath: string, filters: any): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.exportHistoryToUSBExcel(usbPath, filters)
    }
    throw new Error('Not running in Electron')
  }

  async listUSBFiles(usbPath: string, fileExtension?: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.listUSBFiles(usbPath, fileExtension)
    }
    throw new Error('Not running in Electron')
  }

  async readUSBFile(usbPath: string, filePath: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.readUSBFile(usbPath, filePath)
    }
    throw new Error('Not running in Electron')
  }

  async listLocalFiles(directoryPath: string, fileExtension?: string): Promise<any> {
    if (this.isElectron) {
      return window.electronAPI.listLocalFiles(directoryPath, fileExtension)
    }
    throw new Error('Not running in Electron')
  }

  // Event subscription for real-time updates
  on(event: IPCEventType, callback: IPCCallback) {
    if (!this.callbacks.has(event)) {
      this.callbacks.set(event, new Set())
    }
    this.callbacks.get(event)!.add(callback)
  }

  off(event: IPCEventType, callback: IPCCallback) {
    const callbacks = this.callbacks.get(event)
    if (callbacks) {
      callbacks.delete(callback)
    }
  }

  removeAllListeners(event?: IPCEventType) {
    if (event) {
      this.callbacks.delete(event)
      if (this.isElectron) {
        window.electronAPI.removeAllListeners(event)
      }
    } else {
      this.callbacks.clear()
      if (this.isElectron) {
        window.electronAPI.removeAllListeners('test_status')
        window.electronAPI.removeAllListeners('pressure')
        window.electronAPI.removeAllListeners('counter_status')
        window.electronAPI.removeAllListeners('settings_update')
        window.electronAPI.removeAllListeners('archive_progress')
      }
    }
  }

  // Connection and subscription methods
  connect(): Promise<void> {
    // IPC is always connected in Electron
    return Promise.resolve()
  }

  subscribe(_events: IPCEventType[]): void {
    // Events are automatically subscribed when IPC client is created
    // This is for compatibility with existing code
  }

  disconnect(): void {
    this.removeAllListeners()
  }
}

// Export singleton instance
export const ipcClient = new IPCClient()
export default ipcClient

