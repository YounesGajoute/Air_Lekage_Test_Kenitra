import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { hardwareApi } from '../../../services/hardwareApi'
import { settingsApi } from '../../../services/settingsApi'
import { CHAMBER_COUNT } from '../../../constants/chamberCount'
import { colors } from '../../../lib/colors'
import { useAuth } from '../../../hooks/useAuth'

interface ValveStates {
  inlet: boolean[]
  outlet: boolean[]
  empty: boolean[]
}

export default function DiagnosticsSection() {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [, setDiagnostics] = useState<any>(null)
  const [systemSettings, setSystemSettings] = useState<any>(null)
  
  // GPIO Pin definitions - loaded from config
  const [gpioPins, setGpioPins] = useState({
    START_BTN: 22,  // Default values (will be updated from config)
    STOP_BTN: 10,
    STATUS_LED_GREEN: 17,
    STATUS_LED_RED: 27,
    STATUS_LED_YELLOW: -1, // Not used
  })

  // Valve Control State - initialized dynamically based on chamber_count
  const [valveStates, setValveStates] = useState<ValveStates>({
    inlet: [false],
    outlet: [false],
    empty: [false],
  })
  const [valveLoading, setValveLoading] = useState<Record<string, boolean>>({})

  // LED State
  const [ledStates, setLedStates] = useState({
    start: false,
    stop: false,
    status: false,
  })
  const [ledLoading, setLedLoading] = useState<Record<string, boolean>>({})

  // Pressure State - initialized dynamically based on chamber_count
  const [pressures, setPressures] = useState<number[]>([0])
  const [pressureStatus, setPressureStatus] = useState<string>('Idle')
  const [pressureMonitoring, setPressureMonitoring] = useState(false)
  const [pressureLoading, setPressureLoading] = useState(false)
  const [pressureErrors, setPressureErrors] = useState<Record<number, string>>({})

  // Printer State
  const [printerStatus, setPrinterStatus] = useState<{
    available: boolean
    connected: boolean
    device_path: string | null
  }>({
    available: false,
    connected: false,
    device_path: null,
  })
  const [printerLoading, setPrinterLoading] = useState(false)

  // Button State
  const [buttonStates, setButtonStates] = useState({
    start: false,
    stop: false,
  })
  const [buttonMonitoring, setButtonMonitoring] = useState(false)

  // Refs for intervals
  const pressureIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const valveStatusIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const buttonMonitoringIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const printerStatusIntervalRef = useRef<NodeJS.Timeout | null>(null)

  // Ref to store latest pressure values (to avoid stale closure in recording interval)
  const pressuresRef = useRef<number[]>([0])

  // Development Mode: Pressure Recording State
  const [isRecording, setIsRecording] = useState(false)
  const [recordingTimeRemaining, setRecordingTimeRemaining] = useState(0) // in seconds
  const [recordedData, setRecordedData] = useState<Array<{
    timestamp: number
    time: string
    pressures: number[]
  }>>([])
  const recordingIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null)
  
  // Get current user from auth context for bypass check
  const { user } = useAuth()
  
  // Check if in development mode or if current user is the default admin user (bypassed)
  // Only default admin user (username: 'admin') can access bypassed features
  const isDevMode = (typeof import.meta !== 'undefined' && (import.meta.env?.DEV || import.meta.env?.MODE === 'development')) ||
                    (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development')
  const isAdminBypassed = (user?.username === 'admin' && (user?.is_bypassed === true || user?.is_bypassed === 1))
  const isDevelopment = isDevMode || isAdminBypassed
  
  // Debug logging in production
  if (!isDevMode) {
    console.log('[Diagnostics] isDevMode:', isDevMode, 'isAdminBypassed:', isAdminBypassed, 'username:', user?.username, 'is_bypassed:', user?.is_bypassed, 'isDevelopment:', isDevelopment)
  }

  useEffect(() => {
    // Load GPIO config first (uses cache)
    hardwareApi.getGPIOConfig().then((config) => {
      setGpioPins({
        START_BTN: config.startButton,
        STOP_BTN: config.stopButton,
        STATUS_LED_GREEN: config.statusLedGreen,
        STATUS_LED_RED: config.statusLedRed,
        STATUS_LED_YELLOW: config.statusLedYellow ?? -1,
      })
    }).catch((err) => {
      console.error('Failed to load GPIO config:', err)
    })
    
    // Load system settings to get chamber_count (uses cache)
    settingsApi.getSystemSettings().then((settings) => {
      setSystemSettings(settings)
      // Immediately initialize arrays based on build-time chamber_count constant
      setValveStates({
        inlet: Array(CHAMBER_COUNT).fill(false),
        outlet: Array(CHAMBER_COUNT).fill(false),
        empty: Array(CHAMBER_COUNT).fill(false),
      })
      const initialPressures = Array(CHAMBER_COUNT).fill(0)
      setPressures(initialPressures)
      pressuresRef.current = initialPressures // Update ref
      setPressureErrors({})
    }).catch(console.error)
    
    loadDiagnostics()
    loadValveStatus()
    loadPrinterStatus()
    loadLEDStates() // Load initial LED states
    
    // Start printer status monitoring
    printerStatusIntervalRef.current = setInterval(() => {
      loadPrinterStatus()
    }, 3000) // Check printer status every 3 seconds
    
    return () => {
      // Cleanup intervals
      if (pressureIntervalRef.current) clearInterval(pressureIntervalRef.current)
      if (valveStatusIntervalRef.current) clearInterval(valveStatusIntervalRef.current)
      if (buttonMonitoringIntervalRef.current) clearInterval(buttonMonitoringIntervalRef.current)
      if (printerStatusIntervalRef.current) clearInterval(printerStatusIntervalRef.current)
      if (recordingIntervalRef.current) clearInterval(recordingIntervalRef.current)
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current)
    }
  }, [])

  // Update arrays based on build-time chamber_count constant
  useEffect(() => {
    setValveStates({
      inlet: Array(CHAMBER_COUNT).fill(false),
      outlet: Array(CHAMBER_COUNT).fill(false),
      empty: Array(CHAMBER_COUNT).fill(false),
    })
    const initialPressures = Array(CHAMBER_COUNT).fill(0)
    setPressures(initialPressures)
    pressuresRef.current = initialPressures // Update ref
    setPressureErrors({})
    
    // If monitoring is active, restart it with new chamber count
    const wasMonitoring = pressureIntervalRef.current !== null
    if (wasMonitoring) {
      stopPressureMonitoring()
      // Restart after a brief delay to ensure cleanup
      setTimeout(() => {
        startPressureMonitoring()
      }, 100)
    }
  }, [systemSettings])

  // Keep pressuresRef in sync with pressures state
  useEffect(() => {
    pressuresRef.current = pressures
  }, [pressures])

  const loadDiagnostics = async () => {
    try {
      setLoading(true)
      setError(null)
      // Use diagnostic hardware status (real hardware only, ignores mock settings)
      const data = await hardwareApi.getDiagnosticHardwareStatus()
      setDiagnostics(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('diagnostics.failedToLoad'))
    } finally {
      setLoading(false)
    }
  }

  // ==================== Valve Control Functions ====================

  const loadValveStatus = async () => {
    try {
      const response = await hardwareApi.getDiagnosticValveStatus()
      // Validate response structure before setting state
      if (response?.valves && 
          Array.isArray(response.valves.inlet) && 
          Array.isArray(response.valves.outlet) && 
          Array.isArray(response.valves.empty)) {
        setValveStates(response.valves)
      } else {
        // If response structure is invalid, reset to default based on build-time chamber_count constant
        console.warn('Invalid valve status response structure, using defaults')
        setValveStates({
          inlet: Array(CHAMBER_COUNT).fill(false),
          outlet: Array(CHAMBER_COUNT).fill(false),
          empty: Array(CHAMBER_COUNT).fill(false),
        })
      }
    } catch (err: any) {
      // Silently handle 503 (hardware unavailable) - this is expected in development
      const errorMsg = err?.message || ''
      if (
        errorMsg.includes('503') ||
        errorMsg.includes('Service Unavailable') ||
        errorMsg.includes('not available')
      ) {
        return
      }
      // Only log unexpected errors
      if (!errorMsg.includes('503')) {
        console.error('Failed to load valve status:', err)
      }
    }
  }

  const startValveStatusMonitoring = () => {
    if (valveStatusIntervalRef.current) return
    valveStatusIntervalRef.current = setInterval(() => {
      loadValveStatus()
    }, 1000) // Update every second
  }

  const stopValveStatusMonitoring = () => {
    if (valveStatusIntervalRef.current) {
      clearInterval(valveStatusIntervalRef.current)
      valveStatusIntervalRef.current = null
    }
  }

  const testValve = async (
    chamber: number,
    valveType: 'inlet' | 'outlet'
  ) => {
    const key = `${chamber}-${valveType}`
    try {
      setValveLoading((prev) => ({ ...prev, [key]: true }))
      setError(null)

      // Open the valve (using diagnostic mode - real hardware only)
      await hardwareApi.controlDiagnosticValve(chamber, valveType, true)

      // Update local state to show valve is open
      setValveStates((prev) => ({
        ...prev,
        [valveType]: (prev[valveType] && Array.isArray(prev[valveType]))
          ? prev[valveType].map((v, i) => (i === chamber ? true : v))
          : Array(CHAMBER_COUNT).fill(false).map((v, i) => (i === chamber ? true : v)),
      }))

      // Wait 300ms
      await new Promise((resolve) => setTimeout(resolve, 300))

      // Close the valve (using diagnostic mode - real hardware only)
      await hardwareApi.controlDiagnosticValve(chamber, valveType, false)

      // Update local state to show valve is closed
      setValveStates((prev) => ({
        ...prev,
        [valveType]: (prev[valveType] && Array.isArray(prev[valveType]))
          ? prev[valveType].map((v, i) => (i === chamber ? false : v))
          : Array(CHAMBER_COUNT).fill(false).map((v, i) => (i === chamber ? false : v)),
      }))

      // Reload valve status to ensure sync
      await loadValveStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('diagnostics.failedToTestValve'))
      // Try to close valve on error
      try {
        if (valveType === 'inlet') {
          await hardwareApi.controlInletValve(chamber, false)
        } else {
          await hardwareApi.controlOutletValve(chamber, false)
        }
      } catch (closeErr) {
        console.error('Failed to close valve after error:', closeErr)
      }
      // Reload valve status on error
      loadValveStatus()
    } finally {
      setValveLoading((prev) => ({ ...prev, [key]: false }))
    }
  }

  const closeAllValves = async () => {
    try {
      setError(null)
      await hardwareApi.closeAllValves()
      // Reload valve status
      await loadValveStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('diagnostics.failedToCloseValves'))
    }
  }

  // ==================== LED Control Functions ====================

  const loadLEDStates = async () => {
    try {
      // Read LED states from hardware
      // For EtherCAT mode, GPIO pin numbers (17, 27) are automatically mapped to EtherCAT pins (14, 15)
      const [greenResult, redResult] = await Promise.all([
        hardwareApi.readDiagnosticGPIOPin(gpioPins.STATUS_LED_GREEN).catch(() => ({ value: false })),
        hardwareApi.readDiagnosticGPIOPin(gpioPins.STATUS_LED_RED).catch(() => ({ value: false })),
      ])
      
      // Update LED states based on hardware readings
      // Handle both boolean and number values (some hardware returns 0/1)
      setLedStates({
        start: greenResult?.value === true || greenResult?.value === 1,
        stop: redResult?.value === true || redResult?.value === 1,
        status: false, // Yellow LED state if needed
      })
    } catch (err) {
      // Silently fail - LED states will default to false
      console.warn('Failed to load LED states:', err)
    }
  }

  const controlLED = async (ledType: 'start' | 'stop' | 'status', state: boolean) => {
    try {
      setLedLoading((prev) => ({ ...prev, [ledType]: true }))
      setError(null)

      let pin: number
      if (ledType === 'start') {
        pin = gpioPins.STATUS_LED_GREEN
      } else if (ledType === 'stop') {
        pin = gpioPins.STATUS_LED_RED
      } else {
        pin = gpioPins.STATUS_LED_YELLOW
      }

      // Set LED state via diagnostic GPIO pin control
      // For EtherCAT mode, HardwareService.setDiagnosticGPIOPin will:
      // 1. Detect GPIO pin numbers (17, 27, 13)
      // 2. Map them to EtherCAT LED colors (green, red, yellow)
      // 3. Call EtherCATManager.setLED() which uses EtherCAT pins (14, 15, 13)
      const result = await hardwareApi.setDiagnosticGPIOPin(pin, state)
      
      // Check if operation was successful
      // Handle both 'success' field (from HardwareService) and 'status' field (from GPIOSetResponse)
      const isSuccess = result?.success === true || (result?.success !== false && result?.status === 'success')
      
      if (isSuccess) {
        // Update local state only if operation was successful
        setLedStates((prev) => ({ ...prev, [ledType]: state }))
      } else {
        // Operation failed - reload LED states to get actual hardware state
        const errorMessage = result?.error || result?.message || 'Failed to control LED'
        console.error('LED control failed:', errorMessage, result)
        await loadLEDStates()
        throw new Error(errorMessage)
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t('diagnostics.failedToControlLED')
      setError(errorMessage)
      console.error('Error controlling LED:', err)
      // Reload LED states to reflect actual hardware state
      await loadLEDStates()
    } finally {
      setLedLoading((prev) => ({ ...prev, [ledType]: false }))
    }
  }

  // ==================== Pressure Functions ====================

  /**
   * Map chamber index to ADC channel
   * Chamber 1 (index 0) → A0 (channel 0)
   * Chamber 2 (index 1) → A1 (channel 1)
   * Chamber 3 (index 2) → A2 (channel 2)
   */
  const getADCChannelForChamber = (chamberIndex: number): number => {
    // Mapping: [0, 1, 2] for chambers [0, 1, 2]
    const channelMap = [0, 1, 2]
    if (chamberIndex >= 0 && chamberIndex < channelMap.length) {
      return channelMap[chamberIndex]
    }
    // Fallback: log warning and return 0 for safety
    console.warn(`[Pressure Sensor] Invalid chamber index ${chamberIndex}, defaulting to A0`)
    return 0
  }

  const loadPressures = async () => {
    // Prevent concurrent loads
    if (pressureLoading) return
    
    try {
      setPressureLoading(true)
      
      // Only update status if not already monitoring (to avoid flicker)
      if (!pressureMonitoring) {
        setPressureStatus('Reading...')
      }
      
      // Load each chamber SEQUENTIALLY to avoid race conditions with shared ADC hardware
      // The ADS1115 is a single ADC with multiplexer - concurrent reads interfere with each other
      const results: Array<{ chamber: number; pressure: number; success: boolean; error?: string }> = []
      
      for (let i = 0; i < CHAMBER_COUNT; i++) {
        try {
          // Map chamber index to correct ADC channel
          const adcChannel = getADCChannelForChamber(i)
          
          // Validate channel is within valid range (0-3)
          if (adcChannel < 0 || adcChannel > 3) {
            throw new Error(`Invalid ADC channel ${adcChannel} for chamber ${i + 1}`)
          }
          
          // Read sequentially with small delay between channels to allow ADC to settle
          if (i > 0) {
            await new Promise(resolve => setTimeout(resolve, 10)) // 10ms delay between channel reads
          }
          
          const reading = await hardwareApi.getDiagnosticChamberPressure(adcChannel) as any
          
          // Validate response structure
          if (!reading || typeof reading !== 'object') {
            throw new Error('Invalid response: response is not an object')
          }
          
          // Check for error in response (backend may return error field)
          if (reading.error) {
            throw new Error(reading.error || t('diagnostics.unknownError'))
          }
          
          // Check if sensor is not available (backend may return available field)
          if (reading.available === false) {
            results.push({ chamber: i, pressure: 0, success: false, error: 'Hardware Unavailable' })
            continue
          }
          
          // Extract pressure value - handle different possible response structures
          let pressure: number | undefined
          
          // Try different possible field names
          if (typeof reading.pressure === 'number') {
            pressure = reading.pressure
          } else if (typeof reading.value === 'number') {
            pressure = reading.value
          } else if (typeof reading.reading === 'number') {
            pressure = reading.reading
          }
          
          // Validate pressure value
          if (pressure === undefined || pressure === null) {
            // Try to provide helpful error message
            const responseKeys = reading ? Object.keys(reading).join(', ') : 'none'
            throw new Error(`Pressure value missing in response. Available fields: ${responseKeys}`)
          }
          
          if (typeof pressure !== 'number') {
            throw new Error(`Pressure value is not a number: ${pressure} (type: ${typeof pressure})`)
          }
          
          if (!isFinite(pressure) || isNaN(pressure)) {
            throw new Error(`Pressure value is not finite: ${pressure}`)
          }
          
          // Warn about unusual pressure values (but don't fail - might be valid)
          if (pressure < -100 || pressure > 2000) {
            console.warn(`[Pressure Sensor] Chamber ${i + 1} (A${adcChannel}) has unusual pressure value: ${pressure} mbar`)
          }
          
          // Clear error for this chamber
          setPressureErrors((prev) => {
            const updated = { ...prev }
            delete updated[i]
            return updated
          })
          
          results.push({ chamber: i, pressure, success: true })
        } catch (err: any) {
          // Extract error message
          let errorMsg: string
          
          if (err?.message) {
            errorMsg = err.message
          } else if (typeof err === 'string') {
            errorMsg = err
          } else if (err?.error) {
            errorMsg = err.error
          } else {
            errorMsg = String(err) || t('diagnostics.unknownErrorReading')
          }
          
          // Handle 503 (hardware unavailable) gracefully
          if (
            errorMsg.includes('503') ||
            errorMsg.includes('Service Unavailable') ||
            errorMsg.includes('not available') ||
            errorMsg.includes('Hardware Unavailable') ||
            errorMsg.includes('not initialized')
          ) {
            results.push({ chamber: i, pressure: 0, success: false, error: 'Hardware Unavailable' })
            continue
          }
          
          // Handle network/connection errors
          if (
            errorMsg.includes('Network') ||
            errorMsg.includes('ECONNREFUSED') ||
            errorMsg.includes('timeout') ||
            errorMsg.includes('ETIMEDOUT')
          ) {
            results.push({ chamber: i, pressure: 0, success: false, error: 'Connection Error' })
            continue
          }
          
          // Store error for this chamber with more context
          const detailedError = `Chamber ${i + 1} (ADC A${getADCChannelForChamber(i)}): ${errorMsg}`
          setPressureErrors((prev) => ({
            ...prev,
            [i]: detailedError,
          }))
          
          // Log error for debugging (only once per chamber to avoid spam)
          if (!pressureErrors[i] || pressureErrors[i] !== detailedError) {
            console.error(`[Pressure Sensor] Chamber ${i + 1} (ADC A${getADCChannelForChamber(i)}) error:`, errorMsg, err)
          }
          
          results.push({ chamber: i, pressure: 0, success: false, error: errorMsg })
        }
      }
      
      // Update pressures array with results
      const newPressures = results.map((r) => r.pressure)
      setPressures(newPressures)
      // Update ref for recording interval to access latest values
      pressuresRef.current = newPressures
      
      // Determine overall status
      const successCount = results.filter((r) => r.success).length
      
      if (successCount === CHAMBER_COUNT) {
        setPressureStatus('Connected')
      } else if (successCount > 0) {
        setPressureStatus(`Partial (${successCount}/${CHAMBER_COUNT})`)
      } else {
        // Check if all errors are hardware unavailable
        const allUnavailable = results.every((r) => r.error === 'Hardware Unavailable')
        if (allUnavailable) {
          setPressureStatus('Hardware Unavailable')
        } else {
          setPressureStatus('Error')
        }
      }
    } catch (err: any) {
      // This should rarely happen since we handle errors per chamber
      const errorMsg = err?.message || ''
      if (
        errorMsg.includes('503') ||
        errorMsg.includes('Service Unavailable') ||
        errorMsg.includes('not available')
      ) {
        setPressureStatus('Hardware Unavailable')
      } else {
        setPressureStatus('Error')
        console.error('Failed to load pressures:', err)
      }
    } finally {
      setPressureLoading(false)
    }
  }

  const startPressureMonitoring = () => {
    // Prevent starting if already monitoring
    if (pressureIntervalRef.current || pressureMonitoring) return
    
    setPressureMonitoring(true)
    setPressureErrors({})
    loadPressures() // Load immediately
    
    pressureIntervalRef.current = setInterval(() => {
      loadPressures()
    }, 500) // Update every 500ms
  }

  const stopPressureMonitoring = () => {
    if (pressureIntervalRef.current) {
      clearInterval(pressureIntervalRef.current)
      pressureIntervalRef.current = null
    }
    setPressureMonitoring(false)
    setPressureStatus('Idle')
  }

  // ==================== Development Mode: Pressure Recording Functions ====================

  const startPressureRecording = () => {
    if (isRecording) return
    
    // Clear any previous data
    setRecordedData([])
    setIsRecording(true)
    setRecordingTimeRemaining(120) // 2 minutes = 120 seconds
    
    // Start pressure monitoring if not already active
    if (!pressureMonitoring) {
      startPressureMonitoring()
    }
    
    // Record data every 500ms (same as monitoring interval)
    recordingIntervalRef.current = setInterval(() => {
      const timestamp = Date.now()
      const time = new Date(timestamp).toISOString()
      
      // Record current pressures using ref to get latest values (avoid stale closure)
      const currentPressures = pressuresRef.current.slice(0, CHAMBER_COUNT)
      // Ensure we have the correct number of chambers (pad with 0 if needed)
      while (currentPressures.length < CHAMBER_COUNT) {
        currentPressures.push(0)
      }
      setRecordedData((prev) => [
        ...prev,
        {
          timestamp,
          time,
          pressures: currentPressures,
        },
      ])
    }, 500) // Record every 500ms
    
    // Countdown timer
    recordingTimerRef.current = setInterval(() => {
      setRecordingTimeRemaining((prev) => {
        if (prev <= 1) {
          stopPressureRecording()
          return 0
        }
        return prev - 1
      })
    }, 1000) // Update every second
  }

  const stopPressureRecording = () => {
    if (recordingIntervalRef.current) {
      clearInterval(recordingIntervalRef.current)
      recordingIntervalRef.current = null
    }
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current)
      recordingTimerRef.current = null
    }
    setIsRecording(false)
    setRecordingTimeRemaining(0)
  }

  const downloadRecordedData = () => {
    if (recordedData.length === 0) {
      setError('No data recorded. Please start recording first.')
      return
    }

    try {
      // Create CSV header using build-time chamber_count constant
      const headers = ['Timestamp', 'Time (ISO)', ...Array.from({ length: CHAMBER_COUNT }, (_, i) => `Chamber ${i + 1} (mbar)`)]
      const csvRows = [headers.join(',')]
      
      // Add data rows
      recordedData.forEach((record) => {
        const row = [
          record.timestamp.toString(),
          record.time,
          ...record.pressures.map((p) => (typeof p === 'number' && isFinite(p) ? p.toFixed(2) : '0.00')),
        ]
        csvRows.push(row.join(','))
      })
      
      // Create CSV content
      const csvContent = csvRows.join('\n')
      
      // Create blob and download
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      
      // Generate filename with timestamp
      const filename = `pressure_readings_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)}.csv`
      link.download = filename
      
      // Trigger download
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      
      // Clean up
      URL.revokeObjectURL(url)
      
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download recorded data')
    }
  }

  const clearRecordedData = () => {
    setRecordedData([])
    setError(null)
  }

  // ==================== Printer Functions ====================

  const loadPrinterStatus = async () => {
    try {
      const response = await hardwareApi.getPrinterStatus()
      setPrinterStatus({
        available: response.available,
        connected: response.connected,
        device_path: response.device_path,
      })
    } catch (err) {
      console.error('Failed to load printer status:', err)
      setPrinterStatus({
        available: false,
        connected: false,
        device_path: null,
      })
    }
  }

  const testPrinter = async () => {
    try {
      setPrinterLoading(true)
      setError(null)
      await hardwareApi.printTestPage()
      // Reload printer status
      await loadPrinterStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to print test page')
    } finally {
      setPrinterLoading(false)
    }
  }

  // ==================== Button Monitoring Functions ====================

  const startButtonMonitoring = async () => {
    try {
      setButtonMonitoring(true)
      setError(null)

      // Read initial states
      const startResponse = await hardwareApi.readGPIOPin(gpioPins.START_BTN)
      const stopResponse = await hardwareApi.readGPIOPin(gpioPins.STOP_BTN)

      setButtonStates({
        start: startResponse.value,
        stop: stopResponse.value,
      })

      // Start monitoring loop
      if (buttonMonitoringIntervalRef.current) {
        clearInterval(buttonMonitoringIntervalRef.current)
      }

      buttonMonitoringIntervalRef.current = setInterval(async () => {
        try {
          const startRes = await hardwareApi.readDiagnosticGPIOPin(gpioPins.START_BTN)
          const stopRes = await hardwareApi.readDiagnosticGPIOPin(gpioPins.STOP_BTN)

          setButtonStates({
            start: startRes.value,
            stop: stopRes.value,
          })
        } catch (err) {
          console.error('Error monitoring buttons:', err)
        }
      }, 200) // Check every 200ms
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start button monitoring')
      setButtonMonitoring(false)
    }
  }

  const stopButtonMonitoring = () => {
    if (buttonMonitoringIntervalRef.current) {
      clearInterval(buttonMonitoringIntervalRef.current)
      buttonMonitoringIntervalRef.current = null
    }
    setButtonMonitoring(false)
  }

  // Check hardware availability on mount, but don't auto-start monitoring
  useEffect(() => {
    // Try to load initial status once
    loadValveStatus().catch(() => {
      // Silently handle hardware unavailable
    })
    loadPressures().catch(() => {
      // Silently handle hardware unavailable
    })
    loadPrinterStatus()

    return () => {
      stopValveStatusMonitoring()
      stopPressureMonitoring()
      stopButtonMonitoring()
      stopPressureRecording()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Common card style
  const cardStyle: React.CSSProperties = {
    backgroundColor: colors.white,
    borderRadius: '12px',
    padding: '24px',
    marginBottom: '24px',
    border: `1px solid ${colors.border}`,
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
    transition: 'all 0.2s ease',
  }

  // Common section header style
  const sectionHeaderStyle: React.CSSProperties = {
    fontSize: '20px',
    fontWeight: '600',
    marginBottom: '20px',
    color: colors.text,
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    paddingBottom: '12px',
    borderBottom: `2px solid ${colors.border}`,
  }

  // Common button style
  const buttonBaseStyle: React.CSSProperties = {
    padding: '10px 20px',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: '500',
    transition: 'all 0.2s ease',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
  }

  const primaryButtonStyle: React.CSSProperties = {
    ...buttonBaseStyle,
    backgroundColor: colors.primary,
    color: 'white',
  }

  const secondaryButtonStyle: React.CSSProperties = {
    ...buttonBaseStyle,
    backgroundColor: colors.grey,
    color: colors.text,
    border: `1px solid ${colors.border}`,
  }

  const successButtonStyle: React.CSSProperties = {
    ...buttonBaseStyle,
    backgroundColor: colors.success,
    color: 'white',
  }

  const errorButtonStyle: React.CSSProperties = {
    ...buttonBaseStyle,
    backgroundColor: colors.error,
    color: 'white',
  }

  return (
    <div style={{ padding: '0 4px' }}>
      {/* Header Section */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '28px',
        paddingBottom: '20px',
        borderBottom: `2px solid ${colors.border}`,
      }}>
        <div>
          <h2 style={{
            fontSize: '28px',
            fontWeight: '700',
            color: colors.text,
            margin: '0 0 8px 0',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}>
            <span style={{ fontSize: '32px' }}>🔧</span>
            System Diagnostics
          </h2>
          <p style={{
            fontSize: '14px',
            color: colors.textSecondary,
            margin: 0,
          }}>
            Test and monitor hardware components in real-time
          </p>
        </div>
        <button
          onClick={loadDiagnostics}
          disabled={loading}
          style={{
            ...primaryButtonStyle,
            opacity: loading ? 0.6 : 1,
            cursor: loading ? 'not-allowed' : 'pointer',
          }}
          onMouseEnter={(e) => {
            if (!loading) {
              e.currentTarget.style.backgroundColor = colors.primaryDark
              e.currentTarget.style.transform = 'translateY(-1px)'
              e.currentTarget.style.boxShadow = '0 4px 8px rgba(0, 0, 0, 0.15)'
            }
          }}
          onMouseLeave={(e) => {
            if (!loading) {
              e.currentTarget.style.backgroundColor = colors.primary
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.1)'
            }
          }}
        >
          <span>{loading ? '⏳' : '🔄'}</span>
          {loading ? 'Refreshing...' : 'Refresh All'}
        </button>
      </div>

      {/* Error Banner */}
      {error && (
        <div
          style={{
            backgroundColor: colors.errorBg,
            color: colors.error,
            padding: '16px 20px',
            borderRadius: '10px',
            marginBottom: '24px',
            border: `2px solid ${colors.error}`,
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            boxShadow: '0 2px 8px rgba(244, 67, 54, 0.15)',
          }}
        >
          <span style={{ fontSize: '20px' }}>⚠️</span>
          <span style={{ flex: 1, fontWeight: '500' }}>{error}</span>
          <button
            onClick={() => setError(null)}
            style={{
              background: 'none',
              border: 'none',
              color: colors.error,
              cursor: 'pointer',
              fontSize: '18px',
              padding: '4px 8px',
              borderRadius: '4px',
              transition: 'background-color 0.2s',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'rgba(244, 67, 54, 0.1)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent'
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* 1. Valve Testing */}
      <div style={cardStyle}>
        <h3 style={sectionHeaderStyle}>
          <span style={{ fontSize: '24px' }}>🔀</span>
          <span>Valve Control</span>
        </h3>

        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '12px',
        }}>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              onClick={startValveStatusMonitoring}
              style={{
                ...primaryButtonStyle,
                padding: '10px 18px',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = colors.primaryDark
                e.currentTarget.style.transform = 'translateY(-1px)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = colors.primary
                e.currentTarget.style.transform = 'translateY(0)'
              }}
            >
              ▶️ Start Monitoring
            </button>
            <button
              onClick={stopValveStatusMonitoring}
              style={{
                ...secondaryButtonStyle,
                padding: '10px 18px',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = '#e0e0e0'
                e.currentTarget.style.transform = 'translateY(-1px)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = colors.grey
                e.currentTarget.style.transform = 'translateY(0)'
              }}
            >
              ⏹️ Stop Monitoring
            </button>
          </div>
          <button
            onClick={closeAllValves}
            style={{
              ...errorButtonStyle,
              padding: '10px 18px',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = colors.errorDark
              e.currentTarget.style.transform = 'translateY(-1px)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = colors.error
              e.currentTarget.style.transform = 'translateY(0)'
            }}
          >
            🔒 Close All Valves
          </button>
        </div>

        {Array.from({ length: CHAMBER_COUNT }, (_, i) => i).map((chamber) => (
          <div
            key={chamber}
            style={{
              marginBottom: CHAMBER_COUNT > 1 ? '20px' : '0',
              padding: '20px',
              backgroundColor: colors.grey,
              borderRadius: '10px',
              border: `1px solid ${colors.border}`,
            }}
          >
            {CHAMBER_COUNT > 1 && (
              <h4 style={{
                marginBottom: '16px',
                color: colors.text,
                fontSize: '16px',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}>
                <span>📦</span>
                Chamber {chamber + 1}
              </h4>
            )}

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '16px',
            }}>
              {(['inlet', 'outlet'] as const).map((valveType) => {
                const valveArray = valveStates[valveType]
                const state = valveArray && Array.isArray(valveArray) && valveArray[chamber] !== undefined 
                  ? valveArray[chamber] 
                  : false
                const key = `${chamber}-${valveType}`
                const isLoading = valveLoading[key]

                return (
                  <div
                    key={valveType}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                      padding: '16px',
                      backgroundColor: colors.white,
                      borderRadius: '8px',
                      border: `2px solid ${state ? colors.success : colors.border}`,
                      transition: 'all 0.3s ease',
                    }}
                  >
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                    }}>
                      <div style={{
                        width: '16px',
                        height: '16px',
                        borderRadius: '50%',
                        backgroundColor: state ? colors.success : '#ccc',
                        border: `2px solid ${state ? colors.successDark : '#999'}`,
                        boxShadow: state ? `0 0 8px ${colors.success}80` : 'none',
                        transition: 'all 0.3s ease',
                      }} />
                      <label style={{
                        color: colors.text,
                        fontSize: '15px',
                        fontWeight: '600',
                      }}>
                        {valveType.charAt(0).toUpperCase() + valveType.slice(1)} Valve
                      </label>
                    </div>
                    <button
                      onClick={() => testValve(chamber, valveType)}
                      disabled={isLoading}
                      style={{
                        width: '100%',
                        padding: '12px',
                        backgroundColor: isLoading
                          ? colors.grey
                          : state
                            ? colors.success
                            : colors.primary,
                        color: 'white',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: isLoading ? 'not-allowed' : 'pointer',
                        fontSize: '14px',
                        fontWeight: '600',
                        opacity: isLoading ? 0.6 : 1,
                        transition: 'all 0.2s ease',
                        boxShadow: isLoading ? 'none' : '0 2px 4px rgba(0, 0, 0, 0.1)',
                      }}
                      onMouseEnter={(e) => {
                        if (!isLoading) {
                          e.currentTarget.style.transform = 'translateY(-2px)'
                          e.currentTarget.style.boxShadow = '0 4px 8px rgba(0, 0, 0, 0.15)'
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!isLoading) {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.1)'
                        }
                      }}
                    >
                      {isLoading ? (
                        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                          <span style={{
                            display: 'inline-block',
                            width: '12px',
                            height: '12px',
                            border: '2px solid white',
                            borderTopColor: 'transparent',
                            borderRadius: '50%',
                            animation: 'spin 1s linear infinite',
                          }} />
                          Testing...
                        </span>
                      ) : (
                        `Test (300ms) ${state ? '✓' : ''}`
                      )}
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      {/* 2. LED Control */}
      <div style={cardStyle}>
        <h3 style={sectionHeaderStyle}>
          <span style={{ fontSize: '24px' }}>💡</span>
          <span>LED Control</span>
        </h3>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: '20px',
        }}>
          {(['start', 'stop'] as const).map((ledType) => {
            const state = ledStates[ledType]
            const isLoading = ledLoading[ledType]
            const ledColors = {
              start: colors.success, // Green LED
              stop: colors.error,    // Red LED
              status: '#FFC107',     // Yellow LED
            }
            
            const pinNumber = ledType === 'start' ? gpioPins.STATUS_LED_GREEN 
                           : ledType === 'stop' ? gpioPins.STATUS_LED_RED
                           : gpioPins.STATUS_LED_YELLOW

            return (
              <div
                key={ledType}
                style={{
                  padding: '20px',
                  backgroundColor: state ? `${ledColors[ledType]}08` : colors.grey,
                  borderRadius: '10px',
                  border: `2px solid ${state ? ledColors[ledType] : colors.border}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                  transition: 'all 0.3s ease',
                  boxShadow: state ? `0 4px 12px ${ledColors[ledType]}30` : '0 2px 4px rgba(0, 0, 0, 0.05)',
                }}
              >
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                }}>
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      backgroundColor: state ? ledColors[ledType] : '#ccc',
                      border: `3px solid ${state ? ledColors[ledType] : '#999'}`,
                      boxShadow: state
                        ? `0 0 20px ${ledColors[ledType]}80, inset 0 0 12px ${ledColors[ledType]}40`
                        : 'none',
                      transition: 'all 0.3s ease',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      position: 'relative',
                    }}
                  >
                    {state && (
                      <span style={{
                        fontSize: '12px',
                        color: 'white',
                        fontWeight: 'bold',
                        textShadow: '0 1px 3px rgba(0,0,0,0.5)',
                        animation: 'pulse 2s ease-in-out infinite',
                      }}>
                        ●
                      </span>
                    )}
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={{
                      color: colors.text,
                      fontSize: '16px',
                      fontWeight: '600',
                      display: 'block',
                    }}>
                      {ledType.charAt(0).toUpperCase() + ledType.slice(1)} LED
                    </label>
                    {pinNumber >= 0 && (
                      <span style={{
                        fontSize: '12px',
                        color: colors.textSecondary,
                        display: 'block',
                        marginTop: '4px',
                      }}>
                        Pin {pinNumber}
                      </span>
                    )}
                  </div>
                </div>
                
                <div style={{
                  fontSize: '14px',
                  color: state ? ledColors[ledType] : colors.textSecondary,
                  fontWeight: state ? '600' : 'normal',
                  padding: '10px',
                  backgroundColor: state ? `${ledColors[ledType]}15` : colors.white,
                  borderRadius: '6px',
                  textAlign: 'center',
                  border: `1px solid ${state ? `${ledColors[ledType]}40` : colors.border}`,
                  transition: 'all 0.2s ease',
                }}>
                  {state ? '● ON' : '○ OFF'}
                </div>
                
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    onClick={() => controlLED(ledType, !state)}
                    disabled={isLoading}
                    style={{
                      flex: 1,
                      padding: '12px',
                      backgroundColor: state ? ledColors[ledType] : colors.grey,
                      color: state ? 'white' : colors.text,
                      border: `2px solid ${state ? ledColors[ledType] : colors.border}`,
                      borderRadius: '6px',
                      cursor: isLoading ? 'not-allowed' : 'pointer',
                      fontSize: '14px',
                      fontWeight: '600',
                      opacity: isLoading ? 0.6 : 1,
                      transition: 'all 0.2s ease',
                      boxShadow: state ? `0 2px 8px ${ledColors[ledType]}40` : 'none',
                    }}
                    onMouseEnter={(e) => {
                      if (!isLoading) {
                        e.currentTarget.style.transform = 'translateY(-2px)'
                        e.currentTarget.style.boxShadow = state
                          ? `0 4px 12px ${ledColors[ledType]}60`
                          : '0 4px 8px rgba(0, 0, 0, 0.15)'
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isLoading) {
                        e.currentTarget.style.transform = 'translateY(0)'
                        e.currentTarget.style.boxShadow = state
                          ? `0 2px 8px ${ledColors[ledType]}40`
                          : 'none'
                      }
                    }}
                  >
                    {isLoading ? (
                      <span style={{
                        display: 'inline-block',
                        width: '12px',
                        height: '12px',
                        border: '2px solid currentColor',
                        borderTopColor: 'transparent',
                        borderRadius: '50%',
                        animation: 'spin 1s linear infinite',
                      }} />
                    ) : state ? (
                      'Turn Off'
                    ) : (
                      'Turn On'
                    )}
                  </button>
                  <button
                    onClick={() => loadLEDStates()}
                    disabled={isLoading}
                    title="Refresh LED state from hardware"
                    style={{
                      padding: '12px 16px',
                      backgroundColor: colors.white,
                      color: colors.text,
                      border: `2px solid ${colors.border}`,
                      borderRadius: '6px',
                      cursor: isLoading ? 'not-allowed' : 'pointer',
                      fontSize: '16px',
                      fontWeight: 'normal',
                      opacity: isLoading ? 0.6 : 1,
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      if (!isLoading) {
                        e.currentTarget.style.backgroundColor = colors.grey
                        e.currentTarget.style.transform = 'rotate(180deg)'
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isLoading) {
                        e.currentTarget.style.backgroundColor = colors.white
                        e.currentTarget.style.transform = 'rotate(0deg)'
                      }
                    }}
                  >
                    ↻
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 3. Pressure Sensor */}
      <div style={cardStyle}>
        <h3 style={sectionHeaderStyle}>
          <span style={{ fontSize: '24px' }}>📊</span>
          <span>Pressure Sensor</span>
        </h3>

        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '12px',
        }}>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              onClick={startPressureMonitoring}
              disabled={pressureMonitoring || pressureLoading}
              style={{
                ...primaryButtonStyle,
                opacity: pressureMonitoring || pressureLoading ? 0.6 : 1,
                cursor: pressureMonitoring || pressureLoading ? 'not-allowed' : 'pointer',
              }}
              onMouseEnter={(e) => {
                if (!pressureMonitoring && !pressureLoading) {
                  e.currentTarget.style.backgroundColor = colors.primaryDark
                  e.currentTarget.style.transform = 'translateY(-1px)'
                }
              }}
              onMouseLeave={(e) => {
                if (!pressureMonitoring && !pressureLoading) {
                  e.currentTarget.style.backgroundColor = colors.primary
                  e.currentTarget.style.transform = 'translateY(0)'
                }
              }}
            >
              ▶️ Start Monitoring
            </button>
            <button
              onClick={stopPressureMonitoring}
              disabled={!pressureMonitoring}
              style={{
                ...secondaryButtonStyle,
                opacity: !pressureMonitoring ? 0.6 : 1,
                cursor: !pressureMonitoring ? 'not-allowed' : 'pointer',
              }}
              onMouseEnter={(e) => {
                if (pressureMonitoring) {
                  e.currentTarget.style.backgroundColor = '#e0e0e0'
                  e.currentTarget.style.transform = 'translateY(-1px)'
                }
              }}
              onMouseLeave={(e) => {
                if (pressureMonitoring) {
                  e.currentTarget.style.backgroundColor = colors.grey
                  e.currentTarget.style.transform = 'translateY(0)'
                }
              }}
            >
              ⏹️ Stop Monitoring
            </button>
          </div>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}>
            {pressureMonitoring && (
              <span style={{
                padding: '8px 16px',
                backgroundColor: colors.success,
                color: 'white',
                borderRadius: '6px',
                fontSize: '13px',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 4px rgba(76, 175, 80, 0.3)',
              }}>
                <span style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: 'white',
                  animation: 'pulse 2s ease-in-out infinite',
                }} />
                Monitoring Active
              </span>
            )}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '8px 16px',
              backgroundColor: colors.grey,
              borderRadius: '6px',
            }}>
              <span style={{
                width: '12px',
                height: '12px',
                borderRadius: '50%',
                backgroundColor:
                  pressureStatus === 'Connected'
                    ? colors.success
                    : pressureStatus === 'Error' || pressureStatus.startsWith('Partial')
                      ? colors.error
                      : pressureStatus === 'Hardware Unavailable'
                        ? colors.warning
                        : '#ccc',
                boxShadow: pressureStatus === 'Connected'
                  ? `0 0 8px ${colors.success}80`
                  : 'none',
                transition: 'all 0.3s ease',
              }} />
              <span style={{
                color: colors.text,
                fontSize: '14px',
                fontWeight: '500',
              }}>
                {pressureStatus}
              </span>
            </div>
          </div>
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.min(CHAMBER_COUNT, 3)}, 1fr)`,
          gap: '20px',
        }}>
          {Array.from({ length: CHAMBER_COUNT }, (_, index) => {
            const pressure = pressures[index] ?? 0
            const hasError = pressureErrors[index] !== undefined
            const isValidPressure = typeof pressure === 'number' && isFinite(pressure) && !isNaN(pressure)
            const displayPressure = isValidPressure ? pressure : 0
            
            return (
              <div
                key={index}
                style={{
                  padding: '24px',
                  backgroundColor: hasError ? '#FFF3CD' : colors.grey,
                  borderRadius: '10px',
                  textAlign: 'center',
                  border: hasError
                    ? `2px solid ${colors.error}`
                    : `2px solid ${colors.border}`,
                  position: 'relative',
                  transition: 'all 0.3s ease',
                  boxShadow: hasError
                    ? `0 4px 12px ${colors.error}20`
                    : '0 2px 4px rgba(0, 0, 0, 0.05)',
                }}
              >
                <label style={{
                  color: colors.textSecondary,
                  fontSize: '14px',
                  fontWeight: '500',
                  display: 'block',
                  marginBottom: '12px',
                }}>
                  {CHAMBER_COUNT === 1 && index === 0
                    ? 'Pressure Reading'
                    : `Chamber ${index + 1}`}
                  {CHAMBER_COUNT > 1 && (
                    <span style={{
                      fontSize: '11px',
                      color: colors.textSecondary,
                      marginLeft: '6px',
                      opacity: 0.7,
                    }}>
                      (A{getADCChannelForChamber(index)})
                    </span>
                  )}
                </label>
                {hasError ? (
                  <div style={{ marginTop: '12px' }}>
                    <div style={{
                      fontSize: '16px',
                      fontWeight: '600',
                      color: colors.error,
                      marginBottom: '8px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                    }}>
                      <span>⚠️</span>
                      Error
                    </div>
                    <div style={{
                      fontSize: '12px',
                      color: colors.textSecondary,
                      wordBreak: 'break-word',
                      lineHeight: '1.5',
                    }}>
                      {pressureErrors[index]}
                    </div>
                  </div>
                ) : (
                  <>
                    <div style={{
                      fontSize: '40px',
                      fontWeight: '700',
                      color: isValidPressure ? colors.text : colors.textSecondary,
                      fontFamily: 'monospace',
                      marginBottom: '8px',
                      lineHeight: '1',
                    }}>
                      {isValidPressure ? displayPressure.toFixed(1) : '---'}
                    </div>
                    <span style={{
                      color: colors.textSecondary,
                      fontSize: '13px',
                      fontWeight: '500',
                    }}>
                      mbar
                    </span>
                  </>
                )}
                {pressureLoading && !hasError && (
                  <div style={{
                    position: 'absolute',
                    top: '12px',
                    right: '12px',
                    width: '16px',
                    height: '16px',
                    border: `3px solid ${colors.primary}`,
                    borderTopColor: 'transparent',
                    borderRadius: '50%',
                    animation: 'spin 1s linear infinite',
                  }} />
                )}
              </div>
            )
          })}
        </div>
        
        {/* Development Mode: Pressure Recording Section */}
        {isDevelopment && (
          <div style={{
            marginTop: '24px',
            padding: '20px',
            backgroundColor: '#FFF3E0',
            borderRadius: '10px',
            border: `2px solid ${colors.warning}`,
          }}>
            <h4 style={{
              fontSize: '16px',
              fontWeight: '600',
              marginBottom: '16px',
              color: '#E65100',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}>
              <span>🔧</span>
              Development Mode: Pressure Recording (2 minutes)
            </h4>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                flexWrap: 'wrap',
              }}>
                <button
                  onClick={startPressureRecording}
                  disabled={isRecording || pressureLoading}
                  style={{
                    ...successButtonStyle,
                    opacity: isRecording || pressureLoading ? 0.6 : 1,
                    cursor: isRecording || pressureLoading ? 'not-allowed' : 'pointer',
                  }}
                  onMouseEnter={(e) => {
                    if (!isRecording && !pressureLoading) {
                      e.currentTarget.style.backgroundColor = colors.successDark
                      e.currentTarget.style.transform = 'translateY(-1px)'
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isRecording && !pressureLoading) {
                      e.currentTarget.style.backgroundColor = colors.success
                      e.currentTarget.style.transform = 'translateY(0)'
                    }
                  }}
                >
                  {isRecording ? '⏺️ Recording...' : '▶️ Start Recording (2 min)'}
                </button>
                
                <button
                  onClick={stopPressureRecording}
                  disabled={!isRecording}
                  style={{
                    ...errorButtonStyle,
                    opacity: !isRecording ? 0.6 : 1,
                    cursor: !isRecording ? 'not-allowed' : 'pointer',
                  }}
                  onMouseEnter={(e) => {
                    if (isRecording) {
                      e.currentTarget.style.backgroundColor = colors.errorDark
                      e.currentTarget.style.transform = 'translateY(-1px)'
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (isRecording) {
                      e.currentTarget.style.backgroundColor = colors.error
                      e.currentTarget.style.transform = 'translateY(0)'
                    }
                  }}
                >
                  ⏹️ Stop Recording
                </button>
                
                {isRecording && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '8px 16px',
                    backgroundColor: colors.error,
                    color: 'white',
                    borderRadius: '6px',
                    fontSize: '14px',
                    fontWeight: '600',
                    fontFamily: 'monospace',
                    boxShadow: '0 2px 4px rgba(244, 67, 54, 0.3)',
                  }}>
                    <span style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      backgroundColor: 'white',
                      animation: 'pulse 1s ease-in-out infinite',
                    }} />
                    Time: {Math.floor(recordingTimeRemaining / 60)}:{(recordingTimeRemaining % 60).toString().padStart(2, '0')}
                  </div>
                )}
              </div>
              
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
              }}>
                <button
                  onClick={downloadRecordedData}
                  disabled={recordedData.length === 0}
                  style={{
                    ...primaryButtonStyle,
                    opacity: recordedData.length === 0 ? 0.6 : 1,
                    cursor: recordedData.length === 0 ? 'not-allowed' : 'pointer',
                  }}
                  onMouseEnter={(e) => {
                    if (recordedData.length > 0) {
                      e.currentTarget.style.backgroundColor = colors.primaryDark
                      e.currentTarget.style.transform = 'translateY(-1px)'
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (recordedData.length > 0) {
                      e.currentTarget.style.backgroundColor = colors.primary
                      e.currentTarget.style.transform = 'translateY(0)'
                    }
                  }}
                >
                  📥 Download CSV ({recordedData.length} readings)
                </button>
                
                <button
                  onClick={clearRecordedData}
                  disabled={recordedData.length === 0}
                  style={{
                    ...secondaryButtonStyle,
                    opacity: recordedData.length === 0 ? 0.6 : 1,
                    cursor: recordedData.length === 0 ? 'not-allowed' : 'pointer',
                  }}
                  onMouseEnter={(e) => {
                    if (recordedData.length > 0) {
                      e.currentTarget.style.backgroundColor = '#e0e0e0'
                      e.currentTarget.style.transform = 'translateY(-1px)'
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (recordedData.length > 0) {
                      e.currentTarget.style.backgroundColor = colors.grey
                      e.currentTarget.style.transform = 'translateY(0)'
                    }
                  }}
                >
                  🗑️ Clear Data
                </button>
                
                {recordedData.length > 0 && !isRecording && (
                  <span style={{
                    color: colors.textSecondary,
                    fontSize: '13px',
                    padding: '8px 12px',
                    backgroundColor: colors.grey,
                    borderRadius: '6px',
                  }}>
                    {recordedData.length} readings recorded
                  </span>
                )}
              </div>
              
              <div style={{
                marginTop: '8px',
                padding: '12px',
                backgroundColor: 'rgba(255,255,255,0.6)',
                borderRadius: '6px',
              }}>
                <div style={{
                  fontSize: '12px',
                  color: colors.textSecondary,
                  lineHeight: '1.6',
                }}>
                  <strong>Note:</strong> Records pressure readings every 500ms for 2 minutes.
                  Data is saved as CSV with timestamps and pressure values for each chamber.
                  Pressure monitoring must be active for recording to work.
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4. Printer */}
      <div style={cardStyle}>
        <h3 style={sectionHeaderStyle}>
          <span style={{ fontSize: '24px' }}>🖨️</span>
          <span>Printer Status</span>
        </h3>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '16px',
            backgroundColor: printerStatus.connected ? `${colors.success}10` : colors.grey,
            borderRadius: '8px',
            border: `2px solid ${printerStatus.connected ? colors.success : colors.border}`,
          }}>
            <span style={{
              width: '16px',
              height: '16px',
              borderRadius: '50%',
              backgroundColor: printerStatus.connected ? colors.success : colors.error,
              border: `2px solid ${printerStatus.connected ? colors.successDark : colors.errorDark}`,
              boxShadow: printerStatus.connected
                ? `0 0 8px ${colors.success}80`
                : 'none',
            }} />
            <span style={{
              color: colors.text,
              fontSize: '15px',
              fontWeight: '600',
            }}>
              Status: {printerStatus.connected ? 'Connected' : 'Disconnected'}
            </span>
            {printerStatus.device_path && (
              <span style={{
                color: colors.textSecondary,
                fontSize: '12px',
                marginLeft: 'auto',
                padding: '4px 8px',
                backgroundColor: colors.white,
                borderRadius: '4px',
              }}>
                {printerStatus.device_path}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button
              onClick={loadPrinterStatus}
              disabled={printerLoading}
              style={{
                ...primaryButtonStyle,
                opacity: printerLoading ? 0.6 : 1,
                cursor: printerLoading ? 'not-allowed' : 'pointer',
              }}
              onMouseEnter={(e) => {
                if (!printerLoading) {
                  e.currentTarget.style.backgroundColor = colors.primaryDark
                  e.currentTarget.style.transform = 'translateY(-1px)'
                }
              }}
              onMouseLeave={(e) => {
                if (!printerLoading) {
                  e.currentTarget.style.backgroundColor = colors.primary
                  e.currentTarget.style.transform = 'translateY(0)'
                }
              }}
            >
              🔍 Check Status
            </button>
            <button
              onClick={testPrinter}
              disabled={printerLoading || !printerStatus.available}
              style={{
                ...successButtonStyle,
                opacity: printerLoading || !printerStatus.available ? 0.6 : 1,
                cursor: printerLoading || !printerStatus.available ? 'not-allowed' : 'pointer',
              }}
              onMouseEnter={(e) => {
                if (!printerLoading && printerStatus.available) {
                  e.currentTarget.style.backgroundColor = colors.successDark
                  e.currentTarget.style.transform = 'translateY(-1px)'
                }
              }}
              onMouseLeave={(e) => {
                if (!printerLoading && printerStatus.available) {
                  e.currentTarget.style.backgroundColor = colors.success
                  e.currentTarget.style.transform = 'translateY(0)'
                }
              }}
            >
              {printerLoading ? (
                <span style={{
                  display: 'inline-block',
                  width: '12px',
                  height: '12px',
                  border: '2px solid white',
                  borderTopColor: 'transparent',
                  borderRadius: '50%',
                  animation: 'spin 1s linear infinite',
                }} />
              ) : (
                '🖨️ Test Print'
              )}
            </button>
          </div>
        </div>
      </div>

      {/* 5. Buttons */}
      <div style={cardStyle}>
        <h3 style={sectionHeaderStyle}>
          <span style={{ fontSize: '24px' }}>🔘</span>
          <span>Button Monitoring</span>
        </h3>

        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '12px',
        }}>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              onClick={startButtonMonitoring}
              disabled={buttonMonitoring}
              style={{
                ...primaryButtonStyle,
                opacity: buttonMonitoring ? 0.6 : 1,
                cursor: buttonMonitoring ? 'not-allowed' : 'pointer',
              }}
              onMouseEnter={(e) => {
                if (!buttonMonitoring) {
                  e.currentTarget.style.backgroundColor = colors.primaryDark
                  e.currentTarget.style.transform = 'translateY(-1px)'
                }
              }}
              onMouseLeave={(e) => {
                if (!buttonMonitoring) {
                  e.currentTarget.style.backgroundColor = colors.primary
                  e.currentTarget.style.transform = 'translateY(0)'
                }
              }}
            >
              ▶️ Start Monitoring
            </button>
            <button
              onClick={stopButtonMonitoring}
              disabled={!buttonMonitoring}
              style={{
                ...secondaryButtonStyle,
                opacity: !buttonMonitoring ? 0.6 : 1,
                cursor: !buttonMonitoring ? 'not-allowed' : 'pointer',
              }}
              onMouseEnter={(e) => {
                if (buttonMonitoring) {
                  e.currentTarget.style.backgroundColor = '#e0e0e0'
                  e.currentTarget.style.transform = 'translateY(-1px)'
                }
              }}
              onMouseLeave={(e) => {
                if (buttonMonitoring) {
                  e.currentTarget.style.backgroundColor = colors.grey
                  e.currentTarget.style.transform = 'translateY(0)'
                }
              }}
            >
              ⏹️ Stop Monitoring
            </button>
          </div>
          {buttonMonitoring && (
            <span style={{
              padding: '8px 16px',
              backgroundColor: colors.success,
              color: 'white',
              borderRadius: '6px',
              fontSize: '13px',
              fontWeight: '600',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 2px 4px rgba(76, 175, 80, 0.3)',
            }}>
              <span style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: 'white',
                animation: 'pulse 2s ease-in-out infinite',
              }} />
              Monitoring Active
            </span>
          )}
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: '20px',
        }}>
          {(['start', 'stop'] as const).map((buttonType) => {
            const state = buttonStates[buttonType]
            const buttonColors = {
              start: colors.success,
              stop: colors.error,
            }

            return (
              <div
                key={buttonType}
                style={{
                  padding: '24px',
                  backgroundColor: colors.grey,
                  borderRadius: '10px',
                  textAlign: 'center',
                  border: `2px solid ${state ? buttonColors[buttonType] : colors.border}`,
                  transition: 'all 0.3s ease',
                  boxShadow: state
                    ? `0 4px 12px ${buttonColors[buttonType]}30`
                    : '0 2px 4px rgba(0, 0, 0, 0.05)',
                }}
              >
                <label style={{
                  color: colors.text,
                  fontSize: '15px',
                  fontWeight: '600',
                  display: 'block',
                  marginBottom: '16px',
                }}>
                  {buttonType.charAt(0).toUpperCase() + buttonType.slice(1)} Button
                </label>
                <div style={{
                  width: '100px',
                  height: '100px',
                  borderRadius: '50%',
                  backgroundColor: state ? buttonColors[buttonType] : '#ccc',
                  border: `4px solid ${state ? buttonColors[buttonType] : '#999'}`,
                  margin: '0 auto 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '32px',
                  fontWeight: 'bold',
                  color: 'white',
                  transition: 'all 0.3s ease',
                  boxShadow: state
                    ? `0 0 20px ${buttonColors[buttonType]}60, inset 0 0 15px ${buttonColors[buttonType]}40`
                    : 'none',
                  transform: state ? 'scale(1.05)' : 'scale(1)',
                }}>
                  {state ? '●' : '○'}
                </div>
                <div style={{
                  marginTop: '12px',
                  color: state ? buttonColors[buttonType] : colors.textSecondary,
                  fontSize: '14px',
                  fontWeight: state ? '600' : 'normal',
                  padding: '8px 12px',
                  backgroundColor: state ? `${buttonColors[buttonType]}15` : colors.white,
                  borderRadius: '6px',
                  border: `1px solid ${state ? `${buttonColors[buttonType]}40` : colors.border}`,
                }}>
                  {state ? 'Pressed' : 'Released'}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Global Styles */}
      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.7; transform: scale(0.95); }
        }
      `}</style>
    </div>
  )
}
