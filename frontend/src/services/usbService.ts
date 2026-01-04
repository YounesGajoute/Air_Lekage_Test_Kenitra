/**
 * USB Boot Service
 * 
 * Centralized service for all USB device operations
 * All USB-related APIs are kept in the same place (history API routes)
 * This service provides a clean interface for USB operations
 */

import apiClient, { NetworkError } from './api'
import { ipcClient } from './ipcClient'
import ipcEvents from './ipcEvents'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

// ==================== Type Definitions ====================

export interface USBDevice {
  path: string
  label?: string
  filesystem?: string
  available: boolean
  writable: boolean
}

export interface USBStatusResponse {
  status: string
  usb_connected: boolean
  devices: USBDevice[]
  message?: string
}

export interface ExportToUSBRequest {
  start_date?: string
  end_date?: string
  reference_id?: string
  operator_id?: string
  result?: 'PASS' | 'FAIL'
  usb_path?: string
}

export interface ExportToUSBResponse {
  status: string
  success: boolean
  file_path?: string
  message?: string
}

export interface ExportFilters {
  start_date?: string
  end_date?: string
  reference_id?: string
  operator_id?: string
  result?: 'PASS' | 'FAIL'
}

// ==================== USB Boot Service Class ====================

class USBService {
  private checkInterval: NodeJS.Timeout | null = null
  private statusListeners: Array<(status: USBStatusResponse) => void> = []
  private lastStatus: USBStatusResponse | null = null
  private consecutiveFailures: number = 0
  private readonly MAX_SILENT_FAILURES = 3 // Only log after this many consecutive failures
  private monitoringDisabled: boolean = false // Set to true if endpoint is permanently unavailable
  private useHotplugEvents: boolean = true // Use event-driven updates when available
  private eventListenerSetup: boolean = false
  private initialized: boolean = false // Track if service has been initialized

  /**
   * Ensure USB service is initialized (lazy initialization)
   * Called automatically on first USB operation to reduce startup overhead
   */
  private ensureInitialized() {
    if (this.initialized) {
      return
    }
    this.initialize()
  }

  /**
   * Initialize USB service
   * Can be called on app startup to begin monitoring USB devices
   * Sets up event-driven USB hotplug monitoring if available
   */
  initialize() {
    if (this.initialized) {
      return // Already initialized
    }
    
    // Don't initialize if monitoring is already disabled due to failures
    if (this.monitoringDisabled) {
      return
    }
    
    // Setup event-driven USB status updates (hotplug)
    this.setupEventListeners()
    
    // Mark as initialized BEFORE calling checkStatus to prevent infinite recursion
    // checkStatus will call ensureInitialized, which will see initialized=true and return early
    this.initialized = true
    
    // Initial status check - errors are handled internally by checkStatus
    // This is non-blocking and won't delay page load
    this.checkStatus().catch(() => {
      // Errors are already handled silently by checkStatus
    })
  }

  /**
   * Setup event listeners for USB hotplug events
   * Uses IPC events for real-time USB device detection
   */
  private setupEventListeners() {
    if (this.eventListenerSetup) {
      return // Already setup
    }

    try {
      // Subscribe to USB status events via IPC
      ipcEvents.subscribe(['usb_status'])
      ipcEvents.on('usb_status', (message: any) => {
        // Handle USB status update from hotplug event
        const status: USBStatusResponse = {
          status: message.status || 'success',
          usb_connected: message.usb_connected || false,
          devices: message.devices || [],
          message: message.message,
        }

        // Update last status and notify listeners
        const devicesChanged = !this.lastStatus || 
          this.lastStatus.usb_connected !== status.usb_connected ||
          this.lastStatus.devices.length !== status.devices.length ||
          !this.lastStatus.devices.every((oldDevice: USBDevice) => {
            const newDevice = status.devices.find((d: USBDevice) => d.path === oldDevice.path)
            return newDevice && 
                   newDevice.available === oldDevice.available &&
                   newDevice.writable === oldDevice.writable
          })

        if (!this.lastStatus || devicesChanged) {
          this.lastStatus = status
          this.statusListeners.forEach(listener => listener(status))
        }
      })

      this.eventListenerSetup = true
      this.useHotplugEvents = true
      if (import.meta.env.DEV) {
        console.log('USB hotplug event monitoring enabled')
      }
    } catch (error) {
      if (import.meta.env.DEV) {
        console.warn('Failed to setup USB hotplug events, falling back to polling:', error)
      }
      this.useHotplugEvents = false
    }
  }

  /**
   * Start automatic USB status monitoring
   * @param intervalMs - Interval in milliseconds (default: 30000ms for fallback polling)
   *                      If hotplug events are available, polling is used as a fallback only
   */
  startMonitoring(intervalMs: number = 30000) {
    if (this.checkInterval) {
      this.stopMonitoring()
    }
    
    // Don't start monitoring if it's been disabled due to endpoint unavailability
    if (this.monitoringDisabled) {
      return
    }

    // Setup event listeners if not already done
    if (!this.eventListenerSetup) {
      this.setupEventListeners()
    }
    
    // If hotplug events are working, use longer polling interval as fallback
    // Otherwise, use shorter interval for active polling
    const pollInterval = this.useHotplugEvents ? intervalMs : Math.min(intervalMs, 5000)
    
    this.checkInterval = setInterval(() => {
      // Errors are handled internally by checkStatus
      // This is now primarily a fallback - hotplug events handle real-time updates
      this.checkStatus().catch(() => {
        // Errors are already handled and logged by checkStatus
      })
    }, pollInterval)
  }

  /**
   * Stop automatic USB status monitoring
   */
  stopMonitoring() {
    if (this.checkInterval) {
      clearInterval(this.checkInterval)
      this.checkInterval = null
    }
    
    // Solution 1.1: Clear lastStatus when monitoring stops and no listeners
    // This prevents stale status from being shown on next page load
    if (this.statusListeners.length === 0) {
      this.lastStatus = null
    }
  }

  /**
   * Subscribe to USB status changes
   * @param callback - Function to call when USB status changes
   * @returns Unsubscribe function
   * 
   * NOTE: Does NOT immediately call callback with cached status to prevent
   * stale data propagation between pages. Call checkStatus() explicitly
   * after subscribing if you need immediate status.
   */
  onStatusChange(callback: (status: USBStatusResponse) => void): () => void {
    this.statusListeners.push(callback)
    
    // Solution 1.2: Don't immediately call with cached status
    // This prevents stale status from previous pages being shown
    // Pages should call checkStatus() explicitly after subscribing
    
    // Return unsubscribe function
    return () => {
      const index = this.statusListeners.indexOf(callback)
      if (index > -1) {
        this.statusListeners.splice(index, 1)
        
        // Solution 1.1: Clear lastStatus when all listeners are removed
        // This ensures next page doesn't receive stale status
        if (this.statusListeners.length === 0) {
          this.lastStatus = null
        }
      }
    }
  }

  /**
   * Check USB device status
   * Uses IPC in Electron, falls back to HTTP API if available
   */
  async checkStatus(): Promise<USBStatusResponse> {
    // Lazy initialization - ensure service is initialized when status is checked
    this.ensureInitialized()
    // Try IPC first (Electron)
    try {
      const response = await ipcClient.getUSBStatus()
      
      // Backend is available, reset failure counter and re-enable monitoring
      this.consecutiveFailures = 0
      if (this.monitoringDisabled) {
        this.monitoringDisabled = false
      }
      
      // Notify listeners if status changed
      // Compare USB connection status and device paths to detect changes
      // Use path-based comparison instead of index-based to properly detect removals
      const devicesChanged = !this.lastStatus || 
        this.lastStatus.usb_connected !== response.usb_connected ||
        this.lastStatus.devices.length !== response.devices.length ||
          // Check if all old devices still exist with same properties
          !this.lastStatus.devices.every((oldDevice: USBDevice) => {
            const newDevice = response.devices.find((d: USBDevice) => d.path === oldDevice.path)
            return newDevice && 
                   newDevice.available === oldDevice.available &&
                   newDevice.writable === oldDevice.writable
          }) ||
          // Check if all new devices existed with same properties
          !response.devices.every((newDevice: USBDevice) => {
            const oldDevice = this.lastStatus?.devices.find((d: USBDevice) => d.path === newDevice.path)
            return !oldDevice || // New device (not in old list)
                   (oldDevice.available === newDevice.available &&
                    oldDevice.writable === newDevice.writable)
          })
      
      // Always notify listeners if this is the first status check (lastStatus is null)
      // or if the status has changed
      if (!this.lastStatus || devicesChanged) {
        this.lastStatus = response
        this.statusListeners.forEach(listener => listener(response))
      } else {
        // Update lastStatus even if no change detected (for consistency)
        this.lastStatus = response
      }
      
      return response
    } catch (ipcError) {
      // If in Electron and IPC fails, don't try HTTP fallback
      // HTTP API is only for browser mode (development/testing)
      if (isElectron) {
        // In Electron, IPC should always work - if it doesn't, something is wrong
        // Don't try HTTP fallback, just return error response
        this.consecutiveFailures++
        
        // After multiple failures in Electron, disable monitoring
        if (this.consecutiveFailures >= this.MAX_SILENT_FAILURES && !this.monitoringDisabled) {
          this.monitoringDisabled = true
          this.stopMonitoring()
        }
        
        const errorResponse: USBStatusResponse = {
          status: 'error',
          usb_connected: false,
          devices: [],
          message: 'USB service not available'
        }
        
        // Only notify listeners if this is a change from a previous successful status
        if (this.lastStatus && this.lastStatus.status !== 'error') {
          this.statusListeners.forEach(listener => listener(errorResponse))
        } else if (!this.lastStatus) {
          // First status check - notify listeners even if it's an error
          this.statusListeners.forEach(listener => listener(errorResponse))
        }
        
        this.lastStatus = errorResponse
        return errorResponse
      }
      
      // Not in Electron - try HTTP API as fallback (browser mode)
      try {
        const response = await apiClient.get<USBStatusResponse>('/api/history/usb/status')
        
        // Backend is available, reset failure counter and re-enable monitoring
        this.consecutiveFailures = 0
        if (this.monitoringDisabled) {
          this.monitoringDisabled = false
        }
        
        // Notify listeners if status changed
        // Compare USB connection status and device paths to detect changes
        const devicesChanged = !this.lastStatus || 
          this.lastStatus.usb_connected !== response.usb_connected ||
          this.lastStatus.devices.length !== response.devices.length ||
          !this.lastStatus.devices.every((oldDevice, index) => {
            const newDevice = response.devices[index]
            return newDevice && newDevice.path === oldDevice.path && 
                   newDevice.available === oldDevice.available &&
                   newDevice.writable === oldDevice.writable
          })
        
        // Always notify listeners if this is the first status check (lastStatus is null)
        // or if the status has changed
        if (!this.lastStatus || devicesChanged) {
          this.lastStatus = response
          this.statusListeners.forEach(listener => listener(response))
        } else {
          // Update lastStatus even if no change detected (for consistency)
          this.lastStatus = response
        }
        
        return response
      } catch (error) {
        this.consecutiveFailures++
        
        // Check if this is a network error (connection refused, server not available, etc.)
        // These are expected when the backend is not running and should be handled silently
        const isNetworkError = error instanceof NetworkError || 
          (error instanceof Error && (
            error.message.includes('Backend server is not available') ||
            error.message.includes('Failed to fetch') ||
            error.message.includes('connection refused') ||
            error.message.includes('networkerror')
          ))
        
        // Silently handle network failures - USB endpoint may not be available in all deployments
        // This is expected behavior and should not generate any console output
        if (isNetworkError && this.consecutiveFailures >= this.MAX_SILENT_FAILURES && !this.monitoringDisabled) {
          // After multiple failures, disable monitoring silently
          // No logging - this is expected when USB endpoint is not available
          this.monitoringDisabled = true
          this.stopMonitoring() // Stop the monitoring interval to prevent further attempts
        }
        
        const errorResponse: USBStatusResponse = {
          status: 'error',
          usb_connected: false,
          devices: [],
          message: 'USB service not available'
        }
        
        // Only notify listeners if this is a change from a previous successful status
        // This prevents spamming listeners with repeated error states
        if (this.lastStatus && this.lastStatus.status !== 'error') {
          this.statusListeners.forEach(listener => listener(errorResponse))
        } else if (!this.lastStatus) {
          // First status check - notify listeners even if it's an error
          // This ensures UI gets initial state
          this.statusListeners.forEach(listener => listener(errorResponse))
        }
        
        this.lastStatus = errorResponse
        return errorResponse
      }
    }
  }

  /**
   * Get current USB status (cached if available)
   */
  getLastStatus(): USBStatusResponse | null {
    return this.lastStatus
  }

  /**
   * Check if USB device is connected
   */
  async isConnected(): Promise<boolean> {
    try {
      const status = await this.checkStatus()
      return status.usb_connected
    } catch (error) {
      return false
    }
  }

  /**
   * Get all available USB devices
   */
  async getDevices(): Promise<USBDevice[]> {
    try {
      const status = await this.checkStatus()
      return status.devices || []
    } catch (error) {
      return []
    }
  }

  /**
   * Get writable USB devices only
   */
  async getWritableDevices(): Promise<USBDevice[]> {
    try {
      const devices = await this.getDevices()
      return devices.filter(device => device.writable && device.available)
    } catch (error) {
      return []
    }
  }

  /**
   * Get first available writable USB device
   */
  async getFirstAvailableDevice(): Promise<USBDevice | null> {
    try {
      const writableDevices = await this.getWritableDevices()
      return writableDevices.length > 0 ? writableDevices[0] : null
    } catch (error) {
      return null
    }
  }

  /**
   * Get USB device path for first available device
   */
  async getFirstAvailablePath(): Promise<string | null> {
    try {
      const device = await this.getFirstAvailableDevice()
      return device ? device.path : null
    } catch (error) {
      return null
    }
  }

  /**
   * Validate USB device path
   * Solution 2.6: Forces fresh status check to avoid stale writable status
   */
  async validatePath(usbPath: string, forceRefresh: boolean = false): Promise<boolean> {
    try {
      // Force fresh status check if requested (for export operations)
      if (forceRefresh) {
        // Clear cached status to force backend to re-check
        const status = await this.checkStatus()
        const device = status.devices.find(d => d.path === usbPath)
        return device ? device.writable && device.available : false
      }
      
      const status = await this.checkStatus()
      const device = status.devices.find(d => d.path === usbPath)
      return device ? device.writable && device.available : false
    } catch (error) {
      return false
    }
  }

  // ==================== Export Operations ====================
  // All export APIs use /api/history/usb/export endpoint

  /**
   * Export test history to USB device
   * @param filters - Export filters (date range, reference, operator, result)
   * @param usbPath - Optional USB path, will auto-detect if not provided
   */
  async exportTestHistory(
    filters?: ExportFilters,
    usbPath?: string
  ): Promise<ExportToUSBResponse> {
    // Lazy initialization - ensure service is initialized when exporting
    this.ensureInitialized()
    
    try {
      // Auto-detect USB if path not provided
      let targetPath = usbPath
      if (!targetPath) {
        targetPath = await this.getFirstAvailablePath() || undefined
        if (!targetPath) {
          return {
            status: 'error',
            success: false,
            message: 'No USB device detected. Please insert a USB drive.'
          }
        }
      }

      // Solution 2.6: Force fresh writable status check before export
      // This ensures we don't use stale cached status that may be incorrect
      if (targetPath && !(await this.validatePath(targetPath, true))) {
        return {
          status: 'error',
          success: false,
          message: `USB path is not accessible or writable: ${targetPath}. Please ensure the device is properly mounted and try again.`
        }
      }

      // Try IPC first (Electron)
      try {
        const response = await ipcClient.exportHistoryToUSB(targetPath, filters)
        
        // Refresh status after export
        if (response.success) {
          setTimeout(() => {
            this.checkStatus().catch(() => {
              // Errors are already handled and logged by checkStatus
            })
          }, 1000)
        }
        
        return {
          status: response.success ? 'success' : 'error',
          success: response.success,
          file_path: response.file_path,
          message: response.message,
        }
      } catch (ipcError) {
        // IPC not available, try HTTP API as fallback
        try {
          const request: ExportToUSBRequest = {
            ...filters,
            usb_path: targetPath,
          }

          const response = await apiClient.post<ExportToUSBResponse>(
            '/api/history/usb/export',
            request
          )

          // Refresh status after export
          if (response.success) {
            setTimeout(() => {
              this.checkStatus().catch(() => {
                // Errors are already handled and logged by checkStatus
              })
            }, 1000)
          }

          return response
        } catch (error) {
          return {
            status: 'error',
            success: false,
            message: error instanceof Error ? error.message : 'Failed to export test history to USB'
          }
        }
      }
    } catch (error: any) {
      return {
        status: 'error',
        success: false,
        message: error.message || 'Failed to export test history to USB'
      }
    }
  }

  /**
   * Export all test data to USB device
   * @param usbPath - Optional USB path, will auto-detect if not provided
   */
  async exportAllData(usbPath?: string): Promise<ExportToUSBResponse> {
    return this.exportTestHistory({}, usbPath)
  }

  /**
   * Export test history by date range
   */
  async exportByDateRange(
    startDate: string,
    endDate: string,
    usbPath?: string
  ): Promise<ExportToUSBResponse> {
    return this.exportTestHistory(
      {
        start_date: startDate,
        end_date: endDate,
      },
      usbPath
    )
  }

  /**
   * Export test history by reference ID
   */
  async exportByReference(
    referenceId: string,
    usbPath?: string
  ): Promise<ExportToUSBResponse> {
    return this.exportTestHistory(
      {
        reference_id: referenceId,
      },
      usbPath
    )
  }

  /**
   * Export test history by operator ID
   */
  async exportByOperator(
    operatorId: string,
    usbPath?: string
  ): Promise<ExportToUSBResponse> {
    return this.exportTestHistory(
      {
        operator_id: operatorId,
      },
      usbPath
    )
  }

  /**
   * Export test history by result (PASS/FAIL)
   */
  async exportByResult(
    result: 'PASS' | 'FAIL',
    usbPath?: string
  ): Promise<ExportToUSBResponse> {
    return this.exportTestHistory(
      {
        result: result,
      },
      usbPath
    )
  }

  /**
   * Export test history to USB device as Excel file
   * @param filters - Export filters (date range, reference, operator, result)
   * @param usbPath - Optional USB path, will auto-detect if not provided
   */
  async exportTestHistoryToExcel(
    filters?: ExportFilters,
    usbPath?: string
  ): Promise<ExportToUSBResponse> {
    // Lazy initialization - ensure service is initialized when exporting
    this.ensureInitialized()
    
    try {
      // Auto-detect USB if path not provided
      let targetPath = usbPath
      if (!targetPath) {
        targetPath = await this.getFirstAvailablePath() || undefined
        if (!targetPath) {
          return {
            status: 'error',
            success: false,
            message: 'No USB device detected. Please insert a USB drive.'
          }
        }
      }

      // Solution 2.6: Force fresh writable status check before export
      // This ensures we don't use stale cached status that may be incorrect
      if (targetPath && !(await this.validatePath(targetPath, true))) {
        return {
          status: 'error',
          success: false,
          message: `USB path is not accessible or writable: ${targetPath}. Please ensure the device is properly mounted and try again.`
        }
      }

      // Try IPC first (Electron)
      try {
        const response = await ipcClient.exportHistoryToUSBExcel(targetPath, filters)
        
        // Refresh status after export
        if (response.success) {
          setTimeout(() => {
            this.checkStatus().catch(() => {
              // Errors are already handled and logged by checkStatus
            })
          }, 1000)
        }
        
        return {
          status: response.success ? 'success' : 'error',
          success: response.success,
          file_path: response.file_path,
          message: response.message,
        }
      } catch (ipcError) {
        return {
          status: 'error',
          success: false,
          message: ipcError instanceof Error ? ipcError.message : 'Failed to export Excel to USB'
        }
      }
    } catch (error: any) {
      return {
        status: 'error',
        success: false,
        message: error.message || 'Failed to export test history to USB as Excel'
      }
    }
  }

  /**
   * Cleanup service
   * Call this when service is no longer needed
   */
  cleanup() {
    this.stopMonitoring()
    
    // Remove event listeners
    if (this.eventListenerSetup) {
      try {
        ipcEvents.off('usb_status', () => {})
      } catch (error) {
        // Ignore errors during cleanup
      }
      this.eventListenerSetup = false
    }
    
    this.statusListeners = []
    this.lastStatus = null
  }
}

// ==================== Singleton Instance ====================

// Create and export singleton instance
export const usbService = new USBService()

// Export class for testing or custom instances
export default usbService

// ==================== Convenience Exports ====================

// Types are already exported above as interfaces, no need to re-export

