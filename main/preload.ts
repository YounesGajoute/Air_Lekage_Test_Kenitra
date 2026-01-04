import { contextBridge, ipcRenderer } from 'electron';

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // Test control
  startTest: (params: any) => ipcRenderer.invoke('test:start', params),
  stopTest: () => ipcRenderer.invoke('test:stop'),
  getTestStatus: () => ipcRenderer.invoke('test:status'),
  clearErrorState: () => ipcRenderer.invoke('test:clear-error-state'),
  
  // Settings
  getSystemSettings: () => ipcRenderer.invoke('settings:get-system'),
  getChamberSettings: () => ipcRenderer.invoke('settings:get-chambers'),
  updateSystemSettings: (settings: any) => ipcRenderer.invoke('settings:update-system', settings),
  updateChamberSettings: (chambers: any) => ipcRenderer.invoke('settings:update-chambers', chambers),
  
  // References
  getReference: (id: string) => ipcRenderer.invoke('references:get', id),
  getAllReferences: () => ipcRenderer.invoke('references:get-all'),
  createReference: (reference: any) => ipcRenderer.invoke('references:create', reference),
  updateReference: (id: string, reference: any) => ipcRenderer.invoke('references:update', id, reference),
  deleteReference: (id: string) => ipcRenderer.invoke('references:delete', id),
  
  // Counter
  getCounterStatus: () => ipcRenderer.invoke('counter:status'),
  resetCounter: (reason?: string) => ipcRenderer.invoke('counter:reset', reason),
  checkCounterPermission: (userId: string) => ipcRenderer.invoke('counter:check-permission', userId),
  applyCounterOverride: (request: any) => ipcRenderer.invoke('counter:override', request),
  
  // Hardware
  getHardwareStatus: () => ipcRenderer.invoke('hardware:status'),
  controlHardware: (action: string, params: any) => ipcRenderer.invoke('hardware:control', action, params),
  
  // Calibration
  getCalibration: () => ipcRenderer.invoke('calibration:get'),
  updateCalibration: (calibration: any) => ipcRenderer.invoke('calibration:update', calibration),
  
  // History
  getTestHistory: (params: any) => ipcRenderer.invoke('history:get', params),
  getErrorHistory: (filters: any) => ipcRenderer.invoke('error-history:get', filters),
  getErrorHistoryCount: (filters: any) => ipcRenderer.invoke('error-history:count', filters),
  saveErrorToHistory: (errorData: any) => ipcRenderer.invoke('error-history:save', errorData),
  
  // Auth
  login: (username: string, password: string) => ipcRenderer.invoke('auth:login', username, password),
  logout: () => ipcRenderer.invoke('auth:logout'),
  getCurrentUser: () => ipcRenderer.invoke('auth:current-user'),
  
  // Users
  getUsers: () => ipcRenderer.invoke('users:get-all'),
  createUser: (userData: any) => ipcRenderer.invoke('users:create', userData),
  updateUser: (userId: string, updates: any) => ipcRenderer.invoke('users:update', userId, updates),
  deleteUser: (userId: string) => ipcRenderer.invoke('users:delete', userId),
  changePassword: (currentPassword: string, newPassword: string, userId?: string) => ipcRenderer.invoke('users:change-password', currentPassword, newPassword, userId),
  
  // Roles
  getRoles: () => ipcRenderer.invoke('roles:get-all'),
  getRoleTabAccess: () => ipcRenderer.invoke('roles:get-tab-access'),
  updateRoleTabAccess: (role: string, tabs: string[]) => ipcRenderer.invoke('roles:update-tab-access', role, tabs),
  
  // Settings extended
  getDiagnostics: () => ipcRenderer.invoke('settings:diagnostics'),
  getSystemTime: () => ipcRenderer.invoke('settings:get-system-time'),
  setSystemTime: (datetime: string) => ipcRenderer.invoke('settings:set-system-time', datetime),
  backupDatabase: () => ipcRenderer.invoke('settings:backup-database'),
  restoreDatabase: (backupPath: string) => ipcRenderer.invoke('settings:restore-database', backupPath),
  listDatabaseBackups: () => ipcRenderer.invoke('settings:list-database-backups'),
  getSerialNumber: () => ipcRenderer.invoke('settings:get-serial-number'),
  systemReset: (options: any) => ipcRenderer.invoke('system:reset', options),
  createArchive: () => ipcRenderer.invoke('system:create-archive'),
  exportArchiveToUSB: (usbPath: string) => ipcRenderer.invoke('system:export-archive-to-usb', usbPath),
  createAndExportArchiveToUSB: (usbPath: string) => ipcRenderer.invoke('system:create-and-export-archive-to-usb', usbPath),
  systemUpdateFromUSB: (usbPath: string, filePath: string, postUpdateAction?: 'reboot' | 'build' | 'build-reboot') => ipcRenderer.invoke('system:update-from-usb', usbPath, filePath, postUpdateAction || 'reboot'),
  getLabelSettings: () => ipcRenderer.invoke('settings:get-labels'),
  updateLabelSettings: (settings: any) => ipcRenderer.invoke('settings:update-labels', settings),
  restoreLabelZPLFiles: () => ipcRenderer.invoke('settings:restore-label-zpl-files'),
  getErrorConfig: () => ipcRenderer.invoke('settings:get-error-config'),
  
  // Barcode
  validateBarcode: (barcode: string, testMode: string, userId?: string, username?: string) => ipcRenderer.invoke('barcode:validate', barcode, testMode, userId, username),
  scanBarcode: (barcode: string, testMode: string, userId?: string, username?: string) => ipcRenderer.invoke('barcode:scan', barcode, testMode, userId, username),
  
  // Hardware - Valves
  getValveStatus: () => ipcRenderer.invoke('hardware:valves:status'),
  getChamberValveStatus: (chamber: number) => ipcRenderer.invoke('hardware:valves:chamber-status', chamber),
  controlValve: (chamber: number, valveType: string, state: boolean) => ipcRenderer.invoke('hardware:valves:control', chamber, valveType, state),
  closeChamberValves: (chamber: number) => ipcRenderer.invoke('hardware:valves:close-chamber', chamber),
  closeAllValves: () => ipcRenderer.invoke('hardware:valves:close-all'),
  
  // Hardware - Pressure
  getChamberPressure: (chamber: number) => ipcRenderer.invoke('hardware:pressure:chamber', chamber),
  getAllPressureChannels: () => ipcRenderer.invoke('hardware:pressure:all-channels'),
  getPressureSensorErrorState: () => ipcRenderer.invoke('hardware:pressure-sensor:error-state'),
  clearPressureSensorError: (errorCode: string) => ipcRenderer.invoke('hardware:pressure-sensor:clear-error', errorCode),
  reinitializePressureSensor: () => ipcRenderer.invoke('hardware:pressure-sensor:reinitialize'),
  
  // Hardware - GPIO
  readGPIOPin: (pin: number) => ipcRenderer.invoke('hardware:gpio:read', pin),
  setGPIOPin: (pin: number, value: boolean) => ipcRenderer.invoke('hardware:gpio:set', pin, value),
  getGPIOStatus: () => ipcRenderer.invoke('hardware:gpio:status'),
  getGPIOConfig: () => ipcRenderer.invoke('hardware:gpio:config'),
  getGPIOErrorState: () => ipcRenderer.invoke('hardware:gpio:error-state'),
  clearGPIOError: (errorCode: string) => ipcRenderer.invoke('hardware:gpio:clear-error', errorCode),
  reinitializeGPIO: () => ipcRenderer.invoke('hardware:gpio:reinitialize'),
  
  // Hardware - Printer
  getPrinterStatus: () => ipcRenderer.invoke('hardware:printer:status'),
  printTestPage: () => ipcRenderer.invoke('hardware:printer:test'),
  printCustomZPL: (zpl: string) => ipcRenderer.invoke('hardware:printer:print-custom-zpl', zpl),
  getPrinterDevice: () => ipcRenderer.invoke('hardware:printer:device'),
  reinitializePrinter: () => ipcRenderer.invoke('hardware:printer:reinitialize'),
  
  // Hardware - Diagnostic (always uses real hardware)
  getDiagnosticHardwareStatus: () => ipcRenderer.invoke('hardware:diagnostic:status'),
  getDiagnosticChamberPressure: (chamber: number) => ipcRenderer.invoke('hardware:diagnostic:pressure', chamber),
  getDiagnosticValveStatus: () => ipcRenderer.invoke('hardware:diagnostic:valve-status'),
  controlDiagnosticValve: (chamber: number, valveType: string, state: boolean) => ipcRenderer.invoke('hardware:diagnostic:control-valve', chamber, valveType, state),
  readDiagnosticGPIOPin: (pin: number) => ipcRenderer.invoke('hardware:diagnostic:read-gpio', pin),
  setDiagnosticGPIOPin: (pin: number, value: boolean) => ipcRenderer.invoke('hardware:diagnostic:set-gpio', pin, value),
  getDiagnosticGPIOStatus: () => ipcRenderer.invoke('hardware:diagnostic:gpio-status'),
  
  // Calibration extended
  getCalibrationChambers: () => ipcRenderer.invoke('calibration:get-chambers'),
  setChamberOffset: (chamberId: number, offset: number, knownPressure?: number) => ipcRenderer.invoke('calibration:set-chamber-offset', chamberId, offset, knownPressure),
  getCalibrationHistory: (limit?: number, chamber?: number) => ipcRenderer.invoke('calibration:get-history', limit, chamber),
  
  // History extended
  getTestDetails: (testId: string) => ipcRenderer.invoke('history:get-details', testId),
  linkUnlinkedOverrides: (testId?: number) => ipcRenderer.invoke('history:link-overrides', testId),
  exportHistoryToCSV: (filters: any) => ipcRenderer.invoke('history:export-csv', filters),
  exportHistoryToExcel: (filters: any) => ipcRenderer.invoke('history:export-excel', filters),
  exportTestToPDF: (testId: string) => ipcRenderer.invoke('history:export-pdf', testId),
  
  // USB
  getUSBStatus: () => ipcRenderer.invoke('usb:status'),
  exportToUSB: (usbPath: string, data: string, filename: string) => ipcRenderer.invoke('usb:export', usbPath, data, filename),
  exportHistoryToUSB: (usbPath: string, filters: any) => ipcRenderer.invoke('usb:export-history', usbPath, filters),
  exportHistoryToUSBExcel: (usbPath: string, filters: any) => ipcRenderer.invoke('usb:export-history-excel', usbPath, filters),
  listUSBFiles: (usbPath: string, fileExtension?: string) => ipcRenderer.invoke('usb:list-files', usbPath, fileExtension),
  readUSBFile: (usbPath: string, filePath: string) => ipcRenderer.invoke('usb:read-file', usbPath, filePath),
  listLocalFiles: (directoryPath: string, fileExtension?: string) => ipcRenderer.invoke('file:list-local', directoryPath, fileExtension),
  
  // System service management
  listServices: () => ipcRenderer.invoke('system:list-services'),
  getServiceStatus: (serviceName: string) => ipcRenderer.invoke('system:get-service-status', serviceName),
  controlService: (serviceName: string, action: 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'reload') => ipcRenderer.invoke('system:control-service', serviceName, action),
  executeShellScript: (scriptPath: string, args?: string[]) => ipcRenderer.invoke('system:execute-shell-script', scriptPath, args),
  readConfigFile: (filePath: string) => ipcRenderer.invoke('system:read-config-file', filePath),
  writeConfigFile: (filePath: string, content: string) => ipcRenderer.invoke('system:write-config-file', filePath, content),
  installService: (serviceFilePath: string) => ipcRenderer.invoke('system:install-service', serviceFilePath),
  reloadSystemd: () => ipcRenderer.invoke('system:reload-systemd'),
  installUdevRules: (rulesFilePath: string) => ipcRenderer.invoke('system:install-udev-rules', rulesFilePath),
  buildAndStart: () => ipcRenderer.invoke('system:build-and-start'),
  
  // Route tracking for LED control
  setCurrentPage: (page: 'main' | 'other') => ipcRenderer.invoke('app:set-current-page', page),
  setStartButtonDisabled: (disabled: boolean) => ipcRenderer.invoke('app:set-start-button-disabled', disabled),
  setLoadedReference: (referenceId: string | null, barcode?: string | null, counter?: number | null) => ipcRenderer.invoke('app:set-loaded-reference', referenceId, barcode, counter),
  clearLoadedReference: () => ipcRenderer.invoke('app:clear-loaded-reference'),
  setTestMode: (mode: 'manual' | 'reference' | 'sequential') => ipcRenderer.invoke('app:set-test-mode', mode),
  
  // Real-time events - returns cleanup function
  onTestStatusUpdate: (callback: (status: any) => void) => {
    const handler = (event: Electron.IpcRendererEvent, status: any) => callback(status);
    ipcRenderer.on('test:status-update', handler);
    return () => {
      ipcRenderer.removeListener('test:status-update', handler);
    };
  },
  onPressureUpdate: (callback: (data: any) => void) => {
    const handler = (event: Electron.IpcRendererEvent, data: any) => callback(data);
    ipcRenderer.on('pressure:update', handler);
    return () => {
      ipcRenderer.removeListener('pressure:update', handler);
    };
  },
  onCounterUpdate: (callback: (data: any) => void) => {
    const handler = (event: Electron.IpcRendererEvent, data: any) => callback(data);
    ipcRenderer.on('counter:update', handler);
    return () => {
      ipcRenderer.removeListener('counter:update', handler);
    };
  },
  onSettingsUpdate: (callback: (settings: any) => void) => {
    const handler = (event: Electron.IpcRendererEvent, settings: any) => callback(settings);
    ipcRenderer.on('settings:update', handler);
    return () => {
      ipcRenderer.removeListener('settings:update', handler);
    };
  },
  onUSBStatusUpdate: (callback: (status: any) => void) => {
    const handler = (event: Electron.IpcRendererEvent, status: any) => callback(status);
    ipcRenderer.on('usb:status', handler);
    return () => {
      ipcRenderer.removeListener('usb:status', handler);
    };
  },
  onArchiveProgress: (callback: (progress: any) => void) => {
    const handler = (event: Electron.IpcRendererEvent, progress: any) => callback(progress);
    ipcRenderer.on('archive:progress', handler);
    return () => {
      ipcRenderer.removeListener('archive:progress', handler);
    };
  },
  removeAllListeners: (channel: string) => {
    ipcRenderer.removeAllListeners(channel);
  },
});

