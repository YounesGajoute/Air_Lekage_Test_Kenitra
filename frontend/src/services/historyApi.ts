/**
 * History API Service
 * 
 * API client functions for test history endpoints
 */

import apiClient from './api'
import ipcClient from './ipcClient'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

export interface TestChamberRecord {
  chamber: number
  enabled: boolean
  pressure_target?: number | null
  pressure_threshold?: number | null
  initial_pressure?: number | null
  final_pressure?: number | null
  average_pressure?: number | null
  result?: boolean | null
}

export interface TestRecord {
  id: number
  timestamp: string
  operator_id: string
  operator_id_number?: string
  operator_name: string
  reference: string
  barcode: string
  counter?: number
  test_mode: string
  test_duration: number
  overall_result: boolean
  chambers?: TestChamberRecord[]
  override_reason?: string | null
  counter_override?: number | boolean
  quality_override?: {
    applied: boolean
    quality_user?: string
    quality_user_id?: string
    reason?: string
    comment?: string
    error_code?: string
    override_timestamp?: string
  }
}

const toNullableNumber = (value: unknown): number | null | undefined => {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const normalizeChamber = (chamber: any, index: number): TestChamberRecord => {
  // CRITICAL: Database stores chamber_number as 1-based (1, 2, 3)
  // Normalize to ensure we always use 1-based chamber numbers
  const chamberNumber =
    typeof chamber?.chamber_number === 'number'
      ? chamber.chamber_number // Database field - already 1-based (1, 2, 3)
      : typeof chamber?.chamber === 'number'
        ? chamber.chamber // May be 1-based or 0-based, but prefer chamber_number
        : index + 1 // Fallback: convert 0-based index to 1-based

  const enabledRaw =
    chamber?.enabled !== undefined
      ? chamber.enabled
      : chamber?.is_enabled !== undefined
        ? chamber.is_enabled
        : undefined

  const enabled = enabledRaw === undefined || enabledRaw === null
    ? false
    : Boolean(Number(enabledRaw))

  const rawResult = chamber?.result
  const result =
    !enabled
      ? null
      : rawResult === null || rawResult === undefined
        ? null
        : typeof rawResult === 'boolean'
          ? rawResult
          : Number(rawResult) === 1

  return {
    chamber: chamberNumber,
    enabled,
    pressure_target: toNullableNumber(
      chamber?.pressure_target ?? chamber?.target_pressure ?? chamber?.targetPressure
    ),
    pressure_threshold: toNullableNumber(
      chamber?.pressure_threshold ?? chamber?.threshold ?? chamber?.pressureThreshold
    ),
    initial_pressure: toNullableNumber(
      chamber?.initial_pressure ?? chamber?.start_pressure ?? chamber?.startPressure
    ),
    final_pressure: toNullableNumber(chamber?.final_pressure ?? chamber?.finalPressure),
    average_pressure: toNullableNumber(
      chamber?.average_pressure ?? chamber?.mean_pressure ?? chamber?.meanPressure
    ),
    result,
  }
}

const normalizeTestRecord = (record: any): TestRecord => {
  if (!record || typeof record !== 'object') {
    throw new Error('Invalid test record received from backend')
  }

  let rawChambers: any[] | undefined
  if (Array.isArray(record.chambers)) {
    rawChambers = record.chambers
  } else if (typeof record.chambers_json === 'string') {
    try {
      const parsed = JSON.parse(record.chambers_json)
      rawChambers = Array.isArray(parsed) ? parsed : undefined
    } catch (error) {
      console.warn('Failed to parse chambers_json in test record', record.id, error)
    }
  }

  const chambersArray = rawChambers
    ? rawChambers.map((chamber: any, idx: number) => normalizeChamber(chamber, idx))
    : undefined

  // operator_id from test_runs table is the id_number stored at test time
  // operator_id_number from JOIN is the current id_number (should match, but use as fallback)
  // Convert 'current_user' to 'N/A' for display consistency
  const rawOperatorId = record.operator_id ?? record.operatorId ?? ''
  const operatorIdNumber = record.operator_id_number ?? (rawOperatorId && rawOperatorId !== 'current_user' ? rawOperatorId : '')
  let operatorId = String(rawOperatorId || operatorIdNumber || '')
  // Normalize 'current_user' to 'N/A' for display
  if (operatorId === 'current_user' || operatorId === '') {
    operatorId = 'N/A'
  }
  
  return {
    id: Number(record.id),
    timestamp: record.timestamp ?? record.created_at ?? new Date().toISOString(),
    operator_id: operatorId,
    operator_id_number: operatorIdNumber ? String(operatorIdNumber) : undefined,
    operator_name: record.operator_name ?? record.operatorName ?? '',
    reference: record.reference ?? record.reference_barcode ?? record.reference_id ?? '',
    barcode: record.barcode ?? record.reference_barcode ?? '',
    counter: record.counter ?? record.test_counter,
    test_mode: record.test_mode ?? record.mode ?? 'manual',
    test_duration: Number(record.test_duration ?? record.duration ?? 0),
    overall_result: Boolean(
      record.overall_result ?? record.overallResult ?? record.result ?? record.pass_fail
    ),
    chambers: chambersArray,
    override_reason: record.override_reason ?? record.overrideReason ?? null,
    counter_override: record.counter_override ?? record.counterOverride ?? 0,
    // Preserve quality_override from database if it exists, otherwise create minimal override object
    quality_override: record.quality_override && typeof record.quality_override === 'object' 
      ? {
          applied: record.quality_override.applied ?? Boolean(record.counter_override ?? record.override_reason),
          quality_user: record.quality_override.quality_user,
          quality_user_id: record.quality_override.quality_user_id,
          reason: record.quality_override.reason ?? record.override_reason ?? undefined,
          comment: record.quality_override.comment,
          error_code: record.quality_override.error_code,
          override_timestamp: record.quality_override.override_timestamp,
        }
      : (record.override_reason || record.counter_override ? {
          applied: Boolean(record.counter_override ?? record.override_reason),
          reason: record.override_reason ?? undefined,
          error_code: undefined,
        } : undefined),
  }
}

export interface HistoryFilters {
  limit?: number
  offset?: number
  start_date?: string
  end_date?: string
  reference_id?: string
  operator_id?: string
  result?: 'PASS' | 'FAIL'
}

export interface HistoryResponse {
  status: string
  tests: TestRecord[]
  total: number
  limit: number
  offset: number
}

export const historyApi = {
  /**
   * Get test history
   */
  getTestHistory: async (filters?: HistoryFilters): Promise<HistoryResponse> => {
    if (isElectron) {
      try {
        console.log('[historyApi.getTestHistory] Calling IPC with filters:', filters);
        const response = await ipcClient.getTestHistory(filters)
        console.log('[historyApi.getTestHistory] IPC response received:', {
          hasResults: !!response?.results,
          resultsType: Array.isArray(response?.results) ? 'array' : typeof response?.results,
          resultsLength: Array.isArray(response?.results) ? response.results.length : 'N/A',
          hasTotal: 'total' in (response || {}),
          total: response?.total,
          isArray: Array.isArray(response),
          arrayLength: Array.isArray(response) ? response.length : 'N/A',
        });
        
        // Handle new response format: { results: [], total: number }
        // Also support legacy format: [] (array) for backward compatibility
        let results: any[]
        let total: number
        
        if (response && typeof response === 'object' && 'results' in response && 'total' in response) {
          // New format: { results: [], total: number }
          results = Array.isArray(response.results) ? response.results : []
          total = typeof response.total === 'number' ? response.total : results.length
          console.log('[historyApi.getTestHistory] Using new format:', { resultsCount: results.length, total });
        } else if (Array.isArray(response)) {
          // Legacy format: [] (array) - for backward compatibility
          results = response
          total = results.length
          console.log('[historyApi.getTestHistory] Using legacy format (array):', { resultsCount: results.length });
        } else {
          // Fallback: empty array
          console.warn('[historyApi.getTestHistory] Unexpected response format, using empty array:', typeof response, response);
          results = []
          total = 0
        }
        
        const tests = results.map((record: any) => normalizeTestRecord(record))
        
        console.log('[historyApi.getTestHistory] Returning:', {
          testsCount: tests.length,
          total,
          limit: filters?.limit || 100,
          offset: filters?.offset || 0,
        });
        
        return {
          status: 'success',
          tests,
          total, // Use actual total from database, not just results.length
          limit: filters?.limit || 100,
          offset: filters?.offset || 0,
        }
      } catch (error: any) {
        console.error('[historyApi.getTestHistory] Error calling IPC:', error);
        console.error('[historyApi.getTestHistory] Error stack:', error.stack);
        // Return empty result instead of throwing
        return {
          status: 'error',
          tests: [],
          total: 0,
          limit: filters?.limit || 100,
          offset: filters?.offset || 0,
        };
      }
    } else {
      const params = new URLSearchParams()
      if (filters?.limit) params.append('limit', filters.limit.toString())
      if (filters?.offset) params.append('offset', filters.offset.toString())
      if (filters?.start_date) params.append('start_date', filters.start_date)
      if (filters?.end_date) params.append('end_date', filters.end_date)
      if (filters?.reference_id) params.append('reference_id', filters.reference_id)
      if (filters?.operator_id) params.append('operator_id', filters.operator_id)
      if (filters?.result) params.append('result', filters.result)

      const queryString = params.toString()
      const endpoint = `/api/history/tests${queryString ? `?${queryString}` : ''}`
      
      return apiClient.get<HistoryResponse>(endpoint)
    }
  },

  /**
   * Get test details
   */
  getTestDetails: async (testId: string): Promise<TestRecord> => {
    if (isElectron) {
      const test = await ipcClient.getTestDetails(testId)
      return normalizeTestRecord(test)
    } else {
      const response = await apiClient.get<{ status: string; test: TestRecord }>(
        `/api/history/tests/${testId}`
      )
      return response.test
    }
  },

  /**
   * Export history to CSV
   */
  exportToCSV: async (filters?: HistoryFilters): Promise<Blob> => {
    if (isElectron) {
      const csvData = await ipcClient.exportHistoryToCSV(filters)
      // Convert string/array buffer to Blob
      if (csvData instanceof Blob) {
        return csvData
      }
      return new Blob([csvData], { type: 'text/csv' })
    } else {
      const params = new URLSearchParams()
      if (filters?.start_date) params.append('start_date', filters.start_date)
      if (filters?.end_date) params.append('end_date', filters.end_date)
      if (filters?.reference_id) params.append('reference_id', filters.reference_id)

      const queryString = params.toString()
      const endpoint = `/api/history/export/csv${queryString ? `?${queryString}` : ''}`
      
      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'}${endpoint}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('auth_token')}`,
        },
      })

      if (!response.ok) {
        throw new Error('Failed to export CSV')
      }

      return response.blob()
    }
  },

  /**
   * Export history to Excel with comprehensive details
   */
  exportToExcel: async (filters?: HistoryFilters): Promise<Blob> => {
    if (isElectron) {
      const excelData = await ipcClient.exportHistoryToExcel(filters)
      // Convert ArrayBuffer to Blob
      return new Blob([excelData], { 
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' 
      })
    } else {
      throw new Error('Excel export is only available in Electron mode')
    }
  },

  /**
   * Export test to PDF
   */
  exportToPDF: async (testId: string): Promise<Blob> => {
    if (isElectron) {
      const pdfData = await ipcClient.exportTestToPDF(testId)
      // Convert string/array buffer to Blob
      if (pdfData instanceof Blob) {
        return pdfData
      }
      return new Blob([pdfData], { type: 'application/pdf' })
    } else {
      const response = await fetch(
        `${import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'}/api/history/export/pdf/${testId}`,
        {
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('auth_token')}`,
          },
        }
      )

      if (!response.ok) {
        throw new Error('Failed to export PDF')
      }

      return response.blob()
    }
  },

}

