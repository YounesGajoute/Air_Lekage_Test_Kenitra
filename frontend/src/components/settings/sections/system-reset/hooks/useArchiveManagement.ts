/**
 * Custom hook for archive management operations
 */

import { useCallback } from 'react'
import ipcClient from '../../../../../services/ipcClient'
import type { SystemResetAction } from '../types'
import { useErrorHandler } from './useErrorHandler'
import { MESSAGES } from '../constants/messages'
import { rateLimiter } from '../utils/validation'
import { RATE_LIMIT_CONFIG } from '../constants/defaults'

export function useArchiveManagement(dispatch: React.Dispatch<SystemResetAction>) {
  const handleError = useErrorHandler(dispatch)
  
  const createArchive = useCallback(async () => {
    // Rate limiting
    if (rateLimiter.isRateLimited('archive-create', RATE_LIMIT_CONFIG.archive.maxRequests, RATE_LIMIT_CONFIG.archive.windowMs)) {
      dispatch({ 
        type: 'SET_ERROR', 
        payload: 'Too many archive requests. Please wait a moment and try again.' 
      })
      return
    }
    
    dispatch({ type: 'SET_ARCHIVE_CREATING', payload: true })
    dispatch({ type: 'SET_ERROR', payload: null })
    
    try {
      const result = await ipcClient.createArchive()
      
      if (result.success) {
        dispatch({ type: 'SET_SUCCESS', payload: MESSAGES.ARCHIVE_CREATED })
        setTimeout(() => {
          dispatch({ type: 'SET_SUCCESS', payload: null })
        }, 5000)
      } else {
        handleError(new Error(result.error || MESSAGES.ARCHIVE_CREATE_FAILED), 'archive-create')
      }
    } catch (error) {
      handleError(error, 'archive-create')
    } finally {
      dispatch({ type: 'SET_ARCHIVE_CREATING', payload: false })
    }
  }, [dispatch, handleError])
  
  const exportArchiveToUSB = useCallback(async (usbPath: string) => {
    dispatch({ type: 'SET_ARCHIVE_EXPORTING', payload: true })
    dispatch({ type: 'SET_ERROR', payload: null })
    
    try {
      const result = await ipcClient.exportArchiveToUSB(usbPath)
      
      if (result.success) {
        dispatch({ type: 'SET_SUCCESS', payload: MESSAGES.ARCHIVE_EXPORTED })
        setTimeout(() => {
          dispatch({ type: 'SET_SUCCESS', payload: null })
        }, 5000)
      } else {
        handleError(new Error(result.error || MESSAGES.ARCHIVE_EXPORT_FAILED), 'archive-export')
      }
    } catch (error) {
      handleError(error, 'archive-export')
    } finally {
      dispatch({ type: 'SET_ARCHIVE_EXPORTING', payload: false })
    }
  }, [dispatch, handleError])
  
  const restoreArchive = useCallback(async (filePath: string) => {
    dispatch({ type: 'SET_ARCHIVE_RESTORING', payload: true })
    dispatch({ type: 'SET_ERROR', payload: null })
    dispatch({ type: 'CLOSE_MODAL', payload: 'showRestoreConfirmation' })
    
    try {
      const result = await ipcClient.systemUpdateFromUSB('', filePath)
      
      if (result.success) {
        dispatch({ type: 'SET_SUCCESS', payload: MESSAGES.ARCHIVE_RESTORED })
        setTimeout(() => {
          dispatch({ type: 'SET_SUCCESS', payload: null })
        }, 5000)
      } else {
        handleError(new Error(result.error || MESSAGES.ARCHIVE_RESTORE_FAILED), 'archive-restore')
      }
    } catch (error) {
      handleError(error, 'archive-restore')
    } finally {
      dispatch({ type: 'SET_ARCHIVE_RESTORING', payload: false })
    }
  }, [dispatch, handleError])
  
  return {
    createArchive,
    exportArchiveToUSB,
    restoreArchive,
  }
}

