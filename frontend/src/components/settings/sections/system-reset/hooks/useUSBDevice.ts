/**
 * Custom hook for USB device management
 * Handles USB device monitoring with proper cleanup
 */

import { useEffect, useCallback } from 'react'
import type { SystemResetAction } from '../types'

export function useUSBDevice(dispatch: React.Dispatch<SystemResetAction>) {
  // Monitor USB status changes
  useEffect(() => {
    // TODO: Implement USB device monitoring via IPC events
    // This should subscribe to USB status updates from the main process
    
    const handleUSBConnect = () => {
      dispatch({ type: 'SET_USB_CONNECTED', payload: true })
    }
    
    const handleUSBDisconnect = () => {
      dispatch({ type: 'SET_USB_CONNECTED', payload: false })
      dispatch({ type: 'SET_USB_DEVICES', payload: [] })
      dispatch({ type: 'SET_USB_SELECTED_PATH', payload: null })
    }
    
    // TODO: Register IPC event listeners
    // ipcClient.on('usb-connected', handleUSBConnect)
    // ipcClient.on('usb-disconnected', handleUSBDisconnect)
    
    // CRITICAL: Cleanup listeners to prevent memory leaks
    return () => {
      // TODO: Unregister IPC event listeners
      // ipcClient.off('usb-connected', handleUSBConnect)
      // ipcClient.off('usb-disconnected', handleUSBDisconnect)
    }
  }, [dispatch])
  
  const loadUSBDevices = useCallback(async () => {
    try {
      // TODO: Implement USB device list fetching from IPC
      // const devices = await ipcClient.getUSBDevices()
      // dispatch({ type: 'SET_USB_DEVICES', payload: devices })
      
      // Placeholder for now
      dispatch({ type: 'SET_USB_DEVICES', payload: [] })
    } catch (error) {
      console.error('Failed to load USB devices:', error)
    }
  }, [dispatch])
  
  return {
    loadUSBDevices,
  }
}

