import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { settingsApi } from '../../../services/settingsApi'
import { counterApi } from '../../../services/counterApi'
import { useAuth } from '../../../hooks/useAuth'
import type { SystemSettings } from '../../../types/settings.types'
import { colors } from '../../../lib/colors'
import { Switch } from '../../ui/Switch'
import { NumericKeypad } from '../../ui/NumericKeypad'
import LanguageSelector from '../../ui/LanguageSelector'

export default function GeneralSettingsSection() {
  const { t } = useTranslation()
  const { logout, user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [settings, setSettings] = useState<SystemSettings>({
    require_login: false,
    session_timeout: 28800,
    test_mode: 'sequential',
    test_duration: 30,
    enforce_sequential: true,
    sequential_barcode_reference_id_length: 5,
    sequential_barcode_counter_length: 5,
    filling_timeout: 30,
    regulation_timeout: 30,
    stabilization_duration: 20,
    emptying_timeout: 10,
    stability_variation_threshold: 20,
    regulation_tolerance: 5,
    valve_timing_fill_inlet_ms: 500,
    valve_timing_regulation_level1_ms: 150,
    valve_timing_regulation_level2_ms: 100,
    valve_timing_regulation_level3_ms: 50,
    valve_timing_error_threshold_level1: 10,
    valve_timing_error_threshold_level2: 5,
  })
  const [hasChanges, setHasChanges] = useState(false)
  const [currentTime, setCurrentTime] = useState<string>('')
  const [resettingCounter, setResettingCounter] = useState(false)
  const [dateTimeInput, setDateTimeInput] = useState<string>('')
  const [showDateTimeDialog, setShowDateTimeDialog] = useState(false)
  const [showResetDialog, setShowResetDialog] = useState(false)
  const [showResetSettingsDialog, setShowResetSettingsDialog] = useState(false)
  const [showKeypad, setShowKeypad] = useState(false)
  const [keypadConfig, setKeypadConfig] = useState<{
    field: 'filling_timeout' | 'regulation_timeout' | 'stabilization_duration' | 'emptying_timeout' | 'stability_variation_threshold' | 'regulation_tolerance' | 'session_timeout_hours' | 'session_timeout_minutes' | 'valve_timing_fill_inlet_ms' | 'valve_timing_regulation_level1_ms' | 'valve_timing_regulation_level2_ms' | 'valve_timing_regulation_level3_ms' | 'valve_timing_error_threshold_level1' | 'valve_timing_error_threshold_level2' | 'sequential_barcode_reference_id_length' | 'sequential_barcode_counter_length'
    value: number
  } | null>(null)
  const [showCounterLengthResetWarning, setShowCounterLengthResetWarning] = useState(false)
  const [pendingCounterLengthChange, setPendingCounterLengthChange] = useState<number | null>(null)
  const [customDateTime, setCustomDateTime] = useState({
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
    day: new Date().getDate(),
    hour: new Date().getHours(),
    minute: new Date().getMinutes(),
  })

  useEffect(() => {
    loadSettings()
    loadSystemTime()
    
    const timeInterval = setInterval(() => {
      updateCurrentTimeDisplay()
    }, 1000)
    
    return () => clearInterval(timeInterval)
  }, [])

  useEffect(() => {
  }, [user, settings.test_mode])

  const loadSystemTime = async () => {
    try {
      const response = await settingsApi.getSystemTime()
      if (response.current_time) {
        setCurrentTime(response.current_time)
        const dt = new Date(response.current_time)
        const year = dt.getFullYear()
        const month = String(dt.getMonth() + 1).padStart(2, '0')
        const day = String(dt.getDate()).padStart(2, '0')
        const hours = String(dt.getHours()).padStart(2, '0')
        const minutes = String(dt.getMinutes()).padStart(2, '0')
        setDateTimeInput(`${year}-${month}-${day}T${hours}:${minutes}`)
        setCustomDateTime({
          year: dt.getFullYear(),
          month: dt.getMonth() + 1,
          day: dt.getDate(),
          hour: dt.getHours(),
          minute: dt.getMinutes(),
        })
      }
    } catch (err) {
      console.error('Error loading system time:', err)
      updateCurrentTimeDisplay()
    }
  }

  const handleCustomDateTimeChange = (field: keyof typeof customDateTime, value: number) => {
    const updated = { ...customDateTime, [field]: value }
    if (field === 'day' && (value < 1 || value > 31)) {
      updated.day = Math.max(1, Math.min(31, value))
    }
    setCustomDateTime(updated)
    const monthStr = String(updated.month).padStart(2, '0')
    const dayStr = String(updated.day || 1).padStart(2, '0')
    const hourStr = String(updated.hour).padStart(2, '0')
    const minuteStr = String(updated.minute).padStart(2, '0')
    setDateTimeInput(`${updated.year}-${monthStr}-${dayStr}T${hourStr}:${minuteStr}`)
  }


  const handleIncrement = (field: keyof typeof customDateTime, min: number, max: number) => {
    const current = customDateTime[field]
    const newValue = current >= max ? min : current + 1
    handleCustomDateTimeChange(field, newValue)
  }

  const handleDecrement = (field: keyof typeof customDateTime, min: number, max: number) => {
    const current = customDateTime[field]
    const newValue = current <= min ? max : current - 1
    handleCustomDateTimeChange(field, newValue)
  }

  const NumberInputWithButtons = ({
    label,
    value,
    min,
    max,
    field,
    disabled = false,
  }: {
    label: string
    value: number
    min: number
    max: number
    field: keyof typeof customDateTime
    disabled?: boolean
  }) => (
    <div style={{ width: '100%', minWidth: 0 }}>
      <label
        style={{
          display: 'block',
          marginBottom: '6px',
          fontSize: '11px',
          fontWeight: '600',
          color: colors.textSecondary,
          textTransform: 'uppercase',
          letterSpacing: '0.5px',
        }}
      >
        {label}
      </label>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', width: '100%' }}>
        <button
          type="button"
          onClick={() => handleDecrement(field, min, max)}
          disabled={disabled || saving}
          style={{
            width: '44px',
            minWidth: '44px',
            maxWidth: '44px',
            minHeight: '44px',
            padding: '0',
            backgroundColor: colors.primary,
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            fontSize: '24px',
            fontWeight: 'bold',
            cursor: disabled || saving ? 'not-allowed' : 'pointer',
            opacity: disabled || saving ? 0.6 : 1,
            touchAction: 'manipulation',
            transition: 'all 0.2s',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            flexShrink: 0,
          }}
          onTouchStart={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primaryDark
              e.currentTarget.style.transform = 'scale(0.95)'
            }
          }}
          onTouchEnd={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primary
              e.currentTarget.style.transform = 'scale(1)'
            }
          }}
          onMouseDown={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primaryDark
            }
          }}
          onMouseUp={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primary
            }
          }}
          onMouseLeave={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primary
              e.currentTarget.style.transform = 'scale(1)'
            }
          }}
        >
          −
        </button>
        <input
          type="number"
          min={min}
          max={max}
          value={value || min}
          onChange={(e) => {
            const numValue = parseInt(e.target.value) || min
            handleCustomDateTimeChange(field, Math.max(min, Math.min(max, numValue)))
          }}
          disabled={disabled || saving}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: '44px',
            padding: '10px 12px',
            border: `2px solid ${colors.border}`,
            borderRadius: '6px',
            fontSize: '20px',
            fontWeight: 'bold',
            touchAction: 'manipulation',
            WebkitAppearance: 'none',
            appearance: 'none',
            textAlign: 'center',
            outline: 'none',
            backgroundColor: colors.white,
            width: '100%',
          }}
          onFocus={(e) => {
            e.currentTarget.style.borderColor = colors.primary
            e.currentTarget.style.borderWidth = '2px'
            e.currentTarget.style.boxShadow = `0 0 0 2px ${colors.primary}33`
          }}
          onBlur={(e) => {
            e.currentTarget.style.borderColor = colors.border
            e.currentTarget.style.borderWidth = '2px'
            e.currentTarget.style.boxShadow = 'none'
          }}
        />
        <button
          type="button"
          onClick={() => handleIncrement(field, min, max)}
          disabled={disabled || saving}
          style={{
            width: '44px',
            minWidth: '44px',
            maxWidth: '44px',
            minHeight: '44px',
            padding: '0',
            backgroundColor: colors.primary,
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            fontSize: '24px',
            fontWeight: 'bold',
            cursor: disabled || saving ? 'not-allowed' : 'pointer',
            opacity: disabled || saving ? 0.6 : 1,
            touchAction: 'manipulation',
            transition: 'all 0.2s',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            flexShrink: 0,
          }}
          onTouchStart={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primaryDark
              e.currentTarget.style.transform = 'scale(0.95)'
            }
          }}
          onTouchEnd={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primary
              e.currentTarget.style.transform = 'scale(1)'
            }
          }}
          onMouseDown={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primaryDark
            }
          }}
          onMouseUp={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primary
            }
          }}
          onMouseLeave={(e) => {
            if (!disabled && !saving) {
              e.currentTarget.style.backgroundColor = colors.primary
              e.currentTarget.style.transform = 'scale(1)'
            }
          }}
        >
          +
        </button>
      </div>
    </div>
  )

  const updateCurrentTimeDisplay = async () => {
    try {
      // Get RTC time from backend for consistent display
      const response = await settingsApi.getSystemTime()
      if (response.current_time) {
        setCurrentTime(response.current_time)
      } else {
        // Fallback to system time if RTC unavailable
        const now = new Date()
        setCurrentTime(now.toISOString())
      }
    } catch (err) {
      // Fallback to system time on error
      console.warn('Failed to get RTC time for display, using system time:', err)
      const now = new Date()
      setCurrentTime(now.toISOString())
    }
  }

  const handleResetCounterClick = () => {
    setShowResetDialog(true)
  }

  const handleResetCounterConfirm = async () => {
    setShowResetDialog(false)

    try {
      setResettingCounter(true)
      setError(null)
      setSuccess(null)
      
      const result = await counterApi.resetCounter('User initiated reset')
      
      if (result && result.status === 'success') {
        setSuccess('Counter reset successfully')
        setTimeout(() => setSuccess(null), 3000)
      } else {
        throw new Error(result?.message || 'Counter reset failed')
      }
    } catch (err: any) {
      console.error('Error resetting counter:', err)
      const errorMessage = err instanceof Error ? err.message : String(err)
      
      if (errorMessage.includes('401') || errorMessage.toLowerCase().includes('unauthorized')) {
        setError('Session expired. Please log in again.')
        setTimeout(() => {
          logout()
        }, 2000)
      } else if (errorMessage.includes('403') || errorMessage.toLowerCase().includes('permission') || errorMessage.toLowerCase().includes('admin')) {
        setError('Admin permission required to reset counter')
      } else {
        setError(errorMessage || 'Failed to reset counter. Please check console for details.')
      }
    } finally {
      setResettingCounter(false)
    }
  }

  const handleSetDateTime = async () => {
    if (!dateTimeInput) {
      setError('Please enter a valid date and time')
      return
    }

    try {
      setSaving(true)
      setError(null)
      
      // Validate date components
      const year = customDateTime.year
      const month = customDateTime.month
      const day = customDateTime.day || 1
      const hour = customDateTime.hour
      const minute = customDateTime.minute
      
      // Validate ranges
      if (year < 2000 || year > 2099) {
        setError('Year must be between 2000 and 2099')
        return
      }
      if (month < 1 || month > 12) {
        setError('Month must be between 1 and 12')
        return
      }
      if (day < 1 || day > 31) {
        setError('Day must be between 1 and 31')
        return
      }
      if (hour < 0 || hour > 23) {
        setError('Hour must be between 0 and 23')
        return
      }
      if (minute < 0 || minute > 59) {
        setError('Minute must be between 0 and 59')
        return
      }
      
      // Validate date is valid (e.g., not February 30th)
      const testDate = new Date(year, month - 1, day, hour, minute, 0, 0)
      if (isNaN(testDate.getTime())) {
        setError('Invalid date and time')
        return
      }
      
      // Verify the date components match (catches invalid dates like Feb 30)
      if (testDate.getFullYear() !== year || 
          testDate.getMonth() !== month - 1 || 
          testDate.getDate() !== day) {
        setError(`Invalid date: ${year}-${month}-${day} does not exist`)
        return
      }
      
      // Format as ISO string with local time components
      // We create a date in local timezone and format it as ISO
      // The backend will parse this and extract local time components correctly
      const yearStr = String(year).padStart(4, '0')
      const monthStr = String(month).padStart(2, '0')
      const dayStr = String(day).padStart(2, '0')
      const hourStr = String(hour).padStart(2, '0')
      const minuteStr = String(minute).padStart(2, '0')
      const secondStr = '00'
      
      // Create ISO string: YYYY-MM-DDTHH:MM:SS (without timezone, backend will treat as local)
      // Alternatively, we can send a properly formatted ISO string with timezone offset
      const localDateTimeString = `${yearStr}-${monthStr}-${dayStr}T${hourStr}:${minuteStr}:${secondStr}`
      
      // Get timezone offset in minutes and convert to HH:MM format
      const tzOffset = -testDate.getTimezoneOffset() // Note: getTimezoneOffset() returns offset in minutes, negative for ahead of UTC
      const tzHours = Math.floor(Math.abs(tzOffset) / 60)
      const tzMinutes = Math.abs(tzOffset) % 60
      const tzSign = tzOffset >= 0 ? '+' : '-'
      const tzString = `${tzSign}${String(tzHours).padStart(2, '0')}:${String(tzMinutes).padStart(2, '0')}`
      
      // Send ISO string with timezone offset to preserve the intended local time
      const isoString = `${localDateTimeString}${tzString}`
      
      console.log('[TimeSetting] Setting time:', {
        customDateTime,
        dateTimeInput,
        localDateTimeString,
        isoString,
        timezoneOffset: tzString,
        displayTime: `${yearStr}-${monthStr}-${dayStr} ${hourStr}:${minuteStr}:${secondStr}`
      })
      
      // Send ISO string with timezone to backend
      // The backend will parse this and extract the correct local time components
      const result = await settingsApi.setSystemTime(isoString)
      
      console.log('[TimeSetting] Backend response:', result)
      
      if (result.message) {
        setSuccess(result.message)
      } else if (result.ntpActive === true) {
        setSuccess('RTC hardware updated. System time is synchronized via NTP.')
      } else {
        setSuccess('System date and time updated successfully')
      }
      
      setShowDateTimeDialog(false)
      loadSystemTime()
      setTimeout(() => setSuccess(null), 5000)
    } catch (err: any) {
      const errorMessage = err instanceof Error ? err.message : String(err)
      
      if (errorMessage.includes('401') || 
          errorMessage.toLowerCase().includes('unauthorized')) {
        setError('Session expired. Please log in again.')
        setTimeout(() => {
          logout()
        }, 2000)
      } else if (errorMessage.includes('403') || 
          errorMessage.toLowerCase().includes('permission') || 
          errorMessage.toLowerCase().includes('insufficient') ||
          errorMessage.toLowerCase().includes('admin')) {
        setError('Admin permission required to set system date and time')
      } else {
        setError(errorMessage || 'Failed to set system date and time')
      }
    } finally {
      setSaving(false)
    }
  }

  const loadSettings = async () => {
    try {
      setLoading(true)
      setError(null)
      const data = await settingsApi.getSystemSettings()
      setSettings({
        ...data,
        enforce_sequential: data.enforce_sequential ?? true,
        sequential_barcode_reference_id_length: data.sequential_barcode_reference_id_length ?? 5,
        sequential_barcode_counter_length: data.sequential_barcode_counter_length ?? 5,
      })
      setHasChanges(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings')
    } finally {
      setLoading(false)
    }
  }

  const handleChange = (key: keyof SystemSettings, value: any) => {
    setSettings((prev) => ({ ...prev, [key]: value }))
    setHasChanges(true)
    setSuccess(null)
    setError(null)
  }

  const openKeypad = (field: 'filling_timeout' | 'regulation_timeout' | 'stabilization_duration' | 'emptying_timeout' | 'stability_variation_threshold' | 'regulation_tolerance' | 'session_timeout_hours' | 'session_timeout_minutes' | 'valve_timing_fill_inlet_ms' | 'valve_timing_regulation_level1_ms' | 'valve_timing_regulation_level2_ms' | 'valve_timing_regulation_level3_ms' | 'valve_timing_error_threshold_level1' | 'valve_timing_error_threshold_level2' | 'sequential_barcode_reference_id_length' | 'sequential_barcode_counter_length') => {
    let displayValue: number
    if (field === 'emptying_timeout') {
      displayValue = settings[field] ?? 10
    } else if (field === 'stability_variation_threshold') {
      displayValue = settings[field] ?? 20
    } else if (field === 'regulation_tolerance') {
      displayValue = settings[field] ?? 5
    } else if (field === 'stabilization_duration') {
      displayValue = settings[field] ?? 20
    } else if (field === 'session_timeout_hours') {
      displayValue = Math.floor(settings.session_timeout / 3600)
    } else if (field === 'session_timeout_minutes') {
      displayValue = Math.floor((settings.session_timeout % 3600) / 60)
    } else if (field === 'valve_timing_fill_inlet_ms') {
      displayValue = settings[field] ?? 500
    } else if (field === 'valve_timing_regulation_level1_ms') {
      displayValue = settings[field] ?? 150
    } else if (field === 'valve_timing_regulation_level2_ms') {
      displayValue = settings[field] ?? 100
    } else if (field === 'valve_timing_regulation_level3_ms') {
      displayValue = settings[field] ?? 50
    } else if (field === 'valve_timing_error_threshold_level1') {
      displayValue = settings[field] ?? 10
    } else if (field === 'valve_timing_error_threshold_level2') {
      displayValue = settings[field] ?? 5
    } else {
      displayValue = settings[field] ?? 30
    }
    setKeypadConfig({
      field,
      value: displayValue,
    })
    setShowKeypad(true)
  }

  const handleKeypadConfirm = (value: number) => {
    if (keypadConfig) {
      if (keypadConfig.field === 'session_timeout_hours') {
        const currentMinutes = Math.floor((settings.session_timeout % 3600) / 60)
        handleChange('session_timeout', value * 3600 + currentMinutes * 60)
      } else if (keypadConfig.field === 'session_timeout_minutes') {
        const currentHours = Math.floor(settings.session_timeout / 3600)
        handleChange('session_timeout', currentHours * 3600 + value * 60)
      } else if (keypadConfig.field === 'sequential_barcode_counter_length') {
        // Check if counter length is changing
        const currentCounterLength = settings.sequential_barcode_counter_length ?? 5
        if (value !== currentCounterLength) {
          // Counter length changed - require reset
          setPendingCounterLengthChange(value)
          setShowCounterLengthResetWarning(true)
          setShowKeypad(false)
          setKeypadConfig(null)
          return
        } else {
          handleChange('sequential_barcode_counter_length', value)
        }
      } else if (keypadConfig.field === 'sequential_barcode_reference_id_length') {
        // Validate reference ID length (must be between 3 and 10)
        const validValue = Math.max(3, Math.min(10, value))
        handleChange('sequential_barcode_reference_id_length', validValue)
      } else {
        handleChange(keypadConfig.field as keyof SystemSettings, value)
      }
    }
    setShowKeypad(false)
    setKeypadConfig(null)
  }

  const handleCounterLengthResetConfirm = async () => {
    if (pendingCounterLengthChange !== null) {
      // Update counter length
      handleChange('sequential_barcode_counter_length', pendingCounterLengthChange)
      
      // Reset counter
      try {
        setResettingCounter(true)
        setError(null)
        await counterApi.resetCounter('Counter length changed - reset required')
        setSuccess('Counter length updated and counter reset successfully')
        setTimeout(() => setSuccess(null), 3000)
      } catch (err: any) {
        console.error('Error resetting counter:', err)
        setError('Counter length updated, but counter reset failed. Please reset manually.')
      } finally {
        setResettingCounter(false)
      }
      
      setShowCounterLengthResetWarning(false)
      setPendingCounterLengthChange(null)
    }
  }

  const handleCounterLengthResetCancel = () => {
    setShowCounterLengthResetWarning(false)
    setPendingCounterLengthChange(null)
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      setError(null)
      await settingsApi.updateSystemSettings(settings)
      setSuccess(t('settings.saved'))
      setHasChanges(false)
      
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('settings.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const handleReset = () => {
    setShowResetSettingsDialog(true)
  }

  const handleResetSettingsConfirm = () => {
    loadSettings()
    setShowResetSettingsDialog(false)
  }

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '40px' }}>
        <p style={{ color: colors.textSecondary }}>Loading settings...</p>
      </div>
    )
  }

  const timeoutHours = Math.floor(settings.session_timeout / 3600)
  const timeoutMinutes = Math.floor((settings.session_timeout % 3600) / 60)

  return (
    <div>
      <h2
        style={{
          fontSize: '24px',
          fontWeight: 'bold',
          marginBottom: '20px',
          color: colors.text,
          fontFamily: 'Arial, sans-serif',
        }}
      >
        {t('generalSettings.title')}
      </h2>

      {/* Language Selection Card */}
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
            marginBottom: '15px',
            color: colors.text,
          }}
        >
          {t('generalSettings.language')}
        </h3>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <LanguageSelector />
        </div>
      </div>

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

      {/* Test Mode Card */}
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
          {t('generalSettings.testMode')}
        </h3>

        <div style={{ display: 'flex', gap: '20px', marginBottom: '15px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            <input
              type="radio"
              name="test_mode"
              value="manual"
              checked={settings.test_mode === 'manual'}
              onChange={(e) => handleChange('test_mode', e.target.value)}
            />
            <span>{t('generalSettings.manualMode')}</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            <input
              type="radio"
              name="test_mode"
              value="reference"
              checked={settings.test_mode === 'reference'}
              onChange={(e) => handleChange('test_mode', e.target.value)}
            />
            <span>{t('generalSettings.referenceMode')}</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            <input
              type="radio"
              name="test_mode"
              value="sequential"
              checked={settings.test_mode === 'sequential'}
              onChange={(e) => handleChange('test_mode', e.target.value)}
            />
            <span>{t('generalSettings.sequentialMode')}</span>
          </label>
        </div>

        {/* Sequential Mode Configuration */}
        {settings.test_mode === 'sequential' && (
          <div
            style={{
              marginTop: '20px',
              paddingTop: '20px',
              borderTop: `1px solid ${colors.border}`,
            }}
          >
            <h4
              style={{
                fontSize: '16px',
                fontWeight: 'bold',
                marginBottom: '15px',
                color: colors.text,
              }}
            >
              {t('generalSettings.sequentialModeConfiguration')}
            </h4>

            <div style={{ marginBottom: '15px' }}>
              <Switch
                checked={settings.enforce_sequential ?? true}
                onChange={(checked) => handleChange('enforce_sequential', checked)}
                label={t('generalSettings.enableSequenceValidation')}
              />
            </div>

            {/* Barcode Format Configuration */}
            <div style={{ marginTop: '20px', paddingTop: '20px', borderTop: `1px solid ${colors.border}` }}>
              <h5
                style={{
                  fontSize: '14px',
                  fontWeight: '600',
                  marginBottom: '12px',
                  color: colors.text,
                }}
              >
                Barcode Format Configuration
              </h5>
              <p style={{ fontSize: '12px', color: colors.textSecondary, marginBottom: '15px' }}>
                Configure the length of the reference ID and counter parts in sequential mode barcodes.
                Format: [Reference ID][Counter]. Tap the values to change using the numeric keypad.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '15px' }}>
                <div>
                  <label
                    style={{
                      display: 'block',
                      marginBottom: '8px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: colors.text,
                    }}
                  >
                    Reference ID Length
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div
                      onClick={() => !saving && openKeypad('sequential_barcode_reference_id_length')}
                      style={{
                        padding: '10px 14px',
                        border: `2px solid ${colors.border}`,
                        borderRadius: '8px',
                        fontSize: '16px',
                        fontWeight: '500',
                        width: '120px',
                        backgroundColor: '#f8f9fa',
                        cursor: saving ? 'not-allowed' : 'pointer',
                        userSelect: 'none',
                        WebkitUserSelect: 'none',
                        touchAction: 'manipulation',
                        minHeight: '42px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        transition: 'all 0.2s ease',
                        opacity: saving ? 0.6 : 1,
                      }}
                      onMouseEnter={(e) => {
                        if (!saving) {
                          e.currentTarget.style.borderColor = colors.primary || '#007bff'
                          e.currentTarget.style.backgroundColor = '#e7f3ff'
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!saving) {
                          e.currentTarget.style.borderColor = colors.border
                          e.currentTarget.style.backgroundColor = '#f8f9fa'
                        }
                      }}
                    >
                      {settings.sequential_barcode_reference_id_length ?? 5}
                    </div>
                    <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>characters (3-10)</span>
                  </div>
                  <p style={{ fontSize: '11px', color: colors.textSecondary, marginTop: '4px' }}>
                    Range: 3-10 characters
                  </p>
                </div>

                <div>
                  <label
                    style={{
                      display: 'block',
                      marginBottom: '8px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: colors.text,
                    }}
                  >
                    Counter Length
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div
                      onClick={() => !saving && openKeypad('sequential_barcode_counter_length')}
                      style={{
                        padding: '10px 14px',
                        border: `2px solid ${colors.border}`,
                        borderRadius: '8px',
                        fontSize: '16px',
                        fontWeight: '500',
                        width: '120px',
                        backgroundColor: '#f8f9fa',
                        cursor: saving ? 'not-allowed' : 'pointer',
                        userSelect: 'none',
                        WebkitUserSelect: 'none',
                        touchAction: 'manipulation',
                        minHeight: '42px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        transition: 'all 0.2s ease',
                        opacity: saving ? 0.6 : 1,
                      }}
                      onMouseEnter={(e) => {
                        if (!saving) {
                          e.currentTarget.style.borderColor = colors.primary || '#007bff'
                          e.currentTarget.style.backgroundColor = '#e7f3ff'
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!saving) {
                          e.currentTarget.style.borderColor = colors.border
                          e.currentTarget.style.backgroundColor = '#f8f9fa'
                        }
                      }}
                    >
                      {settings.sequential_barcode_counter_length ?? 5}
                    </div>
                    <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>digits (3-10)</span>
                  </div>
                  <p style={{ fontSize: '11px', color: colors.textSecondary, marginTop: '4px' }}>
                    Changing this requires counter reset
                  </p>
                </div>
              </div>

              <div
                style={{
                  marginTop: '12px',
                  padding: '10px',
                  backgroundColor: '#f8f9fa',
                  borderRadius: '6px',
                  fontSize: '12px',
                  color: colors.textSecondary,
                }}
              >
                <strong>Total Barcode Length:</strong> {(settings.sequential_barcode_reference_id_length ?? 5) + (settings.sequential_barcode_counter_length ?? 5)} characters
                <br />
                <strong>Example:</strong> With current settings, a barcode would look like: {Array((settings.sequential_barcode_reference_id_length ?? 5)).fill('A').join('')}{Array((settings.sequential_barcode_counter_length ?? 5)).fill('0').join('')} ({Array((settings.sequential_barcode_reference_id_length ?? 5)).fill('A').join('')} is reference ID, {Array((settings.sequential_barcode_counter_length ?? 5)).fill('0').join('')} is counter)
              </div>
            </div>
          </div>
        )}

        {/* Counter Reset - Only shown in Sequential mode */}
        {settings.test_mode === 'sequential' && (
          <div
            style={{
              marginTop: '20px',
              paddingTop: '20px',
              borderTop: `1px solid ${colors.border}`,
            }}
          >
            <h4
              style={{
                fontSize: '16px',
                fontWeight: 'bold',
                marginBottom: '15px',
                color: colors.text,
              }}
            >
              {t('generalSettings.counterManagement')}
            </h4>

            <div style={{ marginTop: '20px' }}>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (!resettingCounter) {
                    handleResetCounterClick()
                  }
                }}
                disabled={resettingCounter}
                onMouseDown={() => {
                }}
                onMouseUp={() => {
                }}
                style={{
                  padding: '10px 20px',
                  backgroundColor: resettingCounter ? (colors.grey || '#6c757d') : (colors.error || '#DC3545'),
                  color: 'white',
                  border: '2px solid',
                  borderColor: resettingCounter ? (colors.grey || '#6c757d') : (colors.error || '#DC3545'),
                  borderRadius: '6px',
                  cursor: resettingCounter ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  opacity: resettingCounter ? 0.6 : 1,
                  position: 'relative',
                  zIndex: 1000,
                  minWidth: '150px',
                  display: 'inline-block',
                  touchAction: 'manipulation',
                }}
              >
                {resettingCounter ? t('generalSettings.resetting') : t('generalSettings.resetCounter')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Login Requirements Card */}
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
          {t('generalSettings.loginRequirements')}
        </h3>

        <div style={{ marginBottom: '15px' }}>
          <Switch
            checked={settings.require_login}
            onChange={(checked) => handleChange('require_login', checked)}
            label={t('generalSettings.loginRequired')}
          />
        </div>

        {settings.require_login && (
          <div style={{ marginTop: '15px', paddingLeft: '25px' }}>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.text }}>
              {t('generalSettings.sessionTimeout')}:
            </label>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <div>
                <label style={{ fontSize: '12px', color: colors.textSecondary, marginBottom: '5px', display: 'block' }}>{t('common.hour')}</label>
                <div
                  onClick={() => openKeypad('session_timeout_hours')}
                  style={{
                    padding: '8px 12px',
                    border: `1px solid ${colors.border}`,
                    borderRadius: '6px',
                    fontSize: '16px',
                    width: '100px',
                    backgroundColor: colors.white,
                    cursor: 'pointer',
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                    touchAction: 'manipulation',
                    minHeight: '38px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {timeoutHours}
                </div>
              </div>
              <div>
                <label style={{ fontSize: '12px', color: colors.textSecondary, marginBottom: '5px', display: 'block' }}>{t('common.minute')}</label>
                <div
                  onClick={() => openKeypad('session_timeout_minutes')}
                  style={{
                    padding: '8px 12px',
                    border: `1px solid ${colors.border}`,
                    borderRadius: '6px',
                    fontSize: '16px',
                    width: '100px',
                    backgroundColor: colors.white,
                    cursor: 'pointer',
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                    touchAction: 'manipulation',
                    minHeight: '38px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {timeoutMinutes}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <div
        style={{
          backgroundColor: colors.white,
          borderRadius: '12px',
          padding: '24px',
          marginBottom: '20px',
          border: `1px solid ${colors.border}`,
          boxShadow: '0 2px 4px rgba(0, 0, 0, 0.05)',
        }}
      >
        <h3
          style={{
            fontSize: '20px',
            fontWeight: 'bold',
            marginBottom: '20px',
            color: colors.text,
            borderBottom: `2px solid ${colors.border}`,
            paddingBottom: '12px',
          }}
        >
          {t('generalSettings.testPhaseConfiguration')}
        </h3>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '20px',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <label
              style={{
                color: colors.text,
                fontSize: '14px',
                fontWeight: '600',
                marginBottom: '4px',
              }}
            >
              {t('generalSettings.fillingTimeout')}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                onClick={() => openKeypad('filling_timeout')}
                style={{
                  padding: '10px 14px',
                  border: `2px solid ${colors.border}`,
                  borderRadius: '8px',
                  fontSize: '16px',
                  fontWeight: '500',
                  width: '120px',
                  backgroundColor: '#f8f9fa',
                  cursor: 'pointer',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  touchAction: 'manipulation',
                  minHeight: '42px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = colors.primary || '#007bff'
                  e.currentTarget.style.backgroundColor = '#e7f3ff'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = colors.border
                  e.currentTarget.style.backgroundColor = '#f8f9fa'
                }}
              >
                {settings.filling_timeout ?? 30}
              </div>
              <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>{t('generalSettings.seconds')}</span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <label
              style={{
                color: colors.text,
                fontSize: '14px',
                fontWeight: '600',
                marginBottom: '4px',
              }}
            >
              {t('generalSettings.regulationTimeout')}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                onClick={() => openKeypad('regulation_timeout')}
                style={{
                  padding: '10px 14px',
                  border: `2px solid ${colors.border}`,
                  borderRadius: '8px',
                  fontSize: '16px',
                  fontWeight: '500',
                  width: '120px',
                  backgroundColor: '#f8f9fa',
                  cursor: 'pointer',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  touchAction: 'manipulation',
                  minHeight: '42px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = colors.primary || '#007bff'
                  e.currentTarget.style.backgroundColor = '#e7f3ff'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = colors.border
                  e.currentTarget.style.backgroundColor = '#f8f9fa'
                }}
              >
                {settings.regulation_timeout ?? 30}
              </div>
              <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>{t('generalSettings.seconds')}</span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <label
              style={{
                color: colors.text,
                fontSize: '14px',
                fontWeight: '600',
                marginBottom: '4px',
              }}
            >
              {t('generalSettings.regulationTolerance')}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                onClick={() => openKeypad('regulation_tolerance')}
                style={{
                  padding: '10px 14px',
                  border: `2px solid ${colors.border}`,
                  borderRadius: '8px',
                  fontSize: '16px',
                  fontWeight: '500',
                  width: '120px',
                  backgroundColor: '#f8f9fa',
                  cursor: 'pointer',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  touchAction: 'manipulation',
                  minHeight: '42px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = colors.primary || '#007bff'
                  e.currentTarget.style.backgroundColor = '#e7f3ff'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = colors.border
                  e.currentTarget.style.backgroundColor = '#f8f9fa'
                }}
              >
                {settings.regulation_tolerance ?? 5}
              </div>
              <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>{t('generalSettings.mbar')}</span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <label
              style={{
                color: colors.text,
                fontSize: '14px',
                fontWeight: '600',
                marginBottom: '4px',
              }}
            >
              {t('generalSettings.stabilizationDuration')}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                onClick={() => openKeypad('stabilization_duration')}
                style={{
                  padding: '10px 14px',
                  border: `2px solid ${colors.border}`,
                  borderRadius: '8px',
                  fontSize: '16px',
                  fontWeight: '500',
                  width: '120px',
                  backgroundColor: '#f8f9fa',
                  cursor: 'pointer',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  touchAction: 'manipulation',
                  minHeight: '42px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = colors.primary || '#007bff'
                  e.currentTarget.style.backgroundColor = '#e7f3ff'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = colors.border
                  e.currentTarget.style.backgroundColor = '#f8f9fa'
                }}
              >
                {settings.stabilization_duration ?? 20}
              </div>
              <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>{t('generalSettings.seconds')}</span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <label
              style={{
                color: colors.text,
                fontSize: '14px',
                fontWeight: '600',
                marginBottom: '4px',
              }}
            >
              {t('generalSettings.emptyingTimeout')}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                onClick={() => openKeypad('emptying_timeout')}
                style={{
                  padding: '10px 14px',
                  border: `2px solid ${colors.border}`,
                  borderRadius: '8px',
                  fontSize: '16px',
                  fontWeight: '500',
                  width: '120px',
                  backgroundColor: '#f8f9fa',
                  cursor: 'pointer',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  touchAction: 'manipulation',
                  minHeight: '42px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = colors.primary || '#007bff'
                  e.currentTarget.style.backgroundColor = '#e7f3ff'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = colors.border
                  e.currentTarget.style.backgroundColor = '#f8f9fa'
                }}
              >
                {settings.emptying_timeout ?? 10}
              </div>
              <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>{t('generalSettings.seconds')}</span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <label
              style={{
                color: colors.text,
                fontSize: '14px',
                fontWeight: '600',
                marginBottom: '4px',
              }}
            >
              {t('generalSettings.stabilityVariationThreshold')}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                onClick={() => openKeypad('stability_variation_threshold')}
                style={{
                  padding: '10px 14px',
                  border: `2px solid ${colors.border}`,
                  borderRadius: '8px',
                  fontSize: '16px',
                  fontWeight: '500',
                  width: '120px',
                  backgroundColor: '#f8f9fa',
                  cursor: 'pointer',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  touchAction: 'manipulation',
                  minHeight: '42px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = colors.primary || '#007bff'
                  e.currentTarget.style.backgroundColor = '#e7f3ff'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = colors.border
                  e.currentTarget.style.backgroundColor = '#f8f9fa'
                }}
              >
                {settings.stability_variation_threshold ?? 20}
              </div>
              <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>{t('generalSettings.mbar')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* System Date and Time Card */}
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
          {t('generalSettings.systemDateTime')}
        </h3>

        <div style={{ display: 'flex', alignItems: 'center', gap: '20px', marginBottom: '15px' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '5px', color: colors.text, fontSize: '14px' }}>
              {t('generalSettings.currentTime')}:
            </label>
            <div
              style={{
                fontSize: '18px',
                fontWeight: 'bold',
                color: colors.primary,
                fontFamily: 'monospace',
              }}
            >
              {currentTime ? new Date(currentTime).toLocaleString() : 'Loading...'}
            </div>
          </div>
        </div>

        <button
          onClick={() => setShowDateTimeDialog(true)}
          disabled={saving}
          style={{
            padding: '10px 20px',
            backgroundColor: colors.primary,
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            cursor: saving ? 'not-allowed' : 'pointer',
            fontSize: '14px',
            fontWeight: 'bold',
            opacity: saving ? 0.6 : 1,
          }}
        >
          Set Date & Time
        </button>

        {/* Date/Time Dialog - Touch-Optimized */}
        {showDateTimeDialog && (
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
              zIndex: 1000,
              padding: '20px',
            }}
            onClick={() => !saving && setShowDateTimeDialog(false)}
          >
            <div
              style={{
                backgroundColor: colors.white,
                borderRadius: '12px',
                padding: '32px',
                width: '100%',
                maxWidth: '900px',
                minWidth: '750px',
                border: `1px solid ${colors.border}`,
                boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
                maxHeight: '95vh',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <h3
                style={{
                  fontSize: '18px',
                  fontWeight: 'bold',
                  marginBottom: '12px',
                  color: colors.text,
                }}
              >
                Set System Date and Time
              </h3>

              {/* Current Time Display */}
              <div
                style={{
                  backgroundColor: colors.statusBg,
                  border: `1px solid ${colors.statusBorder}`,
                  borderRadius: '6px',
                  padding: '10px 12px',
                  marginBottom: '16px',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                }}
              >
                <div style={{ fontSize: '11px', color: colors.textSecondary, marginBottom: '4px' }}>
                  Current System Time
                </div>
                <div
                  style={{
                    fontSize: '16px',
                    fontWeight: 'bold',
                    color: colors.statusText,
                    fontFamily: 'monospace',
                  }}
                >
                  {currentTime ? new Date(currentTime).toLocaleString() : 'Loading...'}
                </div>
              </div>

              {/* Custom Date/Time Picker */}
              <div style={{ marginBottom: '12px', flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                {/* Date Section */}
                <div
                  style={{
                    backgroundColor: '#f8f9fa',
                    border: `1px solid ${colors.border}`,
                    borderRadius: '8px',
                    padding: '12px',
                    marginBottom: '12px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: '600',
                      color: colors.text,
                      marginBottom: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <span style={{ fontSize: '16px' }}>📅</span>
                    Date
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px', width: '100%' }}>
                    <div style={{ minWidth: 0, width: '100%' }}>
                      <NumberInputWithButtons
                        label="Year"
                        value={customDateTime.year}
                        min={2000}
                        max={2099}
                        field="year"
                        disabled={saving}
                      />
                    </div>
                    <div style={{ minWidth: 0, width: '100%' }}>
                      <NumberInputWithButtons
                        label="Month"
                        value={customDateTime.month}
                        min={1}
                        max={12}
                        field="month"
                        disabled={saving}
                      />
                    </div>
                    <div style={{ minWidth: 0, width: '100%' }}>
                      <NumberInputWithButtons
                        label="Day"
                        value={customDateTime.day || 1}
                        min={1}
                        max={31}
                        field="day"
                        disabled={saving}
                      />
                    </div>
                  </div>
                </div>

                {/* Time Section */}
                <div
                  style={{
                    backgroundColor: '#f8f9fa',
                    border: `1px solid ${colors.border}`,
                    borderRadius: '8px',
                    padding: '12px',
                    marginBottom: '12px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: '600',
                      color: colors.text,
                      marginBottom: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <span style={{ fontSize: '16px' }}>⏰</span>
                    Time
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <NumberInputWithButtons
                      label="Hour"
                      value={customDateTime.hour}
                      min={0}
                      max={23}
                      field="hour"
                      disabled={saving}
                    />
                    <NumberInputWithButtons
                      label="Minute"
                      value={customDateTime.minute}
                      min={0}
                      max={59}
                      field="minute"
                      disabled={saving}
                    />
                  </div>
                </div>

              </div>


              {/* Action Buttons */}
              <div
                style={{
                  display: 'flex',
                  gap: '10px',
                  justifyContent: 'flex-end',
                  marginTop: '0',
                }}
              >
                <button
                  onClick={() => !saving && setShowDateTimeDialog(false)}
                  disabled={saving}
                  style={{
                    minWidth: '100px',
                    minHeight: '44px',
                    padding: '10px 20px',
                    backgroundColor: colors.grey,
                    color: colors.text,
                    border: `2px solid ${colors.border}`,
                    borderRadius: '8px',
                    cursor: saving ? 'not-allowed' : 'pointer',
                    fontSize: '15px',
                    fontWeight: 'bold',
                    opacity: saving ? 0.6 : 1,
                    touchAction: 'manipulation',
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={(e) => {
                    if (!saving) {
                      e.currentTarget.style.backgroundColor = colors.border
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!saving) {
                      e.currentTarget.style.backgroundColor = colors.grey
                    }
                  }}
                  onTouchStart={(e) => {
                    if (!saving) {
                      e.currentTarget.style.backgroundColor = colors.border
                    }
                  }}
                  onTouchEnd={(e) => {
                    if (!saving) {
                      e.currentTarget.style.backgroundColor = colors.grey
                    }
                  }}
                >
                  {t('common.cancel')}
                </button>
                <button
                  onClick={handleSetDateTime}
                  disabled={saving || !dateTimeInput}
                  style={{
                    minWidth: '100px',
                    minHeight: '44px',
                    padding: '10px 20px',
                    backgroundColor: saving || !dateTimeInput ? colors.grey : colors.primary,
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    cursor: saving || !dateTimeInput ? 'not-allowed' : 'pointer',
                    fontSize: '15px',
                    fontWeight: 'bold',
                    opacity: saving || !dateTimeInput ? 0.6 : 1,
                    touchAction: 'manipulation',
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={(e) => {
                    if (!saving && dateTimeInput) {
                      e.currentTarget.style.backgroundColor = colors.primaryDark
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!saving && dateTimeInput) {
                      e.currentTarget.style.backgroundColor = saving || !dateTimeInput ? colors.grey : colors.primary
                    }
                  }}
                  onTouchStart={(e) => {
                    if (!saving && dateTimeInput) {
                      e.currentTarget.style.backgroundColor = colors.primaryDark
                    }
                  }}
                  onTouchEnd={(e) => {
                    if (!saving && dateTimeInput) {
                      e.currentTarget.style.backgroundColor = saving || !dateTimeInput ? colors.grey : colors.primary
                    }
                  }}
                >
                  {saving ? t('generalSettings.saving') : t('generalSettings.setTime')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Valve Timing Settings Card */}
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
          Valve Timing Settings
        </h3>
        
        {/* Valve Timing Settings */}
          <div style={{ marginTop: '20px', paddingTop: '20px', borderTop: `1px solid ${colors.border}` }}>
            <h4
              style={{
                fontSize: '16px',
                fontWeight: '600',
                marginBottom: '15px',
                color: colors.text,
              }}
            >
              Valve Timing Settings
            </h4>
            <p style={{ fontSize: '12px', color: colors.textSecondary, marginBottom: '15px' }}>
              Configure valve open times for filling and regulation phases. These settings control how long valves stay open during pressure adjustments.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '15px' }}>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <label
                  style={{
                    color: colors.text,
                    fontSize: '14px',
                    fontWeight: '600',
                    marginBottom: '4px',
                  }}
                >
                  Fill Phase: Inlet Valve
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    onClick={() => openKeypad('valve_timing_fill_inlet_ms')}
                    style={{
                      padding: '10px 14px',
                      border: `2px solid ${colors.border}`,
                      borderRadius: '8px',
                      fontSize: '16px',
                      fontWeight: '500',
                      width: '120px',
                      backgroundColor: '#f8f9fa',
                      cursor: 'pointer',
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      touchAction: 'manipulation',
                      minHeight: '42px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = colors.primary || '#007bff'
                      e.currentTarget.style.backgroundColor = '#e7f3ff'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = colors.border
                      e.currentTarget.style.backgroundColor = '#f8f9fa'
                    }}
                  >
                    {settings.valve_timing_fill_inlet_ms ?? 500}
                  </div>
                  <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>ms</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '15px' }}>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <label
                  style={{
                    color: colors.text,
                    fontSize: '14px',
                    fontWeight: '600',
                    marginBottom: '4px',
                  }}
                >
                  Regulation: Level 1 (Large)
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    onClick={() => openKeypad('valve_timing_regulation_level1_ms')}
                    style={{
                      padding: '10px 14px',
                      border: `2px solid ${colors.border}`,
                      borderRadius: '8px',
                      fontSize: '16px',
                      fontWeight: '500',
                      width: '120px',
                      backgroundColor: '#f8f9fa',
                      cursor: 'pointer',
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      touchAction: 'manipulation',
                      minHeight: '42px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = colors.primary || '#007bff'
                      e.currentTarget.style.backgroundColor = '#e7f3ff'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = colors.border
                      e.currentTarget.style.backgroundColor = '#f8f9fa'
                    }}
                  >
                    {settings.valve_timing_regulation_level1_ms ?? 150}
                  </div>
                  <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>ms</span>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <label
                  style={{
                    color: colors.text,
                    fontSize: '14px',
                    fontWeight: '600',
                    marginBottom: '4px',
                  }}
                >
                  Regulation: Level 2 (Medium)
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    onClick={() => openKeypad('valve_timing_regulation_level2_ms')}
                    style={{
                      padding: '10px 14px',
                      border: `2px solid ${colors.border}`,
                      borderRadius: '8px',
                      fontSize: '16px',
                      fontWeight: '500',
                      width: '120px',
                      backgroundColor: '#f8f9fa',
                      cursor: 'pointer',
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      touchAction: 'manipulation',
                      minHeight: '42px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = colors.primary || '#007bff'
                      e.currentTarget.style.backgroundColor = '#e7f3ff'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = colors.border
                      e.currentTarget.style.backgroundColor = '#f8f9fa'
                    }}
                  >
                    {settings.valve_timing_regulation_level2_ms ?? 100}
                  </div>
                  <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>ms</span>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <label
                  style={{
                    color: colors.text,
                    fontSize: '14px',
                    fontWeight: '600',
                    marginBottom: '4px',
                  }}
                >
                  Regulation: Level 3 (Small)
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    onClick={() => openKeypad('valve_timing_regulation_level3_ms')}
                    style={{
                      padding: '10px 14px',
                      border: `2px solid ${colors.border}`,
                      borderRadius: '8px',
                      fontSize: '16px',
                      fontWeight: '500',
                      width: '120px',
                      backgroundColor: '#f8f9fa',
                      cursor: 'pointer',
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      touchAction: 'manipulation',
                      minHeight: '42px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = colors.primary || '#007bff'
                      e.currentTarget.style.backgroundColor = '#e7f3ff'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = colors.border
                      e.currentTarget.style.backgroundColor = '#f8f9fa'
                    }}
                  >
                    {settings.valve_timing_regulation_level3_ms ?? 50}
                  </div>
                  <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>ms</span>
                </div>
              </div>
            </div>
          </div>

          {/* Error Magnitude Threshold Settings */}
          <div style={{ marginTop: '20px', paddingTop: '20px', borderTop: `1px solid ${colors.border}` }}>
            <h4
              style={{
                fontSize: '16px',
                fontWeight: '600',
                marginBottom: '15px',
                color: colors.text,
              }}
            >
              Error Magnitude Thresholds
            </h4>
            <p style={{ fontSize: '12px', color: colors.textSecondary, marginBottom: '15px' }}>
              Configure error magnitude thresholds that determine which valve timing level to use during regulation. Errors above Level 1 threshold use Level 1 timing, errors between Level 2 and Level 1 use Level 2 timing, and errors below Level 2 threshold use Level 3 timing.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <label
                  style={{
                    color: colors.text,
                    fontSize: '14px',
                    fontWeight: '600',
                    marginBottom: '4px',
                  }}
                >
                  Level 1 Threshold (Large Errors)
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    onClick={() => openKeypad('valve_timing_error_threshold_level1')}
                    style={{
                      padding: '10px 14px',
                      border: `2px solid ${colors.border}`,
                      borderRadius: '8px',
                      fontSize: '16px',
                      fontWeight: '500',
                      width: '120px',
                      backgroundColor: '#f8f9fa',
                      cursor: 'pointer',
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      touchAction: 'manipulation',
                      minHeight: '42px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = colors.primary || '#007bff'
                      e.currentTarget.style.backgroundColor = '#e7f3ff'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = colors.border
                      e.currentTarget.style.backgroundColor = '#f8f9fa'
                    }}
                  >
                    {settings.valve_timing_error_threshold_level1 ?? 10}
                  </div>
                  <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>mbar</span>
                </div>
                <p style={{ fontSize: '11px', color: colors.textSecondary, marginTop: '4px' }}>
                  Errors &gt; {settings.valve_timing_error_threshold_level1 ?? 10} mbar use Level 1 timing
                </p>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <label
                  style={{
                    color: colors.text,
                    fontSize: '14px',
                    fontWeight: '600',
                    marginBottom: '4px',
                  }}
                >
                  Level 2 Threshold (Medium Errors)
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    onClick={() => openKeypad('valve_timing_error_threshold_level2')}
                    style={{
                      padding: '10px 14px',
                      border: `2px solid ${colors.border}`,
                      borderRadius: '8px',
                      fontSize: '16px',
                      fontWeight: '500',
                      width: '120px',
                      backgroundColor: '#f8f9fa',
                      cursor: 'pointer',
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                      touchAction: 'manipulation',
                      minHeight: '42px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = colors.primary || '#007bff'
                      e.currentTarget.style.backgroundColor = '#e7f3ff'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = colors.border
                      e.currentTarget.style.backgroundColor = '#f8f9fa'
                    }}
                  >
                    {settings.valve_timing_error_threshold_level2 ?? 5}
                  </div>
                  <span style={{ color: colors.textSecondary, fontSize: '14px', fontWeight: '500' }}>mbar</span>
                </div>
                <p style={{ fontSize: '11px', color: colors.textSecondary, marginTop: '4px' }}>
                  Errors between {settings.valve_timing_error_threshold_level2 ?? 5} and {settings.valve_timing_error_threshold_level1 ?? 10} mbar use Level 2 timing
                </p>
              </div>
            </div>
            <div style={{ marginTop: '12px', padding: '10px', backgroundColor: '#f0f7ff', borderRadius: '6px', border: `1px solid ${colors.border}` }}>
              <p style={{ fontSize: '11px', color: colors.textSecondary, margin: 0 }}>
                <strong>Note:</strong> Errors ≤ {settings.valve_timing_error_threshold_level2 ?? 5} mbar use Level 3 timing (smallest adjustment)
              </p>
            </div>
          </div>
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
            keypadConfig.field === 'filling_timeout' ? t('generalSettings.fillingTimeout') :
            keypadConfig.field === 'regulation_timeout' ? t('generalSettings.regulationTimeout') :
            keypadConfig.field === 'regulation_tolerance' ? t('generalSettings.regulationTolerance') :
            keypadConfig.field === 'stabilization_duration' ? t('generalSettings.stabilizationDuration') :
            keypadConfig.field === 'emptying_timeout' ? t('generalSettings.emptyingTimeout') :
            keypadConfig.field === 'stability_variation_threshold' ? t('generalSettings.stabilityVariationThreshold') :
            keypadConfig.field === 'session_timeout_hours' ? t('generalSettings.sessionTimeoutHours') :
            keypadConfig.field === 'session_timeout_minutes' ? t('generalSettings.sessionTimeoutMinutes') :
            keypadConfig.field === 'valve_timing_fill_inlet_ms' ? t('generalSettings.valveTimingFillInlet') :
            keypadConfig.field === 'valve_timing_regulation_level1_ms' ? t('generalSettings.valveTimingRegulationLevel1') :
            keypadConfig.field === 'valve_timing_regulation_level2_ms' ? t('generalSettings.valveTimingRegulationLevel2') :
            keypadConfig.field === 'valve_timing_regulation_level3_ms' ? t('generalSettings.valveTimingRegulationLevel3') :
            keypadConfig.field === 'valve_timing_error_threshold_level1' ? t('generalSettings.errorThresholdLevel1') :
            keypadConfig.field === 'valve_timing_error_threshold_level2' ? t('generalSettings.errorThresholdLevel2') :
            keypadConfig.field === 'sequential_barcode_reference_id_length' ? 'Reference ID Length' :
            keypadConfig.field === 'sequential_barcode_counter_length' ? 'Counter Length' :
            t('settings.title')
          }
          min={
            keypadConfig.field === 'stability_variation_threshold' ? 0 :
            keypadConfig.field === 'session_timeout_hours' ? 0 :
            keypadConfig.field === 'session_timeout_minutes' ? 0 :
            keypadConfig.field === 'valve_timing_fill_inlet_ms' ? 10 :
            keypadConfig.field === 'valve_timing_regulation_level1_ms' ? 10 :
            keypadConfig.field === 'valve_timing_regulation_level2_ms' ? 10 :
            keypadConfig.field === 'valve_timing_regulation_level3_ms' ? 10 :
            keypadConfig.field === 'valve_timing_error_threshold_level1' ? 1 :
            keypadConfig.field === 'valve_timing_error_threshold_level2' ? 1 :
            keypadConfig.field === 'sequential_barcode_reference_id_length' ? 3 :
            keypadConfig.field === 'sequential_barcode_counter_length' ? 3 :
            1
          }
          max={
            keypadConfig.field === 'stability_variation_threshold' ? 100 :
            keypadConfig.field === 'session_timeout_hours' ? 24 :
            keypadConfig.field === 'session_timeout_minutes' ? 59 :
            keypadConfig.field === 'valve_timing_fill_inlet_ms' ? 2000 :
            keypadConfig.field === 'valve_timing_regulation_level1_ms' ? 2000 :
            keypadConfig.field === 'valve_timing_regulation_level2_ms' ? 2000 :
            keypadConfig.field === 'valve_timing_regulation_level3_ms' ? 2000 :
            keypadConfig.field === 'valve_timing_error_threshold_level1' ? 100 :
            keypadConfig.field === 'valve_timing_error_threshold_level2' ? 100 :
            keypadConfig.field === 'sequential_barcode_reference_id_length' ? 10 :
            keypadConfig.field === 'sequential_barcode_counter_length' ? 10 :
            300
          }
          step={1}
          unit={
            keypadConfig.field === 'stability_variation_threshold' ? t('generalSettings.mbar') :
            keypadConfig.field === 'session_timeout_hours' ? t('generalSettings.hrs') :
            keypadConfig.field === 'session_timeout_minutes' ? t('generalSettings.min') :
            keypadConfig.field === 'valve_timing_fill_inlet_ms' ? t('generalSettings.ms') :
            keypadConfig.field === 'valve_timing_regulation_level1_ms' ? t('generalSettings.ms') :
            keypadConfig.field === 'valve_timing_regulation_level2_ms' ? t('generalSettings.ms') :
            keypadConfig.field === 'valve_timing_regulation_level3_ms' ? t('generalSettings.ms') :
            keypadConfig.field === 'valve_timing_error_threshold_level1' ? t('generalSettings.mbar') :
            keypadConfig.field === 'valve_timing_error_threshold_level2' ? t('generalSettings.mbar') :
            keypadConfig.field === 'sequential_barcode_reference_id_length' ? 'characters' :
            keypadConfig.field === 'sequential_barcode_counter_length' ? 'digits' :
            t('generalSettings.seconds')
          }
        />
      )}

      {/* Action Buttons */}
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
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
          {saving ? t('generalSettings.saving') : t('generalSettings.saveSettings')}
        </button>
      </div>

      {/* Counter Length Reset Warning Dialog */}
      {showCounterLengthResetWarning && (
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
            zIndex: 10000,
          }}
          onClick={handleCounterLengthResetCancel}
        >
          <div
            style={{
              backgroundColor: colors.white,
              borderRadius: '12px',
              padding: '30px',
              maxWidth: '500px',
              width: '90%',
              boxShadow: '0 4px 20px rgba(0, 0, 0, 0.3)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              style={{
                fontSize: '20px',
                fontWeight: 'bold',
                marginBottom: '15px',
                color: colors.text,
              }}
            >
              Counter Length Changed
            </h3>
            <p style={{ fontSize: '14px', color: colors.text, marginBottom: '20px', lineHeight: '1.6' }}>
              Changing the counter length requires a counter reset. The counter will be reset to accept the first scanned value or value '1'.
              <br /><br />
              <strong>Current counter length:</strong> {settings.sequential_barcode_counter_length ?? 5} digits
              <br />
              <strong>New counter length:</strong> {pendingCounterLengthChange} digits
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                onClick={handleCounterLengthResetCancel}
                disabled={resettingCounter}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.grey,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: resettingCounter ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  opacity: resettingCounter ? 0.6 : 1,
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleCounterLengthResetConfirm}
                disabled={resettingCounter}
                style={{
                  padding: '10px 20px',
                  backgroundColor: resettingCounter ? colors.grey : colors.primary,
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: resettingCounter ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  opacity: resettingCounter ? 0.6 : 1,
                }}
              >
                {resettingCounter ? 'Resetting...' : 'Reset Counter & Update'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Counter Dialog */}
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
              {t('generalSettings.warningResetCounter')}
            </h3>

            <div style={{ marginBottom: '30px' }}>
              <p style={{ color: colors.text, marginBottom: '10px', fontSize: '16px', lineHeight: '1.6', fontWeight: '500' }}>
                {t('generalSettings.resetCounterWarning')}
              </p>
              <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5' }}>
                {t('generalSettings.resetCounterWarningDetail')}
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', position: 'relative', zIndex: 1 }}>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setShowResetDialog(false)
                }}
                disabled={resettingCounter}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.grey,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: resettingCounter ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  opacity: resettingCounter ? 0.6 : 1,
                  position: 'relative',
                  zIndex: 10,
                  pointerEvents: resettingCounter ? 'none' : 'auto',
                  touchAction: 'manipulation',
                }}
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (!resettingCounter) {
                    handleResetCounterConfirm()
                  }
                }}
                disabled={resettingCounter}
                style={{
                  padding: '10px 20px',
                  backgroundColor: resettingCounter ? colors.grey : (colors.error || '#DC3545'),
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: resettingCounter ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  opacity: resettingCounter ? 0.6 : 1,
                  position: 'relative',
                  zIndex: 10,
                  pointerEvents: resettingCounter ? 'none' : 'auto',
                  touchAction: 'manipulation',
                }}
              >
                {resettingCounter ? t('generalSettings.resetting') : t('generalSettings.confirmReset')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Settings Dialog */}
      {showResetSettingsDialog && (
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
          onClick={() => setShowResetSettingsDialog(false)}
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
              {t('settings.warningResetSettings')}
            </h3>

            <div style={{ marginBottom: '30px' }}>
              <p style={{ color: colors.text, marginBottom: '10px', fontSize: '16px', lineHeight: '1.6', fontWeight: '500' }} dangerouslySetInnerHTML={{ __html: t('settings.resetSettingsWarning') }} />
              <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5' }}>
                {t('settings.resetSettingsWarningDetail')}
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', position: 'relative', zIndex: 1 }}>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setShowResetSettingsDialog(false)
                }}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.grey,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  position: 'relative',
                  zIndex: 10,
                  touchAction: 'manipulation',
                }}
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  handleResetSettingsConfirm()
                }}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.error || '#DC3545',
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  position: 'relative',
                  zIndex: 10,
                  touchAction: 'manipulation',
                }}
              >
                {t('generalSettings.confirmReset')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

