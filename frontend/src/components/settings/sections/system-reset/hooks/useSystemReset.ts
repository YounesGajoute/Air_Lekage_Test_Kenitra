/**
 * Custom hook for system reset operations
 * Extracts business logic from component
 */

import { useCallback } from 'react'
import ipcClient from '../../../../../services/ipcClient'
import type { SystemResetAction, ResetOptions } from '../types'
import { validateResetOptions } from '../utils/validation'
import { useErrorHandler } from './useErrorHandler'
import { MESSAGES } from '../constants/messages'
import { rateLimiter } from '../utils/validation'
import { RATE_LIMIT_CONFIG } from '../constants/defaults'

export function useSystemReset(dispatch: React.Dispatch<SystemResetAction>) {
  const handleError = useErrorHandler(dispatch)
  
  const executeReset = useCallback(async (options: ResetOptions) => {
    // Rate limiting
    if (rateLimiter.isRateLimited('system-reset', RATE_LIMIT_CONFIG.reset.maxRequests, RATE_LIMIT_CONFIG.reset.windowMs)) {
      dispatch({ 
        type: 'SET_ERROR', 
        payload: 'Too many reset requests. Please wait a moment and try again.' 
      })
      return
    }
    
    // Validate options
    const validation = validateResetOptions(options)
    if (!validation.valid) {
      dispatch({ 
        type: 'SET_ERROR', 
        payload: validation.errors.join(', ') 
      })
      return
    }
    
    dispatch({ type: 'SET_LOADING', payload: true })
    dispatch({ type: 'SET_ERROR', payload: null })
    dispatch({ type: 'SET_SUCCESS', payload: null })
    dispatch({ type: 'SET_RESET_OUTPUT', payload: '' })
    dispatch({ type: 'CLOSE_MODAL', payload: 'showConfirmation' })
    
    try {
      const result = await ipcClient.systemReset(options)
      
      if (result.success) {
        dispatch({
          type: 'SET_RESET_RESULT',
          payload: {
            success: true,
            output: result.output || MESSAGES.RESET_SUCCESS,
            backupPath: result.backupPath,
            clearedCategories: result.clearedCategories,
          }
        })
        dispatch({ type: 'SET_RESET_OUTPUT', payload: result.output || MESSAGES.RESET_SUCCESS })
        dispatch({ type: 'SET_SUCCESS', payload: MESSAGES.RESET_SUCCESS })
        
        // Clear success message after 5 seconds
        setTimeout(() => {
          dispatch({ type: 'SET_SUCCESS', payload: null })
        }, 5000)
      } else {
        dispatch({
          type: 'SET_RESET_RESULT',
          payload: {
            success: false,
            output: result.output || '',
            error: result.error || MESSAGES.RESET_FAILED,
          }
        })
        dispatch({ type: 'SET_RESET_OUTPUT', payload: result.output || '' })
        handleError(new Error(result.error || MESSAGES.RESET_FAILED), 'system-reset')
      }
    } catch (error) {
      handleError(error, 'system-reset')
    } finally {
      dispatch({ type: 'SET_LOADING', payload: false })
    }
  }, [dispatch, handleError])
  
  return { executeReset }
}

