/**
 * Calibration API Service
 * 
 * API client functions for calibration endpoints
 */

import apiClient from './api'
import ipcClient from './ipcClient'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

export interface ChamberCalibration {
  chamber: number // 0-2
  offset: number // mbar
  last_calibrated: string | null
  calibrated_by: string | null
}

export interface CalibrationHistoryEntry {
  id: number
  chamber: number
  offset: number
  calibration_date: string
  calibrated_by: string
  known_pressure?: number
}

export interface CalibrationResponse {
  status: string
  chambers?: ChamberCalibration[]
  history?: CalibrationHistoryEntry[]
  chamber?: number
  offset?: number
  message?: string
}

export const calibrationApi = {
  /**
   * Get calibration data for all chambers
   */
  getChambers: async (): Promise<ChamberCalibration[]> => {
    if (isElectron) {
      const chambers = await ipcClient.getCalibrationChambers()
      return chambers || []
    } else {
      const response = await apiClient.get<CalibrationResponse>('/api/calibration/chambers')
      return response.chambers || []
    }
  },

  /**
   * Set calibration offset for a chamber
   */
  setChamberOffset: async (chamberId: number, offset: number, knownPressure?: number): Promise<void> => {
    if (isElectron) {
      await ipcClient.setChamberOffset(chamberId, offset, knownPressure)
    } else {
      await apiClient.post(`/api/calibration/chambers/${chamberId}/offset`, {
        offset,
        known_pressure: knownPressure,
      })
    }
  },

  /**
   * Get calibration history
   */
  getHistory: async (limit?: number, chamber?: number): Promise<CalibrationHistoryEntry[]> => {
    if (isElectron) {
      const history = await ipcClient.getCalibrationHistory(limit, chamber)
      return history || []
    } else {
      const params = new URLSearchParams()
      if (limit) params.append('limit', limit.toString())
      if (chamber !== undefined) params.append('chamber', chamber.toString())

      const queryString = params.toString()
      const endpoint = `/api/calibration/history${queryString ? `?${queryString}` : ''}`
      
      const response = await apiClient.get<CalibrationResponse>(endpoint)
      return response.history || []
    }
  },
}

