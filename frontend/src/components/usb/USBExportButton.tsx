import { useState, useEffect } from 'react'
import { usbService, type USBDevice } from '../../services/usbService'
import { colors } from '../../lib/colors'
import { Usb, RefreshCw, CheckCircle, AlertCircle } from 'lucide-react'

interface USBExportButtonProps {
  onExport: (usbPath: string) => Promise<void>
  disabled?: boolean
  label?: string
  loadingLabel?: string
  successMessage?: string
  errorMessage?: string | null
  onSuccess?: (message: string) => void
  onError?: (message: string) => void
  additionalDisabledCondition?: boolean
  style?: React.CSSProperties
  iconSize?: number
  showUSBStatus?: boolean
  showDeviceSelector?: boolean
}

export function USBExportButton({
  onExport,
  disabled = false,
  label = 'Export to USB',
  loadingLabel = 'Exporting...',
  successMessage,
  errorMessage: externalErrorMessage,
  onSuccess,
  onError,
  additionalDisabledCondition = false,
  style,
  iconSize = 18,
  showUSBStatus = true,
  showDeviceSelector = true,
}: USBExportButtonProps) {
  const [usbConnected, setUsbConnected] = useState(false)
  const [usbDevices, setUsbDevices] = useState<USBDevice[]>([])
  const [selectedUSBPath, setSelectedUSBPath] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [checkingUSB, setCheckingUSB] = useState(false)

  useEffect(() => {
    // Initialize USB service
    usbService.initialize()
    
    // Subscribe to USB status changes
    const unsubscribe = usbService.onStatusChange((status) => {
      setUsbConnected(status.usb_connected)
      setUsbDevices(status.devices || [])
      
      if (status.devices && status.devices.length > 0) {
        // Auto-select first writable device, or first available device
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
    
    // Start monitoring
    usbService.startMonitoring(30000)
    
    // Check status immediately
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
    if (!selectedUSBPath) {
      setError('No USB device selected')
      if (onError) onError('No USB device selected')
      return
    }

    try {
      setExporting(true)
      setError(null)
      setSuccess(null)
      
      await onExport(selectedUSBPath)
      
      const successMsg = successMessage || 'Export completed successfully'
      setSuccess(successMsg)
      if (onSuccess) onSuccess(successMsg)
      
      // Clear success message after 5 seconds
      setTimeout(() => setSuccess(null), 5000)
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Export failed'
      setError(errorMsg)
      if (onError) onError(errorMsg)
    } finally {
      setExporting(false)
    }
  }

  const isDisabled = disabled || 
                     additionalDisabledCondition || 
                     !usbConnected || 
                     !selectedUSBPath || 
                     exporting ||
                     checkingUSB

  const getButtonColor = () => {
    if (isDisabled) return colors.grey
    if (usbConnected && selectedUSBPath) return colors.success
    return colors.grey
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', ...style }}>
      {/* USB Status and Device Selector */}
      {showUSBStatus && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {usbConnected && usbDevices.length > 0 ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CheckCircle size={16} color={colors.success} />
                <span style={{ color: colors.success, fontSize: '14px', fontWeight: '500' }}>
                  USB Connected
                </span>
              </div>
              {showDeviceSelector && usbDevices.length > 1 && (
                <select
                  value={selectedUSBPath || ''}
                  onChange={(e) => setSelectedUSBPath(e.target.value)}
                  disabled={exporting || checkingUSB}
                  style={{
                    padding: '6px 10px',
                    border: `1px solid ${colors.border}`,
                    borderRadius: '4px',
                    fontSize: '12px',
                    backgroundColor: colors.white,
                    cursor: exporting || checkingUSB ? 'not-allowed' : 'pointer',
                    opacity: exporting || checkingUSB ? 0.6 : 1,
                  }}
                >
                  {usbDevices.map((device) => (
                    <option key={device.path} value={device.path}>
                      {device.label || device.path.split('/').pop()}
                      {device.filesystem && ` (${device.filesystem})`}
                      {!device.writable && ' [Read-only]'}
                      {device.writable && device.available && ' ✓'}
                    </option>
                  ))}
                </select>
              )}
              {checkingUSB && (
                <button
                  onClick={checkUSBStatus}
                  disabled={checkingUSB}
                  style={{
                    padding: '4px 8px',
                    backgroundColor: 'transparent',
                    border: 'none',
                    cursor: 'not-allowed',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    opacity: 0.6,
                  }}
                  title="Checking USB status..."
                >
                  <RefreshCw size={14} className={checkingUSB ? 'spin' : ''} />
                </button>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertCircle size={16} color={colors.error} />
              <span style={{ color: colors.error, fontSize: '14px' }}>
                No USB device detected
              </span>
              <button
                onClick={checkUSBStatus}
                disabled={checkingUSB}
                style={{
                  padding: '4px 8px',
                  backgroundColor: colors.primary,
                  color: 'white',
                  border: 'none',
                  borderRadius: '4px',
                  cursor: checkingUSB ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '12px',
                  opacity: checkingUSB ? 0.6 : 1,
                }}
                title="Refresh USB status"
              >
                <RefreshCw size={14} className={checkingUSB ? 'spin' : ''} />
                Refresh
              </button>
            </div>
          )}
        </div>
      )}

      {/* Error Message */}
      {(error || externalErrorMessage) && (
        <div
          style={{
            backgroundColor: '#F2DEDE',
            color: colors.error,
            padding: '8px 12px',
            borderRadius: '6px',
            fontSize: '13px',
            border: `1px solid ${colors.error}`,
          }}
        >
          {error || externalErrorMessage}
        </div>
      )}

      {/* Success Message */}
      {success && (
        <div
          style={{
            backgroundColor: '#DFF0D8',
            color: colors.success,
            padding: '8px 12px',
            borderRadius: '6px',
            fontSize: '13px',
            border: `1px solid ${colors.success}`,
          }}
        >
          {success}
        </div>
      )}

      {/* Export Button */}
      <button
        onClick={handleExport}
        disabled={isDisabled}
        style={{
          padding: '10px 20px',
          backgroundColor: getButtonColor(),
          color: 'white',
          border: 'none',
          borderRadius: '6px',
          cursor: isDisabled ? 'not-allowed' : 'pointer',
          fontSize: '14px',
          fontWeight: 'bold',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          opacity: isDisabled ? 0.6 : 1,
          transition: 'all 0.2s',
          ...style,
        }}
        title={
          !usbConnected
            ? 'No USB device detected'
            : !selectedUSBPath
            ? 'No USB device selected'
            : exporting
            ? 'Exporting...'
            : disabled || additionalDisabledCondition
            ? 'Export disabled'
            : 'Export to USB'
        }
      >
        <Usb size={iconSize} />
        {exporting || checkingUSB ? loadingLabel : label}
        {(exporting || checkingUSB) && (
          <RefreshCw size={16} className="spin" style={{ marginLeft: '4px' }} />
        )}
      </button>

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .spin {
          animation: spin 1s linear infinite;
        }
      `}</style>
    </div>
  )
}

