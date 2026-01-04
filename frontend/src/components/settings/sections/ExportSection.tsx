import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { usbService, type USBDevice, type ExportFilters } from '../../../services/usbService'
import { colors } from '../../../lib/colors'
import { Download, RefreshCw, CheckCircle, AlertCircle, HardDrive, FileSpreadsheet, FileText, Calendar, X } from 'lucide-react'
import { CalendarPicker } from '../../ui/CalendarPicker'

type ExportFormat = 'CSV' | 'Excel'

export default function ExportSection() {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(false)
  const [checkingUSB, setCheckingUSB] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [usbConnected, setUsbConnected] = useState(false)
  const [usbDevices, setUsbDevices] = useState<USBDevice[]>([])
  const [selectedUSBPath, setSelectedUSBPath] = useState<string | null>(null)
  const [exportFormat, setExportFormat] = useState<ExportFormat>('CSV')
  const [dateRange, setDateRange] = useState({
    start: '',
    end: '',
  })
  const [dateRangeError, setDateRangeError] = useState<string | null>(null)
  const [showStartCalendar, setShowStartCalendar] = useState(false)
  const [showEndCalendar, setShowEndCalendar] = useState(false)

  // Date range presets
  const applyDatePreset = (preset: 'today' | 'last7' | 'last30' | 'thisMonth' | 'all') => {
    const today = new Date()
    today.setHours(23, 59, 59, 999) // End of today
    
    let start: Date | null = null
    let end: Date = today

    switch (preset) {
      case 'today':
        start = new Date(today)
        start.setHours(0, 0, 0, 0)
        break
      case 'last7':
        start = new Date(today)
        start.setDate(start.getDate() - 6) // Last 7 days including today
        start.setHours(0, 0, 0, 0)
        break
      case 'last30':
        start = new Date(today)
        start.setDate(start.getDate() - 29) // Last 30 days including today
        start.setHours(0, 0, 0, 0)
        break
      case 'thisMonth':
        start = new Date(today.getFullYear(), today.getMonth(), 1)
        start.setHours(0, 0, 0, 0)
        break
    }

    setDateRange({
      start: start ? start.toISOString().split('T')[0] : '',
      end: end.toISOString().split('T')[0],
    })
    setDateRangeError(null)
  }

  const clearDateRange = () => {
    setDateRange({ start: '', end: '' })
    setDateRangeError(null)
  }

  const validateDateRange = () => {
    if (dateRange.start && dateRange.end) {
      const startDate = new Date(dateRange.start)
      const endDate = new Date(dateRange.end)
      
      if (startDate > endDate) {
        setDateRangeError(t('export.startDateBeforeEnd'))
        return false
      }
    }
    setDateRangeError(null)
    return true
  }

  useEffect(() => {
    if (dateRange.start || dateRange.end) {
      validateDateRange()
    }
  }, [dateRange.start, dateRange.end])

  useEffect(() => {
    // Solution 1.3: Initialize USB service and explicitly check status
    usbService.initialize()
    
    // Subscribe to USB status changes
    // Since we removed immediate callback with cached status, we must call checkStatus() explicitly
    const unsubscribe = usbService.onStatusChange((status) => {
      setUsbConnected(status.usb_connected)
      setUsbDevices(status.devices || [])
      
      if (status.devices && status.devices.length > 0) {
        const writableDevice = status.devices.find(d => d.writable && d.available)
        if (writableDevice) {
          setSelectedUSBPath(writableDevice.path)
        } else if (status.devices.length > 0) {
          setSelectedUSBPath(status.devices[0].path)
        }
      } else {
        setSelectedUSBPath(null)
      }
    })
    
    // Start monitoring (sets up event listeners)
    usbService.startMonitoring(30000) // Fallback polling every 30 seconds (hotplug handles real-time)
    
    // Solution 1.3: Explicitly check status after subscribing to get fresh status
    // This ensures we don't use stale cached status from previous pages
    checkUSBStatus()
    
    return () => {
      unsubscribe()
      usbService.stopMonitoring()
    }
  }, [])

  const checkUSBStatus = async () => {
    try {
      setCheckingUSB(true)
      setError(null)
      const response = await usbService.checkStatus()
      setUsbConnected(response.usb_connected)
      setUsbDevices(response.devices || [])
      
      if (response.devices && response.devices.length > 0) {
        const writableDevice = response.devices.find(d => d.writable && d.available)
        if (writableDevice) {
          setSelectedUSBPath(writableDevice.path)
        } else if (response.devices.length > 0) {
          setSelectedUSBPath(response.devices[0].path)
        }
      } else {
        setSelectedUSBPath(null)
      }
    } catch (err) {
      console.error('Error checking USB status:', err)
      setUsbConnected(false)
      setUsbDevices([])
      setSelectedUSBPath(null)
    } finally {
      setCheckingUSB(false)
    }
  }

  const handleExport = async () => {
    if (!usbConnected || !selectedUSBPath) {
      setError(t('export.insertUSB'))
      setTimeout(() => setError(null), 5000)
      return
    }

    if (!validateDateRange()) {
      setError('Please fix the date range error before exporting.')
      setTimeout(() => setError(null), 5000)
      return
    }

    try {
      setLoading(true)
      setError(null)
      setSuccess(null)

      const filters: ExportFilters = {}
      
      if (dateRange.start) {
        filters.start_date = new Date(dateRange.start).toISOString()
      }
      if (dateRange.end) {
        filters.end_date = new Date(dateRange.end).toISOString()
      }

      let response
      if (exportFormat === 'Excel') {
        response = await usbService.exportTestHistoryToExcel(filters, selectedUSBPath)
      } else {
        response = await usbService.exportTestHistory(filters, selectedUSBPath)
      }
      
      if (response.success) {
        setSuccess(t('export.exportSuccessUSB'))
        setTimeout(() => setSuccess(null), 5000)
        setTimeout(() => checkUSBStatus(), 1000)
      } else {
        setError(response.message || t('export.failedToExportUSB'))
        setTimeout(() => setError(null), 5000)
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t('export.failedToExportUSB')
      setError(errorMessage)
      setTimeout(() => setError(null), 5000)
    } finally {
      setLoading(false)
    }
  }

  const handleExportAll = async () => {
    if (!usbConnected || !selectedUSBPath) {
      setError(t('export.insertUSB'))
      setTimeout(() => setError(null), 5000)
      return
    }

    try {
      setLoading(true)
      setError(null)
      setSuccess(null)

      let response
      if (exportFormat === 'Excel') {
        response = await usbService.exportTestHistoryToExcel({}, selectedUSBPath)
      } else {
        response = await usbService.exportAllData(selectedUSBPath)
      }
      
      if (response.success) {
        setSuccess(t('export.exportSuccessUSB'))
        setTimeout(() => setSuccess(null), 5000)
        setTimeout(() => checkUSBStatus(), 1000)
      } else {
        setError(response.message || t('export.failedToExportAllUSB'))
        setTimeout(() => setError(null), 5000)
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t('export.failedToExportAllUSB')
      setError(errorMessage)
      setTimeout(() => setError(null), 5000)
    } finally {
      setLoading(false)
    }
  }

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
        Data Export to USB
      </h2>

      {/* Feedback Messages */}
      {error && (
        <div
          style={{
            backgroundColor: '#FEE2E2',
            color: colors.error,
            padding: '16px 20px',
            borderRadius: '8px',
            marginBottom: '20px',
            border: `2px solid ${colors.error}`,
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            fontSize: '15px',
            fontWeight: '500',
          }}
        >
          <AlertCircle size={24} />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          style={{
            backgroundColor: '#D1FAE5',
            color: colors.success,
            padding: '16px 20px',
            borderRadius: '8px',
            marginBottom: '20px',
            border: `2px solid ${colors.success}`,
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            fontSize: '15px',
            fontWeight: '500',
          }}
        >
          <CheckCircle size={24} />
          <span>{success}</span>
        </div>
      )}

      {/* USB Device Status Card */}
      <div
        style={{
          backgroundColor: colors.white,
          borderRadius: '10px',
          padding: '24px',
          marginBottom: '20px',
          border: `2px solid ${colors.border}`,
          boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <HardDrive size={24} color={colors.primary} />
            <h3
              style={{
                fontSize: '20px',
                fontWeight: 'bold',
                color: colors.text,
              }}
            >
              USB Device Status
            </h3>
          </div>
          <button
            onClick={checkUSBStatus}
            disabled={checkingUSB}
            style={{
              padding: '10px 16px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              cursor: checkingUSB ? 'not-allowed' : 'pointer',
              fontSize: '14px',
              fontWeight: 'bold',
              opacity: checkingUSB ? 0.6 : 1,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              transition: 'all 0.2s',
            }}
            onMouseEnter={(e) => {
              if (!checkingUSB) {
                e.currentTarget.style.backgroundColor = colors.primaryDark
                e.currentTarget.style.transform = 'translateY(-1px)'
              }
            }}
            onMouseLeave={(e) => {
              if (!checkingUSB) {
                e.currentTarget.style.backgroundColor = colors.primary
                e.currentTarget.style.transform = 'translateY(0)'
              }
            }}
          >
            <RefreshCw size={16} style={{ animation: checkingUSB ? 'spin 1s linear infinite' : 'none' }} />
            {checkingUSB ? t('export.checking') : t('export.refresh')}
          </button>
        </div>

        {checkingUSB ? (
          <div style={{ 
            padding: '20px', 
            textAlign: 'center', 
            color: colors.textSecondary,
            fontSize: '15px'
          }}>
            {t('export.checkingUSB')}
          </div>
        ) : usbConnected && usbDevices.length > 0 ? (
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                marginBottom: '20px',
                padding: '16px',
                backgroundColor: '#D1FAE5',
                borderRadius: '8px',
                border: `2px solid ${colors.success}`,
              }}
            >
              <CheckCircle size={20} color={colors.success} />
              <div style={{ flex: 1 }}>
                <div style={{ color: colors.text, fontWeight: 'bold', fontSize: '16px' }}>
                  USB Device Detected
                </div>
              </div>
            </div>

            {usbDevices.length > 1 && (
              <div>
                <label style={{ 
                  display: 'block', 
                  marginBottom: '10px', 
                  color: colors.text, 
                  fontWeight: '600',
                  fontSize: '15px'
                }}>
                  Select USB Device:
                </label>
                <select
                  value={selectedUSBPath || ''}
                  onChange={(e) => setSelectedUSBPath(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    border: `2px solid ${colors.border}`,
                    borderRadius: '8px',
                    fontSize: '15px',
                    backgroundColor: colors.white,
                    cursor: 'pointer',
                    outline: 'none',
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = colors.primary
                    e.currentTarget.style.boxShadow = `0 0 0 3px ${colors.primary}20`
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = colors.border
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                >
                  {usbDevices.map((device) => (
                    <option key={device.path} value={device.path}>
                      {device.label || device.path}
                      {device.filesystem && ` (${device.filesystem})`}
                      {!device.writable && ' [Read-only]'}
                      {device.writable && device.available && ' ✓'}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        ) : (
          <div
            style={{
              padding: '20px',
              backgroundColor: '#FEF3C7',
              borderRadius: '8px',
              border: `2px solid ${colors.warning || '#F59E0B'}`,
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <AlertCircle size={24} color={colors.warning || '#F59E0B'} />
            <div>
              <div style={{ color: colors.text, fontWeight: 'bold', fontSize: '16px', marginBottom: '4px' }}>
                No USB Device Detected
              </div>
              <div style={{ color: colors.textSecondary, fontSize: '14px' }}>
                {t('export.insertUSB')}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Export Configuration Card */}
      <div
        style={{
          backgroundColor: colors.white,
          borderRadius: '10px',
          padding: '24px',
          marginBottom: '20px',
          border: `2px solid ${colors.border}`,
          boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
        }}
      >
        <h3
          style={{
            fontSize: '20px',
            fontWeight: 'bold',
            marginBottom: '20px',
            color: colors.text,
          }}
        >
          Export Configuration
        </h3>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Format Selection */}
          <div>
            <label style={{ 
              display: 'block', 
              marginBottom: '12px', 
              color: colors.text, 
              fontWeight: '600',
              fontSize: '15px'
            }}>
              Export Format
            </label>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={() => setExportFormat('CSV')}
                disabled={loading}
                style={{
                  flex: 1,
                  padding: '16px',
                  backgroundColor: exportFormat === 'CSV' ? colors.primary : colors.grey,
                  color: exportFormat === 'CSV' ? 'white' : colors.text,
                  border: `2px solid ${exportFormat === 'CSV' ? colors.primary : colors.border}`,
                  borderRadius: '8px',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  fontSize: '15px',
                  fontWeight: 'bold',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  transition: 'all 0.2s',
                  opacity: loading ? 0.6 : 1,
                }}
              >
                <FileText size={20} />
                CSV Format
              </button>
              <button
                onClick={() => setExportFormat('Excel')}
                disabled={loading}
                style={{
                  flex: 1,
                  padding: '16px',
                  backgroundColor: exportFormat === 'Excel' ? colors.primary : colors.grey,
                  color: exportFormat === 'Excel' ? 'white' : colors.text,
                  border: `2px solid ${exportFormat === 'Excel' ? colors.primary : colors.border}`,
                  borderRadius: '8px',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  fontSize: '15px',
                  fontWeight: 'bold',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  transition: 'all 0.2s',
                  opacity: loading ? 0.6 : 1,
                }}
              >
                <FileSpreadsheet size={20} />
                Excel Format
              </button>
            </div>
          </div>

          {/* Date Range */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <label style={{ 
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                color: colors.text, 
                fontWeight: '600',
                fontSize: '15px'
              }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '36px',
                  height: '36px',
                  borderRadius: '8px',
                  backgroundColor: `${colors.primary}15`,
                  border: `2px solid ${colors.primary}30`,
                }}>
                  <Calendar size={20} color={colors.primary} strokeWidth={2.5} />
                </div>
                Date Range (Optional)
              </label>
              {(dateRange.start || dateRange.end) && (
                <button
                  onClick={clearDateRange}
                  disabled={loading}
                  style={{
                    padding: '6px 12px',
                    backgroundColor: 'transparent',
                    color: colors.textSecondary,
                    border: `1px solid ${colors.border}`,
                    borderRadius: '6px',
                    fontSize: '13px',
                    cursor: loading ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    opacity: loading ? 0.6 : 1,
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={(e) => {
                    if (!loading) {
                      e.currentTarget.style.backgroundColor = colors.grey
                      e.currentTarget.style.color = colors.text
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!loading) {
                      e.currentTarget.style.backgroundColor = 'transparent'
                      e.currentTarget.style.color = colors.textSecondary
                    }
                  }}
                >
                  <X size={14} />
                  Clear
                </button>
              )}
            </div>

            {/* Quick Presets */}
            <div style={{ 
              display: 'flex', 
              gap: '8px', 
              marginBottom: '16px',
              flexWrap: 'wrap'
            }}>
              {[
                { key: 'today', label: 'Today' },
                { key: 'last7', label: 'Last 7 Days' },
                { key: 'last30', label: 'Last 30 Days' },
                { key: 'thisMonth', label: 'This Month' },
              ].map((preset) => (
                <button
                  key={preset.key}
                  onClick={() => applyDatePreset(preset.key as any)}
                  disabled={loading}
                  style={{
                    padding: '8px 16px',
                    backgroundColor: colors.grey,
                    color: colors.text,
                    border: `1px solid ${colors.border}`,
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: '500',
                    cursor: loading ? 'not-allowed' : 'pointer',
                    transition: 'all 0.2s',
                    opacity: loading ? 0.6 : 1,
                  }}
                  onMouseEnter={(e) => {
                    if (!loading) {
                      e.currentTarget.style.backgroundColor = colors.primary
                      e.currentTarget.style.color = 'white'
                      e.currentTarget.style.borderColor = colors.primary
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!loading) {
                      e.currentTarget.style.backgroundColor = colors.grey
                      e.currentTarget.style.color = colors.text
                      e.currentTarget.style.borderColor = colors.border
                    }
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Date Inputs */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div style={{ position: 'relative' }}>
                <label style={{ 
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '10px', 
                  color: colors.text, 
                  fontSize: '14px',
                  fontWeight: '600'
                }}>
                  <Calendar size={16} color={colors.primary} />
                  Start Date
                </label>
                <div style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => !loading && setShowStartCalendar(true)}
                    disabled={loading}
                    style={{
                      width: '100%',
                      padding: '14px 16px',
                      paddingRight: dateRange.start ? '44px' : '16px',
                      border: `2px solid ${dateRangeError ? colors.error : colors.border}`,
                      borderRadius: '10px',
                      fontSize: '15px',
                      fontWeight: '500',
                      backgroundColor: loading ? colors.grey : colors.white,
                      cursor: loading ? 'not-allowed' : 'pointer',
                      outline: 'none',
                      transition: 'all 0.2s',
                      color: dateRange.start ? colors.text : colors.textSecondary,
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                    onMouseEnter={(e) => {
                      if (!loading) {
                        e.currentTarget.style.borderColor = dateRangeError ? colors.error : colors.primary
                        e.currentTarget.style.backgroundColor = '#FAFBFC'
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!loading) {
                        e.currentTarget.style.borderColor = dateRangeError ? colors.error : colors.border
                        e.currentTarget.style.backgroundColor = colors.white
                      }
                    }}
                  >
                    {dateRange.start 
                      ? new Date(dateRange.start).toLocaleDateString('en-US', { 
                          month: 'short', 
                          day: 'numeric', 
                          year: 'numeric' 
                        })
                      : 'Select start date'}
                  </button>
                  {dateRange.start && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setDateRange({ ...dateRange, start: '' })
                      }}
                      disabled={loading}
                      style={{
                        position: 'absolute',
                        right: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        cursor: loading ? 'not-allowed' : 'pointer',
                        padding: '6px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: '4px',
                        opacity: loading ? 0.6 : 1,
                        transition: 'all 0.2s',
                      }}
                      onMouseEnter={(e) => {
                        if (!loading) {
                          e.currentTarget.style.backgroundColor = colors.grey
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!loading) {
                          e.currentTarget.style.backgroundColor = 'transparent'
                        }
                      }}
                    >
                      <X size={18} color={colors.textSecondary} />
                    </button>
                  )}
                </div>
                {showStartCalendar && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      marginTop: '8px',
                      zIndex: 1001,
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <CalendarPicker
                      value={dateRange.start}
                      onChange={(date) => {
                        setDateRange({ ...dateRange, start: date })
                        setDateRangeError(null)
                        setShowStartCalendar(false)
                        validateDateRange()
                      }}
                      onClose={() => setShowStartCalendar(false)}
                      maxDate={dateRange.end || undefined}
                      title="Select Start Date"
                    />
                  </div>
                )}
              </div>
              <div style={{ position: 'relative' }}>
                <label style={{ 
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '10px', 
                  color: colors.text, 
                  fontSize: '14px',
                  fontWeight: '600'
                }}>
                  <Calendar size={16} color={colors.primary} />
                  End Date
                </label>
                <div style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => !loading && setShowEndCalendar(true)}
                    disabled={loading}
                    style={{
                      width: '100%',
                      padding: '14px 16px',
                      paddingRight: dateRange.end ? '44px' : '16px',
                      border: `2px solid ${dateRangeError ? colors.error : colors.border}`,
                      borderRadius: '10px',
                      fontSize: '15px',
                      fontWeight: '500',
                      backgroundColor: loading ? colors.grey : colors.white,
                      cursor: loading ? 'not-allowed' : 'pointer',
                      outline: 'none',
                      transition: 'all 0.2s',
                      color: dateRange.end ? colors.text : colors.textSecondary,
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                    onMouseEnter={(e) => {
                      if (!loading) {
                        e.currentTarget.style.borderColor = dateRangeError ? colors.error : colors.primary
                        e.currentTarget.style.backgroundColor = '#FAFBFC'
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!loading) {
                        e.currentTarget.style.borderColor = dateRangeError ? colors.error : colors.border
                        e.currentTarget.style.backgroundColor = colors.white
                      }
                    }}
                  >
                    {dateRange.end 
                      ? new Date(dateRange.end).toLocaleDateString('en-US', { 
                          month: 'short', 
                          day: 'numeric', 
                          year: 'numeric' 
                        })
                      : 'Select end date'}
                  </button>
                  {dateRange.end && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setDateRange({ ...dateRange, end: '' })
                      }}
                      disabled={loading}
                      style={{
                        position: 'absolute',
                        right: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        cursor: loading ? 'not-allowed' : 'pointer',
                        padding: '6px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: '4px',
                        opacity: loading ? 0.6 : 1,
                        transition: 'all 0.2s',
                      }}
                      onMouseEnter={(e) => {
                        if (!loading) {
                          e.currentTarget.style.backgroundColor = colors.grey
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!loading) {
                          e.currentTarget.style.backgroundColor = 'transparent'
                        }
                      }}
                    >
                      <X size={18} color={colors.textSecondary} />
                    </button>
                  )}
                </div>
                {showEndCalendar && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      marginTop: '8px',
                      zIndex: 1001,
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <CalendarPicker
                      value={dateRange.end}
                      onChange={(date) => {
                        setDateRange({ ...dateRange, end: date })
                        setDateRangeError(null)
                        setShowEndCalendar(false)
                        validateDateRange()
                      }}
                      onClose={() => setShowEndCalendar(false)}
                      minDate={dateRange.start || undefined}
                      title="Select End Date"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Date Range Error */}
            {dateRangeError && (
              <div style={{
                marginTop: '8px',
                padding: '10px 12px',
                backgroundColor: '#FEE2E2',
                color: colors.error,
                borderRadius: '6px',
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                border: `1px solid ${colors.error}`,
              }}>
                <AlertCircle size={16} />
                <span>{dateRangeError}</span>
              </div>
            )}

            {/* Date Range Summary */}
            {(dateRange.start || dateRange.end) && !dateRangeError && (
              <div style={{
                marginTop: '12px',
                padding: '12px',
                backgroundColor: colors.statusBg,
                borderRadius: '6px',
                fontSize: '13px',
                color: colors.statusText,
                border: `1px solid ${colors.statusBorder}`,
              }}>
                <strong>Selected Range:</strong>{' '}
                {dateRange.start 
                  ? new Date(dateRange.start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                  : 'Start'}
                {' → '}
                {dateRange.end
                  ? new Date(dateRange.end).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                  : 'End'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Export Actions Card */}
      <div
        style={{
          backgroundColor: colors.white,
          borderRadius: '10px',
          padding: '24px',
          border: `2px solid ${colors.border}`,
          boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
        }}
      >
        <h3
          style={{
            fontSize: '20px',
            fontWeight: 'bold',
            marginBottom: '20px',
            color: colors.text,
          }}
        >
          Export Actions
        </h3>

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <button
            onClick={handleExport}
            disabled={loading || !usbConnected || !selectedUSBPath}
            style={{
              flex: 1,
              minWidth: '200px',
              padding: '16px 24px',
              backgroundColor: (usbConnected && selectedUSBPath && !loading) ? colors.primary : colors.grey,
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              cursor: (usbConnected && selectedUSBPath && !loading) ? 'pointer' : 'not-allowed',
              fontSize: '16px',
              fontWeight: 'bold',
              opacity: (usbConnected && selectedUSBPath && !loading) ? 1 : 0.6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              transition: 'all 0.2s',
            }}
            onMouseEnter={(e) => {
              if (usbConnected && selectedUSBPath && !loading) {
                e.currentTarget.style.backgroundColor = colors.primaryDark
                e.currentTarget.style.transform = 'translateY(-2px)'
                e.currentTarget.style.boxShadow = `0 4px 12px ${colors.primary}40`
              }
            }}
            onMouseLeave={(e) => {
              if (usbConnected && selectedUSBPath && !loading) {
                e.currentTarget.style.backgroundColor = colors.primary
                e.currentTarget.style.transform = 'translateY(0)'
                e.currentTarget.style.boxShadow = 'none'
              }
            }}
          >
            <Download size={20} />
            {loading ? 'Exporting...' : dateRange.start || dateRange.end ? 'Export Filtered Data' : 'Export All Data'}
          </button>
          <button
            onClick={handleExportAll}
            disabled={loading || !usbConnected || !selectedUSBPath}
            style={{
              flex: 1,
              minWidth: '200px',
              padding: '16px 24px',
              backgroundColor: (usbConnected && selectedUSBPath && !loading) ? colors.success : colors.grey,
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              cursor: (usbConnected && selectedUSBPath && !loading) ? 'pointer' : 'not-allowed',
              fontSize: '16px',
              fontWeight: 'bold',
              opacity: (usbConnected && selectedUSBPath && !loading) ? 1 : 0.6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              transition: 'all 0.2s',
            }}
            onMouseEnter={(e) => {
              if (usbConnected && selectedUSBPath && !loading) {
                e.currentTarget.style.backgroundColor = colors.successDark
                e.currentTarget.style.transform = 'translateY(-2px)'
                e.currentTarget.style.boxShadow = `0 4px 12px ${colors.success}40`
              }
            }}
            onMouseLeave={(e) => {
              if (usbConnected && selectedUSBPath && !loading) {
                e.currentTarget.style.backgroundColor = colors.success
                e.currentTarget.style.transform = 'translateY(0)'
                e.currentTarget.style.boxShadow = 'none'
              }
            }}
          >
            <Download size={20} />
            {loading ? 'Exporting...' : 'Export All Data'}
          </button>
        </div>
      </div>

      {/* Calendar Overlay */}
      {(showStartCalendar || showEndCalendar) && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.3)',
            zIndex: 999,
          }}
          onClick={() => {
            setShowStartCalendar(false)
            setShowEndCalendar(false)
          }}
        />
      )}

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  )
}
