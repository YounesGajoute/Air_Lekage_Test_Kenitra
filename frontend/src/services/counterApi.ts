/**
 * Counter API Service
 * 
 * API client functions for counter endpoints
 * Updated to use IPC when running in Electron, falls back to REST API in browser
 */
import apiClient from './api'
import ipcClient from './ipcClient'
import type { CounterState, CounterValidationResponse, CounterValidationRequest, OverrideRequest, OverrideResponse } from '../types/counter.types'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

export const counterApi = {
  async getCounterStatus(): Promise<CounterState | null> {
    try {
      if (isElectron) {
        const status = await ipcClient.getCounterStatus()
        return status || null
      } else {
        const response = await apiClient.get<{ status: string } & CounterState>('/api/counter/status')
        return response
      }
    } catch (error) {
      console.error('Error getting counter status:', error)
      return null
    }
  },

  async validateCounter(barcode: string, userId: string, username: string): Promise<CounterValidationResponse> {
    try {
      const request: CounterValidationRequest = {
        barcode,
        user_id: userId,
        username: username,
      }
      if (isElectron) {
        // TODO: Implement IPC handler for counter validation if needed
        // For now, fall back to REST API
        const response = await apiClient.post<CounterValidationResponse>('/api/counter/validate', request)
        return response
      } else {
        const response = await apiClient.post<CounterValidationResponse>('/api/counter/validate', request)
        return response
      }
    } catch (error: any) {
      console.error('Error validating counter:', error)
      return {
        status: 'error',
        valid: false,
        barcode,
        error_message: error.message || 'Failed to validate counter',
      }
    }
  },

  async applyOverride(request: OverrideRequest): Promise<OverrideResponse> {
    try {
      if (isElectron) {
        // Use IPC handler for counter override
        const response = await ipcClient.applyCounterOverride(request)
        return response
      } else {
        const response = await apiClient.post<OverrideResponse>('/api/counter/override', request)
        return response
      }
    } catch (error: any) {
      console.error('Error applying override:', error)
      return {
        status: 'error',
        valid: false,
        override_applied: false,
        success: false,
        barcode: request.barcode,
        error_message: error.message || 'Failed to apply override',
        error: error.message || 'Failed to apply override',
      }
    }
  },

  async checkPermission(userId: string): Promise<{ success: boolean; hasPermission: boolean; error?: string }> {
    try {
      if (isElectron) {
        console.log('counterApi: Checking permission for user:', userId)
        const response = await ipcClient.checkCounterPermission(userId)
        console.log('counterApi: Permission check result:', response)
        return response
      } else {
        // Fall back to REST API if needed
        const response = await apiClient.get<{ success: boolean; hasPermission: boolean; error?: string }>(`/api/counter/permission/${userId}`)
        return response
      }
    } catch (error: any) {
      console.error('Error checking permission:', error)
      return {
        success: false,
        hasPermission: false,
        error: error.message || 'Failed to check permission',
      }
    }
  },

  async resetCounter(reason: string): Promise<{ status: string; message?: string }> {
    try {
      if (isElectron) {
        console.log('counterApi: Calling resetCounter with reason:', reason)
        const result = await ipcClient.resetCounter(reason)
        console.log('counterApi: Reset counter result:', result)
        
        // Check if result indicates an error
        if (result && result.status === 'error') {
          throw new Error(result.message || result.error || 'Failed to reset counter')
        }
        
        return result || { status: 'success', message: 'Counter reset successfully' }
      } else {
        const response = await apiClient.post<{ status: string; message?: string }>('/api/counter/reset', { reason })
        return response
      }
    } catch (error: any) {
      console.error('Error resetting counter:', error)
      throw error
    }
  },
}

