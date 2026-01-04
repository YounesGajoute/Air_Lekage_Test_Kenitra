import { useState, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { calibrationApi, type CalibrationHistoryEntry } from '../../services/calibrationApi'
import { CHAMBER_COUNT } from '../../constants/chamberCount'
import { colors } from '../../lib/colors'
import { NumericKeypad } from '../ui/NumericKeypad'
import { useScrollable } from '../../hooks/useScrollable'

export default function CalibrationView() {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [currentChamber, setCurrentChamber] = useState(1) // 1-based index (1, 2, 3)
  const [chamberOffsets, setChamberOffsets] = useState<number[]>([])
  const [calibrationHistory, setCalibrationHistory] = useState<CalibrationHistoryEntry[]>([])
  const [showKeypad, setShowKeypad] = useState(false)

  // Get chamber count from build-time constant
  const getChamberCount = useCallback((): number => {
    return CHAMBER_COUNT
  }, [])

  // Ensure chamberOffsets array is properly sized (1-based: index 0 unused, indices 1-3 used)
  const ensureChamberOffsetsSize = useCallback((chamberCount: number) => {
    setChamberOffsets((prev) => {
      // Array size is chamberCount + 1 (index 0 unused, indices 1 to chamberCount used)
      const requiredSize = chamberCount + 1
      if (prev.length === requiredSize) {
        return prev
      }
      const newOffsets = Array(requiredSize).fill(0)
      // Copy existing values if any (skip index 0)
      for (let i = 1; i <= Math.min(prev.length - 1, chamberCount); i++) {
        newOffsets[i] = prev[i] ?? 0
      }
      return newOffsets
    })
  }, [])

  // Validate current chamber index (1-based: 1 to chamberCount)
  const validateCurrentChamber = useCallback((chamberCount: number) => {
    if (currentChamber < 1 || currentChamber > chamberCount) {
      setCurrentChamber(1)
    }
  }, [currentChamber])

  // Initialize chamber configuration (chamber_count is now a build-time constant)
  const initializeChamberConfig = useCallback(() => {
    ensureChamberOffsetsSize(CHAMBER_COUNT)
    validateCurrentChamber(CHAMBER_COUNT)
  }, [ensureChamberOffsetsSize, validateCurrentChamber])

  // Load calibration data
  const loadCalibrations = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const chamberCount = getChamberCount()
      
      // Ensure offsets array is sized correctly before loading
      ensureChamberOffsetsSize(chamberCount)
      
      const data = await calibrationApi.getChambers()
      // Create array with size chamberCount + 1 (index 0 unused, indices 1 to chamberCount used)
      const paddedOffsets = Array(chamberCount + 1).fill(0)
      
      // Map data to 1-based indices (chamber 1, 2, 3 -> indices 1, 2, 3)
      data.forEach((c) => {
        const chamberNum = c.chamber ?? 0
        if (chamberNum >= 1 && chamberNum <= chamberCount) {
          const offset = c.offset ?? 0
          paddedOffsets[chamberNum] = typeof offset === 'number' && !isNaN(offset) ? offset : 0
        }
      })
      
      setChamberOffsets(paddedOffsets)
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t('calibration.failedToLoad')
      setError(errorMessage)
      console.error('Failed to load calibrations:', err)
    } finally {
      setLoading(false)
    }
  }, [getChamberCount, ensureChamberOffsetsSize])

  // Load calibration history
  const loadHistory = useCallback(async () => {
    try {
      const chamberCount = getChamberCount()
      if (currentChamber < 1 || currentChamber > chamberCount) {
        return
      }
      // Pass 1-based chamber number to API
      const history = await calibrationApi.getHistory(10, currentChamber)
      setCalibrationHistory(Array.isArray(history) ? history : [])
    } catch (err) {
      console.error('Failed to load calibration history:', err)
      setCalibrationHistory([])
    }
  }, [currentChamber, getChamberCount])

  // Initialize: Load settings first, then calibrations
  useEffect(() => {
    let mounted = true
    
    const initialize = async () => {
      initializeChamberConfig()
      if (mounted) {
        await loadCalibrations()
      }
    }
    
    initialize()
    
    return () => {
      mounted = false
    }
  }, []) // Only run once on mount

  // Load history when chamber changes
  useEffect(() => {
    loadHistory()
  }, [currentChamber, loadHistory])

  // Adjust offset with validation (1-based: 1 to chamberCount)
  const adjustOffset = useCallback((amount: number) => {
    const chamberCount = getChamberCount()
    if (currentChamber < 1 || currentChamber > chamberCount) {
      setError(t('calibration.invalidChamber'))
      return
    }

    setChamberOffsets((prev) => {
      const newOffsets = [...prev]
      // Ensure array is properly sized (chamberCount + 1, index 0 unused)
      while (newOffsets.length < chamberCount + 1) {
        newOffsets.push(0)
      }
      
      const currentOffset = newOffsets[currentChamber] ?? 0
      const newOffset = Math.max(-100, Math.min(100, currentOffset + amount))
      newOffsets[currentChamber] = parseFloat(newOffset.toFixed(1))
      return newOffsets
    })
    
    setSuccess(null)
    setError(null)
  }, [currentChamber, getChamberCount])

  // Handle manual offset button click (1-based: 1 to chamberCount)
  const handleManualOffset = useCallback(() => {
    const chamberCount = getChamberCount()
    if (currentChamber < 1 || currentChamber > chamberCount) {
      setError(t('calibration.invalidChamber'))
      return
    }
    setShowKeypad(true)
  }, [currentChamber, getChamberCount])

  // Handle keypad confirmation
  const handleKeypadConfirm = useCallback((value: number) => {
    if (isNaN(value) || !isFinite(value)) {
      setError(t('calibration.invalidOffset'))
      setShowKeypad(false)
      return
    }

    if (value < -100 || value > 100) {
      setError('Offset must be between -100 and 100 mbar')
      setShowKeypad(false)
      return
    }

    const chamberCount = getChamberCount()
    if (currentChamber < 1 || currentChamber > chamberCount) {
      setError(t('calibration.invalidChamber'))
      setShowKeypad(false)
      return
    }

    setChamberOffsets((prev) => {
      const newOffsets = [...prev]
      // Ensure array is properly sized (chamberCount + 1, index 0 unused)
      while (newOffsets.length < chamberCount + 1) {
        newOffsets.push(0)
      }
      newOffsets[currentChamber] = parseFloat(value.toFixed(1))
      return newOffsets
    })
    
    setShowKeypad(false)
    setSuccess(null)
    setError(null)
  }, [currentChamber, getChamberCount])

  // Reset offset to zero (1-based: 1 to chamberCount)
  const resetOffset = useCallback(() => {
    const chamberCount = getChamberCount()
    if (currentChamber < 1 || currentChamber > chamberCount) {
      setError(t('calibration.invalidChamber'))
      return
    }

    setChamberOffsets((prev) => {
      const newOffsets = [...prev]
      // Ensure array is properly sized (chamberCount + 1, index 0 unused)
      while (newOffsets.length < chamberCount + 1) {
        newOffsets.push(0)
      }
      newOffsets[currentChamber] = 0.0
      return newOffsets
    })
    
    setSuccess(null)
    setError(null)
  }, [currentChamber, getChamberCount])

  // Apply offset for current chamber (1-based: 1 to chamberCount)
  const applyOffset = useCallback(async () => {
    const chamberCount = getChamberCount()
    if (currentChamber < 1 || currentChamber > chamberCount) {
      setError(t('calibration.invalidChamber'))
      return
    }

    try {
      setSaving(true)
      setError(null)
      
      // Ensure array is properly sized
      ensureChamberOffsetsSize(chamberCount)
      
      const offset = chamberOffsets[currentChamber] ?? 0
      
      if (isNaN(offset) || !isFinite(offset)) {
        setError(t('calibration.invalidOffset'))
        return
      }

      // Pass 1-based chamber number to API
      await calibrationApi.setChamberOffset(currentChamber, offset)
      setSuccess(`Offset of ${offset.toFixed(1)} mbar saved for Chamber ${currentChamber}`)
      
      await loadCalibrations()
      await loadHistory()
      
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t('calibration.failedToApply')
      setError(errorMessage)
      console.error('Failed to apply offset:', err)
    } finally {
      setSaving(false)
    }
  }, [currentChamber, chamberOffsets, getChamberCount, ensureChamberOffsetsSize, loadCalibrations, loadHistory])

  // Save all offsets
  const saveAllOffsets = useCallback(async () => {
    const chamberCount = getChamberCount()
    
    try {
      setSaving(true)
      setError(null)
      
      // Ensure array is properly sized
      ensureChamberOffsetsSize(chamberCount)
      
      let successCount = 0
      const errors: string[] = []

      // Loop through 1-based chamber numbers (1 to chamberCount)
      for (let chamberNum = 1; chamberNum <= chamberCount; chamberNum++) {
        try {
          const offset = chamberOffsets[chamberNum] ?? 0
          
          if (isNaN(offset) || !isFinite(offset)) {
            errors.push(`Chamber ${chamberNum}: Invalid offset value`)
            continue
          }

          // Pass 1-based chamber number to API
          await calibrationApi.setChamberOffset(chamberNum, offset)
          successCount++
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : t('calibration.unknownError')
          errors.push(`Chamber ${chamberNum}: ${errorMessage}`)
          console.error(`Failed to save offset for chamber ${chamberNum}:`, err)
        }
      }

      if (successCount === chamberCount) {
        setSuccess(t('calibration.allOffsetsSaved'))
        await loadCalibrations()
        await loadHistory()
      } else if (successCount > 0) {
        setError(t('calibration.partialOffsetsSaved', { success: successCount, total: chamberCount, errors: errors.join('; ') }))
      } else {
        setError(t('calibration.failedToSaveAll', { errors: errors.join('; ') }))
      }
      
      setTimeout(() => {
        setSuccess(null)
        setError(null)
      }, 5000)
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t('calibration.failedToSaveAll', { errors: '' })
      setError(errorMessage)
      console.error('Failed to save all offsets:', err)
    } finally {
      setSaving(false)
    }
  }, [chamberOffsets, getChamberCount, ensureChamberOffsetsSize, loadCalibrations, loadHistory])

  // Reload offsets from database
  const loadOffsets = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      await loadCalibrations()
      await loadHistory()
      setSuccess(t('calibration.offsetsLoaded'))
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t('calibration.failedToLoadOffsets')
      setError(errorMessage)
      console.error('Failed to load offsets:', err)
    } finally {
      setLoading(false)
    }
  }, [loadCalibrations, loadHistory])

  // Handle chamber selection change (1-based: 1 to chamberCount)
  const handleChamberChange = useCallback((chamber: number) => {
    const chamberCount = getChamberCount()
    if (chamber >= 1 && chamber <= chamberCount) {
      setCurrentChamber(chamber)
    }
  }, [getChamberCount])

  // Get current offset safely (pure function - no side effects, 1-based: 1 to chamberCount)
  const getCurrentOffset = useCallback((): number => {
    const chamberCount = getChamberCount()
    if (currentChamber < 1 || currentChamber > chamberCount) {
      return 0
    }
    // Don't call ensureChamberOffsetsSize here - it causes infinite re-renders
    // Just return the value safely
    if (currentChamber >= chamberOffsets.length) {
      return 0
    }
    return chamberOffsets[currentChamber] ?? 0
  }, [currentChamber, chamberOffsets, getChamberCount])

  // Ensure chamberOffsets array is properly sized when chamberCount changes
  useEffect(() => {
    const chamberCount = getChamberCount()
    if (chamberCount > 0) {
      ensureChamberOffsetsSize(chamberCount)
    }
  }, [getChamberCount, ensureChamberOffsetsSize])

  // Validate current chamber when chamber count changes (1-based: 1 to chamberCount)
  useEffect(() => {
    const chamberCount = getChamberCount()
    if (currentChamber < 1 || currentChamber > chamberCount) {
      setCurrentChamber(1)
    }
  }, [currentChamber, getChamberCount])

  const chamberCount = getChamberCount()
  const currentOffset = getCurrentOffset()

  // Setup scrollable container with gesture support
  const calibrationScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  // Show loading state
  if (loading && chamberOffsets.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '40px' }}>
        <p style={{ color: colors.textSecondary }}>Loading calibration data...</p>
      </div>
    )
  }

  return (
    <div style={{ 
      height: 'calc(100vh - 160px)', 
      backgroundColor: colors.background, 
      padding: '20px', 
      overflow: 'hidden', 
      display: 'flex', 
      flexDirection: 'column',
      touchAction: 'pan-x pan-y'
    }}>
      <div style={{ flexShrink: 0, marginBottom: '20px' }}>
        {/* Header */}
        <div
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '20px',
            marginBottom: '20px',
            border: `1px solid ${colors.border}`,
          }}
        >
          {/* Chamber Selection */}
          {chamberCount > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
              <label style={{ color: colors.text, fontWeight: 'bold' }}>Select Chamber:</label>
              {Array.from({ length: chamberCount }, (_, i) => i + 1).map((chamber) => (
                <label
                  key={chamber}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    cursor: 'pointer',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    backgroundColor: currentChamber === chamber ? colors.primary : 'transparent',
                    color: currentChamber === chamber ? 'white' : colors.text,
                  }}
                >
                  <input
                    type="radio"
                    name="chamber"
                    value={chamber}
                    checked={currentChamber === chamber}
                    onChange={() => handleChamberChange(chamber)}
                    style={{ cursor: 'pointer' }}
                  />
                  Chamber {chamber}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      <div 
        ref={calibrationScrollRef}
        className="scrollable-vertical"
        style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', minHeight: 0, paddingRight: '10px', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' as any }}
      >
        {/* Feedback Messages */}
        {error && (
          <div
            style={{
              backgroundColor: '#F2DEDE',
              color: colors.error,
              padding: '12px',
              borderRadius: '6px',
              marginBottom: '20px',
              border: `1px solid ${colors.error}`,
            }}
          >
            {error}
          </div>
        )}

        <div
          style={{
            backgroundColor: success ? '#DFF0D8' : 'transparent',
            color: success ? colors.success : 'transparent',
            padding: '12px',
            borderRadius: '6px',
            marginBottom: '20px',
            border: success ? `1px solid ${colors.success}` : 'none',
            minHeight: '44px',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          {success}
        </div>

        {/* Offset Adjustment Section */}
        <div
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '20px',
            marginBottom: '20px',
            border: `1px solid ${colors.border}`,
          }}
        >
          {/* Current Offset Display */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '20px' }}>
            <label style={{ color: colors.text, fontWeight: 'bold' }}>Current Offset:</label>
            <span
              style={{
                fontSize: '30px',
                fontWeight: 'bold',
                color: colors.primary,
              }}
            >
              {currentOffset.toFixed(1)} mbar
            </span>
          </div>

          {/* Quick Adjustment Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '20px', flexWrap: 'wrap' }}>
            <label style={{ color: colors.text, fontWeight: 'bold', marginRight: '10px' }}>Adjust Offset:</label>
            {[-10, -5, -1, 1, 5, 10].map((amount) => (
              <button
                key={amount}
                onClick={() => adjustOffset(amount)}
                disabled={saving}
                style={{
                  padding: '8px 16px',
                  backgroundColor: colors.grey,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: saving ? 'not-allowed' : 'pointer',
                  fontSize: '18px',
                  fontWeight: 'bold',
                  minWidth: '50px',
                  opacity: saving ? 0.6 : 1,
                }}
              >
                {amount > 0 ? '+' : ''}{amount}
              </button>
            ))}
            <button
              onClick={handleManualOffset}
              disabled={saving}
              style={{
                padding: '8px 16px',
                backgroundColor: colors.primary,
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: saving ? 'not-allowed' : 'pointer',
                fontSize: '14px',
                fontWeight: 'bold',
                marginLeft: '10px',
                opacity: saving ? 0.6 : 1,
              }}
            >
              Set Manual
            </button>
            <button
              onClick={resetOffset}
              disabled={saving}
              style={{
                padding: '8px 16px',
                backgroundColor: colors.grey,
                color: colors.text,
                border: `1px solid ${colors.border}`,
                borderRadius: '6px',
                cursor: saving ? 'not-allowed' : 'pointer',
                fontSize: '14px',
                fontWeight: 'bold',
                opacity: saving ? 0.6 : 1,
              }}
            >
              Reset to 0
            </button>
          </div>
        </div>

        {/* Calibration History */}
        <div
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '20px',
            marginBottom: '20px',
            border: `1px solid ${colors.border}`,
          }}
        >
          <h3
            style={{
              fontSize: '23px',
              fontWeight: 'bold',
              marginBottom: '15px',
              color: colors.text,
            }}
          >
            Information - Chamber {currentChamber}
          </h3>

          {calibrationHistory.length === 0 ? (
            <p style={{ color: colors.textSecondary }}>
              No calibration history available for Chamber {currentChamber}.
            </p>
          ) : (
            <div style={{ padding: '15px', backgroundColor: colors.grey, borderRadius: '6px' }}>
              <p style={{ color: colors.text, marginBottom: '5px' }}>
                Date: {calibrationHistory[0]?.calibration_date 
                  ? new Date(calibrationHistory[0].calibration_date).toLocaleString() 
                  : 'N/A'}
              </p>
              <p style={{ color: colors.text, marginBottom: '5px' }}>
                Offset: {(calibrationHistory[0]?.offset ?? 0).toFixed(1)} mbar
              </p>
              {calibrationHistory[0]?.calibrated_by && (
                <p style={{ color: colors.textSecondary, fontSize: '14px' }}>
                  Calibrated by: {calibrationHistory[0].calibrated_by}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-start' }}>
          <button
            onClick={applyOffset}
            disabled={saving || loading}
            style={{
              padding: '12px 24px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: (saving || loading) ? 'not-allowed' : 'pointer',
              fontSize: '20px',
              fontWeight: 'bold',
              opacity: (saving || loading) ? 0.6 : 1,
            }}
          >
            {saving ? 'Applying...' : 'Apply Offset'}
          </button>
          <button
            onClick={saveAllOffsets}
            disabled={saving || loading}
            style={{
              padding: '12px 24px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: (saving || loading) ? 'not-allowed' : 'pointer',
              fontSize: '20px',
              fontWeight: 'bold',
              opacity: (saving || loading) ? 0.6 : 1,
            }}
          >
            {saving ? 'Saving...' : 'Save All Offsets'}
          </button>
          <button
            onClick={loadOffsets}
            disabled={loading || saving}
            style={{
              padding: '12px 24px',
              backgroundColor: colors.grey,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              cursor: (loading || saving) ? 'not-allowed' : 'pointer',
              fontSize: '20px',
              fontWeight: 'bold',
              opacity: (loading || saving) ? 0.6 : 1,
            }}
          >
            Load Offsets
          </button>
        </div>
      </div>

      {/* Numeric Keypad for Manual Offset */}
      {showKeypad && (
        <NumericKeypad
          value={currentOffset}
          onChange={handleKeypadConfirm}
          onClose={() => setShowKeypad(false)}
          title={`Set Manual Offset - Chamber ${currentChamber}`}
          min={-100}
          max={100}
          step={0.1}
          unit=" mbar"
        />
      )}
    </div>
  )
}
