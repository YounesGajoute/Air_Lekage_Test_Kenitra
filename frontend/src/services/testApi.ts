/**
 * Test API Service
 * Handles test-related API calls
 * Updated to use IPC when running in Electron, falls back to REST API in browser
 */
import ipcClient from './ipcClient'
import apiClient from './api'
import type { TestStatus, TestStartRequest, TestStartResponse } from '../types/test.types'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

export const testApi = {
  async getTestStatus(): Promise<TestStatus | null> {
    try {
      if (isElectron) {
        return await ipcClient.getTestStatus()
      } else {
        const response = await apiClient.get<{ status: string } & TestStatus>('/api/tests/status')
        return response
      }
    } catch (error) {
      console.error('Error getting test status:', error)
      return null
    }
  },

  async startTest(request: TestStartRequest): Promise<boolean> {
    try {
      if (isElectron) {
        const result = await ipcClient.startTest(request)
        return result === true
      } else {
        const response = await apiClient.post<TestStartResponse>('/api/tests/start', request)
        return response.status === 'success'
      }
    } catch (error) {
      console.error('Error starting test:', error)
      return false
    }
  },

  async stopTest(): Promise<boolean> {
    try {
      if (isElectron) {
        const result = await ipcClient.stopTest()
        return result === true
      } else {
        const response = await apiClient.post<{ status: string }>('/api/tests/stop', {})
        return response.status === 'success'
      }
    } catch (error) {
      console.error('Error stopping test:', error)
      return false
    }
  },

  async getSystemStatus(): Promise<{ safe: boolean } | null> {
    try {
      if (isElectron) {
        const hardwareStatus = await ipcClient.getHardwareStatus()
        return { safe: hardwareStatus?.initialized || false }
      } else {
        const response = await apiClient.get<{ status: string; safe: boolean }>('/api/io/status')
        return { safe: response.safe }
      }
    } catch (error) {
      console.error('Error getting system status:', error)
      return null
    }
  },

  async clearErrorState(): Promise<boolean> {
    try {
      if (isElectron) {
        const result = await ipcClient.clearErrorState()
        return result?.success === true
      } else {
        // For browser mode, we could add a REST endpoint if needed
        // For now, just return true as a no-op
        return true
      }
    } catch (error) {
      console.error('Error clearing error state:', error)
      return false
    }
  },
}
