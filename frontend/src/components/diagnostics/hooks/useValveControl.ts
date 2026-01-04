/**
 * Custom hook for valve control functionality
 * Manages valve states, testing, and loading states
 */

import { useState, useCallback } from 'react'
import { hardwareApi } from '../../../services/hardwareApi'
import { CHAMBER_COUNT } from '../../../constants/chamberCount'
import { VALVE_TEST_DURATION } from '../constants'
import { createValveKey } from '../utils'
import type { 
  UseValveControlReturn, 
  ValveStates, 
  ValveType 
} from '../types'

/**
 * Hook for managing valve control state and operations
 * 
 * @param onError - Callback function for error handling
 * @returns Valve control state and functions
 */
export function useValveControl(
  onError?: (error: string) => void
): UseValveControlReturn {
  const [valveStates, setValveStates] = useState<ValveStates>({
    inlet: Array(CHAMBER_COUNT).fill(false),
    outlet: Array(CHAMBER_COUNT).fill(false),
    empty: Array(CHAMBER_COUNT).fill(false),
  })

  const [valveLoading, setValveLoading] = useState<Record<string, boolean>>({})
  const [testingValve, setTestingValve] = useState<string | null>(null)

  /**
   * Load current valve status from hardware
   */
  const loadValveStatus = useCallback(async (): Promise<void> => {
    try {
      const response = await hardwareApi.getDiagnosticValveStatus()
      
      if (response?.valves && 
          Array.isArray(response.valves.inlet) && 
          Array.isArray(response.valves.outlet) && 
          Array.isArray(response.valves.empty)) {
        setValveStates(response.valves)
      } else {
        // Reset to default state if response structure is invalid
        setValveStates({
          inlet: Array(CHAMBER_COUNT).fill(false),
          outlet: Array(CHAMBER_COUNT).fill(false),
          empty: Array(CHAMBER_COUNT).fill(false),
        })
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      
      // Silently handle hardware unavailable errors (expected in development)
      if (!errorMsg.includes('503') && 
          !errorMsg.includes('Service Unavailable') && 
          !errorMsg.includes('not available')) {
        const message = `Failed to load valve status: ${errorMsg}`
        console.error(message)
        onError?.(message)
      }
    }
  }, [onError])

  /**
   * Test a valve by opening and closing it
   * 
   * @param chamber - Chamber index (0-based)
   * @param valveType - Valve type (inlet or outlet)
   */
  const testValve = useCallback(async (
    chamber: number,
    valveType: ValveType
  ): Promise<void> => {
    const key = createValveKey(chamber, valveType)
    setTestingValve(key)

    try {
      setValveLoading((prev) => ({ ...prev, [key]: true }))

      // Open the valve
      await hardwareApi.controlDiagnosticValve(chamber, valveType, true)
      
      setValveStates((prev) => ({
        ...prev,
        [valveType]: (prev[valveType] && Array.isArray(prev[valveType]))
          ? prev[valveType].map((v, i) => (i === chamber ? true : v))
          : Array(CHAMBER_COUNT).fill(false).map((v, i) => (i === chamber ? true : v)),
      }))

      // Wait for test duration
      await new Promise((resolve) => setTimeout(resolve, VALVE_TEST_DURATION))

      // Close the valve
      await hardwareApi.controlDiagnosticValve(chamber, valveType, false)
      
      setValveStates((prev) => ({
        ...prev,
        [valveType]: (prev[valveType] && Array.isArray(prev[valveType]))
          ? prev[valveType].map((v, i) => (i === chamber ? false : v))
          : Array(CHAMBER_COUNT).fill(false),
      }))

      // Reload valve status to ensure sync
      await loadValveStatus()
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to test valve'
      onError?.(errorMsg)
    } finally {
      setValveLoading((prev) => ({ ...prev, [key]: false }))
      setTestingValve(null)
    }
  }, [loadValveStatus, onError])

  return {
    valveStates,
    valveLoading,
    testingValve,
    testValve,
    loadValveStatus,
  }
}

