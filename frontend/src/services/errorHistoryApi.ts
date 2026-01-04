/**
 * Error History API Service
 * 
 * API client functions for error history endpoints
 */

import apiClient from './api'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

export interface ErrorHistoryRecord {
  id: number
  timestamp: string
  error_message: string
  error_type: string | null
  error_code: string | null
  severity: 'low' | 'medium' | 'high' | 'critical' | null
  test_id: number | null
  test_timestamp: string | null
  chamber_number: number | null
  phase: string | null
  status_message: string | null
  failure_reason: string | null
  operator_id: string | null
  operator_username: string | null
  test_mode: string | null
  reference_id: string | null
  barcode: string | null
  details: string | null
}

export interface ErrorHistoryFilters {
  limit?: number
  offset?: number
  severity?: string
  phase?: string
  chamber_number?: number
  start_date?: string
  end_date?: string
}

export interface ErrorHistoryResponse {
  errors: ErrorHistoryRecord[]
  total: number
  limit: number
  offset: number
}

export const errorHistoryApi = {
  /**
   * Get error history with optional filters
   */
  async getErrorHistory(filters: ErrorHistoryFilters = {}): Promise<ErrorHistoryResponse> {
    try {
      if (isElectron) {
        // Use IPC in Electron - call window.electronAPI directly
        const response = await window.electronAPI.getErrorHistory(filters)
        
        // Validate response structure
        if (!response || typeof response !== 'object') {
          throw new Error('Invalid response from error history API')
        }
        
        // Ensure response has expected structure
        return {
          errors: Array.isArray(response.errors) ? response.errors : [],
          total: typeof response.total === 'number' ? response.total : 0,
          limit: typeof response.limit === 'number' ? response.limit : (filters.limit || 200),
          offset: typeof response.offset === 'number' ? response.offset : (filters.offset || 0),
        }
      } else {
        // Use HTTP API in browser
        const params = new URLSearchParams()
        if (filters.limit) params.append('limit', filters.limit.toString())
        if (filters.offset) params.append('offset', filters.offset.toString())
        if (filters.severity) params.append('severity', filters.severity)
        if (filters.phase) params.append('phase', filters.phase)
        if (filters.chamber_number !== undefined) params.append('chamber_number', filters.chamber_number.toString())
        if (filters.start_date) params.append('start_date', filters.start_date)
        if (filters.end_date) params.append('end_date', filters.end_date)

        const response = await apiClient.get<ErrorHistoryResponse>(`/api/error-history?${params.toString()}`)
        
        // Validate response structure
        if (!response || typeof response !== 'object') {
          throw new Error('Invalid response from error history API')
        }
        
        return {
          errors: Array.isArray(response.errors) ? response.errors : [],
          total: typeof response.total === 'number' ? response.total : 0,
          limit: typeof response.limit === 'number' ? response.limit : (filters.limit || 200),
          offset: typeof response.offset === 'number' ? response.offset : (filters.offset || 0),
        }
      }
    } catch (error: any) {
      console.error('[errorHistoryApi] Failed to get error history:', error)
      // Return empty response instead of throwing
      return {
        errors: [],
        total: 0,
        limit: filters.limit || 200,
        offset: filters.offset || 0,
      }
    }
  },

  /**
   * Get error history count with optional filters
   */
  async getErrorHistoryCount(filters: Omit<ErrorHistoryFilters, 'limit' | 'offset'> = {}): Promise<number> {
    try {
      if (isElectron) {
        // Use IPC in Electron - call window.electronAPI directly
        const count = await window.electronAPI.getErrorHistoryCount(filters)
        return typeof count === 'number' ? count : 0
      } else {
        // Use HTTP API in browser
        const params = new URLSearchParams()
        if (filters.severity) params.append('severity', filters.severity)
        if (filters.phase) params.append('phase', filters.phase)
        if (filters.chamber_number !== undefined) params.append('chamber_number', filters.chamber_number.toString())
        if (filters.start_date) params.append('start_date', filters.start_date)
        if (filters.end_date) params.append('end_date', filters.end_date)

        const response = await apiClient.get<{ count: number }>(`/api/error-history/count?${params.toString()}`)
        return typeof response?.count === 'number' ? response.count : 0
      }
    } catch (error: any) {
      console.error('[errorHistoryApi] Failed to get error history count:', error)
      return 0
    }
  },
}

