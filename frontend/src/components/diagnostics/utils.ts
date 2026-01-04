/**
 * Utility functions for Diagnostics components
 * Shared helper functions used across diagnostics components
 */

import { ADC_CHANNEL_MAP } from './constants'
import type { ChamberIndex, ADCChannel } from './types'

/**
 * Map chamber index to ADC channel
 * Chamber 0 (index 0) → A0 (channel 0)
 * Chamber 1 (index 1) → A1 (channel 1)
 * Chamber 2 (index 2) → A2 (channel 2)
 * 
 * @param chamberIndex - Zero-based chamber index
 * @returns ADC channel number
 */
export function getADCChannelForChamber(chamberIndex: ChamberIndex): ADCChannel {
  if (chamberIndex >= 0 && chamberIndex < ADC_CHANNEL_MAP.length) {
    return ADC_CHANNEL_MAP[chamberIndex]
  }
  // Fallback: log warning and return 0 for safety
  console.warn(`[Pressure Sensor] Invalid chamber index ${chamberIndex}, defaulting to A0`)
  return 0
}

/**
 * Check if an error message indicates hardware unavailable (503 errors)
 * 
 * @param errorMsg - Error message to check
 * @returns True if error indicates hardware unavailable
 */
export function isHardwareUnavailableError(errorMsg: string): boolean {
  return (
    errorMsg.includes('503') ||
    errorMsg.includes('Service Unavailable') ||
    errorMsg.includes('not available') ||
    errorMsg.includes('Hardware Unavailable') ||
    errorMsg.includes('not initialized')
  )
}

/**
 * Extract pressure value from various possible response structures
 * Handles different API response formats
 * 
 * @param reading - Pressure reading response object
 * @returns Extracted pressure value or undefined
 */
export function extractPressureValue(reading: unknown): number | undefined {
  if (!reading || typeof reading !== 'object') {
    return undefined
  }

  const readingObj = reading as Record<string, unknown>

  // Try different possible field names
  if (typeof readingObj.pressure === 'number') {
    return readingObj.pressure
  }
  if (typeof readingObj.value === 'number') {
    return readingObj.value
  }
  if (typeof readingObj.reading === 'number') {
    return readingObj.reading
  }

  return undefined
}

/**
 * Validate pressure value is a valid number
 * 
 * @param pressure - Pressure value to validate
 * @returns True if pressure is valid
 */
export function isValidPressure(pressure: unknown): pressure is number {
  return (
    typeof pressure === 'number' &&
    isFinite(pressure) &&
    !isNaN(pressure)
  )
}

/**
 * Create a valve test key for tracking loading state
 * 
 * @param chamber - Chamber index
 * @param valveType - Valve type (inlet or outlet)
 * @returns Unique key string
 */
export function createValveKey(chamber: number, valveType: 'inlet' | 'outlet'): string {
  return `${chamber}-${valveType}`
}

/**
 * Delay function using Promise
 * 
 * @param ms - Milliseconds to delay
 * @returns Promise that resolves after delay
 */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

