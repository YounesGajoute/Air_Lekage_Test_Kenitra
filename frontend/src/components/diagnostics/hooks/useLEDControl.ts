/**
 * Custom hook for LED control functionality
 * Manages LED states and GPIO control
 */

import { useState, useCallback } from 'react'
import { hardwareApi } from '../../../services/hardwareApi'
import type { 
  UseLEDControlReturn, 
  LEDStates, 
  LEDType,
  GPIOConfig 
} from '../types'

/**
 * Hook for managing LED control state and operations
 * 
 * @param gpioPins - GPIO pin configuration
 * @param onError - Callback function for error handling
 * @returns LED control state and functions
 */
export function useLEDControl(
  gpioPins: GPIOConfig,
  onError?: (error: string) => void
): UseLEDControlReturn {
  const [ledStates, setLedStates] = useState<LEDStates>({
    start: false,
    stop: false,
    status: false,
  })

  const [ledLoading, setLedLoading] = useState<Record<string, boolean>>({})

  /**
   * Get GPIO pin number for LED type
   */
  const getLEDPin = useCallback((ledType: LEDType): number => {
    switch (ledType) {
      case 'start':
        return gpioPins.statusLedGreen
      case 'stop':
        return gpioPins.statusLedRed
      case 'status':
        return gpioPins.statusLedYellow
      default:
        return -1
    }
  }, [gpioPins])

  /**
   * Load current LED states from hardware
   */
  const loadLEDStates = useCallback(async (): Promise<void> => {
    try {
      const [greenResult, redResult] = await Promise.all([
        hardwareApi.readDiagnosticGPIOPin(gpioPins.statusLedGreen)
          .catch(() => ({ value: false })),
        hardwareApi.readDiagnosticGPIOPin(gpioPins.statusLedRed)
          .catch(() => ({ value: false })),
      ])
      
      setLedStates({
        start: Boolean(greenResult?.value),
        stop: Boolean(redResult?.value),
        status: false,
      })
    } catch (err: unknown) {
      console.warn('Failed to load LED states:', err)
      // Silently fail - LED states will default to false
    }
  }, [gpioPins])

  /**
   * Toggle LED state
   * 
   * @param ledType - LED type to toggle
   */
  const toggleLED = useCallback(async (ledType: LEDType): Promise<void> => {
    try {
      setLedLoading((prev) => ({ ...prev, [ledType]: true }))

      const pin = getLEDPin(ledType)
      if (pin < 0) {
        throw new Error(`Invalid LED type: ${ledType}`)
      }

      const newState = !ledStates[ledType]
      const result = await hardwareApi.setDiagnosticGPIOPin(pin, newState)
      const isSuccess = result?.status === 'success'
      
      if (isSuccess) {
        setLedStates((prev) => ({ ...prev, [ledType]: !prev[ledType] }))
      } else {
        // Reload LED states to get actual hardware state
        await loadLEDStates()
        throw new Error(result?.message || 'Failed to control LED')
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to control LED'
      onError?.(errorMsg)
      // Reload LED states to reflect actual hardware state
      await loadLEDStates()
    } finally {
      setLedLoading((prev) => ({ ...prev, [ledType]: false }))
    }
  }, [ledStates, getLEDPin, loadLEDStates, onError])

  return {
    ledStates,
    ledLoading,
    toggleLED,
    loadLEDStates,
  }
}

