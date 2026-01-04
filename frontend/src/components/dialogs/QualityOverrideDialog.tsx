import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog'
import { colors } from '../../lib/colors'
import { counterApi } from '../../services/counterApi'
import DialogVirtualKeyboard from '../auth/DialogVirtualKeyboard'
import type { SystemSettings } from '../../types/settings.types'

interface QualityOverrideDialogProps {
  open: boolean
  onClose: () => void
  onOverride: (barcode: string, counterValue: number | null, referenceId: string | null) => void
  error: {
    barcode: string
    error_message: string
    error_code?: string
    expected_counter?: number
    scanned_counter?: number
    reference_id?: string
  }
  userId?: string
  username?: string
  requireLogin?: boolean
  systemSettings?: SystemSettings | null
}

// Map error codes to override reasons automatically
const ERROR_CODE_TO_REASON: Record<string, string> = {
  DUPLICATE: 'Rework - Duplicate scan',
  INVALID_SEQUENCE: 'Rework - Sequence error',
  BACKWARD: 'Rework - Sequence error',
  INVALID_FORMAT: 'System error - Recovery required',
  // Fallback for unknown error codes
  DEFAULT: 'Quality approval - Manual override',
}

// Error code descriptions for better user understanding
const ERROR_CODE_DESCRIPTIONS: Record<string, string> = {
  INVALID_SEQUENCE: 'The scanned counter is not the expected next value in sequence.',
  BACKWARD: 'The scanned counter is less than the current counter value.',
  DUPLICATE: 'This barcode has already been scanned previously.',
  INVALID_FORMAT: 'The barcode format is incorrect.',
}

// Get override reason based on error code
const getOverrideReason = (errorCode?: string): string => {
  if (!errorCode) return ERROR_CODE_TO_REASON.DEFAULT
  return ERROR_CODE_TO_REASON[errorCode] || ERROR_CODE_TO_REASON.DEFAULT
}

export function QualityOverrideDialog({
  open,
  onClose,
  onOverride,
  error,
  userId,
  username,
  requireLogin = false,
  systemSettings,
}: QualityOverrideDialogProps) {
  const [password, setPassword] = useState('')
  const [overrideUsername, setOverrideUsername] = useState('') // Always start empty - user must fill in
  const reason = useMemo(() => getOverrideReason(error.error_code), [error.error_code]) // Auto-determine reason from error code
  const [authenticating, setAuthenticating] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const [overrideSuccess, setOverrideSuccess] = useState(false)
  const [activeField, setActiveField] = useState<'username' | 'password' | null>(null)
  const usernameInputRef = useRef<HTMLInputElement>(null)
  const passwordInputRef = useRef<HTMLInputElement>(null)

  // Reset state when dialog opens/closes
  useEffect(() => {
    if (open) {
      setPassword('')
      setOverrideUsername('') // Always reset to empty - user must enter username
      setAuthError(null)
      setShowConfirmation(false)
      setOverrideSuccess(false)
      setActiveField(null)
    }
  }, [open])

  // Keyboard handlers - memoized for performance
  const handleKeyPress = useCallback((key: string) => {
    if (activeField === 'username') {
      setOverrideUsername(prev => prev + key)
      setAuthError(null)
    } else if (activeField === 'password') {
      setPassword(prev => prev + key)
      setAuthError(null)
    }
  }, [activeField])

  const handleBackspace = useCallback(() => {
    if (activeField === 'username') {
      setOverrideUsername(prev => prev.slice(0, -1))
    } else if (activeField === 'password') {
      setPassword(prev => prev.slice(0, -1))
    }
  }, [activeField])

  const handleClear = useCallback(() => {
    if (activeField === 'username') {
      setOverrideUsername('')
    } else if (activeField === 'password') {
      setPassword('')
    }
  }, [activeField])

  const handleFieldFocus = useCallback((field: 'username' | 'password') => {
    setActiveField(field)
    setAuthError(null)
  }, [])

  const handleFieldBlur = useCallback((e: React.FocusEvent<HTMLInputElement>) => {
    // Don't clear active field if focus is moving to keyboard or another field
    const relatedTarget = e.relatedTarget as HTMLElement
    if (relatedTarget && (
      relatedTarget.closest('.keyboard-container') ||
      relatedTarget.closest('.dialog-keyboard-container') ||
      relatedTarget === usernameInputRef.current ||
      relatedTarget === passwordInputRef.current
    )) {
      return
    }
    // Small delay to allow keyboard clicks to register
    setTimeout(() => {
      if (document.activeElement !== usernameInputRef.current && 
          document.activeElement !== passwordInputRef.current &&
          !document.activeElement?.closest('.dialog-keyboard-container')) {
        setActiveField(null)
      }
    }, 200)
  }, [])

  const validateForm = useCallback((): string | null => {
    // Username is always required - user must enter it
    if (!overrideUsername.trim()) {
      return 'Quality username is required'
    }

    if (!password.trim()) {
      return 'Password is required'
    }

    return null
  }, [overrideUsername, password])

  const handleClose = useCallback(() => {
    // Only reset if not in success state (preserve barcode on cancel)
    if (!overrideSuccess) {
      setPassword('')
      setOverrideUsername('') // Always reset to empty
      setAuthError(null)
      setShowConfirmation(false)
      setActiveField(null)
    }
    onClose()
  }, [overrideSuccess, onClose])

  const handleConfirm = useCallback(() => {
    const validationError = validateForm()
    if (validationError) {
      setAuthError(validationError)
      setShowConfirmation(false)
      return
    }

    setShowConfirmation(true)
    setAuthError(null)
  }, [validateForm])

  const handleOverride = useCallback(async () => {
    const validationError = validateForm()
    if (validationError) {
      setAuthError(validationError)
      setShowConfirmation(false)
      return
    }

    setAuthenticating(true)
    setAuthError(null)

    try {
      // Prepare override request
      // operator_user_id is only required when require_login is true
      // quality_username and quality_password are always required - must be entered by user
      // Include error_code in reason so it shows in Test Details
      const qualityUser = overrideUsername.trim()
      if (!qualityUser) {
        setAuthError('Quality username is required')
        setShowConfirmation(false)
        setAuthenticating(false)
        return
      }
      
      const reasonWithCode = error.error_code 
        ? `${error.error_code} - ${reason}` 
        : reason
      
      const result = await counterApi.applyOverride({
        barcode: error.barcode,
        operator_user_id: userId ? String(userId) : '', // Include user id_number if available (even when login not required)
        operator_username: username || '', // Include username if available
        quality_username: qualityUser, // Always required - quality user who authorizes (entered by user)
        quality_password: password, // Always required - quality user password
        reason: reasonWithCode, // Include error code in reason
        require_login: requireLogin, // Pass require_login setting to backend
        // Include error details for better logging (handle undefined values)
        original_error: error.error_message || 'Validation failed',
        error_code: error.error_code, // Pass error code separately as well
        expected_counter: error.expected_counter, // Use undefined instead of null for TypeScript
        scanned_counter: error.scanned_counter, // Use undefined instead of null for TypeScript
        reference_id: error.reference_id,
      })

      // Handle consistent response format
      const isSuccess = result.success === true || result.override_applied === true || 
                       (result.status === 'success' && result.valid === true)

      if (isSuccess) {
        // Log override success with error code
        if (import.meta.env.DEV) {
          const logData = {
            barcode: error.barcode,
            error_code: result.error_code || error.error_code || 'N/A',
            quality_user: qualityUser,
          }
          console.log('✅ Override successful:', logData)
          console.log('  Barcode:', logData.barcode)
          console.log('  Error code:', logData.error_code)
          console.log('  Quality user:', logData.quality_user)
        }
        
        // Show success feedback
        setOverrideSuccess(true)
        
        // Parse counter from barcode if available
        let counterValue: number | null = null
        if (error.barcode) {
          // Use configurable lengths from settings, fallback to defaults (4+5=9)
          const refIdLength = systemSettings?.sequential_barcode_reference_id_length || 4
          const counterLength = systemSettings?.sequential_barcode_counter_length || 5
          const expectedLength = refIdLength + counterLength
          
          // Try to extract counter based on configured length
          if (error.barcode.length >= refIdLength + counterLength) {
            const counterStr = error.barcode.substring(refIdLength)
            const parsedCounter = parseInt(counterStr, 10)
            if (!isNaN(parsedCounter)) {
              counterValue = parsedCounter
            }
          } else if (error.barcode.length >= counterLength) {
            // Fallback: extract last N characters as counter
            const counterStr = error.barcode.slice(-counterLength)
            const parsedCounter = parseInt(counterStr, 10)
            if (!isNaN(parsedCounter)) {
              counterValue = parsedCounter
            }
          }
        }

        // Delay closing to show success message
        setTimeout(() => {
          onOverride(error.barcode, counterValue, error.reference_id || null)
          // Reset state and close
          setPassword('')
          setOverrideUsername('')
          setAuthError(null)
          setShowConfirmation(false)
          setActiveField(null)
          onClose()
        }, 1500)
      } else {
        // Better error handling
        const errorMsg = result.error_message || result.error || 
                        result.message || 'Override failed. Please check your credentials and try again.'
        setAuthError(errorMsg)
        setShowConfirmation(false)
      }
    } catch (err: unknown) {
      console.error('Override error:', err)
      const errorMsg = (err as any).response?.data?.error_message || 
                      (err as any).response?.data?.error ||
                      (err as any).message || 
                      'Failed to apply override. Please check your connection and try again.'
      setAuthError(errorMsg)
      setShowConfirmation(false)
    } finally {
      setAuthenticating(false)
    }
  }, [validateForm, overrideUsername, password, error, userId, username, requireLogin, reason, onOverride, onClose])

  const handleKeyboardEnter = useCallback(() => {
    if (!showConfirmation && activeField === 'password' && password.trim() && overrideUsername.trim()) {
      handleConfirm()
    } else if (showConfirmation) {
      handleOverride()
    }
  }, [showConfirmation, activeField, password, overrideUsername, handleConfirm, handleOverride])

  const handleCancelConfirmation = useCallback(() => {
    setShowConfirmation(false)
    setAuthError(null)
  }, [])

  const formatCounter = useCallback((counter: number | undefined): string => {
    if (counter === undefined || counter === null) return 'N/A'
    return counter.toString().padStart(5, '0')
  }, [])

  const errorCodeDescription = useMemo(() => {
    if (!error.error_code) return ''
    return ERROR_CODE_DESCRIPTIONS[error.error_code] || ''
  }, [error.error_code])

  // Memoize form validation state
  const isFormValid = useMemo(() => {
    return password.trim().length > 0 && overrideUsername.trim().length > 0
  }, [password, overrideUsername])

  const handleCloseKeyboard = useCallback(() => {
    setActiveField(null)
  }, [])

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !overrideSuccess && handleClose()}>
      <DialogContent 
        style={{ 
          maxWidth: '1400px', 
          minWidth: '1200px',
          width: '95vw',
          maxHeight: '95vh',
          display: 'flex',
          flexDirection: 'column',
          padding: '32px',
          overflow: 'hidden',
        }}
      >
        {/* DialogTitle and DialogDescription must be direct children for Radix UI accessibility */}
        <DialogTitle 
          style={{ 
            fontSize: '22px', 
            fontWeight: 'bold',
            color: colors.text,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            margin: 0,
            marginBottom: '10px',
          }}
        >
          ⚠️ Quality Override Required
        </DialogTitle>
        <DialogDescription 
          style={{ 
            marginBottom: '20px',
            fontSize: '14px',
            color: colors.textSecondary,
          }}
        >
          Enter your credentials to authorize this barcode override. This action will be permanently logged.
        </DialogDescription>

        <div 
          style={{ 
            display: 'flex', 
            flexDirection: 'column', 
            gap: '20px', 
            marginTop: '10px',
            flex: activeField ? '0 1 auto' : '1',
            overflowY: 'auto',
            minHeight: 0,
          }}
        >
          {/* Success Message */}
          {overrideSuccess && (
            <div
              role="alert"
              style={{
                backgroundColor: '#d4edda',
                border: '2px solid #28a745',
                borderRadius: '8px',
                padding: '15px',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
              }}
            >
              <span style={{ fontSize: '20px' }}>✓</span>
              <div>
                <div style={{ fontWeight: 'bold', color: '#155724', marginBottom: '5px' }}>
                  Override Applied Successfully
                </div>
                <div style={{ fontSize: '14px', color: '#155724' }}>
                  The barcode has been approved and will be processed.
                </div>
              </div>
            </div>
          )}

          {/* Error Information */}
          {!overrideSuccess && (
            <div
              role="alert"
              aria-live="polite"
              style={{
                backgroundColor: colors.errorBg,
                border: `2px solid ${colors.error}`,
                borderRadius: '8px',
                padding: '15px',
              }}
            >
              <div style={{ 
                fontWeight: 'bold', 
                marginBottom: '12px', 
                color: colors.error, 
                fontSize: '17px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <span>⚠️</span>
                <span>Validation Error</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '14px' }}>
                <div style={{ 
                  display: 'grid', 
                  gridTemplateColumns: '120px 1fr', 
                  gap: '8px',
                  alignItems: 'center'
                }}>
                  <strong style={{ color: colors.text }}>Barcode:</strong>
                  <span style={{ 
                    fontFamily: 'monospace', 
                    fontSize: '16px',
                    fontWeight: '600',
                    color: colors.text
                  }}>
                    {error.barcode}
                  </span>
                </div>
                <div style={{ 
                  display: 'grid', 
                  gridTemplateColumns: '120px 1fr', 
                  gap: '8px',
                  alignItems: 'center'
                }}>
                  <strong style={{ color: colors.text }}>Error:</strong>
                  <span style={{ color: colors.error, fontWeight: '500' }}>{error.error_message}</span>
                </div>
                {error.error_code && (
                  <div style={{ 
                    display: 'grid', 
                    gridTemplateColumns: '120px 1fr', 
                    gap: '8px',
                    alignItems: 'center'
                  }}>
                    <strong style={{ color: colors.text }}>Error Code:</strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <span style={{ 
                        backgroundColor: colors.error, 
                        color: colors.white, 
                        padding: '4px 10px', 
                        borderRadius: '4px',
                        fontSize: '12px',
                        fontWeight: 'bold',
                        letterSpacing: '0.5px'
                      }}>
                        {error.error_code}
                      </span>
                      {errorCodeDescription && (
                        <span style={{ 
                          fontSize: '13px', 
                          color: colors.textSecondary,
                          fontStyle: 'italic'
                        }}>
                          {errorCodeDescription}
                        </span>
                      )}
                    </div>
                  </div>
                )}
                {error.expected_counter !== undefined && error.scanned_counter !== undefined && (
                  <div style={{ 
                    display: 'grid', 
                    gridTemplateColumns: '120px 1fr', 
                    gap: '8px',
                    padding: '10px',
                    backgroundColor: 'rgba(255,255,255,0.3)',
                    borderRadius: '4px',
                    marginTop: '5px'
                  }}>
                    <strong>Counter:</strong>
                    <div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
                      <div>
                        <span style={{ fontSize: '11px', color: colors.textSecondary }}>Expected:</span>
                        <span style={{ 
                          fontFamily: 'monospace', 
                          fontSize: '16px', 
                          fontWeight: 'bold',
                          marginLeft: '5px'
                        }}>
                          {formatCounter(error.expected_counter)}
                        </span>
                      </div>
                      <span style={{ fontSize: '18px' }}>→</span>
                      <div>
                        <span style={{ fontSize: '11px', color: colors.textSecondary }}>Scanned:</span>
                        <span style={{ 
                          fontFamily: 'monospace', 
                          fontSize: '16px', 
                          fontWeight: 'bold',
                          color: colors.error,
                          marginLeft: '5px'
                        }}>
                          {formatCounter(error.scanned_counter)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
                {error.reference_id && (
                  <div style={{ 
                    display: 'grid', 
                    gridTemplateColumns: '120px 1fr', 
                    gap: '8px',
                    alignItems: 'center'
                  }}>
                    <strong style={{ color: colors.text }}>Reference ID:</strong>
                    <span style={{ 
                      fontFamily: 'monospace',
                      fontSize: '15px',
                      fontWeight: '500',
                      color: colors.text
                    }}>
                      {error.reference_id}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Confirmation Warning */}
          {showConfirmation && !overrideSuccess && (
            <div
              role="alert"
              style={{
                backgroundColor: '#fff3cd',
                border: '2px solid #ffc107',
                borderRadius: '8px',
                padding: '15px',
                display: 'flex',
                gap: '10px',
              }}
            >
              <span style={{ fontSize: '20px' }}>⚠️</span>
              <div style={{ flex: 1 }}>
                <div style={{ 
                  fontWeight: 'bold', 
                  marginBottom: '5px', 
                  color: '#856404',
                  fontSize: '16px'
                }}>
                  Confirm Override
                </div>
                <div style={{ 
                  fontSize: '14px', 
                  color: '#856404', 
                  marginBottom: '12px',
                  lineHeight: '1.5'
                }}>
                  You are about to override a validation error. This action will be permanently recorded in the audit log.
                </div>
                <div style={{ 
                  fontSize: '13px', 
                  color: '#856404',
                  padding: '8px 12px',
                  backgroundColor: 'rgba(255,255,255,0.5)',
                  borderRadius: '4px',
                  fontStyle: 'italic'
                }}>
                  Override Reason: <strong style={{ fontStyle: 'normal' }}>{reason}</strong>
                </div>
              </div>
            </div>
          )}

          {/* Authentication Section */}
          {!overrideSuccess && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <div style={{ 
                fontWeight: 'bold', 
                fontSize: '18px', 
                marginBottom: '10px',
                color: colors.text,
              }}>
                Authentication Required
              </div>

              <div>
                <label 
                  htmlFor="override-username"
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600', 
                    fontSize: '16px' 
                  }}
                >
                  Quality Username <span style={{ color: colors.error }}>*</span>
                </label>
                <input
                  ref={usernameInputRef}
                  id="override-username"
                  type="text"
                  value={overrideUsername}
                  onChange={(e) => {
                    setOverrideUsername(e.target.value)
                    setAuthError(null) // Clear error on input change
                  }}
                  onFocus={() => handleFieldFocus('username')}
                  onBlur={handleFieldBlur}
                  disabled={showConfirmation || authenticating}
                  aria-label="Quality username (required)"
                  aria-required={true}
                  placeholder="Enter quality user username"
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${authError ? colors.error : (activeField === 'username' ? colors.primary : colors.border)}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: (showConfirmation || authenticating) 
                      ? colors.statusBg 
                      : (activeField === 'username' ? '#F0F9FF' : colors.white),
                    cursor: (showConfirmation || authenticating) ? 'not-allowed' : 'text',
                    outline: 'none',
                    transition: 'all 0.2s ease',
                    boxShadow: activeField === 'username' ? `0 0 0 3px ${colors.primary}20` : 'none',
                  }}
                />
              </div>

              <div>
                <label 
                  htmlFor="override-password"
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600', 
                    fontSize: '16px' 
                  }}
                >
                  Password <span style={{ color: colors.error }}>*</span>
                </label>
                <input
                  ref={passwordInputRef}
                  id="override-password"
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    setAuthError(null) // Clear error on input change
                  }}
                  onFocus={() => handleFieldFocus('password')}
                  onBlur={handleFieldBlur}
                  onKeyPress={(e) => {
                    if (e.key === 'Enter' && !authenticating && !showConfirmation) {
                      handleConfirm()
                    } else if (e.key === 'Enter' && showConfirmation && !authenticating) {
                      handleOverride()
                    }
                  }}
                  autoFocus={!showConfirmation && !username}
                  disabled={showConfirmation || authenticating}
                  aria-label="Password for override authorization"
                  aria-invalid={!!authError}
                  aria-describedby={authError ? "password-error" : undefined}
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${authError ? colors.error : (activeField === 'password' ? colors.primary : colors.border)}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: (showConfirmation || authenticating) 
                      ? colors.statusBg 
                      : (activeField === 'password' ? '#F0F9FF' : colors.white),
                    cursor: (showConfirmation || authenticating) ? 'not-allowed' : 'text',
                    outline: 'none',
                    transition: 'all 0.2s ease',
                    boxShadow: activeField === 'password' ? `0 0 0 3px ${colors.primary}20` : 'none',
                  }}
                  placeholder="Enter your password"
                />
                {authError && (
                  <div 
                    id="password-error"
                    role="alert"
                    aria-live="polite"
                    style={{
                      marginTop: '8px',
                      fontSize: '14px',
                      color: colors.error,
                      fontWeight: '500',
                    }}
                  >
                    {authError}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div 
            style={{ 
              display: 'flex', 
              gap: '10px', 
              justifyContent: showConfirmation ? 'space-between' : 'flex-end', 
              marginTop: '20px',
              paddingTop: '15px',
              borderTop: `1px solid ${colors.border}`,
            }}
          >
            {showConfirmation ? (
              <>
                <button
                  onClick={handleCancelConfirmation}
                  disabled={authenticating || overrideSuccess}
                  aria-label="Cancel confirmation and return to form"
                  style={{
                    padding: '12px 24px',
                    border: `2px solid ${colors.border}`,
                    borderRadius: '4px',
                    backgroundColor: colors.white,
                    color: colors.text,
                    cursor: (authenticating || overrideSuccess) ? 'not-allowed' : 'pointer',
                    fontSize: '16px',
                    fontWeight: '500',
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={(e) => {
                    if (!authenticating && !overrideSuccess) {
                      e.currentTarget.style.backgroundColor = colors.statusBg
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!authenticating && !overrideSuccess) {
                      e.currentTarget.style.backgroundColor = colors.white
                    }
                  }}
                >
                  Back
                </button>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    onClick={handleClose}
                    disabled={authenticating || overrideSuccess}
                    aria-label="Cancel override"
                    style={{
                      padding: '12px 24px',
                      border: `2px solid ${colors.border}`,
                      borderRadius: '4px',
                      backgroundColor: colors.white,
                      color: colors.text,
                      cursor: (authenticating || overrideSuccess) ? 'not-allowed' : 'pointer',
                      fontSize: '16px',
                      fontWeight: '500',
                      transition: 'all 0.2s',
                    }}
                    onMouseEnter={(e) => {
                      if (!authenticating && !overrideSuccess) {
                        e.currentTarget.style.backgroundColor = colors.statusBg
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!authenticating && !overrideSuccess) {
                        e.currentTarget.style.backgroundColor = colors.white
                      }
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleOverride}
                    disabled={authenticating || overrideSuccess}
                    aria-label="Confirm and apply override"
                    style={{
                      padding: '12px 24px',
                      border: 'none',
                      borderRadius: '4px',
                      backgroundColor: (authenticating || overrideSuccess) ? colors.disabled : colors.warning,
                      color: colors.white,
                      cursor: (authenticating || overrideSuccess) ? 'not-allowed' : 'pointer',
                      fontSize: '16px',
                      fontWeight: '600',
                      transition: 'all 0.2s',
                      boxShadow: (authenticating || overrideSuccess) ? 'none' : '0 2px 4px rgba(0,0,0,0.1)',
                    }}
                    onMouseEnter={(e) => {
                      if (!authenticating && !overrideSuccess) {
                        e.currentTarget.style.backgroundColor = '#e68900'
                        e.currentTarget.style.boxShadow = '0 4px 8px rgba(0,0,0,0.15)'
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!authenticating && !overrideSuccess) {
                        e.currentTarget.style.backgroundColor = colors.warning
                        e.currentTarget.style.boxShadow = '0 2px 4px rgba(0,0,0,0.1)'
                      }
                    }}
                  >
                    {authenticating ? (
                      <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ 
                          display: 'inline-block',
                          width: '16px',
                          height: '16px',
                          border: '2px solid rgba(255,255,255,0.3)',
                          borderTopColor: 'white',
                          borderRadius: '50%',
                          animation: 'spin 0.8s linear infinite',
                        }} />
                        Processing...
                      </span>
                    ) : (
                      'Confirm Override'
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  onClick={handleClose}
                  disabled={authenticating || overrideSuccess}
                  aria-label="Cancel override and close dialog"
                  style={{
                    padding: '12px 24px',
                    border: `2px solid ${colors.border}`,
                    borderRadius: '4px',
                    backgroundColor: colors.white,
                    color: colors.text,
                    cursor: (authenticating || overrideSuccess) ? 'not-allowed' : 'pointer',
                    fontSize: '16px',
                    fontWeight: '500',
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={(e) => {
                    if (!authenticating && !overrideSuccess) {
                      e.currentTarget.style.backgroundColor = colors.statusBg
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!authenticating && !overrideSuccess) {
                      e.currentTarget.style.backgroundColor = colors.white
                    }
                  }}
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirm}
                  disabled={authenticating || overrideSuccess || !isFormValid}
                  aria-label="Continue to override confirmation"
                  aria-disabled={authenticating || overrideSuccess || !isFormValid}
                  style={{
                    padding: '12px 24px',
                    border: 'none',
                    borderRadius: '4px',
                    backgroundColor: (authenticating || overrideSuccess || !isFormValid) 
                      ? colors.disabled 
                      : colors.warning,
                    color: colors.white,
                    cursor: (authenticating || overrideSuccess || !isFormValid) 
                      ? 'not-allowed' 
                      : 'pointer',
                    fontSize: '16px',
                    fontWeight: '600',
                    transition: 'all 0.2s',
                    boxShadow: (authenticating || overrideSuccess || !isFormValid) 
                      ? 'none' 
                      : '0 2px 4px rgba(0,0,0,0.1)',
                  }}
                  onMouseEnter={(e) => {
                    if (!authenticating && !overrideSuccess && isFormValid) {
                      e.currentTarget.style.backgroundColor = '#e68900'
                      e.currentTarget.style.boxShadow = '0 4px 8px rgba(0,0,0,0.15)'
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!authenticating && !overrideSuccess && isFormValid) {
                      e.currentTarget.style.backgroundColor = colors.warning
                      e.currentTarget.style.boxShadow = '0 2px 4px rgba(0,0,0,0.1)'
                    }
                  }}
                >
                  Continue
                </button>
              </>
            )}
          </div>

          {/* Loading Spinner Animation */}
          <style>{`
            @keyframes spin {
              to { transform: rotate(360deg); }
            }
          `}</style>

          {/* Virtual Keyboard - Always visible when active field is set */}
          {!overrideSuccess && activeField && (
            <DialogVirtualKeyboard
              onKeyPress={handleKeyPress}
              onBackspace={handleBackspace}
              onClear={handleClear}
              onEnter={handleKeyboardEnter}
              onClose={handleCloseKeyboard}
              activeFieldLabel={activeField === 'username' ? 'Quality Username' : 'Password'}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

