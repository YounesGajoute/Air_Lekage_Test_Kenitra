import { useEffect, useState, useRef, memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Play, Square } from 'lucide-react'
import { colors } from '../../lib/colors'
import type { TestState, TestMode } from '../../types/test.types'
import { getPhaseDisplayName } from '../../lib/testState'
import { getStatusBackgroundColor, getStatusBorderColor } from '../../lib/statusColors'

// Helper to create touch handlers that don't block scrolling
function createTouchHandlers(onClick: () => void) {
  let touchStartTime = 0
  let touchStartPos = { x: 0, y: 0 }

  return {
    onTouchStart: (e: React.TouchEvent) => {
      touchStartTime = Date.now()
      if (e.touches[0]) {
        touchStartPos = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        }
      }
      e.stopPropagation()
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const touchEndTime = Date.now()
      const touchDuration = touchEndTime - touchStartTime
      const touch = e.changedTouches[0]

      if (touch) {
        const touchEndPos = {
          x: touch.clientX,
          y: touch.clientY,
        }
        const deltaX = Math.abs(touchEndPos.x - touchStartPos.x)
        const deltaY = Math.abs(touchEndPos.y - touchStartPos.y)
        const totalMovement = Math.sqrt(deltaX * deltaX + deltaY * deltaY)

        // Only trigger click if it was a tap (short duration, small movement)
        if (touchDuration < 300 && totalMovement < 10) {
          e.stopPropagation()
          onClick()
        }
      }
    },
    onTouchCancel: (e: React.TouchEvent) => {
      e.stopPropagation()
    },
  }
}

interface StatusControlProps {
  statusMessage: string
  isRunning: boolean
  onStart: () => void
  onStop: () => void
  statusBgColor?: string
  statusBorderColor?: string
  statusTextColor?: string
  testState?: TestState
  elapsedTime?: number
  totalTime?: number
  isStartDisabled?: boolean
  errorDismissed?: boolean
  hasError?: boolean
  testMode?: TestMode
  hasProductScanned?: boolean // True when a product barcode has been scanned (for reference/sequential modes)
}

export const StatusControl = memo(function StatusControl({ 
  statusMessage, 
  isRunning, 
  onStart, 
  onStop,
  statusBgColor = colors.statusBg,
  statusBorderColor = colors.statusBorder,
  statusTextColor = colors.statusText,
  testState = 'IDLE',
  elapsedTime = 0,
  totalTime = 0,
  isStartDisabled = false,
  errorDismissed = false,
  hasError = false,
  testMode = 'manual',
  hasProductScanned = false
}: StatusControlProps) {
  const { t } = useTranslation()
  // Internal state for TESTING phase: calculate elapsed time independently
  const [localElapsedTime, setLocalElapsedTime] = useState(0)
  const testingStartTimeRef = useRef<number | null>(null)
  const intervalRef = useRef<NodeJS.Timeout | null>(null)

  // Handle TESTING phase: start/stop local timer
  useEffect(() => {
    if (testState === 'TESTING') {
      // Start local timer when entering TESTING phase
      if (testingStartTimeRef.current === null) {
        testingStartTimeRef.current = Date.now()
        setLocalElapsedTime(0)
      }

      // Update elapsed time every 100ms for smooth progress
      intervalRef.current = setInterval(() => {
        if (testingStartTimeRef.current !== null) {
          const elapsed = (Date.now() - testingStartTimeRef.current) / 1000
          setLocalElapsedTime(elapsed)
        }
      }, 100)
    } else {
      // Stop timer and reset when exiting TESTING phase
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
      // Reset timer state when not in TESTING phase
      testingStartTimeRef.current = null
      setLocalElapsedTime(0)
    }

    // Cleanup on unmount or phase change
    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [testState])

  // Use local elapsed time during TESTING, otherwise use prop-based elapsedTime
  const effectiveElapsedTime = testState === 'TESTING' ? localElapsedTime : elapsedTime

  // Calculate progress for TESTING phase
  const progress = testState === 'TESTING' && totalTime > 0 
    ? Math.min(1.0, effectiveElapsedTime / totalTime) 
    : 0

  const showProgress = testState === 'TESTING' // Show progress bar only during TESTING phase

  const formatCountdown = (seconds: number) => {
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return '00:00'
    }

    const clamped = Math.max(0, Math.ceil(seconds))
    const minutes = Math.floor(clamped / 60)
    const secs = clamped % 60
    const paddedMinutes = minutes.toString().padStart(2, '0')
    const paddedSeconds = secs.toString().padStart(2, '0')
    return `${paddedMinutes}:${paddedSeconds}`
  }

  const remainingSeconds = totalTime > 0 ? Math.max(0, totalTime - effectiveElapsedTime) : 0
  const countdownDisplay = showProgress ? formatCountdown(remainingSeconds) : ''

  // Debug logging for progress calculation (development only)
  if (import.meta.env.DEV && testState === 'TESTING') {
    console.log(`[StatusControl] TESTING: localElapsedTime=${effectiveElapsedTime.toFixed(3)}s, totalTime=${totalTime}s, progress=${progress.toFixed(3)} (${Math.round(progress * 100)}%), showProgress=${showProgress}`)
  }
  
  // Log when progress changes significantly (development only)
  useEffect(() => {
    if (import.meta.env.DEV && testState === 'TESTING' && totalTime > 0) {
      console.log(`[StatusControl] Progress update: ${(progress * 100).toFixed(1)}% (${effectiveElapsedTime.toFixed(3)}/${totalTime}s)`)
    }
  }, [testState, progress, effectiveElapsedTime, totalTime])

  // CRITICAL: Calculate button disabled state
  // The button is disabled when: isRunning || isStartDisabled || (hasError && !errorDismissed)
  // This matches the actual button's disabled prop: disabled={isRunning || shouldDisableStart}
  const shouldDisableStart = isStartDisabled || (hasError && !errorDismissed)
  const isStartButtonDisabled = isRunning || shouldDisableStart
  const isStartButtonEnabled = !isStartButtonDisabled
  
  // CRITICAL: Determine system ready state and appropriate message
  // 
  // For reference mode:
  //   - First scan: loads reference → button enabled → show "Please scan a product to begin test"
  //   - Second scan: scans product → show "System Ready - Press Start to begin test"
  // 
  // For sequential mode:
  //   - First scan: loads reference → button enabled → show "Please scan a product to begin test"
  //   - Second scan: scans product → show "System Ready - Press Start to begin test"
  // 
  // For manual mode:
  //   - Button enabled → show "System Ready - Press Start to begin test"
  // 
  // The ready message should only show when:
  // 1. System is IDLE
  // 2. Start button is enabled
  // 3. (For reference/sequential) Product has been scanned (barcode different from reference ID)
  // 4. (For manual) Button is enabled (no product scan needed)
  
  const isSystemReady = testState === 'IDLE' && isStartButtonEnabled
  
  // Check if we're in reference/sequential mode and need product scan
  // In both reference and sequential modes:
  //   - First scan: loads reference
  //   - Second scan: scans product (barcode different from reference ID)
  // Show "Please scan a product" when reference is loaded but product not scanned yet
  const isReferenceMode = testMode === 'reference' || testMode === 'sequential'
  const needsProductScan = isReferenceMode && isSystemReady && !hasProductScanned
  
  // CRITICAL: Determine what message to display
  let displayMessage = statusMessage
  
  if (isStartButtonDisabled) {
    // Button is disabled - determine appropriate message
    const lowerStatus = (statusMessage || '').toLowerCase()
    const isReadyMessage = lowerStatus.includes('system ready') || 
                          lowerStatus.includes('press start') ||
                          lowerStatus.includes('press start to begin')
    
    if (isReadyMessage) {
      // Filter out ready message when button is disabled
      // Check if we should show "Scan a barcode" instead
      if (isReferenceMode && testState === 'IDLE' && !hasError) {
        // In reference/sequential mode, button disabled because no reference loaded
        // Show prompt to scan barcode to load reference
        displayMessage = t('status.scanBarcode')
      } else {
        // Don't show ready message when button is disabled
        displayMessage = ''
      }
    } else if (isReferenceMode && testState === 'IDLE' && !hasError && !statusMessage) {
      // In reference/sequential mode, button disabled, no status message
      // Show prompt to scan barcode
      displayMessage = t('status.scanBarcode')
    }
  } else if (needsProductScan) {
    // Reference/sequential mode: reference loaded but product not scanned yet
    // Show prompt to scan product
    displayMessage = t('status.pleaseScanProduct')
  } else if (isSystemReady) {
    // System is ready and button is enabled - show ready message
    // This means:
    // - Manual mode: button enabled
    // - Reference/sequential mode: reference loaded AND product scanned
    displayMessage = t('status.systemReady')
  }
  
  // Get phase display name using centralized utility
  // For IDLE state, getPhaseDisplayName returns the fallback message (displayMessage)
  // For other states, it returns the translated state name
  const phaseDisplay = getPhaseDisplayName(testState, displayMessage)
  
  // Only show status message if it's different from phase display to avoid duplicates
  // CRITICAL: Filter out stop-related messages - they are not errors and should not be displayed
  // CRITICAL: Also ensure we don't show ready message when button is disabled
  const lowerStatusMessage = displayMessage?.toLowerCase() || ''
  const isStopMessage = lowerStatusMessage.includes('stop requested') || 
                       lowerStatusMessage.includes('test stopped') || 
                       lowerStatusMessage.includes('stopped by')
  const isReadyMessage = lowerStatusMessage.includes('system ready') || 
                        lowerStatusMessage.includes('press start')
  
  // Show status message only if:
  // 1. displayMessage is not empty
  // 2. It's different from phase display (to avoid duplicates)
  // 3. It's not a stop message
  // 4. It's not a ready message when button is disabled (double-check)
  const showStatusMessage = Boolean(displayMessage) && 
                           displayMessage !== phaseDisplay && 
                           !isStopMessage &&
                           !(isReadyMessage && isStartButtonDisabled) &&
                           displayMessage.trim() !== ''
  
  // CRITICAL: StatusControl does NOT capture errors from TestManager
  // StatusControl ONLY shows error state based on ErrorHighlight's visibility
  // ErrorHighlight is the ONLY component that receives errors from TestManager via IPC
  // StatusControl's error state is SOLELY determined by ErrorHighlight (hasError prop)
  // hasError prop comes from MainView and indicates ErrorHighlight is currently showing errors
  // StatusControl does NOT detect errors itself - it only reflects ErrorHighlight's state
  // StatusControl NEVER receives errors directly from TestManager - only from ErrorHighlight
  // CRITICAL: When hasError is true, it means there are errors that need to be dismissed
  // The START button must be disabled until ALL errors are dismissed
  const showFailure = hasError && !errorDismissed
  
  // Debug logging (development only) - only log when values actually change
  const prevErrorStateRef = useRef<{ errorDismissed: boolean; hasError: boolean; showFailure: boolean; testState: string } | null>(null)
  const prevReadyStateRef = useRef<{ isStartButtonEnabled: boolean; isSystemReady: boolean; displayMessage: string } | null>(null)
  
  useEffect(() => {
    if (import.meta.env.DEV) {
      const currentState = { errorDismissed, hasError, showFailure, testState }
      const prevState = prevErrorStateRef.current
      
      // Only log if state actually changed
      if (!prevState || 
          prevState.errorDismissed !== currentState.errorDismissed ||
          prevState.hasError !== currentState.hasError ||
          prevState.showFailure !== currentState.showFailure ||
          prevState.testState !== currentState.testState) {
        console.log('[StatusControl] Error state from ErrorHighlight:', JSON.stringify(currentState, null, 2))
        prevErrorStateRef.current = currentState
      }
    }
  }, [errorDismissed, hasError, showFailure, testState])
  
  // Debug logging for ready message logic (development only)
  useEffect(() => {
    if (import.meta.env.DEV) {
      const currentReadyState = { 
        isStartButtonEnabled, 
        isSystemReady, 
        displayMessage,
        isStartDisabled,
        isRunning,
        shouldDisableStart,
        testState
      }
      const prevReadyState = prevReadyStateRef.current
      
      // Only log if ready state actually changed
      if (!prevReadyState || 
          prevReadyState.isStartButtonEnabled !== currentReadyState.isStartButtonEnabled ||
          prevReadyState.isSystemReady !== currentReadyState.isSystemReady ||
          prevReadyState.displayMessage !== currentReadyState.displayMessage) {
        console.log('[StatusControl] Ready message state:', JSON.stringify(currentReadyState, null, 2))
        prevReadyStateRef.current = {
          isStartButtonEnabled: currentReadyState.isStartButtonEnabled,
          isSystemReady: currentReadyState.isSystemReady,
          displayMessage: currentReadyState.displayMessage
        }
      }
    }
  }, [isStartButtonEnabled, isSystemReady, displayMessage, isStartDisabled, isRunning, shouldDisableStart, testState])
  
  // Get colors using centralized utilities, but override with red if there's a failure
  const finalBgColor = showFailure ? colors.error : getStatusBackgroundColor(testState, statusBgColor)
  const finalBorderColor = showFailure ? colors.errorDark : getStatusBorderColor(testState, statusBorderColor)
  const finalTextColor = showFailure ? 'white' : statusTextColor

  return (
    <div
      style={{
        backgroundColor: colors.white,
        border: `2px solid ${colors.border}`,
        borderRadius: '10px',
        padding: '25px 30px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '30px',
      }}
    >
      <div
        style={{
          backgroundColor: finalBgColor,
          border: `2px solid ${finalBorderColor}`,
          borderRadius: '8px',
          padding: '18px 25px',
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          // Ensure consistent height regardless of content
          minHeight: '80px', // Fixed minimum height to maintain consistent size
          display: 'flex',
          alignItems: 'center', // Always center vertically
        }}
      >
        {/* Progress bar overlay for TESTING phase - green bar that moves from left to right */}
        {showProgress && (
          <>
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                height: '100%',
                width: `${progress * 100}%`,
                backgroundColor: colors.success, // Green color
                borderRadius: '8px', // Match the status bar border radius
                // Use a transition that smoothly animates progress updates
                // Updates come every ~100-150ms, so use 0.4s for smooth but responsive animation
                // ease-out provides natural deceleration that feels smooth
                transition: 'width 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                zIndex: 1,
              }}
            />
          </>
        )}
        
        {/* Content overlay */}
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            fontFamily: 'Arial, sans-serif',
            display: 'flex',
            alignItems: 'center', // Always center align for consistent height
            justifyContent: 'space-between',
            gap: '20px',
            width: '100%', // Ensure full width
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minHeight: '48px', justifyContent: 'center' }}>
            <span
              style={{
                fontSize: '25px',
                fontWeight: 700,
                color: showFailure ? 'white' : (showProgress && progress > 0.5 ? 'white' : finalTextColor),
                letterSpacing: '0.06em',
                lineHeight: '1.2',
              }}
            >
              {showFailure ? t('status.errorOccurs') : phaseDisplay}
            </span>
            {/* Error details are shown ONLY in ErrorHighlight component, not in StatusControl */}
            {!showFailure && showStatusMessage && (
              <span
                style={{
                  fontSize: '18px',
                  fontWeight: 500,
                  color: showProgress && progress > 0.5 ? 'white' : colors.textSecondary,
                  opacity: 0.9,
                  lineHeight: '1.2',
                }}
              >
                {displayMessage}
              </span>
            )}
          </div>
          {showProgress && (
            <span
              style={{
                fontSize: '20px',
                fontWeight: 600,
                color: showFailure ? 'white' : (progress > 0.5 ? 'white' : statusTextColor),
              }}
            >
              {countdownDisplay}
            </span>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', gap: '20px' }}>
        <button
          onClick={onStart}
          {...createTouchHandlers(() => {
            if (!isRunning && !shouldDisableStart) {
              onStart()
            }
          })}
          disabled={isRunning || shouldDisableStart}
          style={{
            backgroundColor: (isRunning || shouldDisableStart) ? '#cccccc' : colors.success,
            color: 'white',
            border: 'none',
            borderRadius: '10px',
            padding: '20px 50px',
            fontSize: '22px',
            fontWeight: 'bold',
            cursor: (isRunning || shouldDisableStart) ? 'not-allowed' : 'pointer',
            fontFamily: 'Arial, sans-serif',
            minWidth: '200px',
            touchAction: 'manipulation',
            pointerEvents: 'auto' as const,
            WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
            userSelect: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            boxShadow: (isRunning || shouldDisableStart) 
              ? 'none' 
              : '0 4px 12px rgba(76, 175, 80, 0.3), 0 2px 4px rgba(76, 175, 80, 0.2)',
            transition: 'all 0.2s ease-in-out',
            transform: 'translateY(0)',
          }}
          onMouseEnter={(e) => {
            if (!isRunning && !shouldDisableStart) {
              e.currentTarget.style.backgroundColor = colors.successDark
              e.currentTarget.style.transform = 'translateY(-2px)'
              e.currentTarget.style.boxShadow = '0 6px 16px rgba(76, 175, 80, 0.4), 0 3px 6px rgba(76, 175, 80, 0.3)'
            }
          }}
          onMouseLeave={(e) => {
            if (!isRunning && !shouldDisableStart) {
              e.currentTarget.style.backgroundColor = colors.success
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(76, 175, 80, 0.3), 0 2px 4px rgba(76, 175, 80, 0.2)'
            }
          }}
          onMouseDown={(e) => {
            if (!isRunning && !shouldDisableStart) {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 2px 6px rgba(76, 175, 80, 0.3)'
            }
          }}
          onMouseUp={(e) => {
            if (!isRunning && !shouldDisableStart) {
              e.currentTarget.style.transform = 'translateY(-2px)'
              e.currentTarget.style.boxShadow = '0 6px 16px rgba(76, 175, 80, 0.4), 0 3px 6px rgba(76, 175, 80, 0.3)'
            }
          }}
        >
          <Play size={28} strokeWidth={3} fill="white" />
          {t('test.start')}
        </button>
        <button
          onClick={() => {
            if (isRunning && testState !== 'EMPTYING') {
              onStop()
            }
          }}
          {...createTouchHandlers(() => {
            if (isRunning && testState !== 'EMPTYING') {
              onStop()
            }
          })}
          disabled={!isRunning || testState === 'EMPTYING'}
          style={{
            backgroundColor: (!isRunning || testState === 'EMPTYING') ? '#cccccc' : colors.error,
            color: 'white',
            border: 'none',
            borderRadius: '10px',
            padding: '20px 50px',
            fontSize: '22px',
            fontWeight: 'bold',
            cursor: (!isRunning || testState === 'EMPTYING') ? 'not-allowed' : 'pointer',
            fontFamily: 'Arial, sans-serif',
            minWidth: '200px',
            touchAction: 'manipulation',
            pointerEvents: 'auto' as const,
            WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
            userSelect: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            boxShadow: (!isRunning || testState === 'EMPTYING')
              ? 'none' 
              : '0 4px 12px rgba(244, 67, 54, 0.3), 0 2px 4px rgba(244, 67, 54, 0.2)',
            transition: 'all 0.2s ease-in-out',
            transform: 'translateY(0)',
          }}
          onMouseEnter={(e) => {
            if (isRunning && testState !== 'EMPTYING') {
              e.currentTarget.style.backgroundColor = colors.errorDark
              e.currentTarget.style.transform = 'translateY(-2px)'
              e.currentTarget.style.boxShadow = '0 6px 16px rgba(244, 67, 54, 0.4), 0 3px 6px rgba(244, 67, 54, 0.3)'
            }
          }}
          onMouseLeave={(e) => {
            if (isRunning && testState !== 'EMPTYING') {
              e.currentTarget.style.backgroundColor = colors.error
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(244, 67, 54, 0.3), 0 2px 4px rgba(244, 67, 54, 0.2)'
            }
          }}
          onMouseDown={(e) => {
            if (isRunning && testState !== 'EMPTYING') {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 2px 6px rgba(244, 67, 54, 0.3)'
            }
          }}
          onMouseUp={(e) => {
            if (isRunning && testState !== 'EMPTYING') {
              e.currentTarget.style.transform = 'translateY(-2px)'
              e.currentTarget.style.boxShadow = '0 6px 16px rgba(244, 67, 54, 0.4), 0 3px 6px rgba(244, 67, 54, 0.3)'
            }
          }}
        >
          <Square size={24} strokeWidth={3} fill="white" />
          {t('test.stop')}
        </button>
      </div>
    </div>
  )
})

