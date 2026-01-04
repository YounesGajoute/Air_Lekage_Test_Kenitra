/**
 * Settings API Service
 * 
 * API client functions for all settings endpoints
 * Updated to use IPC when running in Electron, falls back to REST API in browser
 */

import apiClient from './api'
import ipcClient from './ipcClient'
import { cacheService } from './cacheService'
import type {
  SystemSettings,
  SystemSettingsResponse,
  ChamberConfiguration,
  ChamberSettingsResponse,
  User,
  UsersResponse,
  CreateUserRequest,
  UpdateUserRequest,
  DiagnosticsInfo,
  LabelSettings,
  LabelSettingsResponse,
} from '../types/settings.types'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

// Request deduplication: track pending requests to prevent duplicate API calls
const pendingRequests = new Map<string, Promise<any>>()

export const settingsApi = {
  // ==================== System Settings ====================
  
  /**
   * Get system settings (with caching and request deduplication)
   */
  getSystemSettings: async (forceRefresh = false): Promise<SystemSettings> => {
    // Check cache first unless force refresh is requested
    if (!forceRefresh) {
      const cached = cacheService.get<SystemSettings>(cacheService.KEYS.SYSTEM_SETTINGS)
      if (cached) {
        return cached
      }
    }
    
    // Check if there's already a pending request for system settings
    const requestKey = 'system_settings'
    const pendingRequest = pendingRequests.get(requestKey)
    if (pendingRequest) {
      // Return the existing pending request instead of making a new one
      return pendingRequest
    }
    
    // Create new request
    const requestPromise = (async () => {
      try {
        // Fetch from API
        let settings: SystemSettings
        if (isElectron) {
          settings = await ipcClient.getSystemSettings() || {} as SystemSettings
        } else {
          const response = await apiClient.get<SystemSettingsResponse>('/api/settings/system')
          settings = response.settings || {} as SystemSettings
        }
        
        // Cache the result (automatically detects chamber_count changes)
        cacheService.setSystemSettings(settings)
        return settings
      } finally {
        // Remove from pending requests when done
        pendingRequests.delete(requestKey)
      }
    })()
    
    // Store pending request
    pendingRequests.set(requestKey, requestPromise)
    
    return requestPromise
  },

  /**
   * Update system settings (updates cache with merged values)
   */
  updateSystemSettings: async (settings: Partial<SystemSettings>): Promise<void> => {
    if (isElectron) {
      await ipcClient.updateSystemSettings(settings)
    } else {
      await apiClient.put('/api/settings/system', settings)
    }
    // Get current cached settings and merge with updates
    const current = cacheService.get<SystemSettings>(cacheService.KEYS.SYSTEM_SETTINGS)
    const updated = current ? { ...current, ...settings } : settings as SystemSettings
    // Update cache with merged values to ensure consistency
    cacheService.setSystemSettings(updated)
    // Dispatch event to notify other components
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('settingsUpdated', { detail: { type: 'system' } }))
    }
  },

  // ==================== Chamber Settings ====================
  
  /**
   * Get chamber configurations (with caching and request deduplication)
   */
  getChamberSettings: async (forceRefresh = false): Promise<ChamberConfiguration[]> => {
    // Check cache first unless force refresh is requested
    if (!forceRefresh) {
      const cached = cacheService.get<ChamberConfiguration[]>(cacheService.KEYS.CHAMBER_SETTINGS)
      if (cached) {
        return cached
      }
    }
    
    // Check if there's already a pending request for chamber settings
    const requestKey = 'chamber_settings'
    const pendingRequest = pendingRequests.get(requestKey)
    if (pendingRequest) {
      // Return the existing pending request instead of making a new one
      return pendingRequest
    }
    
    // Create new request
    const requestPromise = (async () => {
      try {
        // Fetch from API
        let chambers: ChamberConfiguration[]
        if (isElectron) {
          chambers = await ipcClient.getChamberSettings() || []
        } else {
          const response = await apiClient.get<ChamberSettingsResponse>('/api/settings/chambers')
          chambers = response.chambers || []
        }
        
        // Cache the result
        cacheService.setChamberSettings(chambers)
        return chambers
      } finally {
        // Remove from pending requests when done
        pendingRequests.delete(requestKey)
      }
    })()
    
    // Store pending request
    pendingRequests.set(requestKey, requestPromise)
    
    return requestPromise
  },

  /**
   * Update chamber configurations (updates cache with new values)
   */
  updateChamberSettings: async (chambers: ChamberConfiguration[]): Promise<void> => {
    if (isElectron) {
      await ipcClient.updateChamberSettings(chambers)
    } else {
      await apiClient.post('/api/settings/chambers', { chambers })
    }
    // Update cache with the new values immediately after saving
    // This ensures the cache reflects the saved configuration in manual mode
    cacheService.setChamberSettings(chambers)
    // Dispatch event to notify other components
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('settingsUpdated', { detail: { type: 'chambers' } }))
    }
  },

  // ==================== User Management ====================
  
  /**
   * Get all users (with caching and request deduplication)
   */
  getUsers: async (forceRefresh = false): Promise<User[]> => {
    // Check cache first unless force refresh is requested
    if (!forceRefresh) {
      const cached = cacheService.get<User[]>(cacheService.KEYS.USERS_LIST)
      if (cached) {
        return cached
      }
    }
    
    // Check if there's already a pending request for users list
    const requestKey = 'users_list'
    const pendingRequest = pendingRequests.get(requestKey)
    if (pendingRequest) {
      // Return the existing pending request instead of making a new one
      return pendingRequest
    }
    
    // Create new request
    const requestPromise = (async () => {
      try {
        // Fetch from API
        let users: User[]
        if (isElectron) {
          users = await ipcClient.getUsers() || []
        } else {
          const response = await apiClient.get<UsersResponse>('/api/settings/users')
          users = response.users || []
        }
        
        // Cache the result (5 minutes TTL)
        cacheService.set(cacheService.KEYS.USERS_LIST, users, 5 * 60 * 1000)
        return users
      } finally {
        // Remove from pending requests when done
        pendingRequests.delete(requestKey)
      }
    })()
    
    // Store pending request
    pendingRequests.set(requestKey, requestPromise)
    
    return requestPromise
  },

  /**
   * Create a new user (invalidates users list cache)
   */
  createUser: async (user: CreateUserRequest): Promise<string> => {
    let userId: string
    if (isElectron) {
      const result = await ipcClient.createUser(user)
      userId = result.user_id || result.id || ''
    } else {
      const response = await apiClient.post<{ status: string; user_id: string; message?: string }>(
        '/api/settings/users',
        user
      )
      userId = response.user_id
    }
    // Invalidate users list cache after creating a new user
    cacheService.delete(cacheService.KEYS.USERS_LIST)
    return userId
  },

  /**
   * Update a user (invalidates users list cache)
   */
  updateUser: async (userId: string, updates: UpdateUserRequest): Promise<void> => {
    if (isElectron) {
      await ipcClient.updateUser(userId, updates)
    } else {
      await apiClient.put(`/api/settings/users/${userId}`, updates)
    }
    // Invalidate users list cache after updating a user
    cacheService.delete(cacheService.KEYS.USERS_LIST)
  },

  /**
   * Delete a user (invalidates users list cache)
   */
  deleteUser: async (userId: string): Promise<void> => {
    if (isElectron) {
      await ipcClient.deleteUser(userId)
    } else {
      await apiClient.delete(`/api/settings/users/${userId}`)
    }
    // Invalidate users list cache after deleting a user
    cacheService.delete(cacheService.KEYS.USERS_LIST)
  },

  // ==================== Diagnostics ====================
  
  /**
   * Get system diagnostics
   */
  getDiagnostics: async (): Promise<DiagnosticsInfo> => {
    if (isElectron) {
      const diagnostics = await ipcClient.getDiagnostics()
      return diagnostics || {} as DiagnosticsInfo
    } else {
      const response = await apiClient.get<{ status: string; diagnostics: DiagnosticsInfo }>(
        '/api/settings/diagnostics'
      )
      return response.diagnostics || {} as DiagnosticsInfo
    }
  },

  // ==================== System Time ====================
  
  /**
   * Get current system time
   */
  getSystemTime: async (): Promise<{ status: string; current_time: string; timezone?: string }> => {
    if (isElectron) {
      return await ipcClient.getSystemTime()
    } else {
      return await apiClient.get<{ status: string; current_time: string; timezone?: string }>('/api/settings/system-time')
    }
  },

  /**
   * Set system date and time
   */
  setSystemTime: async (datetime: string): Promise<{ 
    status: string; 
    message?: string;
    systemTimeSet?: boolean;
    rtcTimeSet?: boolean;
    ntpActive?: boolean;
  }> => {
    if (isElectron) {
      return await ipcClient.setSystemTime(datetime)
    } else {
      return await apiClient.post<{ 
        status: string; 
        message?: string;
        systemTimeSet?: boolean;
        rtcTimeSet?: boolean;
        ntpActive?: boolean;
      }>('/api/settings/system-time', { datetime })
    }
  },

  // ==================== User Password Management ====================
  
  /**
   * Change password for current user
   */
  changePassword: async (currentPassword: string, newPassword: string): Promise<void> => {
    if (isElectron) {
      await ipcClient.changePassword(currentPassword, newPassword)
    } else {
      await apiClient.post('/api/settings/users/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      })
    }
  },

  // ==================== Role Tab Access Control ====================
  
  /**
   * Get tab access permissions for all roles (with caching and request deduplication)
   */
  getRoleTabAccess: async (forceRefresh = false): Promise<Record<string, { level: number; tabs: string[]; available_tabs: string[] }>> => {
    // Check cache first unless force refresh is requested
    if (!forceRefresh) {
      const cached = cacheService.get<Record<string, { level: number; tabs: string[]; available_tabs: string[] }>>(cacheService.KEYS.ROLE_TAB_ACCESS)
      if (cached) {
        return cached
      }
    }
    
    // Check if there's already a pending request for role tab access
    const requestKey = 'role_tab_access'
    const pendingRequest = pendingRequests.get(requestKey)
    if (pendingRequest) {
      // Return the existing pending request instead of making a new one
      return pendingRequest
    }
    
    // Create new request
    const requestPromise = (async () => {
      try {
        // Fetch from API
        let roles: Record<string, { level: number; tabs: string[]; available_tabs: string[] }>
        if (isElectron) {
          roles = await ipcClient.getRoleTabAccess() || {}
        } else {
          const response = await apiClient.get<{ status: string; roles: Record<string, { level: number; tabs: string[]; available_tabs: string[] }> }>(
            '/api/settings/roles/tab-access'
          )
          roles = response.roles || {}
        }
        
        // Cache the result (no expiration - only invalidated explicitly on permission updates)
        // Use a very long TTL (effectively never expires) since permissions only change when explicitly updated
        cacheService.set(cacheService.KEYS.ROLE_TAB_ACCESS, roles, 365 * 24 * 60 * 60 * 1000) // 1 year (effectively never expires)
        return roles
      } finally {
        // Remove from pending requests when done
        pendingRequests.delete(requestKey)
      }
    })()
    
    // Store pending request
    pendingRequests.set(requestKey, requestPromise)
    
    return requestPromise
  },

  /**
   * Update tab access for a role (updates cache with new values)
   */
  updateRoleTabAccess: async (role: string, tabs: string[]): Promise<void> => {
    if (isElectron) {
      await ipcClient.updateRoleTabAccess(role, tabs)
    } else {
      await apiClient.put('/api/settings/roles/tab-access', { role, tabs })
    }
    // Get current cached role access and update the specific role
    const current = cacheService.get<Record<string, { level: number; tabs: string[]; available_tabs: string[] }>>(
      cacheService.KEYS.ROLE_TAB_ACCESS
    )
    if (current) {
      // Update the specific role in the cached data
      const updated = {
        ...current,
        [role]: {
          ...current[role],
          tabs: tabs
        }
      }
      // Update cache with new values to ensure consistency
      // Use a very long TTL (effectively never expires) since permissions only change when explicitly updated
      cacheService.set(cacheService.KEYS.ROLE_TAB_ACCESS, updated, 365 * 24 * 60 * 60 * 1000) // 1 year (effectively never expires)
    } else {
      // If no cache exists, invalidate to force refresh on next get
      cacheService.invalidateRoleAccess()
    }
    // Dispatch event to notify other components
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rolePermissionsUpdated'))
    }
  },

  // ==================== Database Management ====================
  
  /**
   * Create a database backup
   */
  backupDatabase: async (): Promise<{ status: string; backup_path?: string; message: string }> => {
    if (isElectron) {
      return await ipcClient.backupDatabase()
    } else {
      return await apiClient.post<{ status: string; backup_path?: string; message: string }>(
        '/api/settings/database/backup'
      )
    }
  },

  // ==================== Label Settings ====================
  
  /**
   * Get label settings (with caching and request deduplication)
   */
  getLabelSettings: async (forceRefresh = false): Promise<LabelSettings> => {
    // Check cache first unless force refresh is requested
    if (!forceRefresh) {
      const cached = cacheService.get<LabelSettings>(cacheService.KEYS.LABEL_SETTINGS)
      if (cached) {
        return cached
      }
    }
    
    // Check if there's already a pending request for label settings
    const requestKey = 'label_settings'
    const pendingRequest = pendingRequests.get(requestKey)
    if (pendingRequest) {
      // Return the existing pending request instead of making a new one
      return pendingRequest
    }
    
    // Create new request
    const requestPromise = (async () => {
      try {
        // Fetch from API
        let settings: LabelSettings
        if (isElectron) {
          settings = await ipcClient.getLabelSettings() || {} as LabelSettings
        } else {
          const response = await apiClient.get<LabelSettingsResponse>('/api/settings/labels')
          settings = response.settings || {} as LabelSettings
        }
        
        // Cache the result
        cacheService.setLabelSettings(settings)
        return settings
      } finally {
        // Remove from pending requests when done
        pendingRequests.delete(requestKey)
      }
    })()
    
    // Store pending request
    pendingRequests.set(requestKey, requestPromise)
    
    return requestPromise
  },

  /**
   * Update label settings (updates cache with merged values)
   */
  updateLabelSettings: async (settings: Partial<LabelSettings>): Promise<void> => {
    if (isElectron) {
      await ipcClient.updateLabelSettings(settings)
    } else {
      await apiClient.put('/api/settings/labels', settings)
    }
    // Get current cached settings and merge with updates
    const current = cacheService.get<LabelSettings>(cacheService.KEYS.LABEL_SETTINGS)
    const updated = current ? { ...current, ...settings } : settings as LabelSettings
    // Update cache with merged values to ensure consistency
    cacheService.setLabelSettings(updated)
    // Dispatch event to notify other components
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('settingsUpdated', { detail: { type: 'labels' } }))
    }
  },

  /**
   * Get error configuration (with caching and request deduplication)
   */
  getErrorConfig: async (forceRefresh = false): Promise<any> => {
    // Check cache first unless force refresh is requested
    if (!forceRefresh) {
      const cached = cacheService.get<any>(cacheService.KEYS.ERROR_CONFIG)
      if (cached) {
        return cached
      }
    }
    
    // Check if there's already a pending request for error config
    const requestKey = 'error_config'
    const pendingRequest = pendingRequests.get(requestKey)
    if (pendingRequest) {
      // Return the existing pending request instead of making a new one
      return pendingRequest
    }
    
    // Create new request
    const requestPromise = (async () => {
      try {
        // Fetch from API
        let config: any
        if (isElectron) {
          config = await ipcClient.getErrorConfig()
        } else {
          // Fallback for browser mode - return empty config
          config = { error_config: { error_categories: {} } }
        }
        
        // Cache the result
        cacheService.setErrorConfig(config)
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

  // ==================== Mock Test Configuration ====================
  
  /**
   * Get mock test configuration
   */
  getMockTestConfig: async (): Promise<any> => {
    if (isElectron) {
      return await ipcClient.getMockTestConfig()
    } else {
      // Fallback for browser mode - return default config
      return { enabled: false, chambers: new Map() }
    }
  },

  /**
   * Update mock test configuration
   */
  updateMockTestConfig: async (config: any): Promise<void> => {
    if (isElectron) {
      await ipcClient.updateMockTestConfig(config)
    } else {
      // Fallback for browser mode - do nothing
      console.warn('Mock test config update not supported in browser mode')
    }
  },
}

