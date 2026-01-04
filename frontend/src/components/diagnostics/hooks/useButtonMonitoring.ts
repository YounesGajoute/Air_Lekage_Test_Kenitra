/**
 * Custom hook for button monitoring functionality
 * Manages button state polling and monitoring
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import { hardwareApi } from '../../../services/hardwareApi'
import { BUTTON_POLL_INTERVAL, BUTTON_STATE } from '../constants'
import type { 
  UseButtonMonitoringReturn, 
  ButtonStates,
  GPIOConfig 
} from '../types'

/**
 * Hook for managing button monitoring state and operations
 * 
 * @param gpioPins - GPIO pin configuration
 * @param onError - Callback function for error handling
 * @returns Button monitoring state and functions
 */
export function useButtonMonitoring(
  gpioPins: GPIOConfig,
  onError?: (error: string) => void
): UseButtonMonitoringReturn {
  const [buttonStates, setButtonStates] = useState<ButtonStates>({
    start: BUTTON_STATE.RELEASED,
    stop: BUTTON_STATE.RELEASED,
  })

  const [buttonMonitoring, setButtonMonitoring] = useState(false)
  const buttonMonitoringIntervalRef = useRef<NodeJS.Timeout | null>(null)

  /**
   * Start button monitoring with polling interval
   */
  const startMonitoring = useCallback(async (): Promise<void> => {
    try {
      setButtonMonitoring(true)

      // Read initial states
      const [startResponse, stopResponse] = await Promise.all([
        hardwareApi.readGPIOPin(gpioPins.startButton),
        hardwareApi.readGPIOPin(gpioPins.stopButton),
      ])

      setButtonStates({
        start: startResponse.value ? BUTTON_STATE.PRESSED : BUTTON_STATE.RELEASED,
        stop: stopResponse.value ? BUTTON_STATE.PRESSED : BUTTON_STATE.RELEASED,
      })

      // Clear any existing interval
      if (buttonMonitoringIntervalRef.current) {
        clearInterval(buttonMonitoringIntervalRef.current)
      }

      // Start monitoring loop
      buttonMonitoringIntervalRef.current = setInterval(async () => {
        try {
          const [startRes, stopRes] = await Promise.all([
            hardwareApi.readDiagnosticGPIOPin(gpioPins.startButton),
            hardwareApi.readDiagnosticGPIOPin(gpioPins.stopButton),
          ])

          setButtonStates({
            start: startRes.value ? BUTTON_STATE.PRESSED : BUTTON_STATE.RELEASED,
            stop: stopRes.value ? BUTTON_STATE.PRESSED : BUTTON_STATE.RELEASED,
          })
        } catch (err: unknown) {
          console.error('Error monitoring buttons:', err)
        }
      }, BUTTON_POLL_INTERVAL)
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to start button monitoring'
      onError?.(errorMsg)
      setButtonMonitoring(false)
    }
  }, [gpioPins, onError])

  /**
   * Stop button monitoring and clear interval
   */
  const stopMonitoring = useCallback((): void => {
    if (buttonMonitoringIntervalRef.current) {
      clearInterval(buttonMonitoringIntervalRef.current)
      buttonMonitoringIntervalRef.current = null
    }
    setButtonMonitoring(false)
  }, [])

  // Cleanup interval on unmount
  useEffect(() => {
    return () => {
      if (buttonMonitoringIntervalRef.current) {
        clearInterval(buttonMonitoringIntervalRef.current)
      }
    }
  }, [])

  return {
    buttonStates,
    buttonMonitoring,
    startMonitoring,
    stopMonitoring,
  }
}

