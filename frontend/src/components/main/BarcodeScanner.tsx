import { useState, useEffect, useRef } from 'react'
import { colors } from '../../lib/colors'
import type { TestMode } from '../../types/test.types'
import type { Reference } from '../../types/reference.types'
import type { SystemSettings } from '../../types/settings.types'
import { barcodeApi } from '../../services/barcodeApi'
import { referenceApi } from '../../services/referenceApi'
import { counterApi } from '../../services/counterApi'
import { useAuth } from '../../hooks/useAuth'
import { QualityOverrideDialog } from '../dialogs/QualityOverrideDialog'

interface BarcodeScannerProps {
  testMode: TestMode
  onBarcodeScanned: (barcode: string, referenceId: string | null, counterValue: number | null, reference?: Reference | null) => void
  onError: (message: string) => void
  currentReferenceId?: string | null
  onScanningStateChange?: (isScanning: boolean) => void
  systemSettings?: SystemSettings | null
}

export function BarcodeScanner({
  testMode,
  onBarcodeScanned,
  onError,
  currentReferenceId,
  onScanningStateChange,
  systemSettings,
}: BarcodeScannerProps) {
  const [barcode, setBarcode] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)
  const [showOverrideDialog, setShowOverrideDialog] = useState(false)
  const [validationError, setValidationError] = useState<any>(null)
  const [, setHasQualityPermission] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const { user } = useAuth()
  
  // Check if login is required
  const requireLogin = systemSettings?.require_login === true

  // Notify parent of scanning state changes
  useEffect(() => {
    if (onScanningStateChange) {
      onScanningStateChange(isProcessing)
    }
  }, [isProcessing, onScanningStateChange])

  // Auto-focus on mount and when mode changes
  useEffect(() => {
    if (testMode !== 'manual' && inputRef.current) {
      const timer = setTimeout(() => {
        inputRef.current?.focus()
      }, 100)
      return () => clearTimeout(timer)
    }
  }, [testMode])

  // Maintain focus when not in manual mode
  useEffect(() => {
    if (testMode === 'manual') return

    const interval = setInterval(() => {
      if (inputRef.current && document.activeElement !== inputRef.current) {
        inputRef.current.focus()
      }
    }, 500)

    return () => clearInterval(interval)
  }, [testMode])

  const handleKeyPress = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && barcode.trim() && !isProcessing) {
      await handleBarcodeScan()
    }
  }

  const handleBarcodeScan = async () => {
    const scannedBarcode = barcode.trim()
    if (!scannedBarcode) return

    // Check if login is required for all test modes
    if (requireLogin) {
      const userRole = user?.role || 'NONE'
      if (userRole === 'NONE') {
        onError('Login required to scan barcode. Please log in first.')
        setBarcode('') // Clear barcode input on error
        setIsProcessing(false)
        return
      }
    }

    setIsProcessing(true)

    try {
      if (testMode === 'sequential') {
        // Sequential mode: Full counter validation
        const result = await barcodeApi.validateBarcode(scannedBarcode, testMode, user?.id_number, user?.username)
        
        if (result.valid) {
          onBarcodeScanned(
            scannedBarcode,
            result.reference_id || null,
            result.counter_value || null
          )
          setBarcode('')
        } else {
          // Validation failed - check if user can override
          if (import.meta.env.DEV) {
            console.group('❌ Barcode validation failed')
            console.log('Barcode:', scannedBarcode)
            console.log('Error code:', result.error_code)
            console.log('Error message:', result.error_message)
            console.log('Expected counter:', result.expected_counter ?? 'N/A')
            console.log('Scanned counter:', result.scanned_counter ?? 'N/A')
            if (requireLogin) {
              console.log('User ID:', user?.id ?? 'Not logged in')
              console.log('User role:', (user as any)?.role ?? 'Not logged in')
              console.log('User username:', user?.username ?? 'Not logged in')
            } else {
              console.log('Login not required - user info not needed')
            }
            console.groupEnd()
          }

          // Check if error code is overrideable
          // Also check error_message for common patterns as fallback
          const errorCode = result.error_code || ''
          const errorMessage = (result.error_message || '').toLowerCase()
          const isDuplicatePattern = errorMessage.includes('duplicate') || errorMessage.includes('already been scanned')
          const isSequencePattern = errorMessage.includes('sequence') || errorMessage.includes('expected')
          const isBackwardPattern = errorMessage.includes('backward') || errorMessage.includes('less than')
          
          const isOverrideableError = errorCode === 'INVALID_SEQUENCE' || 
                                     errorCode === 'BACKWARD' || 
                                     errorCode === 'DUPLICATE' ||
                                     isDuplicatePattern ||
                                     (isSequencePattern && !errorMessage.includes('format')) ||
                                     isBackwardPattern

          if (import.meta.env.DEV) {
            console.group('Override error check')
            console.log('Error code:', errorCode)
            console.log('Error message:', result.error_message)
            console.log('Is duplicate pattern:', isDuplicatePattern)
            console.log('Is sequence pattern:', isSequencePattern)
            console.log('Is backward pattern:', isBackwardPattern)
            console.log('Is overrideable:', isOverrideableError)
            console.log('Require login:', requireLogin)
            console.log('Valid error codes:', ['INVALID_SEQUENCE', 'BACKWARD', 'DUPLICATE'])
            console.groupEnd()
          }

          // If login is NOT required, allow override dialog without permission check
          // If login IS required, check permissions before showing dialog
          if (isOverrideableError) {
            if (!requireLogin) {
              // Login not required - show dialog immediately (no permission check needed)
              if (import.meta.env.DEV) {
                console.log('✅ Error is overrideable and login not required - showing override dialog')
              }
              
              setValidationError({
                barcode: scannedBarcode,
                error_message: result.error_message || 'Barcode validation failed',
                error_code: result.error_code,
                expected_counter: result.expected_counter,
                scanned_counter: result.scanned_counter,
                reference_id: result.reference_id,
              })
              setShowOverrideDialog(true)
              setBarcode('') // Clear barcode input on error (including overread errors)
            } else if (user?.id_number) {
              // Login required - check permissions
              try {
                // Use proper permission check API
                const permissionResult = await counterApi.checkPermission(user.id_number)
                const hasPermission = permissionResult.success && permissionResult.hasPermission === true
                
                // Fallback: Also check user role directly if API check fails or user is ADMIN
                const userRole = (user as any)?.role || ''
                const hasRolePermission = userRole === 'QUALITY' || userRole === 'ADMIN'
                const effectivePermission = hasPermission || (permissionResult.success === false && hasRolePermission)
                
                setHasQualityPermission(effectivePermission)

                if (import.meta.env.DEV) {
                  console.group('🔐 Permission check result')
                  console.log('API success:', permissionResult.success)
                  console.log('API has permission:', permissionResult.hasPermission)
                  console.log('API error:', permissionResult.error)
                  console.log('User role:', userRole)
                  console.log('Has role permission:', hasRolePermission)
                  console.log('Effective permission:', effectivePermission)
                  console.groupEnd()
                }

                if (effectivePermission) {
                  // Show override dialog
                  if (import.meta.env.DEV) {
                    console.log('✅ Showing override dialog (with permission)')
                  }
                  setValidationError({
                    barcode: scannedBarcode,
                    error_message: result.error_message || 'Barcode validation failed',
                    error_code: result.error_code,
                    expected_counter: result.expected_counter,
                    scanned_counter: result.scanned_counter,
                    reference_id: result.reference_id,
                  })
                  setShowOverrideDialog(true)
                  setBarcode('') // Clear barcode input on error (including overread errors)
                } else {
                  // No permission - show error message
                  if (import.meta.env.DEV) {
                    console.log('❌ Not showing dialog - no permission')
                  }
                  const errorMsg = buildEnhancedErrorMessage(result)
                  onError(errorMsg)
                  setBarcode('') // Clear barcode input on error
                }
              } catch (err) {
                console.error('❌ Error checking permission:', err)
                // Fallback: try role-based check
                const userRole = (user as any)?.role || ''
                const hasRolePermission = userRole === 'QUALITY' || userRole === 'ADMIN'
                
                if (hasRolePermission) {
                  if (import.meta.env.DEV) {
                    console.log('⚠️ Using fallback role-based permission check')
                  }
                  setValidationError({
                    barcode: scannedBarcode,
                    error_message: result.error_message || 'Barcode validation failed',
                    error_code: result.error_code,
                    expected_counter: result.expected_counter,
                    scanned_counter: result.scanned_counter,
                    reference_id: result.reference_id,
                  })
                  setShowOverrideDialog(true)
                  setBarcode('') // Clear barcode input on error (including overread errors)
                } else {
                  const errorMsg = buildEnhancedErrorMessage(result)
                  onError(errorMsg)
                  setBarcode('') // Clear barcode input on error
                }
              }
            } else {
              // Login required but user not logged in
              if (import.meta.env.DEV) {
                console.log('❌ Login required but user not logged in')
              }
              const errorMsg = buildEnhancedErrorMessage(result) + '\n\nPlease log in to override this error.'
              onError(errorMsg)
              setBarcode('') // Clear barcode input on error
            }
          } else {
            // Error is not overrideable - show error message (no dialog option)
            if (import.meta.env.DEV) {
              console.log('❌ Error is not overrideable - showing error message only')
              console.log('  Error code:', errorCode)
            }
            const errorMsg = buildEnhancedErrorMessage(result)
            onError(errorMsg)
            setBarcode('') // Clear barcode input on error
          }
        }
      } else if (testMode === 'reference') {
        // Reference mode: Full barcode is reference ID (no parsing)
        // Check if reference exists in database before loading
        const reference = await referenceApi.getReference(scannedBarcode)
        if (reference) {
          // Reference exists - pass the reference object to avoid duplicate API call
          onBarcodeScanned(scannedBarcode, scannedBarcode, null, reference)
          setBarcode('')
        } else {
          // Reference not found in database
          onError(`Reference "${scannedBarcode}" not found in database`)
          setBarcode('') // Clear barcode input on error
        }
      } else {
        // Manual mode: Should not reach here, but handle gracefully
        onError('Barcode scanning not available in manual mode')
        setBarcode('')
      }
    } catch (error: any) {
      console.error('Barcode scan error:', error)
      onError(error.message || 'Failed to process barcode')
      setBarcode('') // Clear barcode input on error
    } finally {
      setIsProcessing(false)
    }
  }

  // Clear barcode input when reference is successfully loaded
  useEffect(() => {
    if (currentReferenceId) {
      setBarcode('')
    }
  }, [currentReferenceId])

  if (testMode === 'manual') {
    return null // Manual mode doesn't need barcode scanner
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <label
          style={{
            fontSize: '18px',
            color: colors.textSecondary,
            fontFamily: 'Arial, sans-serif',
            whiteSpace: 'nowrap',
          }}
        >
          {testMode === 'sequential' ? 'Scan Barcode:' : 'Scan Reference Barcode:'}
        </label>
        <input
          ref={inputRef}
          type="text"
          value={barcode}
          onChange={(e) => setBarcode(e.target.value)}
          onKeyPress={handleKeyPress}
          disabled={isProcessing}
          placeholder={testMode === 'sequential' ? 'EB3400150' : 'Reference ID'}
          style={{
            flex: 1,
            padding: '8px 10px',
            fontSize: '20px',
            fontFamily: 'Arial, sans-serif',
            border: `2px solid ${colors.border}`,
            borderRadius: '5px',
            backgroundColor: colors.white,
          }}
        />
      </div>
      {testMode === 'reference' && currentReferenceId && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '14px', color: colors.textSecondary }}>Current Reference:</span>
          <span style={{ fontSize: '16px', fontWeight: 'bold', color: colors.text }}>
            {currentReferenceId}
          </span>
        </div>
      )}
      
      <QualityOverrideDialog
        open={showOverrideDialog}
        onClose={() => {
          setShowOverrideDialog(false)
          setValidationError(null)
          // Barcode is already cleared when error occurs in sequential mode
        }}
        onOverride={(barcode, counterValue, referenceId) => {
          // Override was successful, proceed with barcode
          onBarcodeScanned(barcode, referenceId, counterValue)
          setBarcode('') // Clear barcode only on successful override
          setShowOverrideDialog(false)
          setValidationError(null)
        }}
        error={validationError || {
          barcode: '',
          error_message: '',
        }}
        userId={user?.id_number}
        username={user?.username}
        requireLogin={requireLogin}
        systemSettings={systemSettings}
      />
    </div>
  )
}

function buildEnhancedErrorMessage(result: any): string {
  let message = result.error_message || 'Barcode validation failed'
  
  if (result.error_code === 'INVALID_SEQUENCE' || result.error_code === 'BACKWARD') {
    const expected = result.expected_counter !== undefined 
      ? result.expected_counter.toString().padStart(5, '0')
      : 'N/A'
    const scanned = result.scanned_counter !== undefined
      ? result.scanned_counter.toString().padStart(5, '0')
      : 'N/A'
    
    message = `Counter Sequence Error\n\nExpected: ${expected}\nScanned: ${scanned}\n\nScan the next barcode in sequence (${expected})\nor contact your supervisor for assistance.`
  } else if (result.error_code === 'DUPLICATE') {
    message = `Duplicate Barcode Error\n\nBarcode "${result.barcode}" has already been scanned.\n\nContact your supervisor for assistance.`
  } else if (result.error_code === 'INVALID_FORMAT') {
    message = `Error: Invalid Barcode Format Expected 9 characters, Example: ABCD10342`
  }
  
  return message
}

