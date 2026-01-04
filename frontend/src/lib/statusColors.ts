/**
 * Centralized status color calculation utilities
 * Provides consistent color schemes for test states
 */
import { colors } from './colors'
import type { TestState } from '../types/test.types'

export interface StatusColors {
  bg: string
  border: string
  text: string
}

/**
 * Get status colors based on test state
 * Returns background, border, and text colors appropriate for the current state
 */
export function getStatusColors(testState: TestState): StatusColors {
  switch (testState) {
    case 'IDLE':
      return {
        bg: colors.statusBg,
        border: colors.statusBorder,
        text: colors.statusText,
      }
    
    case 'FILLING':
    case 'REGULATING':
    case 'STABILIZING':
    case 'TESTING':
      return {
        bg: colors.primary,
        border: colors.primaryDark,
        text: 'white',
      }
    
    case 'EMPTYING':
      return {
        bg: '#FFA500',
        border: '#FF8C00',
        text: 'white',
      }
    
    case 'ERROR':
      return {
        bg: colors.error,
        border: colors.errorDark,
        text: 'white',
      }
    
    default:
      return {
        bg: colors.statusBg,
        border: colors.statusBorder,
        text: colors.statusText,
      }
  }
}

/**
 * Get background color for status control
 * May override default colors for specific states
 */
export function getStatusBackgroundColor(testState: TestState, defaultBg?: string): string {
  switch (testState) {
    case 'ERROR':
      return colors.error
    case 'EMPTYING':
      return '#FFA500'
    default:
      return defaultBg || colors.statusBg
  }
}

/**
 * Get border color for status control
 */
export function getStatusBorderColor(testState: TestState, defaultBorder?: string): string {
  switch (testState) {
    case 'ERROR':
      return colors.errorDark
    case 'EMPTYING':
      return '#FF8C00'
    default:
      return defaultBorder || colors.statusBorder
  }
}

