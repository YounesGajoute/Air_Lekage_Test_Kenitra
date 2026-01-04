import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChamberGauge } from './ChamberGauge'
import { BarcodeScanner } from './BarcodeScanner'
import { StatusControl } from './StatusControl'
import { ErrorHighlight } from './ErrorHighlight'
import { colors } from '../../lib/colors'
import type { Reference } from '../../types/reference.types'
import type { TestMode, TestState, ChamberState } from '../../types/test.types'
import { testApi } from '../../services/testApi'
import { referenceApi } from '../../services/referenceApi'
import { settingsApi } from '../../services/settingsApi'
import { hardwareApi } from '../../services/hardwareApi'
import ipcEvents from '../../services/ipcEvents'
import { useAuth } from '../../hooks/useAuth'
import { useSystemSettings } from '../../contexts/SystemSettingsContext'
import { mapStateToTestState } from '../../lib/testState'
import { getStatusColors } from '../../lib/statusColors'
import { Dialog, DialogContent, DialogHeader, DialogDescription } from '../ui/dialog'

// Use IPC events for real-time updates
const eventClient = ipcEvents

const TEST_MODE_CARD_HEIGHT = 240
const OP_STATE_LOG_THROTTLE_MS = 10000 // Only log EtherCAT OP state confirmation once every 10 seconds

export default function MainView() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { systemSettings, chamberCount, refresh: refreshSystemSettings } = useSystemSettings()
  const location = useLocation()
  const [testMode, setTestMode] = useState<TestMode>('reference')
  const [reference, setReference] = useState<Reference | null>(null)
  const [currentReferenceId, setCurrentReferenceId] = useState<string | null>(null)
  const [chambers, setChambers] = useState<ChamberState[]>([])
  const [manualChamberConfigs, setManualChamberConfigs] = useState<ChamberState[] | null>(null)
  const DEFAULT_STATUS_MESSAGE = t('status.systemReady')
  const MODE_CHANGE_REFERENCE_MESSAGE = t('status.modeChanged')
  const MANUAL_MODE_REFERENCE_MESSAGE = t('status.referenceCleared')
  const TEST_FINISHED_REFERENCE_MESSAGE = t('status.testFinished')
  const [statusMessage, setStatusMessage] = useState(DEFAULT_STATUS_MESSAGE)
  const [isRunning, setIsRunning] = useState(false)
  const [testState, setTestState] = useState<TestState>('IDLE')
  const [displayTestState, setDisplayTestState] = useState<TestState>('IDLE')
  const [elapsedTime, setElapsedTime] = useState(0)
  const [, setIsScanning] = useState(false)
  const testStartTimeRef = useRef<number | null>(null)
  const currentBarcodeRef = useRef<string | null>(null)
  const currentCounterRef = useRef<number | null>(null)
  const lastUpdateRef = useRef<number>(0) // Track last update to prevent race conditions
  const isStartingRef = useRef<boolean>(false) // Prevent multiple simultaneous start calls
  const statusResetTimeoutRef = useRef<number | null>(null)
  const referenceLoadTimeoutRef = useRef<number | null>(null)
  const referenceRef = useRef<Reference | null>(null)
  const currentReferenceIdRef = useRef<string | null>(null)
  const testStateRef = useRef<TestState>('IDLE')
  const previousTestStateRef = useRef<TestState>('IDLE')
  const testingPhaseStartElapsedRef = useRef<number | null>(null)
  const lastElapsedSecRef = useRef<number>(0)
  const testModeRef = useRef<TestMode>(testMode)
  const lastLoggedTestModeChangeRef = useRef<string | null>(null) // Track last logged test mode change
  const chamberSettingsLoadedRef = useRef<boolean>(false) // Track if chamber settings have been loaded in this cycle
  const testModeAppliedFromSettingsRef = useRef<boolean>(false) // Track if test mode has been applied from settings (prevents duplicate application)
  const lastOPStateLogRef = useRef<number>(0) // Track last EtherCAT OP state log time to prevent duplicate logs
  
  // Error configuration state
  const [errorConfig, setErrorConfig] = useState<any>(null)
  
  // Error queue system - show errors one at a time, user must dismiss to see next
  interface ErrorItem {
    message: string
    timestamp: number
    id: string
  }
  const [errorQueue, setErrorQueue] = useState<ErrorItem[]>([])
  const [currentErrorIndex, setCurrentErrorIndex] = useState<number>(0)
  const [errorDismissed, setErrorDismissed] = useState(false)
  const lastErrorRef = useRef<string>('') // Track last error to reset dismissed state on new error
  const actualErrorMessageRef = useRef<string>('') // Store the actual error message even after statusMessage is reset
  const lastExtractedErrorsRef = useRef<string[]>([]) // Track last extracted errors to prevent re-processing
  const lastExtractedErrorKeywordsRef = useRef<string[]>([]) // Track error keywords from last extraction to detect redundancy across messages
  const dismissedErrorsRef = useRef<Set<string>>(new Set()) // Track dismissed errors by normalized message to prevent re-adding

  // Normalize error messages to detect semantically equivalent errors
  // This prevents treating "Fill timeout: Chambers 2 failed" and "Fill phase error: Fill timeout exceeded (30s) for chambers: 2" as different
  // Extracted to component level so it can be accessed by both useEffect (extractErrorsFromIPC) and useCallback (handleErrorDismiss)
  const normalizeError = useCallback((error: string): string => {
    const lower = error.toLowerCase()
    
    // Normalize fill timeout errors
    if (lower.includes('fill') && lower.includes('timeout')) {
      // Extract chamber number if present
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/)
      const chamber = chamberMatch ? chamberMatch[1] : ''
      return `fill_timeout_${chamber}`
    }
    
    // Normalize regulation timeout errors
    if (lower.includes('regulation') && lower.includes('timeout')) {
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/)
      const chamber = chamberMatch ? chamberMatch[1] : ''
      return `regulation_timeout_${chamber}`
    }
    
    // Normalize emptying timeout errors
    if (lower.includes('emptying') && lower.includes('timeout')) {
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/)
      const chamber = chamberMatch ? chamberMatch[1] : ''
      return `emptying_timeout_${chamber}`
    }
    
    // Normalize stability errors
    if (lower.includes('stability')) {
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/)
      const chamber = chamberMatch ? chamberMatch[1] : ''
      return `stability_${chamber}`
    }
    
    // Normalize pressure below threshold errors
    if (lower.includes('pressure') && lower.includes('below')) {
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/)
      const chamber = chamberMatch ? chamberMatch[1] : ''
      return `pressure_below_${chamber}`
    }
    
    // For other errors, use a hash of the normalized message
    return error.toLowerCase().replace(/\s+/g, '_').replace(/[^\w_]/g, '')
  }, [])

  useEffect(() => {
    referenceRef.current = reference
  }, [reference])

  useEffect(() => {
    currentReferenceIdRef.current = currentReferenceId
  }, [currentReferenceId])

  useEffect(() => {
    testStateRef.current = testState
  }, [testState])

  useEffect(() => {
    testModeRef.current = testMode
  }, [testMode])

  // Helper function to get status message - shows "Error occurs" if there are errors, otherwise default message
  // Note: Error details are shown ONLY in ErrorHighlight, not in StatusControl
  // CRITICAL: Use displayTestState instead of testState to reflect user-dismissed errors
  // When errors are dismissed, displayTestState is set to IDLE, so status should clear
  const getStatusMessage = useCallback(() => {
    // Check if there are errors in the queue (primary check)
    // If error queue is empty and errorDismissed is true, don't show error status
    if (errorQueue.length > 0 && !errorDismissed) {
      // Return only "Error occurs" - error details are shown in ErrorHighlight only
      return t('status.errorOccurs')
    }
    // Check if display test state is ERROR - use displayTestState to reflect user-dismissed state
    // displayTestState is set to IDLE when errors are dismissed, so this will clear the error status
    if (displayTestState === 'ERROR' && !errorDismissed) {
      return t('status.errorOccurs')
    }
    // No errors or errors dismissed, return default message
    return DEFAULT_STATUS_MESSAGE
  }, [errorQueue.length, displayTestState, errorDismissed, t, DEFAULT_STATUS_MESSAGE])

  // Connect to IPC event source immediately - don't wait for other initialization
  useEffect(() => {
    // Connect to IPC event source as early as possible
    eventClient.connect().catch(console.error)
    
    // Subscribe to events (consolidated - test_status includes pressure data)
    eventClient.subscribe(['time', 'test_status', 'settings_update'])
  }, []) // Run only once on mount

  // Check for hardware initialization errors on startup (e.g., EtherCAT, UART, GPIO, Pressure sensor initialization failures)
  useEffect(() => {
    let isMounted = true
    const checkHardwareErrors = async () => {
      try {
        // Check both GPIO/UART/EtherCAT errors and pressure sensor errors
        const [gpioErrorState, pressureErrorState] = await Promise.all([
          hardwareApi.getGPIOErrorState().catch((err) => {
            console.error('[MainView] Error getting GPIO error state:', err)
            return null
          }),
          hardwareApi.getPressureSensorErrorState().catch((err) => {
            console.error('[MainView] Error getting pressure sensor error state:', err)
            return null
          })
        ])
        if (!isMounted) return
        
        if (import.meta.env.DEV) {
          console.log('[MainView] Hardware error check result:', {
            gpioErrorState,
            pressureErrorState
          })
        }
        
        // Check GPIO/UART/EtherCAT initialization errors
        // CRITICAL: Only report errors if hardware is truly not initialized (isInitialized === false)
        // This prevents stale error messages from being shown when hardware is actually available
        // When EtherCAT is in OP state: isInitialized=true, connectionHealthy=true, hasErrors=false
        // So this condition will be false and no errors will be added to the queue
        
        // Debug logging for EtherCAT OP state detection (works in both dev and production)
        // Throttle OP state confirmation logs to prevent duplicates during startup/periodic checks
        if (gpioErrorState && gpioErrorState.library === 'ethercat-pysoem') {
          const inOPState = gpioErrorState.isInitialized && gpioErrorState.connectionHealthy && !gpioErrorState.hasErrors
          if (inOPState) {
            // Throttle OP state confirmation logs - only log once every 10 seconds
            const now = Date.now()
            if (now - lastOPStateLogRef.current > OP_STATE_LOG_THROTTLE_MS) {
              lastOPStateLogRef.current = now
              console.log('[MainView] âœ… EtherCAT OP state confirmed:', {
                isInitialized: gpioErrorState.isInitialized,
                connectionHealthy: gpioErrorState.connectionHealthy,
                hasErrors: gpioErrorState.hasErrors,
                pendingCommands: gpioErrorState.pendingCommands,
                status: 'Operational (OP state)'
              })
            }
          } else {
            console.log('[MainView] âš ï¸  EtherCAT not in OP state:', {
              isInitialized: gpioErrorState.isInitialized,
              connectionHealthy: gpioErrorState.connectionHealthy,
              hasErrors: gpioErrorState.hasErrors,
              errorCodes: gpioErrorState.errorCodes,
              lastError: gpioErrorState.lastError?.substring(0, 100)
            })
          }
        }
        
        if (gpioErrorState?.hasErrors && gpioErrorState.errorCodes.length > 0 && !gpioErrorState.isInitialized) {
          const isEtherCATInitError = gpioErrorState.errorCodes.includes('HW_021')
          const isUARTInitError = gpioErrorState.errorCodes.includes('HW_011')
          const isGPIOInitError = gpioErrorState.errorCodes.includes('HW_001')
          
          if (isEtherCATInitError || isUARTInitError || isGPIOInitError) {
            // Determine hardware type and error message
            let hardwareType = 'Hardware'
            let defaultErrorMsg = 'Hardware initialization failed. Please check hardware connection and permissions.'
            
            if (isEtherCATInitError) {
              hardwareType = 'EtherCAT'
              // Use the actual error message from backend if available, otherwise use default
              // The backend error message should already be in the correct format
              defaultErrorMsg = gpioErrorState.lastError || 'EtherCAT initialization failed. Please check hardware connection and permissions.'
            } else if (isUARTInitError) {
              hardwareType = 'UART Arduino'
              defaultErrorMsg = 'UART Arduino initialization failed. Please check serial port connection and permissions.'
            } else if (isGPIOInitError) {
              hardwareType = 'GPIO'
              defaultErrorMsg = 'GPIO initialization failed. Please check GPIO hardware and permissions.'
            }
            
            const errorMsg = gpioErrorState.lastError || defaultErrorMsg
            const errorId = `hardware-init-${hardwareType.toLowerCase()}-${Date.now()}`
            
            // Add to error queue if not already present
            setErrorQueue(prevQueue => {
              // Check if this error is already in the queue
              const exists = prevQueue.some(err => 
                err.message.includes(`${hardwareType} initialization`) ||
                err.message.toLowerCase().includes(hardwareType.toLowerCase())
              )
              if (exists) {
                console.log(`[MainView] ${hardwareType} initialization error already in queue, skipping`)
                return prevQueue
              }
              
              const newError: ErrorItem = {
                message: errorMsg,
                timestamp: Date.now(),
                id: errorId
              }
              
              // Show immediately
              setCurrentErrorIndex(0)
              setErrorDismissed(false)
              
              console.log(`[MainView] âœ… ${hardwareType} initialization error detected on startup - adding to queue:`, errorMsg)
              
              return [newError, ...prevQueue]
            })
          }
        }
        
        // Check pressure sensor initialization errors
        if (pressureErrorState?.hasErrors && pressureErrorState.errorCodes.length > 0) {
          const isPressureInitError = pressureErrorState.errorCodes.includes('HW_003') && !pressureErrorState.isInitialized
          
          if (isPressureInitError) {
            const errorMsg = pressureErrorState.lastError || 'Pressure sensor initialization failed. Please check I2C connection and hardware.'
            const errorId = `hardware-init-pressure-${Date.now()}`
            
            // Add to error queue if not already present
            setErrorQueue(prevQueue => {
              // Check if this error is already in the queue
              const exists = prevQueue.some(err => 
                err.message.includes('Pressure sensor initialization') ||
                err.message.toLowerCase().includes('pressure sensor')
              )
              if (exists) {
                console.log('[MainView] Pressure sensor initialization error already in queue, skipping')
                return prevQueue
              }
              
              const newError: ErrorItem = {
                message: errorMsg,
                timestamp: Date.now(),
                id: errorId
              }
              
              // Show immediately
              setCurrentErrorIndex(0)
              setErrorDismissed(false)
              
              console.log('[MainView] âœ… Pressure sensor initialization error detected on startup - adding to queue:', errorMsg)
              
              return [newError, ...prevQueue]
            })
          }
        }
      } catch (error: any) {
        // Log error in both dev and production for debugging
        console.error('[MainView] Could not check hardware error state on startup:', error)
      }
    }
    
    // Check immediately and also after a delay to allow hardware initialization to complete
    // Check immediately in case hardware initialization is fast
    checkHardwareErrors()
    // Check again after 3 seconds in case hardware initialization takes longer
    const timeout1 = setTimeout(checkHardwareErrors, 3000)
    // Also check periodically to clear stale errors when hardware becomes available
    const interval = setInterval(async () => {
      if (!isMounted) return
      try {
        const [gpioErrorState, pressureErrorState] = await Promise.all([
          hardwareApi.getGPIOErrorState().catch(() => null),
          hardwareApi.getPressureSensorErrorState().catch(() => null)
        ])
        
        // If hardware is now initialized and available, clear related errors from queue
        // CRITICAL: This ensures that when EtherCAT successfully enters OP state, any stale errors are cleared
        if (gpioErrorState && gpioErrorState.isInitialized && !gpioErrorState.hasErrors) {
          // Hardware is operational - log status for debugging
          if (import.meta.env.DEV) {
            console.log('[MainView] ðŸ” Periodic check: Hardware is operational', {
              isInitialized: gpioErrorState.isInitialized,
              hasErrors: gpioErrorState.hasErrors,
              connectionHealthy: gpioErrorState.connectionHealthy,
              library: gpioErrorState.library
            })
          }
          
          setErrorQueue(prevQueue => {
            const filtered = prevQueue.filter(err => {
              const lowerMsg = err.message.toLowerCase()
              // Remove EtherCAT, UART, or GPIO initialization errors if hardware is now available
              const isHardwareInitError = lowerMsg.includes('ethercat initialization') ||
                                        lowerMsg.includes('uart') ||
                                        lowerMsg.includes('arduino initialization') ||
                                        lowerMsg.includes('gpio initialization') ||
                                        lowerMsg.includes('hardware initialization')
              return !isHardwareInitError
            })
            if (filtered.length !== prevQueue.length) {
              const clearedCount = prevQueue.length - filtered.length
              console.log(`[MainView] âœ… Hardware is now available (OP state confirmed) - cleared ${clearedCount} stale initialization error(s) from queue`)
              // If we cleared errors and queue is now empty, reset error dismissed state
              if (filtered.length === 0) {
                setErrorDismissed(false)
                setCurrentErrorIndex(0)
              }
            }
            return filtered
          })
        } else if (gpioErrorState && !gpioErrorState.isInitialized && gpioErrorState.hasErrors) {
          // Hardware has errors and is not initialized - this is expected behavior
          if (import.meta.env.DEV) {
            console.log('[MainView] ðŸ” Periodic check: Hardware has errors', {
              isInitialized: gpioErrorState.isInitialized,
              hasErrors: gpioErrorState.hasErrors,
              errorCodes: gpioErrorState.errorCodes,
              lastError: gpioErrorState.lastError?.substring(0, 100)
            })
          }
        }
        
        // If pressure sensor is now initialized, clear related errors
        if (pressureErrorState && pressureErrorState.isInitialized && !pressureErrorState.hasErrors) {
          setErrorQueue(prevQueue => {
            const filtered = prevQueue.filter(err => {
              const lowerMsg = err.message.toLowerCase()
              return !lowerMsg.includes('pressure sensor initialization')
            })
            if (filtered.length !== prevQueue.length) {
              console.log('[MainView] âœ… Pressure sensor is now available - cleared stale initialization errors from queue')
            }
            return filtered
          })
        }
      } catch (err) {
        // Ignore errors during periodic check
      }
    }, 5000) // Check every 5 seconds
    
    return () => {
      isMounted = false
      clearTimeout(timeout1)
      clearInterval(interval)
    }
  }, []) // Run only once on mount

  // Track if user is on main page
  const isMainPage = location.pathname === '/' || location.pathname === '/#/' || location.pathname === '' || location.pathname === '#/'

  // Track previous isMainPage value to prevent unnecessary IPC calls
  const prevIsMainPageRef = useRef<boolean | undefined>(undefined)

  // Notify backend when user is on/off main page for LED control
  useEffect(() => {
    const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
    
    if (isElectron && window.electronAPI && window.electronAPI.setCurrentPage) {
      // Only call IPC if value actually changed
      if (prevIsMainPageRef.current !== isMainPage) {
        prevIsMainPageRef.current = isMainPage
        // Notify backend about current page
        window.electronAPI.setCurrentPage(isMainPage ? 'main' : 'other')
          .catch((error: any) => {
            console.error('Error notifying backend about current page:', error)
          })
      }
    }

    // Cleanup: notify backend when component unmounts (user leaves main page)
    return () => {
      if (isElectron && window.electronAPI && window.electronAPI.setCurrentPage) {
        window.electronAPI.setCurrentPage('other')
          .catch((error: any) => {
            console.error('Error notifying backend about page change:', error)
          })
      }
    }
  }, [isMainPage]) // Only depend on isMainPage - it already captures location.pathname changes

  // Calculate isStartDisabled to notify backend for LED control
  const isStartDisabled = (systemSettings?.require_login === true && 
    (user?.role === 'NONE' || !user)) ||
    // CRITICAL: Disable START button when there are ANY errors in the queue
    // User must dismiss ALL error messages before starting a new test
    // This ensures the button is disabled whenever there are errors, regardless of dismissal state
    errorQueue.length > 0 ||
    // CRITICAL: Disable START button in reference/sequential modes if reference is not loaded
    // This prevents starting test before loading reference
    ((testMode === 'reference' || testMode === 'sequential') && !currentReferenceId)

  // Track previous isStartDisabled value to prevent unnecessary IPC calls
  const prevStartButtonDisabledRef = useRef<boolean | undefined>(undefined)

  // Notify backend when start button disabled state changes for LED control
  useEffect(() => {
    const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
    
    if (isElectron && window.electronAPI && window.electronAPI.setStartButtonDisabled) {
      // Only call IPC if value actually changed
      // isStartDisabled already captures all dependencies (systemSettings, user, errorQueue.length, testMode, currentReferenceId)
      if (prevStartButtonDisabledRef.current !== isStartDisabled) {
        prevStartButtonDisabledRef.current = isStartDisabled
        // Notify backend about start button disabled state
        // This ensures the green LED is OFF when the UI start button is disabled
        window.electronAPI.setStartButtonDisabled(isStartDisabled)
          .catch((error: any) => {
            console.error('Error notifying backend about start button disabled state:', error)
          })
      }
    }
  }, [isStartDisabled]) // Only depend on isStartDisabled - it already captures all other dependencies

  const resetReferenceState = useCallback((message: string = MODE_CHANGE_REFERENCE_MESSAGE) => {
    let cleared = false

    if (referenceRef.current) {
      referenceRef.current = null
      setReference(null)
      cleared = true
    }

    if (currentReferenceIdRef.current) {
      currentReferenceIdRef.current = null
      setCurrentReferenceId(null)
      cleared = true
    }

    if (currentBarcodeRef.current) {
      currentBarcodeRef.current = null
      cleared = true
    }

    if (currentCounterRef.current !== null) {
      currentCounterRef.current = null
      cleared = true
    }

    if (cleared) {
      localStorage.removeItem('lastReferenceId')
      
      // Notify backend that reference is cleared (for hardware button validation)
      const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
      if (isElectron && window.electronAPI && window.electronAPI.clearLoadedReference) {
        window.electronAPI.clearLoadedReference()
          .catch((error: any) => {
            console.error('Error notifying backend about cleared reference:', error)
          })
      }
      
      const currentTestState = testStateRef.current
      setStatusMessage((prev) => {
        // Don't override more urgent messages (e.g., ERROR) unless it's the default idle message
        const lowerPrev = prev?.toLowerCase?.() || ''
        const lowerDefault = DEFAULT_STATUS_MESSAGE.toLowerCase()
        if (lowerPrev === lowerDefault || prev === DEFAULT_STATUS_MESSAGE || currentTestState === 'IDLE') {
          return message
        }
        return prev
      })
    }
  }, [])

  const applyTestModeChange = useCallback(
    (nextMode: TestMode, context?: string) => {
      setTestMode((currentMode) => {
        if (currentMode !== nextMode) {
          // Only log once per unique mode change to prevent StrictMode duplicate logs
          // StrictMode causes double-invocation within ~100ms, so checking the key is sufficient
          const changeKey = `${currentMode}->${nextMode}:${context || ''}`
          if (context && lastLoggedTestModeChangeRef.current !== changeKey) {
            lastLoggedTestModeChangeRef.current = changeKey
            // Clear the key after a delay to allow for legitimate repeated changes
            setTimeout(() => {
              if (lastLoggedTestModeChangeRef.current === changeKey) {
                lastLoggedTestModeChangeRef.current = null
              }
            }, 2000)
          }
          const message = nextMode === 'manual' ? MANUAL_MODE_REFERENCE_MESSAGE : MODE_CHANGE_REFERENCE_MESSAGE
          resetReferenceState(message)
          
          // Notify backend about test mode change (for hardware button validation)
          const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
          if (isElectron && window.electronAPI && window.electronAPI.setTestMode) {
            window.electronAPI.setTestMode(nextMode)
              .catch((error: any) => {
                console.error('Error notifying backend about test mode change:', error)
              })
          }
          
          return nextMode
        }
        return currentMode
      })
    },
    [resetReferenceState]
  )


  // Load chamber settings and error config (system settings come from context)
  useEffect(() => {
    let isMounted = true
    // Reset the loaded flag when effect runs (new render cycle)
    chamberSettingsLoadedRef.current = false
    
    // Wait for system settings to be available from context
    if (!systemSettings) {
      return
    }
    
    const loadAllSettings = async () => {
      try {
        // Load chamber configs and error config in parallel
        // System settings are already available from SystemSettingsContext
        const [chamberConfigs, errorConfigData] = await Promise.all([
          settingsApi.getChamberSettings(),
          settingsApi.getErrorConfig().catch(() => null) // Don't fail if error config can't be loaded
        ])
        
        if (!isMounted) return
        
        // Store error config
        if (errorConfigData) {
          setErrorConfig(errorConfigData)
        }
        
        // Use system settings from context (already loaded and cached)
        
        // Update testMode from settings if available (only once to prevent duplicate initialization)
        if (systemSettings.test_mode && !testModeAppliedFromSettingsRef.current) {
          testModeAppliedFromSettingsRef.current = true
          applyTestModeChange(systemSettings.test_mode as TestMode)
        }
        if (systemSettings.test_mode === 'manual' && systemSettings.test_duration) {
          // Test duration loaded
        }
        
        // Filter chamber configs based on chamber_count from context
        // chamberCount is already available from useSystemSettings()
        const filteredChamberConfigs = chamberConfigs?.filter((config: any) => {
          const chamberNum = config.chamber_number ?? config.chamber ?? (config.chamber_index !== undefined ? config.chamber_index + 1 : null)
          // Filter: only include chambers 1 to chamber_count (1-based from database)
          return chamberNum !== null && chamberNum >= 1 && chamberNum <= chamberCount
        }) || []
        
        // Process chamber settings
        if (filteredChamberConfigs && filteredChamberConfigs.length > 0) {
          // Only log once per render cycle to prevent StrictMode duplicate logs
          if (import.meta.env.DEV && !chamberSettingsLoadedRef.current) {
            chamberSettingsLoadedRef.current = true
          }
          
          // Convert chamber configurations from database to ChamberState format
          const updatedChambers: ChamberState[] = []
          filteredChamberConfigs.forEach((config: any) => {
            const chamberIndex =
              typeof config.chamber === 'number'
                ? config.chamber
                : typeof config.chamber_index === 'number'
                  ? config.chamber_index
                  : typeof config.chamber_number === 'number'
                    ? config.chamber_number - 1
                    : null

            if (chamberIndex === null || chamberIndex < 0) {
              // Skipping chamber config with invalid chamber index
              return
            }

            // Handle enabled state: convert is_enabled (INTEGER 0/1 from database) to enabled (boolean)
            // Support both 'enabled' (if already converted) and 'is_enabled' (from database)
            let enabledValue: boolean
            if (config.enabled !== undefined) {
              // Already converted to boolean
              enabledValue = Boolean(config.enabled)
            } else if (config.is_enabled !== undefined) {
              // Convert INTEGER (0 or 1) from database to boolean
              enabledValue = config.is_enabled === 1 || config.is_enabled === true || config.is_enabled === '1'
            } else {
              // Default to true if neither is provided
              enabledValue = true
            }
            
            const chamberState: ChamberState = {
              chamber: chamberIndex,
              enabled: enabledValue,
              pressure_target: config.pressure_target,
              pressure_threshold: config.pressure_threshold,
              pressure_tolerance: config.pressure_tolerance,
              current_pressure: 0, // Will be updated from test status via IPC
              phase: 'IDLE' as const,
              result: null,
            }
            updatedChambers.push(chamberState)
          })

          const normalizedChambers = [...updatedChambers].sort((a, b) => a.chamber - b.chamber)
          
          // Always store manual chamber configs for use in manual mode
          setManualChamberConfigs(normalizedChambers)
          
          // If in manual mode, apply the loaded configurations immediately
          const currentTestMode = systemSettings.test_mode || testMode
          if (currentTestMode === 'manual') {
            // Applying manual mode chamber configurations from database immediately
            // Ensure we have all configured chambers in correct order
            setChambers((prevChambers) => {
              const finalChambers: ChamberState[] = []
              for (let idx = 0; idx < chamberCount; idx++) {
                const config = normalizedChambers.find(c => c.chamber === idx)
                const prevChamber = prevChambers?.find(c => c.chamber === idx)
                if (config) {
                  finalChambers.push({
                    ...config,
                    current_pressure: prevChamber?.current_pressure || 0,
                    phase: (prevChamber?.phase || 'IDLE') as any,
                    result: prevChamber?.result || null,
                  })
                } else if (prevChamber) {
                  // Keep existing if no config found (preserve enabled state and other properties)
                  finalChambers.push(prevChamber)
                } else {
                  // Fallback default - enabled by default in manual mode
                  finalChambers.push({
                    chamber: idx,
                    enabled: true,
                    pressure_target: 250,
                    pressure_threshold: 220,
                    pressure_tolerance: 20,
                    current_pressure: 0,
                    phase: 'IDLE' as const,
                    result: null,
                  })
                }
              }
              // Applied chamber configs from database
              // Filter to ensure only configured chambers are kept
              return finalChambers.filter(ch => ch.chamber < chamberCount)
            })
          } else {
            // Not in manual mode - ensure chambers are filtered by chamber_count
            // Preserve existing chambers but filter by count
            setChambers((prevChambers) => {
              return prevChambers.filter(ch => ch.chamber < chamberCount)
            })
          }
        } else if (isMounted) {
          // No chamber configurations found in database - initialize with default for chamber_count
          // Use chamberCount from context (already loaded and cached)
          const currentTestMode = systemSettings.test_mode || testMode
          setChambers(Array.from({ length: chamberCount }, (_, i) => ({
            chamber: i,
            // In manual mode, default to enabled. In other modes, disabled until reference is loaded
            enabled: currentTestMode === 'manual',
            pressure_target: currentTestMode === 'manual' ? 250 : null,
            pressure_threshold: currentTestMode === 'manual' ? 220 : null,
            pressure_tolerance: currentTestMode === 'manual' ? 20 : null,
            current_pressure: 0,
            phase: 'IDLE' as const,
            result: null,
          })))
        }
      } catch (error) {
        console.error('Error loading settings:', error)
      }
    }
    
    // Load all settings on mount
    loadAllSettings()
    
    // Listen for settings update events to refresh cache
    const handleSettingsUpdate = () => {
      if (isMounted) {
        // Settings were updated - reload with cache refresh
        loadAllSettings()
      }
    }
    
    // NOTE: chamber_count is now a build-time constant (CHAMBER_COUNT) and cannot change at runtime,
    // so the chamberCountChanged event listener has been removed.
    
    // Listen for custom events
    window.addEventListener('settingsUpdated', handleSettingsUpdate)
    
    return () => {
      isMounted = false
      window.removeEventListener('settingsUpdated', handleSettingsUpdate)
    }
  }, [applyTestModeChange, testMode]) // Load once on mount and when settings are updated

  // Load reference from localStorage on mount
  useEffect(() => {
    const loadStoredReference = async () => {
      const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
      const storedReferenceId = localStorage.getItem('lastReferenceId')
      if (storedReferenceId && !reference) {
        // Check if test mode is manual - references cannot be loaded in manual mode
        if (testMode === 'manual') {
          setStatusMessage('Error: Cannot load reference in Manual mode. Please change Test Mode to Reference or Sequential mode.')
          // Clear the stored reference ID to prevent retry
          localStorage.removeItem('lastReferenceId')
          return
        }
        
        try {
          const ref = await referenceApi.getReference(storedReferenceId)
          if (ref) {
            referenceRef.current = ref
            setReference(ref)
            currentReferenceIdRef.current = storedReferenceId
            setCurrentReferenceId(storedReferenceId)
            setStatusMessage(`Reference "${storedReferenceId}" loaded`)
            
            // CRITICAL: Notify backend that reference is loaded (required for proper test configuration)
            if (isElectron && window.electronAPI && window.electronAPI.setLoadedReference) {
              window.electronAPI.setLoadedReference(storedReferenceId, null, null)
                .catch((error: any) => {
                  console.error('Error notifying backend about loaded reference:', error)
                })
            }
            
            // Clear any existing timeout
            if (referenceLoadTimeoutRef.current !== null) {
              clearTimeout(referenceLoadTimeoutRef.current)
            }
            
            // Reset to system ready message after 2 seconds (only in reference/sequential mode)
            if (testMode === 'reference' || testMode === 'sequential') {
              referenceLoadTimeoutRef.current = window.setTimeout(() => {
                setStatusMessage(getStatusMessage())
                referenceLoadTimeoutRef.current = null
              }, 2000)
            }
          }
        } catch (error) {
          console.error('Error loading stored reference:', error)
          // Clear invalid reference ID
          localStorage.removeItem('lastReferenceId')
        }
      }
    }
    loadStoredReference()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testMode]) // Only depend on testMode - reference dependency causes unnecessary re-runs

  // Clear reference when switching to manual mode (safety net)
  useEffect(() => {
    // Clear any pending reference load timeout when test mode changes
    if (referenceLoadTimeoutRef.current !== null) {
      clearTimeout(referenceLoadTimeoutRef.current)
      referenceLoadTimeoutRef.current = null
    }
    
    if (testMode === 'manual') {
      resetReferenceState(MANUAL_MODE_REFERENCE_MESSAGE)
    }
  }, [testMode, resetReferenceState])

  // Update chambers state immediately when reference is loaded (for reference/sequential modes)
  useEffect(() => {
    if ((testMode === 'reference' || testMode === 'sequential') && reference) {
      // Reference loaded - updating chambers state with reference parameters
      
      setChambers((prevChambers) => {
        // Extract chamber configurations from reference
        const updatedChambers: ChamberState[] = []
        // Use chamberCount from context (build-time constant)
        // Filter prevChambers to only include configured chambers
        const filteredPrevChambers = prevChambers.filter(ch => ch.chamber < chamberCount)
        
        for (let idx = 0; idx < chamberCount; idx++) {
          let chamberConfig: ChamberState | null = null
          
          // Try to find chamber in reference.chambers array
          // CRITICAL: Reference chambers use 1-based numbering (chamber: 1, 2, 3)
          // idx is 0-based (0, 1, 2), so we need to convert: c.chamber === idx + 1
          if (reference.chambers) {
            // Find chamber by 1-based number (idx + 1 converts 0-based to 1-based)
            const refChamber = reference.chambers.find(c => c.chamber === idx + 1)
            
            if (refChamber) {
              // CRITICAL: Only enable chambers that are explicitly enabled in the reference
              // Do NOT default to true - only enable if refChamber.enabled === true
              chamberConfig = {
                chamber: idx,
                enabled: refChamber.enabled === true, // Explicitly check for true, default to false
                pressure_target: refChamber.target_pressure || 250,
                pressure_threshold: refChamber.pressure_threshold || (refChamber.target_pressure ? refChamber.target_pressure - 20 : 220),
                pressure_tolerance: refChamber.pressure_tolerance || 20,
                current_pressure: 0,
                phase: 'IDLE' as const,
                result: null,
              }
            }
            // If refChamber not found, chamberConfig remains null and will be disabled below
          } else if (reference.parameters) {
            // Legacy format - apply to all chambers
            chamberConfig = {
              chamber: idx,
              enabled: true,
              pressure_target: reference.parameters.target_pressure || 250,
              pressure_threshold: (reference.parameters.target_pressure || 250) - 20,
              pressure_tolerance: 20,
              current_pressure: 0,
              phase: 'IDLE' as const,
              result: null,
            }
          }
          
          // Use existing chamber state if available, otherwise use config or defaults
          const existingChamber = filteredPrevChambers.find(c => c.chamber === idx)
          if (chamberConfig) {
            updatedChambers.push({
              ...chamberConfig,
              current_pressure: existingChamber?.current_pressure || 0,
              phase: (existingChamber?.phase || 'IDLE') as any,
              result: existingChamber?.result || null,
            })
          } else if (existingChamber) {
            // Keep existing chamber but disable it if not in reference
            // (chamber not found in reference means it should be disabled)
            updatedChambers.push({
              ...existingChamber,
              enabled: false,
              pressure_target: null,
              pressure_threshold: null,
              pressure_tolerance: null,
            })
          } else {
            // Default fallback - chamber not in reference, so disabled
            updatedChambers.push({
              chamber: idx,
              enabled: false,
              pressure_target: null,
              pressure_threshold: null,
              pressure_tolerance: null,
              current_pressure: 0,
              phase: 'IDLE' as const,
              result: null,
            })
          }
        }
        
        // Updated chambers from reference - filter to ensure only configured chambers
        
        return updatedChambers.filter(ch => ch.chamber < chamberCount)
      })
    }
  }, [reference, testMode]) // Update when reference or testMode changes

  // Handle IPC events (connection happens in earlier useEffect)
  useEffect(() => {
    const handleTime = (message: any) => {
      if (!isRunning) {
        return
      }

      const rawElapsed = typeof message.elapsed_sec === 'number'
        ? message.elapsed_sec
        : (typeof message.value === 'number' ? message.value : null)

      if (rawElapsed === null) {
        return
      }

      lastElapsedSecRef.current = rawElapsed

      if (testingPhaseStartElapsedRef.current === null || testStateRef.current !== 'TESTING') {
        return
      }

      const adjustedElapsed = Math.max(0, rawElapsed - testingPhaseStartElapsedRef.current)
      setElapsedTime(adjustedElapsed)

      if (testStartTimeRef.current !== null) {
        const expectedElapsed = (Date.now() - testStartTimeRef.current) / 1000
        if (Math.abs(expectedElapsed - adjustedElapsed) > 1.0) {
          testStartTimeRef.current = Date.now() - (adjustedElapsed * 1000)
        }
      }
    }

    // CRITICAL: Extract errors from IPC test_status events
    // This function extracts all errors from chamber failureReason and status messages
    // ErrorHighlight receives errors DIRECTLY from TestManager via IPC
    const extractErrorsFromIPC = (message: any): string[] => {
      const errors: string[] = []
      const errorKeywords: string[] = [] // Track keywords to avoid redundant status_message errors
      
      // CRITICAL: If test state is IDLE, don't extract any errors
      // This prevents errors from being shown when test is stopped
      const currentState = message.test_state || message.state || testStateRef.current
      if (currentState === 'IDLE' || currentState === 'idle') {
        return errors // Return empty array - no errors when IDLE
      }
      
      // Priority 1: Extract errors from chamber failureReason fields (most specific)
      if (message.chambers && Array.isArray(message.chambers)) {
        message.chambers.forEach((chamber: any) => {
          if (chamber.failureReason && typeof chamber.failureReason === 'string' && chamber.failureReason.trim() !== '') {
            const errorMsg = chamber.failureReason.trim()
            
            // CRITICAL: Ignore errors related to stopped tests
            const lowerError = errorMsg.toLowerCase()
            if (lowerError.includes('test stopped') || 
                lowerError.includes('stopped by') ||
                lowerError.includes('stop requested') ||
                lowerError === 'test_stop_requested' ||
                lowerError.includes('test_stop_requested')) {
              return // Skip this error - test was stopped
            }
            
            // CRITICAL: Check if this error is already in the queue or was dismissed
            // This prevents re-extracting the same error on every IPC message during emptying
            const normalizedError = normalizeError(errorMsg)
            
            // Check if already in queue (by normalized comparison)
            const isInQueue = errorQueue.some(err => {
              const normalizedExisting = normalizeError(err.message)
              return normalizedExisting === normalizedError
            })
            
            // Check if dismissed
            const isDismissed = dismissedErrorsRef.current.has(normalizedError)
            
            // Check if it's the same as last extracted error
            const isLastError = errorMsg === lastErrorRef.current
            
            // Only extract if it's new and not dismissed
            if (!isInQueue && !isDismissed && !isLastError && !errors.includes(errorMsg)) {
              errors.push(errorMsg)
              // Extract key phrases from failureReason to detect redundant status_message errors
              const lowerMsg = errorMsg.toLowerCase()
              // Extract timeout types (most common redundancy case)
              if (lowerMsg.includes('fill timeout') || lowerMsg.includes('fill') && lowerMsg.includes('timeout')) {
                errorKeywords.push('fill timeout')
              }
              if (lowerMsg.includes('regulation timeout') || lowerMsg.includes('regulation') && lowerMsg.includes('timeout')) {
                errorKeywords.push('regulation timeout')
              }
              if (lowerMsg.includes('emptying timeout') || lowerMsg.includes('emptying') && lowerMsg.includes('timeout')) {
                errorKeywords.push('emptying timeout')
              }
              if (lowerMsg.includes('stability')) {
                errorKeywords.push('stability')
              }
              if (lowerMsg.includes('pressure below')) {
                errorKeywords.push('pressure below')
              }
            } else if (import.meta.env.DEV && (isInQueue || isDismissed || isLastError)) {
              // Debug: Log why we're skipping this error (only occasionally to avoid spam)
              // Only log when state changes, not on every IPC message
              if (Math.random() < 0.05) { // Log ~5% of the time
                if (isDismissed) {
                  console.log('[MainView] Skipping failureReason error (dismissed):', errorMsg.substring(0, 50))
                } else if (isInQueue) {
                  console.log('[MainView] Skipping failureReason error (already in queue):', errorMsg.substring(0, 50))
                } else if (isLastError) {
                  console.log('[MainView] Skipping failureReason error (same as last):', errorMsg.substring(0, 50))
                }
              }
            }
          }
        })
      }
      
      // Priority 2: Extract errors from status_message ONLY if not redundant with failureReason
      // Skip status_message if we already have a failureReason with the same error type
      if (message.status_message && typeof message.status_message === 'string') {
        const statusMsg = message.status_message.trim()
        
        // CRITICAL: Ignore stop-related messages - they are not errors
        const lowerStatus = statusMsg.toLowerCase()
        if (lowerStatus.includes('stop requested') || 
            lowerStatus.includes('test stopped') || 
            lowerStatus.includes('stopped by') ||
            lowerStatus === 'test_stop_requested' ||
            lowerStatus.includes('test_stop_requested') ||
            lowerStatus === '') {
          // Skip stop messages and empty messages - they are not errors
          return errors
        }
        
        // Check if status message contains error indicators
        const hasErrorIndicator = lowerStatus.includes('error') || 
            lowerStatus.includes('timeout') || 
            lowerStatus.includes('failed') ||
            lowerStatus.includes('phase error') ||
            lowerStatus.includes('fill timeout') ||
            lowerStatus.includes('regulation timeout') ||
            lowerStatus.includes('emptying timeout') ||
            lowerStatus.includes('stability') ||
            lowerStatus.includes('pressure below') ||
            lowerStatus.includes('below threshold') ||
            (lowerStatus.includes('timeout') && lowerStatus.includes('chambers')) ||
            (lowerStatus.includes('timeout') && lowerStatus.includes('failed')) ||
            (lowerStatus.includes('timeout') && lowerStatus.includes('exceeded'))
        
        if (hasErrorIndicator) {
          // Check if it's not a phase name
          const isPhaseName = /^(FILLING|REGULATING|STABILIZING|TESTING|EMPTYING|IDLE)$/i.test(statusMsg)
          if (!isPhaseName && statusMsg !== DEFAULT_STATUS_MESSAGE) {
            // CRITICAL: FIRST check if this status_message error is already in queue or dismissed
            // This prevents re-extracting the same error on every IPC message during emptying
            // Do this BEFORE redundancy checks to avoid unnecessary processing
            const normalizedStatusError = normalizeError(statusMsg)
            const isStatusInQueue = errorQueue.some(err => {
              const normalizedExisting = normalizeError(err.message)
              return normalizedExisting === normalizedStatusError
            })
            const isStatusDismissed = dismissedErrorsRef.current.has(normalizedStatusError)
            const isStatusLastError = statusMsg === lastErrorRef.current
            
            // If already in queue, dismissed, or same as last error, skip immediately
            // Early return optimization: If we know we should skip, don't do expensive checks
            if (isStatusInQueue || isStatusDismissed || isStatusLastError) {
              // Only log occasionally to avoid spam (5% of the time)
              if (import.meta.env.DEV && Math.random() < 0.05) {
                if (isStatusDismissed) {
                  console.log('[MainView] Skipping status_message error (dismissed):', statusMsg.substring(0, 50))
                } else if (isStatusInQueue) {
                  console.log('[MainView] Skipping status_message error (already in queue):', statusMsg.substring(0, 50))
                } else if (isStatusLastError) {
                  console.log('[MainView] Skipping status_message error (same as last):', statusMsg.substring(0, 50))
                }
              }
              // Skip this status_message entirely - don't process it further
              // Continue to next part of function (we're in a conditional block, so this effectively skips)
            } else {
              // Check if semantically equivalent to any error already extracted in this call
              // CRITICAL: This is the first and most important check - use normalized comparison
              // This prevents the same error from being added twice (e.g., from failureReason and status_message)
              // Note: normalizedStatusError is already calculated at line 1056
              let isSemanticallyRedundant = false
              for (const existingError of errors) {
                const normalizedExisting = normalizeError(existingError)
                if (normalizedStatusError === normalizedExisting) {
                  isSemanticallyRedundant = true
                  if (import.meta.env.DEV && Math.random() < 0.1) {
                    console.log('[MainView] Skipping status_message error (semantically matches current extraction):', statusMsg.substring(0, 50), 'matches:', existingError.substring(0, 50), 'normalized:', normalizedStatusError)
                  }
                  break
                }
              }
              
              if (!isSemanticallyRedundant) {
                // Check if this status_message is redundant with existing failureReason errors
            // CRITICAL: "Fill phase error" messages are ALWAYS redundant if we have a failureReason with the same error type
            // Examples:
            // - "Fill phase error: Fill timeout exceeded (30s) for chambers: 2" is redundant with "Fill timeout: Chambers 2 failed to reach target"
            // - "Regulation phase error: ..." is redundant with "Regulation timeout: Chambers X failed to stabilize"
            let isRedundant = false
            let isCoveredByExistingError = false
            
            // First check: If status_message contains "phase error", check if we have matching keywords from failureReason
            // CRITICAL: "Fill phase error: Fill timeout exceeded" is redundant with "Fill timeout: Chambers X failed"
            // Also check against previously extracted errors to catch redundancy across messages
            if (lowerStatus.includes('phase error')) {
              // Check against current message's error keywords
              for (const keyword of errorKeywords) {
                const lowerKeyword = keyword.toLowerCase()
                // "Fill phase error" should match "fill timeout" keyword
                // "Regulation phase error" should match "regulation timeout" keyword
                // "Emptying phase error" should match "emptying timeout" keyword
                // Check if status_message contains the full keyword (e.g., "fill timeout" in "Fill phase error: Fill timeout exceeded")
                if (lowerStatus.includes(lowerKeyword)) {
                  isRedundant = true
                  if (import.meta.env.DEV) {
                    console.log('[MainView] Redundant status_message detected (keyword match):', statusMsg, 'matches keyword:', keyword, 'errorKeywords:', errorKeywords)
                  }
                  break
                }
                // Also check for partial matches (e.g., "fill" in "Fill phase error")
                const keywordParts = lowerKeyword.split(' ')
                if (keywordParts.length > 0 && lowerStatus.includes(keywordParts[0])) {
                  // Additional check: make sure it's the same error type (e.g., both are about "fill")
                  if (lowerStatus.includes('fill') && lowerKeyword.includes('fill')) {
                    isRedundant = true
                    if (import.meta.env.DEV) {
                      console.log('[MainView] Redundant status_message detected (partial match):', statusMsg, 'matches keyword:', keyword)
                    }
                    break
                  }
                  if (lowerStatus.includes('regulation') && lowerKeyword.includes('regulation')) {
                    isRedundant = true
                    if (import.meta.env.DEV) {
                      console.log('[MainView] Redundant status_message detected (partial match):', statusMsg, 'matches keyword:', keyword)
                    }
                    break
                  }
                  if (lowerStatus.includes('emptying') && lowerKeyword.includes('emptying')) {
                    isRedundant = true
                    if (import.meta.env.DEV) {
                      console.log('[MainView] Redundant status_message detected (partial match):', statusMsg, 'matches keyword:', keyword)
                    }
                    break
                  }
                }
              }
              
              // CRITICAL: Also check against previously extracted error keywords (from last message)
              // This catches cases where the current message only has status_message but previous message had failureReason
              if (!isRedundant && lastExtractedErrorKeywordsRef.current.length > 0) {
                for (const keyword of lastExtractedErrorKeywordsRef.current) {
                  const lowerKeyword = keyword.toLowerCase()
                  if (lowerStatus.includes(lowerKeyword)) {
                    isRedundant = true
                    if (import.meta.env.DEV) {
                      console.log('[MainView] Redundant status_message detected (previous keyword match):', statusMsg, 'matches previous keyword:', keyword)
                    }
                    break
                  }
                  // Partial match check
                  const keywordParts = lowerKeyword.split(' ')
                  if (keywordParts.length > 0 && lowerStatus.includes(keywordParts[0])) {
                    if (lowerStatus.includes('fill') && lowerKeyword.includes('fill')) {
                      isRedundant = true
                      if (import.meta.env.DEV) {
                        console.log('[MainView] Redundant status_message detected (previous keyword partial match):', statusMsg, 'matches previous keyword:', keyword)
                      }
                      break
                    }
                    if (lowerStatus.includes('regulation') && lowerKeyword.includes('regulation')) {
                      isRedundant = true
                      if (import.meta.env.DEV) {
                        console.log('[MainView] Redundant status_message detected (previous keyword partial match):', statusMsg, 'matches previous keyword:', keyword)
                      }
                      break
                    }
                    if (lowerStatus.includes('emptying') && lowerKeyword.includes('emptying')) {
                      isRedundant = true
                      if (import.meta.env.DEV) {
                        console.log('[MainView] Redundant status_message detected (previous keyword partial match):', statusMsg, 'matches previous keyword:', keyword)
                      }
                      break
                    }
                  }
                }
              }
              
              // CRITICAL: Also check against errors already in the queue using normalized comparison
              // This is the most reliable way to prevent duplicate errors
              if (!isRedundant && errorQueue.length > 0) {
                const normalizedStatusError = normalizeError(statusMsg)
                for (const queuedError of errorQueue) {
                  const normalizedQueued = normalizeError(queuedError.message)
                  if (normalizedStatusError === normalizedQueued) {
                    isRedundant = true
                    if (import.meta.env.DEV) {
                      console.log('[MainView] Redundant status_message detected (normalized match with queue):', statusMsg.substring(0, 50), 'matches queued:', queuedError.message.substring(0, 50))
                    }
                    break
                  }
                }
              }
              
              // CRITICAL: If we have ANY errors from failureReason and status_message is a "phase error", it's likely redundant
              // This is a fallback check for cases where keyword matching might miss
              if (!isRedundant && errors.length > 0) {
                // Check if any existing error is about the same phase (fill, regulation, emptying)
                const hasMatchingPhaseError = errors.some(existingError => {
                  const lowerExisting = existingError.toLowerCase()
                  // If both mention timeout and chambers, they're likely the same error
                  if (lowerStatus.includes('timeout') && lowerExisting.includes('timeout') &&
                      (lowerStatus.includes('chambers') || lowerStatus.includes('chamber')) &&
                      (lowerExisting.includes('chambers') || lowerExisting.includes('chamber'))) {
                    return true
                  }
                  return false
                })
                if (hasMatchingPhaseError) {
                  isRedundant = true
                  if (import.meta.env.DEV) {
                    console.log('[MainView] Redundant status_message detected (fallback check):', statusMsg, 'matches existing errors:', errors)
                  }
                }
              }
            }
            
              // Second check: If status_message contains the same keywords as existing errors (non-phase-error messages)
              if (!isRedundant) {
                for (const keyword of errorKeywords) {
                  const lowerKeyword = keyword.toLowerCase()
                  if (lowerStatus.includes(lowerKeyword) && 
                      (lowerStatus.includes('chambers') || lowerStatus.includes('failed') || lowerStatus.includes('exceeded'))) {
                    isRedundant = true
                    break
                  }
                }
              }
              
              // Third check: If any existing error message already covers this status_message
              // This catches cases where the exact match isn't found by keyword matching
              if (!isRedundant) {
                for (const existingError of errors) {
                  const lowerExisting = existingError.toLowerCase()
                  // If status_message is "Fill phase error: Fill timeout exceeded" and we have "Fill timeout: Chambers X failed"
                  // they're the same error - both refer to the same fill timeout issue
                  if (lowerStatus.includes('phase error') && lowerStatus.includes('timeout') && 
                      lowerExisting.includes('timeout') && (lowerExisting.includes('chambers') || lowerExisting.includes('failed'))) {
                    isCoveredByExistingError = true
                    break
                  }
                  // If status_message is "Regulation phase error" and we have "Regulation timeout: Chambers X"
                  if (lowerStatus.includes('phase error') && lowerStatus.includes('regulation') && 
                      lowerExisting.includes('regulation') && lowerExisting.includes('timeout')) {
                    isCoveredByExistingError = true
                    break
                  }
                  // If status_message is "Emptying phase error" and we have "Emptying timeout"
                  if (lowerStatus.includes('phase error') && lowerStatus.includes('emptying') && 
                      lowerExisting.includes('emptying') && lowerExisting.includes('timeout')) {
                    isCoveredByExistingError = true
                    break
                  }
                  // Generic check: if both contain the same timeout type and same chamber reference
                  if (lowerStatus.includes('phase error') && lowerStatus.includes('timeout') && 
                      lowerExisting.includes('timeout') && 
                      (lowerStatus.includes('chambers') || lowerStatus.includes('chamber')) &&
                      (lowerExisting.includes('chambers') || lowerExisting.includes('chamber'))) {
                    isCoveredByExistingError = true
                    break
                  }
                }
              }
              
                // Only add status_message if it's not redundant and not covered by existing errors
                // CRITICAL: Use normalized comparison to prevent duplicate errors with different wording
                // Example: "Fill timeout: Chambers 2 failed" vs "Fill phase error: Fill timeout exceeded (30s) for chambers: 2"
                const isExactDuplicate = errors.includes(statusMsg)
                const isNormalizedDuplicate = !isExactDuplicate && errors.some(existingError => {
                  const normalizedExisting = normalizeError(existingError)
                  const normalizedStatus = normalizeError(statusMsg)
                  return normalizedExisting === normalizedStatus
                })
                
                if (!isRedundant && !isCoveredByExistingError && !isExactDuplicate && !isNormalizedDuplicate) {
                  errors.push(statusMsg)
                } else if (import.meta.env.DEV && (isNormalizedDuplicate || isExactDuplicate)) {
                  // Debug: Log when duplicate is prevented
                  if (Math.random() < 0.1) { // Log ~10% of the time to avoid spam
                    console.log('[MainView] Prevented duplicate error (normalized match):', statusMsg.substring(0, 60), 'already exists in errors array')
                  }
                }
              } // End of if (!isSemanticallyRedundant)
            } // End of else block (processing status_message)
          }
        }
      }
      
      // Store error keywords for next message's redundant detection
      lastExtractedErrorKeywordsRef.current = [...errorKeywords]
      
      return errors
    }

    const handleTestStatus = (message: any) => {
      // CRITICAL: Extract errors from IPC message FIRST, before processing state
      // ErrorHighlight receives errors DIRECTLY from TestManager via IPC
      // This ensures ErrorHighlight appears IMMEDIATELY when errors occur
      const ipcErrors = extractErrorsFromIPC(message)
      
      // Normalize errors for comparison to detect semantically equivalent errors
      const normalizedCurrent = ipcErrors.map(normalizeError).sort()
      const normalizedLast = lastExtractedErrorsRef.current.map(normalizeError).sort()
      
      // Only process errors if they've actually changed from the last extraction
      // This prevents excessive re-processing of the same errors on every IPC message
      // Compare normalized arrays to detect changes - this treats redundant errors as the same
      const errorsChanged = normalizedCurrent.length !== normalizedLast.length || 
                           normalizedCurrent.some((err, idx) => err !== normalizedLast[idx])
      
      // CRITICAL: Early return if errors haven't changed - prevents infinite loop
      // This is the key fix: don't process the same errors repeatedly
      // Only skip error processing if errors haven't changed AND we have previous errors
      // We still need to process state updates even if errors haven't changed
      const shouldSkipErrorProcessing = !errorsChanged && lastExtractedErrorsRef.current.length > 0
      
      if (shouldSkipErrorProcessing) {
        // Errors are the same as last time - skip error processing but continue with state updates
        // Continue to process state updates below
      } else {
        // Errors have changed or this is the first time - process them
        // Debug logging for IPC error extraction (development only) - only log when errors change
        // CRITICAL: Only log if we actually have errors to extract (not empty array)
        if (import.meta.env.DEV && ipcErrors.length > 0 && errorsChanged) {
          console.log('[MainView] IPC errors extracted:', ipcErrors)
        } else if (import.meta.env.DEV && !errorsChanged && ipcErrors.length > 0) {
          // Log when errors are detected but not changed (for debugging redundancy detection)
          // This helps identify when redundancy detection is working
          // Only log occasionally to avoid spam (every 10th time)
          if (Math.random() < 0.1) {
            console.log('[MainView] IPC errors detected but unchanged (redundancy working):', ipcErrors.length, 'errors filtered')
          }
        }
        
        // Update the last extracted errors ONLY if they changed
        if (errorsChanged) {
          lastExtractedErrorsRef.current = [...ipcErrors]
          
          // Update error keywords for redundant detection in next message
          // Extract keywords from current errors
          const currentKeywords: string[] = []
          ipcErrors.forEach(errorMsg => {
            const lowerMsg = errorMsg.toLowerCase()
            if (lowerMsg.includes('fill timeout') || (lowerMsg.includes('fill') && lowerMsg.includes('timeout'))) {
              currentKeywords.push('fill timeout')
            }
            if (lowerMsg.includes('regulation timeout') || (lowerMsg.includes('regulation') && lowerMsg.includes('timeout'))) {
              currentKeywords.push('regulation timeout')
            }
            if (lowerMsg.includes('emptying timeout') || (lowerMsg.includes('emptying') && lowerMsg.includes('timeout'))) {
              currentKeywords.push('emptying timeout')
            }
            if (lowerMsg.includes('stability')) {
              currentKeywords.push('stability')
            }
            if (lowerMsg.includes('pressure below')) {
              currentKeywords.push('pressure below')
            }
          })
          lastExtractedErrorKeywordsRef.current = [...new Set(currentKeywords)] // Remove duplicates
        }
        
        // Process errors from IPC - add to queue if new
        // These errors come directly from TestManager (chamber failures, timeouts, etc.)
        // Only process if errors have changed to prevent excessive re-renders
        // CRITICAL: Don't process errors if test state is IDLE (test was stopped)
        const currentState = message.test_state || message.state || testStateRef.current
        if (ipcErrors.length > 0 && errorsChanged && currentState !== 'IDLE' && currentState !== 'idle') {
          // Use a batch update to prevent multiple re-renders
          setErrorQueue(prevQueue => {
            let newQueue = [...prevQueue]
            let hasNewErrors = false
            let firstNewIndex = -1
            
            ipcErrors.forEach(errorMsg => {
              if (errorMsg.trim() === '') return
              
              // Normalize error message for comparison (same as normalizeError function)
              const normalizedError = normalizeError(errorMsg)
              
              // Check if this exact error message is already in the queue
              const isDuplicate = newQueue.some(err => {
                const normalizedExisting = normalizeError(err.message)
                return err.message === errorMsg || normalizedExisting === normalizedError
              })
              if (isDuplicate) {
                return // Skip this error - already in queue
              }
              
              // CRITICAL: Check if this error was previously dismissed
              // Once dismissed, don't add it again even if it appears in subsequent IPC messages
              if (dismissedErrorsRef.current.has(normalizedError)) {
                if (import.meta.env.DEV) {
                  console.log('[MainView] Skipping previously dismissed error:', errorMsg.substring(0, 50))
                }
                return // Skip this error - was already dismissed
              }
              
              // Check if this is the same as the last processed error (exact match)
              if (errorMsg === lastErrorRef.current) {
                return // Skip this error
              }
              
              // Create error item
              const errorId = `${Date.now()}-${Math.random()}`
              const newError: ErrorItem = {
                message: errorMsg,
                timestamp: Date.now(),
                id: errorId
              }
              
              newQueue = [...newQueue, newError]
              const newIndex = newQueue.length - 1
              
              if (firstNewIndex === -1) {
                firstNewIndex = newIndex
              }
              
              hasNewErrors = true
              lastErrorRef.current = errorMsg
              actualErrorMessageRef.current = errorMsg
            })
            
            // Only update state if we have new errors
            if (hasNewErrors) {
              // IMMEDIATE DISPLAY: If this is the first error OR current error was dismissed, show this one immediately
              if (prevQueue.length === 0) {
                // First error - always show immediately
                setCurrentErrorIndex(firstNewIndex)
                setErrorDismissed(false)
                if (import.meta.env.DEV) {
                  console.log('[MainView] First IPC error from TestManager - showing immediately:', newQueue[firstNewIndex].message, 'index:', firstNewIndex)
                }
              } else if (errorDismissed) {
                // Previous error was dismissed - show this one immediately
                setCurrentErrorIndex(firstNewIndex)
                setErrorDismissed(false)
                if (import.meta.env.DEV) {
                  console.log('[MainView] IPC error from TestManager detected (previous dismissed) - showing immediately:', newQueue[firstNewIndex].message, 'index:', firstNewIndex)
                }
              } else {
                // Queue the error for later display (current error still showing)
                if (import.meta.env.DEV) {
                  console.log('[MainView] IPC error queued (will show after current error is dismissed):', newQueue[firstNewIndex].message, 'index:', firstNewIndex)
                }
              }
              
              return newQueue
            }
            
            return prevQueue
          })
        }
      }
      
      const applyStateUpdate = (stateValue: string) => {
        const mappedState = mapStateToTestState(stateValue)
        const wasTesting = testStateRef.current === 'TESTING'

        if (mappedState === 'TESTING') {
          if (testingPhaseStartElapsedRef.current === null) {
            const baselineElapsed = typeof message.elapsed_sec === 'number' ? message.elapsed_sec : lastElapsedSecRef.current
            testingPhaseStartElapsedRef.current = baselineElapsed
            const adjustedElapsed = typeof message.elapsed_sec === 'number'
              ? Math.max(0, message.elapsed_sec - baselineElapsed)
              : 0
            testStartTimeRef.current = Date.now() - (adjustedElapsed * 1000)
            setElapsedTime(adjustedElapsed)
          }
        } else if (wasTesting && testingPhaseStartElapsedRef.current !== null) {
          testingPhaseStartElapsedRef.current = null
          testStartTimeRef.current = null
        }

        setTestState(mappedState)
        testStateRef.current = mappedState

        // Update isRunning based on state
        // Active test states: FILLING, REGULATING, STABILIZING, TESTING, EMPTYING
        // Inactive states: IDLE, ERROR
        if (mappedState !== 'IDLE' && mappedState !== 'ERROR') {
          setIsRunning(true)
        } else {
          // Explicitly set to false for IDLE and ERROR states
          // This ensures UI buttons update correctly when test stops from hardware or UI
          setIsRunning(false)
          
          // Reset test timing state when transitioning to inactive state
          // This ensures clean state when hardware stop occurs
          if (mappedState === 'IDLE') {
            testStartTimeRef.current = null
            testingPhaseStartElapsedRef.current = null
            lastElapsedSecRef.current = 0
            setElapsedTime(0)
            
            // CRITICAL: Clear error queue when test becomes IDLE (including when stopped)
            // Stopped tests should not show any errors
            if (errorQueue.length > 0) {
              setErrorQueue([])
              setCurrentErrorIndex(0)
              setErrorDismissed(false)
              lastErrorRef.current = ''
              actualErrorMessageRef.current = ''
              if (import.meta.env.DEV) {
                console.log('[MainView] Cleared error queue on IDLE state transition')
              }
            }
          }
        }
      }

      // Handle test_state from TestManager (primary source)
      if (message.test_state) {
        applyStateUpdate(message.test_state)
      }
      // Also handle 'state' field as fallback
      if (message.state && !message.test_state) {
        applyStateUpdate(message.state)
      }
      
      // CRITICAL: If test state is IDLE, immediately clear error queue
      // This ensures errors are cleared as soon as test stops, regardless of when IPC messages arrive
      const currentState = message.test_state || message.state || testStateRef.current
      if ((currentState === 'IDLE' || currentState === 'idle') && errorQueue.length > 0) {
        setErrorQueue([])
        setCurrentErrorIndex(0)
        setErrorDismissed(false)
        lastErrorRef.current = ''
        actualErrorMessageRef.current = ''
        if (import.meta.env.DEV) {
          console.log('[MainView] Cleared error queue on IDLE state from IPC message')
        }
      }

      // Handle elapsed_sec (always included, frontend updates locally between updates)
      if (message.elapsed_sec !== undefined) {
        lastElapsedSecRef.current = message.elapsed_sec

        if (testingPhaseStartElapsedRef.current !== null && testStateRef.current === 'TESTING') {
          const adjustedElapsed = Math.max(0, message.elapsed_sec - testingPhaseStartElapsedRef.current)
          setElapsedTime(adjustedElapsed)
          lastUpdateRef.current = Date.now() // Track when we got backend update

          // Update test start time reference for local updates between backend updates
          if (testStartTimeRef.current === null) {
            testStartTimeRef.current = Date.now() - (adjustedElapsed * 1000)
          } else {
            // Re-sync if drift detected (more than 1 second difference)
            const expectedElapsed = (Date.now() - testStartTimeRef.current) / 1000
            if (Math.abs(expectedElapsed - adjustedElapsed) > 1.0) {
              testStartTimeRef.current = Date.now() - (adjustedElapsed * 1000)
            }
          }
        }
      }
      
      // Handle chamber changes (delta - only changed chambers are sent)
      if (message.chambers && Array.isArray(message.chambers)) {
        setChambers(prevChambers => {
          // Use chamberCount from context (build-time constant)
          // Filter prevChambers to only include configured chambers
          const filteredPrevChambers = prevChambers.filter(ch => ch.chamber < chamberCount)
          // Create a map of current chambers by index
          const chambersMap = new Map(filteredPrevChambers.map(ch => [ch.chamber, ch]))
          
          // Update only the changed chambers from delta message (filter by chamber_count)
          message.chambers
            .filter((ch: ChamberState) => ch.chamber < chamberCount) // Only process configured chambers
            .forEach((changedChamber: ChamberState) => {
            const chamberIdx = changedChamber.chamber
            
            // In manual mode, merge with database configs to preserve manual mode settings
            if (testMode === 'manual' && manualChamberConfigs && manualChamberConfigs.length > 0) {
              const manualConfig = manualChamberConfigs.find(c => c.chamber === chamberIdx)
              if (manualConfig) {
                // Use database config for pressure settings, but keep runtime state from IPC
                // CRITICAL: Use !== undefined check for result to preserve false values (false || null becomes null!)
                chambersMap.set(chamberIdx, {
                  ...manualConfig,
                  current_pressure: changedChamber.current_pressure ?? 0,
                  phase: (changedChamber.phase || 'IDLE') as any,
                  result: changedChamber.result !== undefined ? changedChamber.result : (manualConfig.result ?? null),
                })
              } else {
                chambersMap.set(chamberIdx, changedChamber)
              }
            } else {
              // For reference/sequential modes, update directly
              chambersMap.set(chamberIdx, changedChamber)
            }
          })
          
          // Return array of all chambers (ensuring we have all configured chambers)
          const updatedChambers: ChamberState[] = []
          for (let idx = 0; idx < chamberCount; idx++) {
            if (chambersMap.has(idx)) {
              updatedChambers.push(chambersMap.get(idx)!)
            } else {
              // Keep existing chamber or use default (only if within chamber_count)
              const existing = filteredPrevChambers.find(c => c.chamber === idx)
              if (existing) {
                updatedChambers.push(existing)
              } else {
                // No existing chamber found - create fallback
                // In manual mode, check if there's a manual config for this chamber
                let fallbackEnabled: boolean
                let fallbackTarget: number | null
                let fallbackThreshold: number | null
                let fallbackTolerance: number | null
                
                if (testMode === 'manual' && manualChamberConfigs && manualChamberConfigs.length > 0) {
                  const manualConfig = manualChamberConfigs.find(c => c.chamber === idx)
                  if (manualConfig) {
                    // Use manual config values
                    fallbackEnabled = manualConfig.enabled
                    fallbackTarget = manualConfig.pressure_target ?? 250
                    fallbackThreshold = manualConfig.pressure_threshold ?? 220
                    fallbackTolerance = manualConfig.pressure_tolerance ?? 20
                  } else {
                    // No manual config found - default to enabled with default values
                    fallbackEnabled = true
                    fallbackTarget = 250
                    fallbackThreshold = 220
                    fallbackTolerance = 20
                  }
                } else {
                  // Reference/Sequential mode - disabled until reference is loaded
                  fallbackEnabled = false
                  fallbackTarget = null
                  fallbackThreshold = null
                  fallbackTolerance = null
                }
                
                updatedChambers.push({
                  chamber: idx,
                  enabled: fallbackEnabled,
                  pressure_target: fallbackTarget,
                  pressure_threshold: fallbackThreshold,
                  pressure_tolerance: fallbackTolerance,
                  current_pressure: 0,
                  phase: 'IDLE' as const,
                  result: null,
                })
              }
            }
          }

          if ((testMode === 'reference' || testMode === 'sequential') && !reference) {
            return updatedChambers
              .filter(ch => ch.chamber < chamberCount)
              .map(ch => ({
                ...ch,
                pressure_target: null,
                pressure_threshold: null,
                pressure_tolerance: null,
              }))
          }

          // Final filter to ensure only configured chambers are returned
          return updatedChambers.filter(ch => ch.chamber < chamberCount)
        })
      }
      if (message.test_mode) {
        applyTestModeChange(message.test_mode as TestMode, 'Test status update: test_mode field')
      }
    }

    const handleSettingsUpdate = (message: any) => {
      // Received settings update
      // System settings are managed by SystemSettingsContext
      if (message.test_mode !== undefined) {
        // Update testMode if it changed
        applyTestModeChange(message.test_mode as TestMode, 'Settings update event: test_mode change')
        // Refresh system settings from context
        refreshSystemSettings()
      } else {
        // Refresh system settings for other updates
        refreshSystemSettings()
      }
    }

    // Consolidated: pressure updates come via test_status (chambers array includes current_pressure)
    eventClient.on('time', handleTime)
    eventClient.on('test_status', handleTestStatus)
    eventClient.on('settings_update', handleSettingsUpdate)

    return () => {
      eventClient.off('time', handleTime)
      eventClient.off('test_status', handleTestStatus)
      eventClient.off('settings_update', handleSettingsUpdate)
    }
  }, [reference, testMode, manualChamberConfigs, applyTestModeChange]) // Include dependencies for delta update handling

  // Update elapsed time locally between backend updates (smooth animation)
  // Backend sends elapsed_sec every 500ms, frontend updates every 100ms for smooth UI
  useEffect(() => {
    if (testState === 'TESTING' && isRunning && testStartTimeRef.current !== null) {
      const interval = setInterval(() => {
        if (testingPhaseStartElapsedRef.current === null) {
          return
        }

        // Always update locally between backend updates for smooth animation
        const elapsed = (Date.now() - testStartTimeRef.current!) / 1000
        setElapsedTime(elapsed)
      }, 100) // Update every 100ms for smooth progress bar animation

      return () => clearInterval(interval)
    }

    if (testState !== 'TESTING' && testStartTimeRef.current !== null) {
      // Clear testStartTimeRef when leaving testing phase
      testStartTimeRef.current = null
    }
  }, [isRunning, testState])

  const clearStatusResetTimeout = () => {
    if (statusResetTimeoutRef.current !== null) {
      window.clearTimeout(statusResetTimeoutRef.current)
      statusResetTimeoutRef.current = null
    }
  }

  useEffect(() => {
    return () => {
      clearStatusResetTimeout()
      // Cleanup reference load timeout
      if (referenceLoadTimeoutRef.current !== null) {
        clearTimeout(referenceLoadTimeoutRef.current)
        referenceLoadTimeoutRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    clearStatusResetTimeout()

    const previousState = previousTestStateRef.current
    const modeRequiresScan = testModeRef.current === 'reference' || testModeRef.current === 'sequential'
    const finishedStates: TestState[] = ['ERROR']
    const transitionedToIdle = testState === 'IDLE' && previousState !== 'IDLE'

    // CRITICAL: Clear dismissed errors when starting a new test
    // This allows the same error to be shown again if it occurs in a new test context
    if (testState === 'FILLING' && previousState !== 'FILLING') {
      // New test is starting - clear dismissed errors to allow errors in new test context
      dismissedErrorsRef.current.clear()
      lastExtractedErrorsRef.current = []
      lastExtractedErrorKeywordsRef.current = []
      lastErrorRef.current = ''
      // CRITICAL: Reset errorDismissed flag when starting a new test
      // This ensures new errors in the new test can be displayed
      setErrorDismissed(false)
      // CRITICAL: Reset displayTestState to match the actual test state (FILLING)
      // This prevents showing ERROR state from a previous test when starting a new one
      setDisplayTestState('FILLING')
      if (import.meta.env.DEV) {
        console.log('[MainView] New test starting - cleared dismissed errors set and reset errorDismissed')
      }
    }

    // CRITICAL: Clear reference when test completes or stops in reference/sequential modes
    // This ensures the user must scan a new reference before starting the next test
    // Only clear reference if transitioning to IDLE from a non-test state (e.g., mode change)
    // or if test mode is sequential (which may need new barcode for each test)
    if (modeRequiresScan && (finishedStates.includes(testState) || transitionedToIdle)) {
      // Clear reference in both reference and sequential modes after test completion/stop
      // This forces the user to scan a new reference before starting the next test
      if (import.meta.env.DEV) {
        console.log('[MainView] Reference mode: Clearing loaded reference after test completion/stop - waiting for new reference scan')
      }
      resetReferenceState(TEST_FINISHED_REFERENCE_MESSAGE)
    }

    const activeStates: TestState[] = ['FILLING', 'REGULATING', 'STABILIZING', 'TESTING', 'EMPTYING']

    if (activeStates.includes(testState)) {
      setDisplayTestState(testState)
      setStatusMessage(testState)
      previousTestStateRef.current = testState
      return
    }


    if (testState === 'IDLE') {
      // Check for errors first - if errors exist, show error state
      if (errorQueue.length > 0 && !errorDismissed) {
        setDisplayTestState('ERROR')
      } else {
        setDisplayTestState('IDLE')
      }
      // Directly set to default message to avoid showing duplicate "IDLE" message
      // Check for errors first - if errors exist, show "Error occurs" instead of default message
      setStatusMessage(getStatusMessage())
      previousTestStateRef.current = testState
      return
    }

    if (testState === 'ERROR') {
      // CRITICAL: Only show ERROR state if there are actual errors in queue and they haven't been dismissed
      // This prevents showing "Error occurs" when starting a new test if backend still has ERROR state
      // from a previous test but errors were already dismissed
      if (errorQueue.length > 0 && !errorDismissed) {
        setDisplayTestState('ERROR')
      } else {
        // Errors were dismissed or queue is empty - show IDLE instead of ERROR
        // This ensures StatusControl doesn't show "Error occurs" when starting a new test
        setDisplayTestState('IDLE')
      }
      // Set status message based on actual error state
      setStatusMessage(getStatusMessage())
    }

    previousTestStateRef.current = testState
  }, [testState, resetReferenceState, getStatusMessage, errorQueue.length, errorDismissed])

  // Update status message when errors change (for all test modes)
  useEffect(() => {
    // Only update if we're in IDLE or ERROR state to avoid overriding active test messages
    if (testState === 'IDLE' || testState === 'ERROR') {
      const newMessage = getStatusMessage()
      // Update displayTestState based on error queue and dismissal state
      // CRITICAL: Only show ERROR state if there are actual errors AND they haven't been dismissed
      if (errorQueue.length > 0 && !errorDismissed) {
        // There are errors and they haven't been dismissed - set displayTestState to ERROR
        if (displayTestState !== 'ERROR') {
          setDisplayTestState('ERROR')
        }
      } else {
        // No errors or errors were dismissed - clear error state from StatusControl
        if (displayTestState === 'ERROR') {
          setDisplayTestState('IDLE')
        }
      }
      // Only update status message if it actually changed to avoid unnecessary re-renders
      if (statusMessage !== newMessage) {
        setStatusMessage(newMessage)
      }
    }
  }, [errorQueue.length, currentErrorIndex, errorDismissed, testState, displayTestState, getStatusMessage, statusMessage])

  const handleBarcodeScanned = async (barcode: string, referenceId: string | null, counterValue: number | null, preloadedReference?: Reference | null) => {
    // Check if test mode is manual - references cannot be loaded in manual mode
    if (testMode === 'manual') {
      setStatusMessage(t('status.cannotLoadReferenceManual'))
      return
    }
    
    // Set loading state
    setIsScanning(true)
    
    try {
      currentBarcodeRef.current = barcode
      currentCounterRef.current = counterValue
      
      // Determine which reference ID to use
      const idToLoad = referenceId || (testMode === 'reference' ? barcode : null)
      
      // CRITICAL: If scanning the same reference that's already loaded, don't clear it
      // This prevents clearing the loaded reference when the same reference is scanned again
      // The reference should remain loaded until a test is completed
      if (idToLoad && currentReferenceIdRef.current === idToLoad && referenceRef.current) {
        // Same reference already loaded - just update backend notification and return
        if (import.meta.env.DEV) {
          console.log(`[MainView] Same reference already loaded (${idToLoad}), preserving loaded state`)
        }
        
        // Ensure backend is notified (in case it was cleared)
        const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
        if (isElectron && window.electronAPI && window.electronAPI.setLoadedReference) {
          window.electronAPI.setLoadedReference(idToLoad, barcode || null, counterValue || null)
            .catch((error: any) => {
              console.error('Error notifying backend about loaded reference:', error)
            })
        }
        
        setStatusMessage(t('status.referenceLoadedSuccessfully', { id: idToLoad }))
        setIsScanning(false)
        return
      }
      
      if (idToLoad) {
        currentReferenceIdRef.current = idToLoad
        setCurrentReferenceId(idToLoad)
        
        // Use preloaded reference if available (avoids duplicate API call)
        let ref: Reference | null = preloadedReference || null
        
        // Only fetch if we don't have a preloaded reference
        if (!ref) {
          try {
            // Fetch reference with error handling and timeout protection
            ref = await Promise.race([
              referenceApi.getReference(idToLoad),
              new Promise<null>((_, reject) => 
                setTimeout(() => reject(new Error('Request timeout - database may be busy')), 5000)
              )
            ])
          } catch (error: any) {
            console.error('Error loading reference:', error)
            const errorMessage = error.message || 'Failed to load reference'
            setStatusMessage(`Error: ${errorMessage}`)
            // Clear reference state on error
            referenceRef.current = null
            setReference(null)
            currentReferenceIdRef.current = null
            setCurrentReferenceId(null)
            
            // Notify backend that reference is cleared
            const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
            if (isElectron && window.electronAPI && window.electronAPI.clearLoadedReference) {
              window.electronAPI.clearLoadedReference()
                .catch((error: any) => {
                  console.error('Error notifying backend about cleared reference:', error)
                })
            }
            return
          }
        }
        
        // Process the reference (whether preloaded or fetched)
        if (ref) {
          referenceRef.current = ref
          setReference(ref)
          setStatusMessage(t('status.referenceLoadedSuccessfully', { id: idToLoad }))
          localStorage.setItem('lastReferenceId', idToLoad)
          
          // CRITICAL: Notify backend that reference is loaded
          // This happens AFTER setCurrentReferenceId so React state is updated first
          const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
          if (isElectron && window.electronAPI && window.electronAPI.setLoadedReference) {
            window.electronAPI.setLoadedReference(idToLoad, barcode || null, counterValue || null)
              .catch((error: any) => {
                console.error('Error notifying backend about loaded reference:', error)
              })
          }
          
          // NOTE: The useEffect hook will automatically notify backend about button state change
          // when isStartDisabled recalculates (after currentReferenceId state update)
          
          // Clear any existing timeout
          if (referenceLoadTimeoutRef.current !== null) {
            clearTimeout(referenceLoadTimeoutRef.current)
          }
          
          // Reset to system ready message after 2 seconds (only in reference/sequential mode)
          if (testMode === 'reference' || testMode === 'sequential') {
            referenceLoadTimeoutRef.current = window.setTimeout(() => {
              setStatusMessage(getStatusMessage())
              referenceLoadTimeoutRef.current = null
            }, 2000)
          }
        } else {
          setStatusMessage(`Error: Reference "${idToLoad}" not found`)
          // Clear reference state if not found
          referenceRef.current = null
          setReference(null)
          currentReferenceIdRef.current = null
          setCurrentReferenceId(null)
          
          // Notify backend that reference is cleared
          const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
          if (isElectron && window.electronAPI && window.electronAPI.clearLoadedReference) {
            window.electronAPI.clearLoadedReference()
              .catch((error: any) => {
                console.error('Error notifying backend about cleared reference:', error)
              })
          }
        }
      }
    } catch (error: any) {
      console.error('Error in handleBarcodeScanned:', error)
      setStatusMessage(t('status.failedToProcessBarcode'))
    } finally {
      // Always reset scanning state
      setIsScanning(false)
    }
  }

  const handleStart = async () => {
    // Prevent multiple simultaneous start calls
    if (isStartingRef.current) {
      // Start already in progress, ignoring duplicate call
      return
    }

    // Prevent starting if test is already running
    if (isRunning) {
      // Test is already running, ignoring start call
      return
    }

    // CRITICAL: Prevent starting if there are ANY errors in the queue
    // User must dismiss ALL error messages before starting a new test
    // This ensures all errors are cleared, not just the currently displayed one
    if (errorQueue.length > 0) {
      setStatusMessage(t('status.dismissErrorsBeforeStart'))
      if (import.meta.env.DEV) {
        console.log('[MainView] Test start blocked: Active errors present', { errorQueueLength: errorQueue.length, errorDismissed })
      }
      return
    }

    // Check if login is required and user is at NONE level
    if (systemSettings?.require_login) {
      const userRole = user?.role || 'NONE'
      if (userRole === 'NONE') {
        setStatusMessage(t('status.loginRequiredToStart'))
        return
      }
    }

    isStartingRef.current = true

    try {
      // Mode-specific validation
      if (testMode === 'reference' || testMode === 'sequential') {
        if (!currentReferenceId) {
          setStatusMessage(t('status.pleaseScanBarcode'))
          isStartingRef.current = false
          return
        }
        
        if (testMode === 'sequential' && !currentBarcodeRef.current) {
          setStatusMessage(t('status.invalidBarcodeCounter'))
          isStartingRef.current = false
          return
        }
      }

      const systemStatus = await testApi.getSystemStatus()
      if (!systemStatus || !systemStatus.safe) {
        setStatusMessage(t('status.systemSafetyChecksFailed'))
        isStartingRef.current = false
        return
      }

      const success = await testApi.startTest({
        mode: testMode,
        barcode: currentBarcodeRef.current || undefined,
        reference_id: currentReferenceId || undefined,
        counter: currentCounterRef.current || undefined,
        operator_id: user?.id_number || 'current_user',
        operator_username: user?.username || 'operator',
      })

      if (success) {
        setIsRunning(true)
        setStatusMessage(t('status.testStartedSuccessfully'))
        testStartTimeRef.current = Date.now()
        testingPhaseStartElapsedRef.current = null
        lastElapsedSecRef.current = 0
        setElapsedTime(0)
        
        // IPC will provide real-time updates - no REST polling needed
        // TestManager will broadcast test_status updates via IPC
      } else {
        // Test failed to start - ensure state is consistent
        setIsRunning(false)
        setStatusMessage('Error: Failed to start test')
        setTestState('ERROR')
      }
    } catch (error) {
      console.error('Error in handleStart:', error)
      // Test failed to start - ensure state is consistent
      setIsRunning(false)
      setStatusMessage('Error: Failed to start test')
      setTestState('ERROR')
    } finally {
      isStartingRef.current = false
    }
  }

  const handleStop = async () => {
    const success = await testApi.stopTest()
    if (success) {
      setIsRunning(false)
      // Clear status message - test stopped, no error to show
      setStatusMessage('')
      setTestState('IDLE')
      testStartTimeRef.current = null
      testingPhaseStartElapsedRef.current = null
      lastElapsedSecRef.current = 0
      setElapsedTime(0)
      
      // CRITICAL: Clear error queue when test is stopped
      // Stopped tests should not show any errors or ErrorHighlight
      setErrorQueue([])
      setCurrentErrorIndex(0)
      setErrorDismissed(false)
      lastErrorRef.current = ''
      actualErrorMessageRef.current = ''
      lastExtractedErrorsRef.current = []
      lastExtractedErrorKeywordsRef.current = []
      if (import.meta.env.DEV) {
        console.log('[MainView] Cleared error queue on test stop')
      }
    } else {
      // Stop failed - test might still be running, but set error state
      // IPC events will update isRunning based on actual test state
      setStatusMessage('Error: Failed to stop test')
      setTestState('ERROR')
      // Don't set isRunning(false) here - let IPC events determine actual state
    }
  }

  // Get chamber parameters - support both new format (chambers) and legacy format (parameters)
  // Also supports manual mode using chamberState and system settings
  // Returns inspection_time in SECONDS (for consistency with test_duration)
  // Memoized to prevent recalculation on every render
  const getChamberConfig = useCallback((index: number, chamberState?: ChamberState) => {
    // CRITICAL: In manual mode, ALWAYS use chamberState values directly (skip reference logic)
    // Manual mode values are already in mbar from database, no conversion needed
    if (testMode === 'manual' && chamberState) {
      // Use test_duration directly in seconds (no conversion)
      const testDurationSeconds = systemSettings?.test_duration || 900 // Default 15 minutes = 900 seconds
      
      // In manual mode, use chamberState values directly from database (already in mbar)
      const target = chamberState.pressure_target ?? 250
      const threshold = chamberState.pressure_threshold ?? 220
      const tolerance = chamberState.pressure_tolerance ?? 20
      
      // getChamberConfig for chamber (MANUAL MODE)
      
      return {
        target: target,
        threshold: threshold,
        tolerance: tolerance,
        enabled: chamberState.enabled,
        inspection_time: testDurationSeconds, // Now in seconds
      }
    }
    
    // Priority 1: Reference chambers (for reference/sequential modes only)
    // Reference values are already in mbar from backend API - NO conversion needed
    // CRITICAL: Reference chambers use 1-based numbering (chamber: 1, 2, 3)
    // index is 0-based (0, 1, 2), so we need to convert: c.chamber === index + 1
    if (reference?.chambers) {
      // Find chamber by 1-based number (index + 1 converts 0-based to 1-based)
      const chamber = reference.chambers.find(c => c.chamber === index + 1)
      if (chamber) {
        // Use test_duration directly from reference (already in seconds)
        // If reference has root-level test_duration, use that; otherwise use chamber-level or default
        const testDurationSeconds = reference.test_duration || chamber.test_duration || 900 // Default 15 min = 900s
        return {
          target: chamber.target_pressure, // Already in mbar - NO conversion
          threshold: chamber.pressure_threshold || (chamber.target_pressure - 20), // Already in mbar - NO conversion
          tolerance: chamber.pressure_tolerance || 20, // Already in mbar - NO conversion
          enabled: chamber.enabled === true, // CRITICAL: Only enable if explicitly enabled (true), not undefined
          inspection_time: testDurationSeconds, // Now in seconds
        }
      }
    }
    
    // Priority 2: Reference parameters (legacy format)
    // Legacy format values are also in mbar from backend API - NO conversion needed
    if (reference?.parameters) {
      // Legacy format: inspection_time is in minutes, convert to seconds
      const testDurationSeconds = reference.test_duration || (reference.parameters.inspection_time ? reference.parameters.inspection_time * 60 : 900)
      return {
        target: reference.parameters.target_pressure, // Already in mbar - NO conversion
        threshold: reference.parameters.target_pressure - 20, // Already in mbar - NO conversion
        tolerance: 20,
        enabled: true,
        inspection_time: testDurationSeconds, // Now in seconds
      }
    }
    
    // Priority 3: ChamberState values (when no reference and not manual mode)
    if (testMode === 'reference' || testMode === 'sequential') {
      const testDurationSeconds = systemSettings?.test_duration || 900
      return {
        target: null,
        threshold: null,
        tolerance: null,
        enabled: chamberState?.enabled ?? true,
        inspection_time: testDurationSeconds,
      }
    }

    const testDurationSeconds = systemSettings?.test_duration || 900

    return {
      target: chamberState?.pressure_target ?? 250,
      threshold: chamberState?.pressure_threshold ?? 220,
      tolerance: chamberState?.pressure_tolerance ?? 20,
      enabled: chamberState?.enabled ?? index < 2,
      inspection_time: testDurationSeconds,
    }
  }, [testMode, systemSettings, reference])

  // Get status colors using centralized utility - memoized
  const statusColors = useMemo(() => getStatusColors(displayTestState), [displayTestState])
  
  // Get target time in SECONDS for progress bar calculation - memoized
  const targetTimeSeconds = useMemo((): number => {
    // For reference/sequential modes: use reference data
    // Priority: reference.test_duration (root level, in seconds) > reference.parameters.inspection_time > chamber-level values
    if (reference) {
      // Check root-level test_duration first (new format - already in seconds)
      if (reference.test_duration !== undefined && reference.test_duration !== null) {
        return reference.test_duration // Already in seconds
      }
      
      // Check legacy parameters format (inspection_time is in minutes)
      if (reference.parameters?.inspection_time) {
        return reference.parameters.inspection_time * 60 // Convert minutes to seconds
      }
      
      // Check chamber-level values (legacy format)
      if (reference.chambers) {
        const chamber = reference.chambers.find(c => c.enabled) || reference.chambers[0]
        if (chamber?.test_duration) return chamber.test_duration // Already in seconds
        if (chamber?.inspection_time) return chamber.inspection_time * 60 // Convert minutes to seconds
      }
    }
    
    // For manual mode: use system settings or first enabled chamber config
    if (testMode === 'manual') {
      if (systemSettings?.test_duration) {
        return systemSettings.test_duration // Already in seconds
      }
      // Use first enabled chamber's config (now returns inspection_time in seconds)
      const enabledChamber = chambers.find(c => c.enabled) || chambers[0]
      if (enabledChamber) {
        const config = getChamberConfig(enabledChamber.chamber, enabledChamber)
        return config.inspection_time // Already in seconds (no conversion needed)
      }
    }
    
    // Default fallback (15 minutes = 900 seconds)
    return 15 * 60
  }, [reference, testMode, systemSettings, chambers, getChamberConfig])
  
  // Debug logging for targetTime calculation (development only)
  useEffect(() => {
    // targetTimeSeconds calculated
  }, [testState, targetTimeSeconds, reference, testMode])

  // Mode display names - memoized to prevent recreation
  const modeNames: Record<TestMode, string> = useMemo(() => ({
    manual: t('test.manual'),
    reference: t('test.reference'),
    sequential: t('test.sequential'),
  }), [t])
  
  // Mode descriptions - memoized to prevent recreation
  const modeDescriptions: Record<TestMode, string> = useMemo(() => ({
    manual: t('test.modeDescription.manual'),
    reference: t('test.modeDescription.reference'),
    sequential: t('test.modeDescription.sequential'),
  }), [t])

  const modeImages: Record<TestMode, string> = useMemo(() => ({
    manual: '/test-mode/Manual_mode.png',
    reference: '/test-mode/Reference_mode.png',
    sequential: '/test-mode/sequential_mode.png',
  }), [])

  // CRITICAL: All error detection removed - errors come ONLY from IPC via errorQueue
  // ErrorHighlight visibility is determined SOLELY by errorQueue state (hasErrorInQueue)
  // StatusControl error state is determined SOLELY by ErrorHighlight visibility (shouldShowErrorHighlight)
  // All errors flow: TestManager (IPC) -> extractErrorsFromIPC -> errorQueue -> ErrorHighlight -> StatusControl
  // NO direct error detection from chambers, statusMessage, testState, or any other source
  // StatusControl NEVER receives errors directly from TestManager - only from ErrorHighlight
  
  // NOTE: getCurrentErrorFromConditions removed - errors come ONLY from IPC
  // Errors are now managed via errorQueue from IPC (handleTestStatus -> extractErrorsFromIPC)
  // ErrorHighlight receives errors DIRECTLY from TestManager via IPC, not from conditions

  // Helper function to find error definition from config - memoized callback
  const findErrorInConfig = useCallback((errorMessage: string): any => {
    if (!errorConfig || !errorMessage) return null
    
    const lowerMessage = errorMessage.toLowerCase()
    const categories = errorConfig.error_config?.error_categories as any
    
    if (!categories) return null
    
    // Search through all error categories
    for (const category of Object.values(categories) as any[]) {
      if (!category?.errors) continue
      
      for (const [errorKey, errorDef] of Object.entries(category.errors) as [string, any][]) {
        // Priority 1: Match by match_patterns if available (most specific)
        if (errorDef?.match_patterns && Array.isArray(errorDef.match_patterns)) {
          for (const pattern of errorDef.match_patterns) {
            if (lowerMessage.includes(pattern.toLowerCase())) {
              return errorDef
            }
          }
        }
        
        // Priority 2: Match by error key name (e.g., FILL_TIMEOUT matches "fill timeout")
        const errorKeyLower = errorKey.toLowerCase().replace(/_/g, ' ')
        if (lowerMessage.includes(errorKeyLower)) {
          return errorDef
        }
        
        // Priority 3: Match by error message
        const messageLower = errorDef?.message?.toLowerCase() || ''
        if (messageLower && lowerMessage.includes(messageLower)) {
          return errorDef
        }
        
        // Priority 4: Match by code (e.g., TEST_001)
        if (errorDef?.code && lowerMessage.includes(errorDef.code.toLowerCase())) {
          return errorDef
        }
        
        // Priority 5: Match phase errors (Fill phase error, Regulation phase error, etc.)
        if (lowerMessage.includes('phase error')) {
          const phaseMatch = lowerMessage.match(/(fill|regulation|stabilization|testing|emptying)\s+phase\s+error/)
          if (phaseMatch) {
            const phase = phaseMatch[1]
            const errorPhase = errorKey.replace(/_PHASE_ERROR/i, '').replace(/_VALVE_CONTROL_ERROR/i, '').toLowerCase()
            if (errorPhase.includes(phase) || phase.includes(errorPhase)) {
              return errorDef
            }
          }
        }
        
        // Priority 6: Match valve control errors
        if (errorKey.includes('VALVE_CONTROL_ERROR') && (lowerMessage.includes('valve control error') || lowerMessage.includes('valve error'))) {
          return errorDef
        }
        
        // Priority 7: Match specific error patterns
        if (errorKey === 'FILL_TIMEOUT' && (lowerMessage.includes('fill timeout') || lowerMessage.includes('fill timeout exceeded'))) {
          return errorDef
        }
        if (errorKey === 'REGULATION_TIMEOUT' && (lowerMessage.includes('regulation timeout') || lowerMessage.includes('regulation timeout exceeded'))) {
          return errorDef
        }
        if (errorKey === 'STABILITY_FAILURE' && (lowerMessage.includes('stability variation') || lowerMessage.includes('stability failure'))) {
          return errorDef
        }
        if (errorKey === 'STABILITY_CHECK_ERROR' && lowerMessage.includes('stability check error')) {
          return errorDef
        }
        if (errorKey === 'PRESSURE_BELOW_THRESHOLD' && lowerMessage.includes('pressure below threshold')) {
          return errorDef
        }
      }
    }
    
    return null
  }, [errorConfig])

  // Parse error details for enhanced display using error config - memoized callback
  // Returns: comprehensive error details including code, message, description, causes, troubleshooting, etc.
  const parseErrorDetails = useCallback((message: string): { 
    errorCode?: string
    errorMessage: string
    description?: string
    possibleCauses?: string[]
    troubleshooting?: string[]
    severity?: string | null
    phase?: string | null
    chamber?: number | null
  } => {
    if (!message || !message.trim()) {
      return { errorMessage: message || '' }
    }
    
    const trimmedMessage = message.trim()
    const lowerMessage = trimmedMessage.toLowerCase()
    
    // Extract phase, chamber, and other details from message
    const chamberMatch = lowerMessage.match(/chamber[s]?[:\s]+(\d+)/i) || 
                        lowerMessage.match(/chambers?[:\s]+([\d,\s]+)/i) ||
                        lowerMessage.match(/for chambers?[:\s]+([\d,\s]+)/i)
    const chamberNum = chamberMatch ? parseInt(chamberMatch[1].trim()) : null
    
    // Extract phase
    let extractedPhase: string | null = null
    const phasePatterns = [
      { pattern: /fill\s+phase/i, phase: 'Fill' },
      { pattern: /regulation\s+phase/i, phase: 'Regulation' },
      { pattern: /stabilization\s+phase/i, phase: 'Stabilization' },
      { pattern: /testing\s+phase/i, phase: 'Testing' },
      { pattern: /emptying\s+phase/i, phase: 'Emptying' },
    ]
    for (const { pattern, phase } of phasePatterns) {
      if (pattern.test(lowerMessage)) {
        extractedPhase = phase
        break
      }
    }
    
    // Extract severity from error config or infer from message
    let extractedSeverity: string | null = null
    if (lowerMessage.includes('critical') || lowerMessage.includes('fatal')) {
      extractedSeverity = 'critical'
    } else if (lowerMessage.includes('high') || lowerMessage.includes('severe')) {
      extractedSeverity = 'high'
    } else if (lowerMessage.includes('medium') || lowerMessage.includes('moderate')) {
      extractedSeverity = 'medium'
    } else if (lowerMessage.includes('low') || lowerMessage.includes('minor')) {
      extractedSeverity = 'low'
    }
    
    // First, try to find error in config to extract comprehensive details
    const errorDef = findErrorInConfig(trimmedMessage)
    if (errorDef) {
      // Extract information from error message for formatting
      const timeoutMatch = lowerMessage.match(/\((\d+)s\)/i) || lowerMessage.match(/(\d+)s\s+for/i) || lowerMessage.match(/timeout[:\s]+(\d+)/i)
      const timeoutSeconds = timeoutMatch ? timeoutMatch[1] : null
      
      const variationMatch = lowerMessage.match(/variation\s+([\d.]+)\s+mbar/i) || 
                            lowerMessage.match(/([\d.]+)\s+mbar\s*>/i)
      const variation = variationMatch ? variationMatch[1] : null
      
      const thresholdMatch = lowerMessage.match(/>\s*([\d.]+)\s+mbar/i) || 
                            lowerMessage.match(/threshold[:\s]+([\d.]+)/i)
      const threshold = thresholdMatch ? thresholdMatch[1] : null
      
      const pressureBelowMatch = lowerMessage.match(/\(([\d.]+)\s*<\s*([\d.]+)\)/i)
      const currentPressure = pressureBelowMatch ? pressureBelowMatch[1] : null
      const thresholdPressure = pressureBelowMatch ? pressureBelowMatch[2] : null
      
      // Build description from error config
      let description = errorDef.description || trimmedMessage
      if (chamberNum) description = description.replace(/{chamber}/g, chamberNum.toString())
      if (timeoutSeconds) description = description.replace(/{timeout}/g, timeoutSeconds)
      if (variation) description = description.replace(/{variation}/g, variation)
      if (threshold || thresholdPressure) description = description.replace(/{threshold}/g, threshold || thresholdPressure || '')
      if (currentPressure) description = description.replace(/{current}/g, currentPressure)
      if (chamberNum) description = description.replace(/{chambers}/g, chamberNum.toString())
      
      // Use severity from config if available, otherwise use extracted
      const finalSeverity = errorDef.severity || extractedSeverity
      
      if (import.meta.env.DEV) {
        console.log(`[MainView] Error matched in config: code=${errorDef.code}, message="${trimmedMessage.substring(0, 50)}"`)
      }
      
      return {
        errorCode: errorDef.code,
        errorMessage: trimmedMessage,
        description,
        possibleCauses: errorDef.possible_causes || [],
        troubleshooting: errorDef.troubleshooting || [],
        severity: finalSeverity,
        phase: extractedPhase || errorDef.phase || null,
        chamber: chamberNum,
      }
    }
    
    // Try to extract error code from message patterns if config didn't match
    let extractedErrorCode: string | undefined = undefined
    
    // Try to find error code pattern in message (e.g., "TEST_001", "FILL_TIMEOUT", "HW_004", etc.)
    // Pattern 1: Standard error codes like TEST_001, HW_004, DB_002
    const standardCodePattern = trimmedMessage.match(/\b([A-Z]{2,}_\d{3})\b/)
    if (standardCodePattern) {
      extractedErrorCode = standardCodePattern[1]
    } else {
      // Pattern 2: Error key patterns like FILL_TIMEOUT, REGULATION_TIMEOUT
      const keyPattern = trimmedMessage.match(/\b([A-Z]{2,}_[A-Z_]+)\b/)
      if (keyPattern) {
        extractedErrorCode = keyPattern[1]
      }
    }
    
    if (import.meta.env.DEV && extractedErrorCode) {
      console.log(`[MainView] Extracted error code from message: ${extractedErrorCode}`)
    }
    
    // Default: return original message and extracted error code with basic details
    return {
      errorCode: extractedErrorCode,
      errorMessage: trimmedMessage,
      description: trimmedMessage,
      possibleCauses: [],
      troubleshooting: [],
      severity: extractedSeverity,
      phase: extractedPhase,
      chamber: chamberNum,
    }
  }, [findErrorInConfig])

  // NOTE: Errors now come ONLY from IPC via errorQueue (handleTestStatus -> extractErrorsFromIPC)
  // The previous currentErrorFromConditions logic is removed - errors are managed via IPC only
  // ErrorHighlight receives errors DIRECTLY from TestManager via IPC, not from conditions
  
  // CRITICAL: Get error message to display - ONLY from error queue (IPC)
  // ErrorHighlight receives errors ONLY from TestManager via IPC
  // No fallback to conditions or statusMessage - errors must come from IPC
  // Memoize error message to prevent excessive re-renders and logging
  const errorMessageForHighlight = useMemo(() => {
    // ONLY check error queue - errors come from IPC (handleTestStatus -> extractErrorsFromIPC)
    if (errorQueue.length > 0 && currentErrorIndex >= 0 && currentErrorIndex < errorQueue.length) {
      return errorQueue[currentErrorIndex].message
    }
    // No error in queue - return empty string (ErrorHighlight will not be shown)
    return ''
  }, [errorQueue, currentErrorIndex])
  
  // Parse error details ONLY if we have an error message from IPC - memoized
  const errorDetails = useMemo(() => {
    try {
      if (errorMessageForHighlight && errorMessageForHighlight.trim() !== '') {
        return parseErrorDetails(errorMessageForHighlight)
      }
      return null
    } catch (error) {
      console.error('[MainView] Error parsing error details:', error)
      // Return a safe fallback to prevent rendering crash
      return {
        errorMessage: errorMessageForHighlight || '',
        errorCode: undefined,
        description: undefined,
        possibleCauses: [],
        troubleshooting: [],
        severity: null,
        phase: null,
        chamber: null,
      }
    }
  }, [errorMessageForHighlight, parseErrorDetails])
  
  // CRITICAL: Error queue is populated ONLY from IPC events (handleTestStatus -> extractErrorsFromIPC)
  // ErrorHighlight receives errors DIRECTLY from TestManager via IPC
  // Errors are NOT detected from statusMessage or conditions - only from IPC
  // All errors come from handleTestStatus() which calls extractErrorsFromIPC()
  // This ensures ErrorHighlight is the ONLY component that receives errors from TestManager
  
  // Debug: Log when errorDismissed changes - only log when values actually change
  const prevErrorDismissedRef = useRef<{ errorDismissed: boolean; errorQueueLength: number } | null>(null)
  useEffect(() => {
    if (import.meta.env.DEV) {
      const currentState = { errorDismissed, errorQueueLength: errorQueue.length }
      const prevState = prevErrorDismissedRef.current
      
      // Only log if state actually changed
      if (!prevState || 
          prevState.errorDismissed !== currentState.errorDismissed ||
          prevState.errorQueueLength !== currentState.errorQueueLength) {
        if (import.meta.env.DEV) {
          console.log('[MainView] errorDismissed changed:', errorDismissed, 'errorQueueLength:', errorQueue.length)
        }
        prevErrorDismissedRef.current = currentState
      }
    }
  }, [errorDismissed, errorQueue.length])
  
  // CRITICAL: Keep statusMessage in sync with error state
  // When errors are cleared (errorQueue is empty and errorDismissed is true), update status to default
  // This ensures StatusControl always reflects the correct state when errors are dismissed
  useEffect(() => {
    const calculatedStatus = getStatusMessage()
    // Only update if the calculated status differs from current status
    // This prevents unnecessary re-renders and status flickering
    if (statusMessage !== calculatedStatus) {
      setStatusMessage(calculatedStatus)
      if (import.meta.env.DEV) {
        console.log('[MainView] Status message synced:', calculatedStatus, {
          errorQueueLength: errorQueue.length,
          errorDismissed,
          displayTestState,
          calculatedStatus
        })
      }
    }
  }, [errorQueue.length, displayTestState, errorDismissed, statusMessage, getStatusMessage])
  
  // Handler to dismiss error
  const handleErrorDismiss = useCallback(() => {
    if (import.meta.env.DEV) {
      console.log('[MainView] Error dismissed by user')
    }
    
    // Get the current error message before removing it
    const currentError = errorQueue[currentErrorIndex]
    const currentErrorMessage = currentError?.message || ''
    
    // Check if this is a pressure sensor error and get error code (before removing from queue)
    const lowerMessage = currentErrorMessage.toLowerCase()
    const isPressureSensorError = lowerMessage.includes('pressure sensor') || 
                                  lowerMessage.includes('ads1115') ||
                                  lowerMessage.includes('pressure sensor not available') ||
                                  lowerMessage.includes('pressure sensor initialization') ||
                                  errorDetails?.errorCode === 'HW_003' || 
                                  errorDetails?.errorCode === 'HW_004'
    const pressureSensorErrorCode = errorDetails?.errorCode || (isPressureSensorError ? 'HW_003' : null)
    // Check if this is a pressure sensor initialization error
    const isPressureInitError = (lowerMessage.includes('pressure sensor') && lowerMessage.includes('initialization')) ||
                                (errorDetails?.errorCode === 'HW_003' && lowerMessage.includes('initialization'))
    
    // Check if this is a UART Arduino error (HW_011 through HW_020)
    const isUARTArduinoError = lowerMessage.includes('uart') ||
                               lowerMessage.includes('arduino') ||
                               lowerMessage.includes('serial port') ||
                               (errorDetails?.errorCode && 
                                ['HW_011', 'HW_012', 'HW_013', 'HW_014', 'HW_015', 'HW_016', 'HW_017', 'HW_018', 'HW_019', 'HW_020'].includes(errorDetails?.errorCode || ''))
    const uartArduinoErrorCode = errorDetails?.errorCode || (isUARTArduinoError ? 'HW_011' : null)
    
    // Check if this is an EtherCAT error (HW_021, HW_022, HW_023)
    const isEtherCATError = lowerMessage.includes('ethercat') ||
                            lowerMessage.includes('ethercat initialization') ||
                            (errorDetails?.errorCode && 
                             ['HW_021', 'HW_022', 'HW_023'].includes(errorDetails?.errorCode || ''))
    const etherCATErrorCode = errorDetails?.errorCode || (isEtherCATError ? 'HW_021' : null)
    
    // Check if this is a GPIO initialization error (HW_001 when not initialized)
    const isGPIOInitError = (lowerMessage.includes('gpio') && lowerMessage.includes('initialization')) ||
                            (errorDetails?.errorCode === 'HW_001' && lowerMessage.includes('initialization')) ||
                            (errorDetails?.errorCode === 'HW_001' && lowerMessage.includes('not available'))
    const gpioInitErrorCode = errorDetails?.errorCode || (isGPIOInitError ? 'HW_001' : null)
    
    // Debug logging (works in both dev and production)
    if (isPressureSensorError) {
      console.log('[MainView] Detected pressure sensor error, errorCode:', pressureSensorErrorCode, 'message:', currentErrorMessage.substring(0, 100))
    }
    if (isUARTArduinoError) {
      console.log('[MainView] Detected UART Arduino error, errorCode:', uartArduinoErrorCode, 'message:', currentErrorMessage.substring(0, 100))
    }
    
    // CRITICAL: If this was a pressure sensor initialization error, attempt to re-initialize the sensor
    // This allows the user to recover from pressure sensor initialization errors by dismissing the error
    // Call this immediately when pressure sensor initialization error is dismissed, regardless of queue state
    // clearPressureSensorError will handle both clearing the error state and re-initializing the ADS1115
    // Handle both initialization errors (HW_003 when not initialized) and read errors (HW_004)
    if (isPressureSensorError && pressureSensorErrorCode && typeof window !== 'undefined' && window.electronAPI) {
      const electronAPI = window.electronAPI as any
      // Use the correct IPC method: clearPressureSensorError (exposed via preload script)
      if (electronAPI.clearPressureSensorError && typeof electronAPI.clearPressureSensorError === 'function') {
        console.log('[MainView] Calling clearPressureSensorError with errorCode:', pressureSensorErrorCode)
        electronAPI.clearPressureSensorError(pressureSensorErrorCode)
          .then(() => {
            console.log('[MainView] âœ… Pressure sensor error cleared, re-initialization attempted')
            // After retry, check if initialization succeeded
            // If it failed again, the error will be shown via the hardware error check
            setTimeout(async () => {
              try {
                const errorState = await hardwareApi.getPressureSensorErrorState()
                  if (errorState.hasErrors && (errorState.errorCodes.includes('HW_003') || errorState.errorCodes.includes('HW_004'))) {
                  // Initialization or read error still present - add error back to queue if initialization failed
                  const isInitFailed = errorState.errorCodes.includes('HW_003') && !errorState.isInitialized
                  if (isInitFailed) {
                    const errorMsg = errorState.lastError || 'Pressure sensor initialization failed again. Please check I2C connection and hardware.'
                  setErrorQueue(prevQueue => {
                    const exists = prevQueue.some(err => err.message.includes('Pressure sensor initialization'))
                    if (exists) return prevQueue
                    
                    const newError: ErrorItem = {
                      message: errorMsg,
                      timestamp: Date.now(),
                      id: `hardware-init-pressure-retry-${Date.now()}`
                    }
                    setCurrentErrorIndex(0)
                    setErrorDismissed(false)
                    return [newError, ...prevQueue]
                  })
                  }
                }
              } catch (err) {
                // Ignore errors when checking
              }
            }, 3000) // Check after 3 seconds
          })
          .catch((error: any) => {
            console.warn('[MainView] âŒ Error clearing/reinitializing pressure sensor:', error)
            // If retry failed, add error back to queue
            const errorMsg = error?.message || 'Pressure sensor re-initialization failed. Please check I2C connection and hardware.'
            setErrorQueue(prevQueue => {
              const exists = prevQueue.some(err => err.message.includes('Pressure sensor'))
              if (exists) return prevQueue
              
              const newError: ErrorItem = {
                message: errorMsg,
                timestamp: Date.now(),
                id: `hardware-init-pressure-retry-failed-${Date.now()}`
              }
              setCurrentErrorIndex(0)
              setErrorDismissed(false)
              return [newError, ...prevQueue]
            })
          })
      } else {
        console.warn('[MainView] electronAPI.clearPressureSensorError not available')
      }
    }
    
    // CRITICAL: If this was a UART Arduino error, attempt to re-initialize the UART Arduino manager
    // This allows the user to recover from UART Arduino errors by dismissing the error
    // Call this immediately when UART Arduino error is dismissed, regardless of queue state
    // clearGPIOError will handle both clearing the error state and re-initializing the UART Arduino
    if (isUARTArduinoError && uartArduinoErrorCode && typeof window !== 'undefined' && window.electronAPI) {
      const electronAPI = window.electronAPI as any
      // Use the correct IPC method: clearGPIOError (exposed via preload script)
      if (electronAPI.clearGPIOError && typeof electronAPI.clearGPIOError === 'function') {
        console.log('[MainView] Calling clearGPIOError with errorCode:', uartArduinoErrorCode)
        electronAPI.clearGPIOError(uartArduinoErrorCode)
          .then(() => {
            console.log('[MainView] âœ… UART Arduino error cleared, re-initialization attempted')
            // After retry, check if initialization succeeded
            // If it failed again, the error will be shown via the hardware error check
            setTimeout(async () => {
              try {
                const errorState = await hardwareApi.getGPIOErrorState()
                // Check for UART initialization errors (HW_011) or connection lost (HW_012) when not initialized
                const isInitFailed = errorState.hasErrors && 
                  (errorState.errorCodes.includes('HW_011') || errorState.errorCodes.includes('HW_012')) &&
                  !errorState.isInitialized
                if (isInitFailed) {
                  // Initialization failed again - add error back to queue
                  const errorMsg = errorState.lastError || 'Communication with the IO module initialization failed again. Please check serial port connection and hardware.'
                  setErrorQueue(prevQueue => {
                    const exists = prevQueue.some(err => 
                      err.message.includes('Communication with the IO module') ||
                      err.message.includes('UART') ||
                      err.message.includes('Arduino')
                    )
                    if (exists) return prevQueue
                    
                    const newError: ErrorItem = {
                      message: errorMsg,
                      timestamp: Date.now(),
                      id: `hardware-init-uart-retry-${Date.now()}`
                    }
                    setCurrentErrorIndex(0)
                    setErrorDismissed(false)
                    return [newError, ...prevQueue]
                  })
                }
              } catch (err) {
                // Ignore errors when checking
              }
            }, 3000) // Check after 3 seconds
          })
          .catch((error: any) => {
            console.warn('[MainView] âŒ Error clearing/reinitializing UART Arduino:', error)
            // If retry failed, add error back to queue
            const errorMsg = error?.message || 'Communication with the IO module re-initialization failed. Please check serial port connection and hardware.'
            setErrorQueue(prevQueue => {
              const exists = prevQueue.some(err => 
                err.message.includes('Communication with the IO module') ||
                err.message.includes('UART') ||
                err.message.includes('Arduino')
              )
              if (exists) return prevQueue
              
              const newError: ErrorItem = {
                message: errorMsg,
                timestamp: Date.now(),
                id: `hardware-init-uart-retry-failed-${Date.now()}`
              }
              setCurrentErrorIndex(0)
              setErrorDismissed(false)
              return [newError, ...prevQueue]
            })
          })
      } else {
        console.warn('[MainView] electronAPI.clearGPIOError not available')
      }
    }
    
    // CRITICAL: If this was a hardware initialization error (EtherCAT, UART, or GPIO), attempt to re-initialize
    // This allows the user to recover from initialization errors by dismissing the error
    // Call this immediately when initialization error is dismissed, regardless of queue state
    // clearGPIOError will handle both clearing the error state and re-initializing the hardware
    
    // Handle GPIO initialization error
    if (isGPIOInitError && gpioInitErrorCode && typeof window !== 'undefined' && window.electronAPI) {
      const electronAPI = window.electronAPI as any
      if (electronAPI.clearGPIOError && typeof electronAPI.clearGPIOError === 'function') {
        console.log('[MainView] Calling clearGPIOError for GPIO with errorCode:', gpioInitErrorCode)
        electronAPI.clearGPIOError(gpioInitErrorCode)
          .then(() => {
            console.log('[MainView] âœ… GPIO error cleared, re-initialization attempted')
            // After retry, check if initialization succeeded
            setTimeout(async () => {
              try {
                const errorState = await hardwareApi.getGPIOErrorState()
                if (errorState.hasErrors && errorState.errorCodes.includes('HW_001') && !errorState.isInitialized) {
                  // Initialization failed again - add error back to queue
                  const errorMsg = errorState.lastError || 'GPIO initialization failed again. Please check GPIO hardware and permissions.'
                  setErrorQueue(prevQueue => {
                    const exists = prevQueue.some(err => err.message.includes('GPIO initialization'))
                    if (exists) return prevQueue
                    
                    const newError: ErrorItem = {
                      message: errorMsg,
                      timestamp: Date.now(),
                      id: `hardware-init-gpio-retry-${Date.now()}`
                    }
                    setCurrentErrorIndex(0)
                    setErrorDismissed(false)
                    return [newError, ...prevQueue]
                  })
                }
              } catch (err) {
                // Ignore errors when checking
              }
            }, 3000) // Check after 3 seconds
          })
          .catch((error: any) => {
            console.warn('[MainView] âŒ Error clearing/reinitializing GPIO:', error)
            // If retry failed, add error back to queue
            const errorMsg = error?.message || 'GPIO re-initialization failed. Please check GPIO hardware and permissions.'
            setErrorQueue(prevQueue => {
              const exists = prevQueue.some(err => err.message.includes('GPIO'))
              if (exists) return prevQueue
              
              const newError: ErrorItem = {
                message: errorMsg,
                timestamp: Date.now(),
                id: `hardware-init-gpio-retry-failed-${Date.now()}`
              }
              setCurrentErrorIndex(0)
              setErrorDismissed(false)
              return [newError, ...prevQueue]
            })
          })
      }
    }
    
    // CRITICAL: Handle EtherCAT initialization error - attempt to re-initialize
    // This allows the user to recover from EtherCAT initialization errors by dismissing the error
    // Call this immediately when EtherCAT error is dismissed, regardless of queue state
    // clearGPIOError will handle both clearing the error state and re-initializing EtherCAT
    if (isEtherCATError && etherCATErrorCode && typeof window !== 'undefined' && window.electronAPI) {
      const electronAPI = window.electronAPI as any
      // Use the correct IPC method: clearGPIOError (exposed via preload script)
      if (electronAPI.clearGPIOError && typeof electronAPI.clearGPIOError === 'function') {
        console.log('[MainView] Calling clearGPIOError for EtherCAT with errorCode:', etherCATErrorCode)
        electronAPI.clearGPIOError(etherCATErrorCode)
          .then(() => {
            console.log('[MainView] âœ… EtherCAT error cleared, re-initialization attempted')
            // After retry, check if initialization succeeded
            // If it failed again, the error will be shown via the hardware error check
            setTimeout(async () => {
              try {
                const errorState = await hardwareApi.getGPIOErrorState()
                // Check for EtherCAT initialization errors (HW_021) or connection lost (HW_022) when not initialized
                const isInitFailed = errorState.hasErrors && 
                  (errorState.errorCodes.includes('HW_021') || errorState.errorCodes.includes('HW_022')) && 
                  !errorState.isInitialized
                if (isInitFailed) {
                  // Initialization failed again - add error back to queue
                  const errorMsg = errorState.lastError || 'EtherCAT initialization failed again. Please check hardware connection and permissions.'
                  console.log('[MainView] âš ï¸ EtherCAT re-initialization failed, adding error back to queue:', errorMsg)
                  setErrorQueue(prevQueue => {
                    const exists = prevQueue.some(err => 
                      err.message.includes('EtherCAT initialization') ||
                      err.message.toLowerCase().includes('ethercat initialization') ||
                      err.message.toLowerCase().includes('ethercat')
                    )
                    if (exists) {
                      console.log('[MainView] EtherCAT error already in queue after retry, skipping')
                      return prevQueue
                    }
                    
                    const newError: ErrorItem = {
                      message: errorMsg,
                      timestamp: Date.now(),
                      id: `hardware-init-ethercat-retry-${Date.now()}`
                    }
                    setCurrentErrorIndex(0)
                    setErrorDismissed(false)
                    console.log('[MainView] âœ… EtherCAT error re-added to queue after failed retry')
                    return [newError, ...prevQueue]
                  })
                } else {
                  // Success! EtherCAT is now initialized
                  console.log('[MainView] âœ… EtherCAT re-initialization successful - hardware is now available')
                }
              } catch (err) {
                console.error('[MainView] Error checking EtherCAT error state after retry:', err)
              }
            }, 3000) // Check after 3 seconds to allow initialization to complete
          })
          .catch((error: any) => {
            console.warn('[MainView] âŒ Error clearing/reinitializing EtherCAT:', error)
            // If retry failed, add error back to queue with the actual error message
            const errorMsg = error?.message || 'EtherCAT re-initialization failed. Please check hardware connection and permissions.'
            console.log('[MainView] Adding EtherCAT error back to queue after clearGPIOError failure:', errorMsg)
            setErrorQueue(prevQueue => {
              const exists = prevQueue.some(err => 
                err.message.includes('EtherCAT') ||
                err.message.toLowerCase().includes('ethercat')
              )
              if (exists) {
                console.log('[MainView] EtherCAT error already in queue after clearGPIOError failure, skipping')
                return prevQueue
              }
              
              const newError: ErrorItem = {
                message: errorMsg,
                timestamp: Date.now(),
                id: `hardware-init-ethercat-retry-failed-${Date.now()}`
              }
              setCurrentErrorIndex(0)
              setErrorDismissed(false)
              console.log('[MainView] âœ… EtherCAT error re-added to queue after clearGPIOError failure')
              return [newError, ...prevQueue]
            })
          })
      } else {
        console.warn('[MainView] electronAPI.clearGPIOError not available')
      }
    }
    
    // Remove current error from queue
    setErrorQueue(prevQueue => {
      const newQueue = prevQueue.filter((_, index) => index !== currentErrorIndex)
      
      // CRITICAL: Mark this error as dismissed to prevent it from being re-added
      // Use normalized error message for comparison (using shared normalizeError function)
      if (currentErrorMessage.trim() !== '') {
        const normalizedError = normalizeError(currentErrorMessage)
        dismissedErrorsRef.current.add(normalizedError)
        if (import.meta.env.DEV) {
          console.log('[MainView] Marked error as dismissed (will not re-add):', currentErrorMessage.substring(0, 50))
        }
        
        // CRITICAL: Save error to error history for errors that occur outside of tests when tests are running
        // Only save if test is currently running (isRunning is true and testState is not IDLE)
        // Test-related errors are already saved by TestManager, so we only save hardware/system errors
        if (isRunning && testState !== 'IDLE') {
          // Check if this is a hardware/system error (not a test error)
          // Hardware errors: GPIO, UART, EtherCAT, Pressure sensor initialization failures
          const isHardwareError = isGPIOInitError || isUARTArduinoError || isEtherCATError || isPressureSensorError
          
          if (isHardwareError) {
            // Get current test information for error history
            testApi.getTestStatus()
              .then(async (testStatus: any) => {
                try {
                  // Determine error code
                  let errorCode: string | null = null
                  if (isGPIOInitError) {
                    errorCode = gpioInitErrorCode || 'HW_001'
                  } else if (isUARTArduinoError) {
                    errorCode = uartArduinoErrorCode || 'HW_011'
                  } else if (isEtherCATError) {
                    errorCode = etherCATErrorCode || 'HW_021'
                  } else if (isPressureSensorError) {
                    errorCode = pressureSensorErrorCode || 'HW_003'
                  }
                  
                  // Prepare error data for saving
                  const errorData: any = {
                    error_message: currentErrorMessage,
                    error_code: errorDetails?.errorCode || errorCode,
                    error_type: errorDetails?.description || 'Hardware initialization error',
                    severity: (errorDetails?.severity?.toLowerCase() as 'low' | 'medium' | 'high' | 'critical') || 'high',
                    phase: testState, // Current test phase (FILLING, REGULATING, STABILIZING, TESTING, EMPTYING)
                    status_message: statusMessage,
                    failure_reason: currentErrorMessage,
                    // Include test information if available
                    test_id: testStatus?.test_id || null,
                    test_timestamp: testStatus?.start_time || null,
                    test_mode: testMode,
                    reference_id: currentReferenceId || null,
                    operator_id: user?.id || null,
                    operator_username: user?.username || null,
                    details: `Hardware error occurred during test phase: ${testState}. Error: ${currentErrorMessage}`
                  }
                  
                  // Save to error history via IPC
                  if (typeof window !== 'undefined' && window.electronAPI) {
                    const electronAPI = window.electronAPI as any
                    if (electronAPI.saveErrorToHistory && typeof electronAPI.saveErrorToHistory === 'function') {
                      await electronAPI.saveErrorToHistory(errorData)
                      if (import.meta.env.DEV) {
                        console.log('[MainView] âœ… Saved hardware error to error history:', errorData.error_code, 'during test phase:', testState)
                      }
                    }
                  }
                } catch (saveError: any) {
                  // Don't fail - error history saving is not critical
                  if (import.meta.env.DEV) {
                    console.warn('[MainView] Failed to save error to history:', saveError)
                  }
                }
              })
              .catch((statusError: any) => {
                // Don't fail - test status fetch is not critical
                if (import.meta.env.DEV) {
                  console.warn('[MainView] Could not fetch test status for error history:', statusError)
                }
              })
          }
        }
      }
      
      // If there are more errors in queue, show the next one
      if (newQueue.length > 0) {
        // Show the first error in the remaining queue
        setCurrentErrorIndex(0)
        setErrorDismissed(false) // Reset for next error
        if (import.meta.env.DEV) {
          console.log('[MainView] Showing next error from queue:', newQueue[0].message)
        }
      } else {
        // No more errors, reset to IDLE state
        setCurrentErrorIndex(0)
        setErrorDismissed(true)
        
        // CRITICAL: Clear error state from StatusControl when all errors are dismissed
        // Reset display test state to IDLE and update status message to default
        // Update immediately to ensure status is cleared right away
        if (displayTestState === 'ERROR') {
          setDisplayTestState('IDLE')
        }
        // Update status message to default immediately
        setStatusMessage(DEFAULT_STATUS_MESSAGE)
        
        // CRITICAL: Always clear error state in TestManager when all errors are dismissed
        // This ensures TestManager's internal error state is cleared, regardless of test state
        // TestManager.clearErrorState() will:
        // 1. Clear dismissed errors set
        // 2. Clear last broadcasted status message
        // 3. Clear last broadcasted failure reasons
        // 4. Force status broadcast to update UI
        // This is important even if test is not in ERROR state, as errors might have been
        // stored in TestManager's internal state
        testApi.clearErrorState().catch((error) => {
          if (import.meta.env.DEV) {
            console.warn('[MainView] Error clearing error state in TestManager:', error)
          }
        })
        
        // Clear extracted errors ref to allow new errors to be processed
        lastExtractedErrorsRef.current = []
        lastExtractedErrorKeywordsRef.current = []
        
        // CRITICAL: DO NOT clear dismissed errors when queue becomes empty
        // This prevents the same error from being re-extracted during emptying
        // Dismissed errors should only be cleared when a new test starts
        // This ensures that once an error is dismissed, it won't reappear even if
        // the backend continues to broadcast the same status_message during emptying
        if (import.meta.env.DEV) {
          console.log('[MainView] Error queue cleared, status updated to default')
        }
      }
      
      return newQueue
    })
  }, [errorQueue, currentErrorIndex, displayTestState, testState, isRunning, DEFAULT_STATUS_MESSAGE, errorDetails, testMode, currentReferenceId, user, statusMessage])
  
  // CRITICAL: ErrorHighlight is the ONLY component that receives errors from TestManager
  // ErrorHighlight receives errors DIRECTLY from TestManager via IPC in handleTestStatus()
  // Errors are managed via errorQueue which is populated ONLY from IPC events (extractErrorsFromIPC)
  // StatusControl does NOT capture errors - it only reflects ErrorHighlight's visibility
  const hasErrorInQueue = errorQueue.length > 0 && currentErrorIndex >= 0 && currentErrorIndex < errorQueue.length
  
  // Show ErrorHighlight ONLY if we have errors in queue (from IPC/TestManager)
  // ErrorHighlight is the SINGLE SOURCE OF TRUTH for error display
  // StatusControl will show error state ONLY when ErrorHighlight is visible
  const shouldShowErrorHighlight = hasErrorInQueue && !errorDismissed
  
  // Debug logging for ErrorHighlight visibility (development only) - only log when values actually change
  const prevVisibilityRef = useRef<{ errorQueueLength: number; currentErrorIndex: number; hasErrorInQueue: boolean; errorDismissed: boolean; shouldShowErrorHighlight: boolean; errorMessage: string } | null>(null)
  useEffect(() => {
    if (import.meta.env.DEV) {
      const currentState = {
        errorQueueLength: errorQueue.length,
        currentErrorIndex,
        hasErrorInQueue,
        errorDismissed,
        shouldShowErrorHighlight,
        errorMessage: errorMessageForHighlight?.substring(0, 50) || ''
      }
      const prevState = prevVisibilityRef.current
      
      // Only log if state actually changed
      if (!prevState ||
          prevState.errorQueueLength !== currentState.errorQueueLength ||
          prevState.currentErrorIndex !== currentState.currentErrorIndex ||
          prevState.hasErrorInQueue !== currentState.hasErrorInQueue ||
          prevState.errorDismissed !== currentState.errorDismissed ||
          prevState.shouldShowErrorHighlight !== currentState.shouldShowErrorHighlight ||
          prevState.errorMessage !== currentState.errorMessage) {
        if (import.meta.env.DEV) {
          console.log('[MainView] ErrorHighlight visibility check:', JSON.stringify(currentState, null, 2))
        }
        prevVisibilityRef.current = currentState
      }
    }
  }, [errorQueue.length, currentErrorIndex, hasErrorInQueue, errorDismissed, shouldShowErrorHighlight, errorMessageForHighlight])

  return (
    <div style={{ minHeight: '100vh', height: '100vh', backgroundColor: colors.background, overflow: 'hidden', touchAction: 'pan-x pan-y' }}>
      <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px', height: 'calc(100vh - 160px)', overflow: 'hidden', touchAction: 'pan-x pan-y' }}>
        {/* Mode and Reference Section */}
        <div
          style={{
            backgroundColor: colors.white,
            border: `2px solid ${colors.border}`,
            borderRadius: '10px',
            padding: '20px',
            height: `${TEST_MODE_CARD_HEIGHT}px`,
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'stretch',
            gap: '24px',
            position: 'relative',
          }}
        >
          <div
            style={{
              width: '200px',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <img
              src={modeImages[testMode]}
              alt={`${modeNames[testMode]} mode illustration`}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minWidth: 0 }}>
            <div>
              <div style={{ fontSize: '18px', color: colors.textSecondary, marginBottom: '5px' }}>
                {t('test.mode')}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '20px', fontWeight: 'bold', color: colors.text }}>
                  {modeNames[testMode]}
                </div>
                <div style={{ fontSize: '15px', color: colors.textSecondary, fontStyle: 'italic' }}>
                  {modeDescriptions[testMode]}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            </div>

            {testMode !== 'manual' && (
              <div style={{ width: '100%', maxWidth: '560px', position: 'relative' }}>
                <div style={{ width: '100%' }}>
                  <BarcodeScanner
                    systemSettings={systemSettings}
                    testMode={testMode}
                    onBarcodeScanned={handleBarcodeScanned}
                    onError={(msg) => setStatusMessage(`Error: ${msg}`)}
                    currentReferenceId={currentReferenceId}
                    onScanningStateChange={setIsScanning}
                  />
                </div>
              </div>
            )}
          </div>

          {/* CRITICAL: ErrorHighlight receives errors ONLY from TestManager via IPC */}
          {/* ErrorHighlight is the ONLY component that displays errors from TestManager */}
          {/* Errors come from errorQueue which is populated by handleTestStatus() -> extractErrorsFromIPC() */}
          {shouldShowErrorHighlight && errorMessageForHighlight && errorMessageForHighlight.trim() !== '' && (
            <div
              style={{
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                marginLeft: 'auto',
                maxWidth: '1200px', // Increased to allow larger error box
                // No height constraint - allows error box to grow vertically
              }}
            >
              {errorDetails ? (
                <ErrorHighlight 
                  message={errorDetails.errorMessage || errorMessageForHighlight}
                  errorCode={errorDetails.errorCode}
                  variant="error"
                  size="large"
                  animation="pulse"
                  dismissible={true}
                  onDismiss={handleErrorDismiss}
                  ariaLive="assertive"
                  role="alert"
                />
              ) : (
                <ErrorHighlight 
                  message={errorMessageForHighlight}
                  errorCode={undefined}
                  variant="error"
                  size="large"
                  animation="pulse"
                  dismissible={true}
                  onDismiss={handleErrorDismiss}
                  ariaLive="assertive"
                  role="alert"
                />
              )}
            </div>
          )}
        </div>

        {/* Chamber Gauges Section */}
        <div
          style={{
            backgroundColor: colors.white,
            border: `2px solid ${colors.border}`,
            borderRadius: '10px',
            padding: '20px',
            flex: 1,
            minHeight: 0,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              display: 'grid',
              // CRITICAL: When chamberCount is 1, create only 1 column
              gridTemplateColumns: chamberCount === 1 ? '1fr' : `repeat(${chamberCount}, 1fr)`,
              gap: '20px',
              height: '100%',
            }}
          >
            {useMemo(() => {
              // Use chamberCount from context (build-time constant)
              // Filter chambers state to only include configured ones (safety filter)
              const filteredChambers = chambers.filter(c => c.chamber < chamberCount)
              // CRITICAL: When chamberCount is 1, only create array with 1 element [0]
              // Create array of chamber indices up to chamber_count
              const chamberIndices = Array.from({ length: chamberCount }, (_, i) => i)
              if (import.meta.env.DEV) {
                console.log(`[MainView] Rendering ${chamberIndices.length} gauge(s) for chamberCount=${chamberCount}`, {
                  chamberCount,
                  chamberIndices,
                  filteredChambersCount: filteredChambers.length,
                  allChambersCount: chambers.length
                })
              }
              return chamberIndices.map((index) => {
                const fallbackChamberState: ChamberState = {
                  chamber: index,
                  enabled: testMode !== 'manual',
                  pressure_target: testMode === 'manual' ? 250 : null,
                  pressure_threshold: testMode === 'manual' ? 220 : null,
                  pressure_tolerance: testMode === 'manual' ? 20 : null,
                  current_pressure: 0,
                  phase: 'IDLE',
                  result: null,
                }

                // Find chamber by index, not array position (chambers might not be in order)
                const chamberState = filteredChambers.find(c => c.chamber === index) || fallbackChamberState
              
              // Rendering chambers
              
              // Pass chamberState to getChamberConfig so it can use values in manual mode
              const config = getChamberConfig(index, chamberState)
              
              // Chamber config applied
              
              const failed = chamberState.result === false
              
              // Use chamber-specific values from config (which prioritizes reference, then chamberState, then defaults)
              const isReferenceMode = testMode === 'reference' || testMode === 'sequential'
              const referenceLoaded = Boolean(reference)
              const chamberTargetPressure = isReferenceMode && !referenceLoaded ? null : config.target
              const chamberThresholdPressure = isReferenceMode && !referenceLoaded ? null : config.threshold
              const chamberTolerance = isReferenceMode && !referenceLoaded ? null : config.tolerance
              
              // Determine gauge enabled state based on mode and reference status:
              // - Manual mode: use enabled state from database settings (chamberState.enabled)
              // - Reference/Sequential mode with reference loaded: use enabled state from reference
              //   - If reference has chambers array: use chamber-specific enabled state
              //   - If reference has legacy parameters: all chambers enabled (true)
              //   - If chamber not found in reference: disabled (false)
              // - Reference/Sequential mode without reference: disabled (false)
              let gaugeEnabled: boolean
              if (testMode === 'manual') {
                // Manual mode: use enabled state from database settings
                gaugeEnabled = chamberState.enabled
              } else if (referenceLoaded && reference) {
                // Reference/Sequential mode with reference loaded
                if (reference.chambers && Array.isArray(reference.chambers)) {
                  // New format: find chamber in reference
                  // CRITICAL: Reference chambers use 1-based numbering (chamber: 1, 2, 3)
                  // index is 0-based (0, 1, 2), so we need to convert: c.chamber === index + 1
                  // Find chamber by 1-based number (index + 1 converts 0-based to 1-based)
                  const refChamber = reference.chambers.find(c => c.chamber === index + 1)
                  // CRITICAL: Only enable chambers that are explicitly enabled in the reference
                  // Do NOT default to true - only enable if refChamber exists AND refChamber.enabled === true
                  if (refChamber) {
                    gaugeEnabled = refChamber.enabled === true // Explicitly check for true, default to false
                  } else {
                    // Chamber not found in reference: disabled
                    gaugeEnabled = false
                  }
                } else if (reference.parameters) {
                  // Legacy format: all chambers enabled
                  gaugeEnabled = true
                } else {
                  // No valid reference format: disabled
                  gaugeEnabled = false
                }
              } else {
                // Reference/Sequential mode without reference: disabled
                gaugeEnabled = false
              }
              
              // Make gauge bigger for all modes
              const gaugeSize = 450
              
              // Set pressure to 0 if test state is IDLE
              const displayPressure = testState === 'IDLE' ? 0 : chamberState.current_pressure
              
              return (
                <div key={index} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <ChamberGauge
                    chamberIndex={index}
                    currentPressure={displayPressure}
                    targetPressure={chamberTargetPressure}
                    thresholdPressure={chamberThresholdPressure}
                    tolerance={chamberTolerance}
                    enabled={gaugeEnabled}
                    failed={failed}
                    result={chamberState.result}
                    showWarnings={true}
                    size={gaugeSize}
                    hideLabel={chamberCount === 1 && index === 0}
                  />
                </div>
              )
            })
            }, [chamberCount, chambers, testMode, reference, testState, getChamberConfig])}
          </div>
        </div>

        {/* Status Control Section */}
        {(() => {
          // CRITICAL: StatusControl does NOT receive errors from TestManager
          // StatusControl ONLY shows error state based on ErrorHighlight's visibility
          // ErrorHighlight is the ONLY component that receives errors from TestManager via IPC
          // StatusControl's error state is SOLELY determined by ErrorHighlight (shouldShowErrorHighlight)
          // StatusControl NEVER detects errors itself - it only reflects ErrorHighlight's state
          const shouldShowError = shouldShowErrorHighlight
          
          // StatusControl should only show error state, not error details
          // Error details are shown in ErrorHighlight component
          
          // Determine if a product has been scanned (for reference/sequential modes)
          // In both reference and sequential modes:
          //   - First scan: loads reference (currentReferenceId is set, currentBarcodeRef may equal reference ID)
          //   - Second scan: scans product (currentBarcodeRef is set to product barcode, different from reference ID)
          // Product is considered scanned when:
          //   - currentBarcodeRef exists AND
          //   - currentBarcodeRef is different from currentReferenceId (meaning a product barcode was scanned)
          // This applies to BOTH reference and sequential modes
          const hasProductScanned = (testMode === 'reference' || testMode === 'sequential') 
            ? (currentBarcodeRef.current !== null && 
               currentBarcodeRef.current !== currentReferenceId &&
               currentReferenceId !== null) // Reference must be loaded, and barcode must be different (product scan)
            : false // Manual mode doesn't need product scan
          
          return (
            <StatusControl
              statusMessage={statusMessage}
              isRunning={isRunning}
              onStart={handleStart}
              onStop={handleStop}
              statusBgColor={statusColors.bg}
              statusBorderColor={statusColors.border}
              statusTextColor={statusColors.text}
              testState={displayTestState}
              elapsedTime={elapsedTime}
              totalTime={targetTimeSeconds}
              isStartDisabled={isStartDisabled}
              errorDismissed={errorDismissed}
              hasError={shouldShowError}
              testMode={testMode}
              hasProductScanned={hasProductScanned}
            />
          )
        })()}
      </div>

    </div>
  )
}

