/**
 * Custom hook for pressure monitoring functionality
 * Manages pressure sensor readings, polling, and error handling
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import { hardwareApi } from '../../../services/hardwareApi'
import { CHAMBER_COUNT } from '../../../constants/chamberCount'
import { 
  PRESSURE_POLL_INTERVAL, 
  ADC_CHANNEL_READ_DELAY,
  PRESSURE_STATUS 
} from '../constants'
import { 
  getADCChannelForChamber, 
  isHardwareUnavailableError, 
  extractPressureValue,
  isValidPressure,
  delay
} from '../utils'
import type { 
  UsePressureMonitoringReturn, 
  PressureStatus,
  PressureReadingResult
} from '../types'

/**
 * Hook for managing pressure monitoring state and operations
 * 
 * @param onError - Callback function for error handling
 * @returns Pressure monitoring state and functions
 */
export function usePressureMonitoring(
  onError?: (error: string) => void
): UsePressureMonitoringReturn {
  const [pressures, setPressures] = useState<number[]>(Array(CHAMBER_COUNT).fill(0))
  const [pressureStatus, setPressureStatus] = useState<PressureStatus>(PRESSURE_STATUS.IDLE)
  const [pressureMonitoring, setPressureMonitoring] = useState(false)
  const [pressureLoading, setPressureLoading] = useState(false)
  const [pressureErrors, setPressureErrors] = useState<Record<number, string>>({})

  const pressureIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const pressuresRef = useRef<number[]>(Array(CHAMBER_COUNT).fill(0))

  // Keep pressuresRef in sync with pressures state
  useEffect(() => {
    pressuresRef.current = pressures
  }, [pressures])

  /**
   * Load pressure readings for all chambers
   * Reads sequentially to avoid race conditions with shared ADC hardware
   */
  const loadPressures = useCallback(async (): Promise<void> => {
    if (pressureLoading) return
    
    try {
      setPressureLoading(true)
      
      if (!pressureMonitoring) {
        setPressureStatus(PRESSURE_STATUS.READING)
      }
      
      const results: PressureReadingResult[] = []
      
      // Read each chamber sequentially to avoid ADC conflicts
      for (let i = 0; i < CHAMBER_COUNT; i++) {
        try {
          const adcChannel = getADCChannelForChamber(i)
          
          // Small delay between channel reads to allow ADC to settle
          if (i > 0) {
            await delay(ADC_CHANNEL_READ_DELAY)
          }
          
          const reading = await hardwareApi.getDiagnosticChamberPressure(adcChannel)
          
          // Check for error in response
          if (reading && typeof reading === 'object' && 'error' in reading && reading.error) {
            throw new Error(String(reading.error))
          }
          
          // Check if sensor is not available
          if (reading && typeof reading === 'object' && 'available' in reading && reading.available === false) {
            results.push({ 
              chamber: i, 
              pressure: 0, 
              success: false, 
              error: 'Hardware Unavailable' 
            })
            continue
          }
          
          // Extract pressure value from various possible response structures
          const pressure = extractPressureValue(reading)
          
          // Validate pressure value
          if (!isValidPressure(pressure)) {
            throw new Error('Invalid pressure value')
          }
          
          // Clear error for this chamber
          setPressureErrors((prev) => {
            const updated = { ...prev }
            delete updated[i]
            return updated
          })
          
          results.push({ chamber: i, pressure, success: true })
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : String(err)
          
          // Handle hardware unavailable errors gracefully
          if (isHardwareUnavailableError(errorMsg)) {
            results.push({ 
              chamber: i, 
              pressure: 0, 
              success: false, 
              error: 'Hardware Unavailable' 
            })
            continue
          }
          
          // Store error for this chamber
          const adcChannel = getADCChannelForChamber(i)
          const detailedError = `Chamber ${i + 1} (ADC A${adcChannel}): ${errorMsg}`
          setPressureErrors((prev) => ({
            ...prev,
            [i]: detailedError,
          }))
          
          results.push({ chamber: i, pressure: 0, success: false, error: errorMsg })
        }
      }
      
      // Update pressures array
      const newPressures = results.map((r) => r.pressure)
      setPressures(newPressures)
      pressuresRef.current = newPressures
      
      // Determine overall status
      const successCount = results.filter((r) => r.success).length
      
      if (successCount === CHAMBER_COUNT) {
        setPressureStatus(PRESSURE_STATUS.CONNECTED)
      } else if (successCount > 0) {
        setPressureStatus(`${PRESSURE_STATUS.PARTIAL} (${successCount}/${CHAMBER_COUNT})` as PressureStatus)
      } else {
        const allUnavailable = results.every((r) => r.error === 'Hardware Unavailable')
        setPressureStatus(
          allUnavailable 
            ? PRESSURE_STATUS.HARDWARE_UNAVAILABLE 
            : PRESSURE_STATUS.ERROR
        )
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      
      if (isHardwareUnavailableError(errorMsg)) {
        setPressureStatus(PRESSURE_STATUS.HARDWARE_UNAVAILABLE)
      } else {
        setPressureStatus(PRESSURE_STATUS.ERROR)
        onError?.(errorMsg)
      }
    } finally {
      setPressureLoading(false)
    }
  }, [pressureLoading, pressureMonitoring, onError])

  /**
   * Start pressure monitoring with polling interval
   */
  const startMonitoring = useCallback((): void => {
    if (pressureIntervalRef.current || pressureMonitoring) return
    
    setPressureMonitoring(true)
    setPressureErrors({})
    loadPressures()
    
    pressureIntervalRef.current = setInterval(() => {
      loadPressures()
    }, PRESSURE_POLL_INTERVAL)
  }, [pressureMonitoring, loadPressures])

  /**
   * Stop pressure monitoring and clear interval
   */
  const stopMonitoring = useCallback((): void => {
    if (pressureIntervalRef.current) {
      clearInterval(pressureIntervalRef.current)
      pressureIntervalRef.current = null
    }
    setPressureMonitoring(false)
    setPressureStatus(PRESSURE_STATUS.IDLE)
  }, [])

  // Cleanup interval on unmount
  useEffect(() => {
    return () => {
      if (pressureIntervalRef.current) {
        clearInterval(pressureIntervalRef.current)
      }
    }
  }, [])

  return {
    pressures,
    pressureStatus,
    pressureMonitoring,
    pressureLoading,
    pressureErrors,
    startMonitoring,
    stopMonitoring,
    loadPressures,
  }
}

