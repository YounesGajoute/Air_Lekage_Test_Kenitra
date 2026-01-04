/**
 * Custom hook for error handling
 * Provides consistent error handling across components
 */

import { useCallback } from 'react'
import type { SystemResetAction } from '../types'
import { logError, getUserFriendlyError, createErrorInfo } from '../utils/errorHandling'

export function useErrorHandler(dispatch: React.Dispatch<SystemResetAction>) {
  const handleError = useCallback((error: unknown, context?: string) => {
    logError(error, context)
    
    const friendlyMessage = getUserFriendlyError(error)
    const errorInfo = createErrorInfo(error)
    
    dispatch({ type: 'SET_ERROR', payload: friendlyMessage })
    dispatch({ type: 'SET_LOADING', payload: false })
    
    // Clear error after 5 seconds
    setTimeout(() => {
      dispatch({ type: 'SET_ERROR', payload: null })
    }, 5000)
  }, [dispatch])
  
  return handleError
}

