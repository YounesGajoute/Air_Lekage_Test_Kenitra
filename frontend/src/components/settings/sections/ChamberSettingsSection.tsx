import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { settingsApi } from '../../../services/settingsApi'
import { CHAMBER_COUNT } from '../../../constants/chamberCount'
import type { ChamberConfiguration } from '../../../types/settings.types'
import { colors } from '../../../lib/colors'
import { NumericKeypad } from '../../ui/NumericKeypad'
import { Switch } from '../../ui/Switch'

export default function ChamberSettingsSection() {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [chambers, setChambers] = useState<ChamberConfiguration[]>([])
  const [expandedChamber, setExpandedChamber] = useState<number | null>(1)
  const [testDuration, setTestDuration] = useState<number>(30)
  const [hasChanges, setHasChanges] = useState(false)
  const [showKeypad, setShowKeypad] = useState(false)
  const [keypadConfig, setKeypadConfig] = useState<{
    chamberIndex?: number
    field: 'pressure_target' | 'pressure_threshold' | 'pressure_tolerance' | 'test_duration'
    value: number
  } | null>(null)
  const [showResetDialog, setShowResetDialog] = useState(false)

  useEffect(() => {
    loadSettings()
    
    // Listen for settings update events to refresh
    const handleSettingsUpdate = (event: CustomEvent) => {
      if (event.detail?.type === 'chambers' || event.detail?.type === 'system') {
        loadSettings()
      }
    }
    
    // NOTE: chamber_count is now a build-time constant (CHAMBER_COUNT) and cannot change at runtime,
    // so the chamberCountChanged event listener has been removed.
    
    window.addEventListener('settingsUpdated', handleSettingsUpdate as EventListener)
    
    return () => {
      window.removeEventListener('settingsUpdated', handleSettingsUpdate as EventListener)
    }
  }, [])

  const loadSettings = async () => {
    try {
      setLoading(true)
      setError(null)
      const [chamberData, systemData] = await Promise.all([
        settingsApi.getChamberSettings(),
        settingsApi.getSystemSettings() // Still needed for test_duration
      ])
      // chamber_count now comes from build-time constant (CHAMBER_COUNT)
      
      // Auto-expand chamber 1 when chamber_count is 1 (so configuration is visible)
      if (CHAMBER_COUNT === 1) {
        setExpandedChamber(1) // chamber 1 (1-based)
      }
      
      if (chamberData.length > 0) {
        // Normalize chamber data: use database chamber_number (1-based) directly
        // Filter to only include chambers up to chamber_count
        const normalizedChambers = chamberData
          .filter((chamber: any) => {
            const chamberNum = chamber.chamber_number ?? chamber.chamber ?? 1
            return chamberNum >= 1 && chamberNum <= CHAMBER_COUNT
          })
          .map((chamber: any) => {
          // Handle enabled state: convert is_enabled (INTEGER 0/1 from database) to enabled (boolean)
          // Support both 'enabled' (if already converted) and 'is_enabled' (from database)
          const chamberNum = chamber.chamber_number ?? chamber.chamber ?? 1
          let enabledValue: boolean
          if (chamber.enabled !== undefined) {
            // Already converted to boolean
            enabledValue = Boolean(chamber.enabled)
          } else if (chamber.is_enabled !== undefined) {
            // Convert INTEGER (0 or 1) from database to boolean
            enabledValue = chamber.is_enabled === 1 || chamber.is_enabled === true || chamber.is_enabled === '1'
          } else {
            // Default to true if neither is provided
            enabledValue = true
          }
          
          return {
            chamber: chamberNum as number, // Use 1-based directly (matches database)
            enabled: enabledValue, // Allow independent enable/disable for all chambers
            pressure_target: chamber.pressure_target ?? 250,
            pressure_threshold: chamber.pressure_threshold ?? 220,
            pressure_tolerance: chamber.pressure_tolerance ?? 20,
          }
        }) as ChamberConfiguration[]
        setChambers(normalizedChambers)
      } else {
        // If no chambers found, create default chambers based on chamber_count (1-based)
        const defaultChambers: ChamberConfiguration[] = Array.from({ length: CHAMBER_COUNT }, (_, i) => ({
          chamber: i + 1, // 1-based: 1, 2, 3
          enabled: true,
          pressure_target: 250,
          pressure_threshold: 220,
          pressure_tolerance: 20,
        }))
        setChambers(defaultChambers)
      }
      if (systemData?.test_duration) {
        setTestDuration(systemData.test_duration)
      }
      setHasChanges(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('chamberSettings.failedToLoad'))
    } finally {
      setLoading(false)
    }
  }

  const updateChamber = (chamberIndex: number, updates: Partial<ChamberConfiguration>) => {
    // Allow independent enable/disable of each chamber
    // Multiple chambers can be enabled simultaneously (non-exclusive mode)
    // CHAMBER_COUNT only controls which chambers are displayed, not their enable/disable state
    setChambers((prev) => {
      return prev.map((ch) => (ch.chamber === chamberIndex ? { ...ch, ...updates } : ch))
    })
    setHasChanges(true)
    setSuccess(null)
    setError(null)
  }

  const handleTestDurationChange = (value: number) => {
    setTestDuration(value)
    setHasChanges(true)
    setSuccess(null)
    setError(null)
  }

  const openKeypad = (chamberIndex: number | undefined, field: 'pressure_target' | 'pressure_threshold' | 'pressure_tolerance' | 'test_duration') => {
    let displayValue: number
    if (field === 'test_duration') {
      displayValue = testDuration
    } else if (chamberIndex !== undefined) {
      const chamber = chambers.find((ch) => ch.chamber === chamberIndex)
      if (!chamber) {
        displayValue = 0
      } else if (field === 'pressure_target') {
        displayValue = chamber.pressure_target
      } else if (field === 'pressure_threshold') {
        displayValue = chamber.pressure_threshold
      } else {
        displayValue = chamber.pressure_tolerance
      }
    } else {
      displayValue = 0
    }
    setKeypadConfig({
      chamberIndex,
      field,
      value: displayValue,
    })
    setShowKeypad(true)
  }

  const handleKeypadConfirm = (value: number) => {
    if (keypadConfig) {
      if (keypadConfig.field === 'test_duration') {
        handleTestDurationChange(value)
      } else if (keypadConfig.chamberIndex !== undefined) {
        const chamberIndex = keypadConfig.chamberIndex
        const currentChamber = chambers.find((ch) => ch.chamber === chamberIndex)
        if (!currentChamber) return
        
        if (keypadConfig.field === 'pressure_target') {
          // When setting Target Pressure, ensure Threshold Pressure is less than Target Pressure
          const updates: Partial<ChamberConfiguration> = { pressure_target: value }
          if (currentChamber.pressure_threshold >= value) {
            // Adjust Threshold Pressure to be less than Target Pressure (use 1 less, minimum 0)
            updates.pressure_threshold = Math.max(0, value - 1)
          }
          updateChamber(chamberIndex, updates)
        } else if (keypadConfig.field === 'pressure_threshold') {
          // When setting Threshold Pressure, ensure it's less than Target Pressure
          const maxThreshold = currentChamber.pressure_target - 1
          const adjustedValue = value >= currentChamber.pressure_target ? Math.max(0, maxThreshold) : value
          updateChamber(chamberIndex, { pressure_threshold: adjustedValue })
        } else {
          // For other fields (pressure_tolerance), no validation needed
          updateChamber(chamberIndex, { [keypadConfig.field]: value })
        }
      }
    }
    setShowKeypad(false)
    setKeypadConfig(null)
  }

  const toggleExpand = (chamberIndex: number) => {
    setExpandedChamber((prev) => (prev === chamberIndex ? null : chamberIndex))
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      setError(null)
      
      // Convert to database format (chamber_number: 1-based) for saving
      // CHAMBER_COUNT only controls which chambers are displayed, not their enable/disable state
      const dbChambers = chambers.map((ch) => ({
        ...ch,
        chamber_number: ch.chamber, // Already 1-based, matches database
        enabled: ch.enabled, // Respect user's enable/disable choice for all chambers
      }))
      
      await Promise.all([
        settingsApi.updateChamberSettings(dbChambers),
        settingsApi.updateSystemSettings({ test_duration: testDuration })
      ])
      setSuccess(t('chamberSettings.saved'))
      setHasChanges(false)
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('chamberSettings.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const handleReset = () => {
    setShowResetDialog(true)
  }

  const handleResetConfirm = async () => {
    try {
      setSaving(true)
      setError(null)
      setShowResetDialog(false)
      
      // Use build-time chamber_count constant
      // Default values (frontend uses 1-based chamber numbers, matches database)
      const defaultChambers: ChamberConfiguration[] = Array.from({ length: CHAMBER_COUNT }, (_, i) => ({
        chamber: i + 1, // 1-based: 1, 2, 3
        enabled: true,
        pressure_target: 250,
        pressure_threshold: 220,
        pressure_tolerance: 20,
      }))
      const defaultTestDuration = 30
      
      // Convert to database format (chamber_number: 1-based) for saving
      const dbChambers = defaultChambers.map((ch) => ({
        ...ch,
        chamber_number: ch.chamber, // Already 1-based, matches database
      }))
      
      // Save to database
      await Promise.all([
        settingsApi.updateChamberSettings(dbChambers),
        settingsApi.updateSystemSettings({ test_duration: defaultTestDuration })
      ])
      
      // Update local state
      setChambers(defaultChambers)
      setTestDuration(defaultTestDuration)
      setHasChanges(false)
      setSuccess(t('chamberSettings.resetSuccess'))
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('chamberSettings.resetFailed'))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '40px' }}>
        <p style={{ color: colors.textSecondary }}>Loading manual configuration...</p>
      </div>
    )
  }

  return (
    <div>
      <style>{`
        .chamber-content-wrapper {
          overflow: hidden;
          transition: max-height 0.4s cubic-bezier(0.4, 0, 0.2, 1),
                      opacity 0.3s ease-out;
        }
        .chamber-content-wrapper.collapsed {
          max-height: 0 !important;
          opacity: 0;
          pointer-events: none;
        }
        /* When chamber_count is 1 and this is chamber 1, always show content even if collapsed class is present */
        .chamber-content-wrapper.single-chamber-expanded {
          max-height: 800px !important;
          opacity: 1;
          pointer-events: auto;
        }
        .chamber-content-wrapper.expanded {
          max-height: 800px !important;
          opacity: 1;
          pointer-events: auto;
        }
        .chamber-content {
          padding-top: 15px;
          padding-left: 20px;
        }
      `}</style>
      <h2
        style={{
          fontSize: '24px',
          fontWeight: 'bold',
          marginBottom: '20px',
          color: colors.text,
          fontFamily: 'Arial, sans-serif',
        }}
      >
        {t('chamberSettings.title')}
      </h2>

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

      {success && (
        <div
          style={{
            backgroundColor: '#DFF0D8',
            color: colors.success,
            padding: '12px',
            borderRadius: '6px',
            marginBottom: '20px',
            border: `1px solid ${colors.success}`,
          }}
        >
          {success}
        </div>
      )}

      {/* Test Duration Card */}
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
            fontSize: '18px',
            fontWeight: 'bold',
            marginBottom: '10px',
            color: colors.text,
          }}
        >
          {t('chamberSettings.testDuration')}
        </h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            onClick={() => openKeypad(undefined, 'test_duration')}
            style={{
              padding: '12px',
              border: `1px solid ${colors.border}`,
              borderRadius: '4px',
              fontSize: '16px',
              fontWeight: 'bold',
              backgroundColor: colors.white,
              color: colors.text,
              cursor: 'pointer',
              textAlign: 'center',
              width: '120px',
            }}
          >
            {testDuration.toFixed(0)}
          </button>
          <span style={{ color: colors.textSecondary }}>{t('generalSettings.seconds')}</span>
        </div>
      </div>

      {/* Chamber Panels */}
      {chambers.map((chamber, index) => {
        const chamberIndex = chamber.chamber ?? (index + 1) // 1-based: use chamber property or fallback to index+1
        const isExpanded = expandedChamber === chamberIndex
        const chamberNum = chamberIndex // Already 1-based

        return (
          <div
            key={`chamber-${chamberIndex}`}
            style={{
              backgroundColor: colors.white,
              borderRadius: '8px',
              padding: '15px',
              marginBottom: '15px',
              border: `1px solid ${colors.border}`,
            }}
          >
            {/* Header */}
            {/* When chamber_count is 1 and this is chamber 1, hide header completely */}
            {CHAMBER_COUNT === 1 && chamberNum === 1 ? null : (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                }}
                onClick={() => toggleExpand(chamberIndex)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '18px', fontWeight: 'bold', color: colors.text }}>
                    {isExpanded ? '▼' : '▶'} {t('chamberSettings.chamber', { number: chamberNum })}
                  </span>
                </div>
                <div onClick={(e) => e.stopPropagation()}>
                  <Switch
                    checked={chamber.enabled ?? false}
                    onChange={(checked) => {
                      updateChamber(chamberIndex, { enabled: checked })
                    }}
                    label={t('chamberSettings.enabled')}
                    disabled={false}
                  />
                </div>
              </div>
            )}

            {/* Content */}
            {/* When chamber_count is 1 and this is chamber 1, always show expanded (no label, so auto-expand) */}
            <div 
              className={`chamber-content-wrapper ${
                CHAMBER_COUNT === 1 && chamberNum === 1 
                  ? 'single-chamber-expanded' 
                  : (isExpanded ? 'expanded' : 'collapsed')
              }`}
            >
              <div className="chamber-content">
                {/* Pressure Target */}
                <div style={{ marginBottom: '15px' }}>
                  <label
                    style={{
                      display: 'block',
                      marginBottom: '5px',
                      color: colors.text,
                      fontWeight: 'bold',
                    }}
                  >
                    {t('chamberSettings.targetPressure')}:
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button
                      onClick={() => openKeypad(chamberIndex, 'pressure_target')}
                      style={{
                        padding: '12px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '4px',
                        fontSize: '16px',
                        fontWeight: 'bold',
                        backgroundColor: colors.white,
                        color: colors.text,
                        cursor: 'pointer',
                        textAlign: 'center',
                        width: '120px',
                      }}
                    >
                      {Math.round(chamber.pressure_target)}
                    </button>
                    <span style={{ color: colors.textSecondary }}>{t('generalSettings.mbar')}</span>
                  </div>
                </div>

                {/* Pressure Threshold */}
                <div style={{ marginBottom: '15px' }}>
                  <label
                    style={{
                      display: 'block',
                      marginBottom: '5px',
                      color: colors.text,
                      fontWeight: 'bold',
                    }}
                  >
                    {t('chamberSettings.thresholdPressure')}:
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button
                      onClick={() => openKeypad(chamberIndex, 'pressure_threshold')}
                      style={{
                        padding: '12px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '4px',
                        fontSize: '16px',
                        fontWeight: 'bold',
                        backgroundColor: colors.white,
                        color: colors.text,
                        cursor: 'pointer',
                        textAlign: 'center',
                        width: '120px',
                      }}
                    >
                      {Math.round(chamber.pressure_threshold)}
                    </button>
                    <span style={{ color: colors.textSecondary }}>{t('generalSettings.mbar')}</span>
                  </div>
                </div>

                {/* Pressure Tolerance */}
                <div style={{ marginBottom: '15px' }}>
                  <label
                    style={{
                      display: 'block',
                      marginBottom: '5px',
                      color: colors.text,
                      fontWeight: 'bold',
                    }}
                  >
                    {t('chamberSettings.tolerance')}:
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button
                      onClick={() => openKeypad(chamberIndex, 'pressure_tolerance')}
                      style={{
                        padding: '12px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '4px',
                        fontSize: '16px',
                        fontWeight: 'bold',
                        backgroundColor: colors.white,
                        color: colors.text,
                        cursor: 'pointer',
                        textAlign: 'center',
                        width: '120px',
                      }}
                    >
                      {Math.round(chamber.pressure_tolerance)}
                    </button>
                    <span style={{ color: colors.textSecondary }}>{t('generalSettings.mbar')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )
      })}

      {/* Action Buttons */}
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
        <button
          onClick={handleReset}
          disabled={saving}
          style={{
            padding: '10px 20px',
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
          {t('common.reset')}
        </button>
        <button
          onClick={handleSave}
          disabled={saving || !hasChanges}
          style={{
            padding: '10px 20px',
            backgroundColor: hasChanges && !saving ? colors.primary : colors.grey,
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            cursor: hasChanges && !saving ? 'pointer' : 'not-allowed',
            fontSize: '14px',
            fontWeight: 'bold',
            opacity: hasChanges && !saving ? 1 : 0.6,
          }}
        >
          {saving ? t('generalSettings.saving') : t('common.apply')}
        </button>
      </div>

      {/* Numeric Keypad */}
      {showKeypad && keypadConfig && (
        <NumericKeypad
          value={keypadConfig.value}
          onChange={handleKeypadConfirm}
          onClose={() => {
            setShowKeypad(false)
            setKeypadConfig(null)
          }}
          title={
            keypadConfig.field === 'test_duration' ? t('chamberSettings.testDuration') :
            keypadConfig.chamberIndex !== undefined ? `${t('chamberSettings.chamber', { number: keypadConfig.chamberIndex })} - ${
              keypadConfig.field === 'pressure_target' ? t('chamberSettings.targetPressure') :
              keypadConfig.field === 'pressure_threshold' ? t('chamberSettings.thresholdPressure') :
              t('chamberSettings.tolerance')
            }` : ''
          }
          min={
            keypadConfig.field === 'pressure_target' ? 0 :
            keypadConfig.field === 'pressure_threshold' ? 0 :
            keypadConfig.field === 'pressure_tolerance' ? 0 :
            1
          }
          max={
            keypadConfig.field === 'pressure_target' ? 500 :
            keypadConfig.field === 'pressure_threshold' ? 
              (keypadConfig.chamberIndex !== undefined ? 
                (() => {
                  const chamber = chambers.find((ch) => ch.chamber === keypadConfig.chamberIndex)
                  return chamber ? Math.max(0, chamber.pressure_target - 1) : 500
                })() : 500) :
            keypadConfig.field === 'pressure_tolerance' ? 100 :
            300
          }
          step={1}
          unit={
            keypadConfig.field === 'pressure_target' ? t('generalSettings.mbar') :
            keypadConfig.field === 'pressure_threshold' ? t('generalSettings.mbar') :
            keypadConfig.field === 'pressure_tolerance' ? t('generalSettings.mbar') :
            t('generalSettings.seconds')
          }
        />
      )}

      {/* Reset Configuration Dialog */}
      {showResetDialog && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2000,
          }}
          onClick={() => setShowResetDialog(false)}
        >
          <div
            style={{
              backgroundColor: colors.white,
              borderRadius: '8px',
              padding: '30px',
              minWidth: '500px',
              maxWidth: '90vw',
              border: `2px solid ${colors.error || '#DC3545'}`,
              position: 'relative',
              zIndex: 2001,
              pointerEvents: 'auto',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              style={{
                fontSize: '20px',
                fontWeight: 'bold',
                marginBottom: '20px',
                color: colors.error || '#DC3545',
              }}
            >
              {t('chamberSettings.warningReset')}
            </h3>

            <div style={{ marginBottom: '30px' }}>
              <p style={{ color: colors.text, marginBottom: '10px', fontSize: '16px', lineHeight: '1.6', fontWeight: '500' }} dangerouslySetInnerHTML={{ __html: t('chamberSettings.resetWarning') }} />
              <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5' }}>
                {t('chamberSettings.resetWarningDetail')}
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', position: 'relative', zIndex: 1 }}>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setShowResetDialog(false)
                }}
                disabled={saving}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.grey,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: saving ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  opacity: saving ? 0.6 : 1,
                  position: 'relative',
                  zIndex: 10,
                  pointerEvents: saving ? 'none' : 'auto',
                  touchAction: 'manipulation',
                }}
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (!saving) {
                    handleResetConfirm()
                  }
                }}
                disabled={saving}
                style={{
                  padding: '10px 20px',
                  backgroundColor: saving ? colors.grey : (colors.error || '#DC3545'),
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: saving ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  opacity: saving ? 0.6 : 1,
                  position: 'relative',
                  zIndex: 10,
                  pointerEvents: saving ? 'none' : 'auto',
                  touchAction: 'manipulation',
                }}
              >
                {saving ? t('chamberSettings.resetting') : t('chamberSettings.confirmReset')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

