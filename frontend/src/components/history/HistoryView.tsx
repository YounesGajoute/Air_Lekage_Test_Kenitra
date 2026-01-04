import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { historyApi, type TestRecord, type HistoryFilters } from '../../services/historyApi'
import { colors } from '../../lib/colors'
import ipcEvents from '../../services/ipcEvents'
import { usbService, type USBDevice, type ExportFilters } from '../../services/usbService'
import { useAuth } from '../../hooks/useAuth'
import { settingsApi } from '../../services/settingsApi'
import { CHAMBER_COUNT } from '../../constants/chamberCount'
import { useScrollable } from '../../hooks/useScrollable'

export default function HistoryView() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const isAdmin = user?.role === 'ADMIN'
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tests, setTests] = useState<TestRecord[]>([])
  const [total, setTotal] = useState(0)
  const [selectedTest, setSelectedTest] = useState<TestRecord | null>(null)
  const [filters, setFilters] = useState<HistoryFilters>({
    limit: 50,
    offset: 0,
  })
  const [dateFilter, setDateFilter] = useState('all')
  const [referenceFilter, setReferenceFilter] = useState('')
  const [operatorFilter, setOperatorFilter] = useState('')
  const [usbConnected, setUsbConnected] = useState(false)
  const [usbDevices, setUsbDevices] = useState<USBDevice[]>([])
  const [selectedUSBPath, setSelectedUSBPath] = useState<string | null>(null)
  const [exportingUSB, setExportingUSB] = useState(false)
  const [exportingExcel, setExportingExcel] = useState(false)
  const [exportSuccess, setExportSuccess] = useState<string | null>(null)
  const [highlightedTestId, setHighlightedTestId] = useState<number | null>(null)

  // Setup scrollable container with gesture support
  const historyScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  useEffect(() => {
    // chamber_count now comes from build-time constant (CHAMBER_COUNT) via context
    loadHistory()
    
    // USB service will be initialized lazily when first needed (e.g., export button click)
    // This reduces startup overhead - initialization happens on first USB operation
    
    // Solution 1.3: Subscribe to USB status changes, then explicitly check status
    // Since we removed immediate callback with cached status, we must call checkStatus() explicitly
    usbService.initialize()
    
    const unsubscribe = usbService.onStatusChange((status) => {
      setUsbConnected(status.usb_connected)
      setUsbDevices(status.devices || [])
      
      // Auto-select first writable device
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
    
    // Solution 1.3: Explicitly check status after subscribing to get fresh status
    usbService.startMonitoring(30000)
    usbService.checkStatus().catch(() => {
      // Errors are handled silently by usbService
    })
    
    // Connect to IPC for event-driven updates
    ipcEvents.connect().catch(console.error)
    
    // Listen for test status events - refresh when test completes (transitions to IDLE) or errors
    const handleTestStatus = (message: any) => {
      if (message.test_state && (message.test_state.toUpperCase() === 'IDLE' || message.test_state.toUpperCase() === 'ERROR')) {
        // Refresh history when a test completes (IDLE) or errors
        // Only refresh if transitioning from a running state to IDLE (test completion)
        const testId = message.test_id || message.testId
        if (testId && message.test_state.toUpperCase() === 'IDLE') {
          console.log('[HistoryView] Test completed, will highlight test ID:', testId)
          setHighlightedTestId(testId)
          // Clear highlight after 5 seconds
          setTimeout(() => setHighlightedTestId(null), 5000)
        }
        if (message.test_state.toUpperCase() === 'ERROR' || testId) {
          loadHistory()
        }
      } else if (message.state && (message.state.toUpperCase() === 'IDLE' || message.state.toUpperCase() === 'ERROR')) {
        // Fallback to state field
        const testId = message.test_id || message.testId
        if (testId && message.state.toUpperCase() === 'IDLE') {
          console.log('[HistoryView] Test completed, will highlight test ID:', testId)
          setHighlightedTestId(testId)
          setTimeout(() => setHighlightedTestId(null), 5000)
        }
        if (message.state.toUpperCase() === 'ERROR' || testId) {
          loadHistory()
        }
      }
    }
    
    // Subscribe to IPC events
    ipcEvents.subscribe(['test_status'])
    ipcEvents.on('test_status', handleTestStatus)
    
    return () => {
      // Cleanup
      unsubscribe()
      usbService.stopMonitoring()
      ipcEvents.off('test_status', handleTestStatus)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters])

  const loadHistory = async () => {
    try {
      setLoading(true)
      setError(null)
      console.log('[HistoryView] Loading history with filters:', filters)
      const response = await historyApi.getTestHistory(filters)
      const testIds = response.tests.map((t: any) => t.id);
      console.log('[HistoryView] History loaded:', {
        testsCount: response.tests.length,
        total: response.total,
        firstTestId: response.tests[0]?.id,
        lastTestId: response.tests[response.tests.length - 1]?.id,
        test406Included: testIds.includes(406),
        test406Position: testIds.includes(406) ? testIds.indexOf(406) + 1 : null,
        allTestIds: testIds.join(', '),
      })
      setTests(response.tests)
      setTotal(response.total)
      
      // If we have a highlighted test ID, scroll to it after a brief delay
      if (highlightedTestId && testIds.includes(highlightedTestId)) {
        setTimeout(() => {
          const element = document.getElementById(`test-row-${highlightedTestId}`)
          if (element) {
            // Use improved scrollIntoView that finds the correct scrollable parent
            const scrollableParent = element.closest('.scrollable-vertical') as HTMLElement || 
                                   element.closest('.scrollable-container') as HTMLElement ||
                                   element.parentElement
            if (scrollableParent && (scrollableParent.scrollHeight > scrollableParent.clientHeight)) {
              const parentRect = scrollableParent.getBoundingClientRect()
              const elementRect = element.getBoundingClientRect()
              const scrollTop = scrollableParent.scrollTop + 
                               (elementRect.top - parentRect.top) + 
                               (elementRect.height / 2) - 
                               (parentRect.height / 2)
              scrollableParent.scrollTo({ top: Math.max(0, scrollTop), behavior: 'smooth' })
            } else {
              element.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }
          }
        }, 200)
      }
    } catch (err) {
      console.error('[HistoryView] Error loading history:', err)
      setError(err instanceof Error ? err.message : t('history.failedToLoad'))
    } finally {
      setLoading(false)
    }
  }

  const handleDateFilterChange = async (value: string) => {
    setDateFilter(value)
    
    // Get RTC time from backend for consistent date filtering
    let now: Date
    try {
      const response = await settingsApi.getSystemTime()
      if (response.current_time) {
        now = new Date(response.current_time)
      } else {
        now = new Date() // Fallback to system time if RTC unavailable
      }
    } catch (err) {
      console.warn('Failed to get RTC time for date filter, using system time:', err)
      now = new Date() // Fallback to system time
    }
    
    let startDate: string | undefined

    switch (value) {
      case 'today':
        startDate = new Date(now.setHours(0, 0, 0, 0)).toISOString()
        break
      case 'week':
        startDate = new Date(now.setDate(now.getDate() - 7)).toISOString()
        break
      case 'month':
        startDate = new Date(now.setMonth(now.getMonth() - 1)).toISOString()
        break
      default:
        startDate = undefined
    }

    setFilters({ ...filters, start_date: startDate, offset: 0 })
  }

  const handleApplyFilters = () => {
    setFilters({
      ...filters,
      reference_id: referenceFilter || undefined,
      operator_id: operatorFilter || undefined,
      offset: 0,
    })
  }

  const handleClearFilters = () => {
    setReferenceFilter('')
    setOperatorFilter('')
    setDateFilter('all')
    setFilters({
      limit: 50,
      offset: 0,
    })
  }

  const handleViewDetails = async (testId: number) => {
    try {
      const test = await historyApi.getTestDetails(testId.toString())
      setSelectedTest(test)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('history.failedToLoadDetails'))
    }
  }

  const handleExportToUSB = async () => {
    // Initialize USB service on first use (lazy initialization)
    // This ensures USB monitoring starts only when user actually needs it
    usbService.initialize()
    
    // Check USB status to get latest devices
    try {
      const status = await usbService.checkStatus()
      if (!status.usb_connected || !status.devices || status.devices.length === 0) {
        setError('No USB device available. Please insert a USB drive.')
        return
      }
      
      // Update selected path if needed
      const writableDevice = status.devices.find(d => d.writable && d.available)
      const targetPath = writableDevice?.path || selectedUSBPath || status.devices[0]?.path
      
      if (!targetPath) {
        setError('No USB device available. Please insert a USB drive.')
        return
      }

      setExportingUSB(true)
      setError(null)
      setExportSuccess(null)

      const exportFilters: ExportFilters = {
        start_date: filters.start_date,
        end_date: filters.end_date,
        reference_id: filters.reference_id,
        operator_id: filters.operator_id,
        result: filters.result,
      }

      await usbService.exportTestHistory(exportFilters, targetPath)
      
      setExportSuccess(t('history.exportSuccessUSB'))
      setTimeout(() => setExportSuccess(null), 5000)
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t('history.failedToExportUSB')
      setError(errorMessage)
    } finally {
      setExportingUSB(false)
    }
  }

  const handleExportToExcel = async () => {
    // Initialize USB service on first use (lazy initialization)
    usbService.initialize()
    
    // Check USB status to get latest devices
    try {
      const status = await usbService.checkStatus()
      if (!status.usb_connected || !status.devices || status.devices.length === 0) {
        setError('No USB device available. Please insert a USB drive.')
        return
      }
      
      // Update selected path if needed
      const writableDevice = status.devices.find(d => d.writable && d.available)
      const targetPath = writableDevice?.path || selectedUSBPath || status.devices[0]?.path
      
      if (!targetPath) {
        setError('No USB device available. Please insert a USB drive.')
        return
      }

      setExportingExcel(true)
      setError(null)
      setExportSuccess(null)

      const exportFilters: ExportFilters = {
        start_date: filters.start_date,
        end_date: filters.end_date,
        reference_id: filters.reference_id,
        operator_id: filters.operator_id,
        result: filters.result,
      }

      const response = await usbService.exportTestHistoryToExcel(exportFilters, targetPath)
      
      if (response.success) {
        setExportSuccess(t('history.exportSuccessUSB'))
        setTimeout(() => setExportSuccess(null), 5000)
      } else {
        setError(response.message || t('history.failedToExportExcel'))
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : t('history.failedToExportExcel')
      setError(errorMessage)
    } finally {
      setExportingExcel(false)
    }
  }

  return (
    <div style={{ height: 'calc(100vh - 160px)', backgroundColor: colors.background, padding: '20px', overflow: 'hidden', display: 'flex', flexDirection: 'column', touchAction: 'pan-x pan-y' }}>
      {/* Header and Messages - Fixed at top */}
      <div style={{ flexShrink: 0, marginBottom: '20px' }}>
        <h2
          style={{
            fontSize: '28px',
            fontWeight: 'bold',
            marginBottom: '24px',
            color: colors.text,
            fontFamily: 'Arial, sans-serif',
          }}
        >
          Test History
        </h2>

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

        {exportSuccess && (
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
            {exportSuccess}
          </div>
        )}

        {/* Filters */}
        <div
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '20px',
            marginBottom: '20px',
            border: `1px solid ${colors.border}`,
          }}
        >
        <div style={{ display: 'flex', gap: '15px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '15px' }}>
          <label style={{ color: colors.text, fontWeight: 'bold', minWidth: '100px' }}>Date Filter:</label>
          <select
            value={dateFilter}
            onChange={(e) => handleDateFilterChange(e.target.value)}
            style={{
              padding: '8px 12px',
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              fontSize: '14px',
              minWidth: '150px',
            }}
          >
            <option value="all">All Time</option>
            <option value="today">Today</option>
            <option value="week">Last 7 Days</option>
            <option value="month">Last 30 Days</option>
          </select>

          <label style={{ color: colors.text, fontWeight: 'bold', minWidth: '100px' }}>Reference:</label>
          <input
            type="text"
            value={referenceFilter}
            onChange={(e) => setReferenceFilter(e.target.value)}
            placeholder={t('history.filterByReferenceId')}
            style={{
              padding: '8px 12px',
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              fontSize: '14px',
              minWidth: '150px',
            }}
          />

          <label style={{ color: colors.text, fontWeight: 'bold', minWidth: '100px' }}>Operator:</label>
          <input
            type="text"
            value={operatorFilter}
            onChange={(e) => setOperatorFilter(e.target.value)}
            placeholder={t('history.filterByOperatorId')}
            style={{
              padding: '8px 12px',
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              fontSize: '14px',
              minWidth: '150px',
            }}
          />
        </div>

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>
          {/* USB Status - Only show for admin */}
          {isAdmin && usbConnected && usbDevices.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginRight: '10px' }}>
              <span style={{ color: colors.success, fontSize: '14px' }}>✓ USB Connected</span>
              {usbDevices.length > 1 && (
                <select
                  value={selectedUSBPath || ''}
                  onChange={(e) => setSelectedUSBPath(e.target.value)}
                  style={{
                    padding: '6px 10px',
                    border: `1px solid ${colors.border}`,
                    borderRadius: '4px',
                    fontSize: '12px',
                  }}
                >
                  {usbDevices.map((device) => (
                    <option key={device.path} value={device.path}>
                      {device.label} ({device.path})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          
          {/* Export buttons - Only show for admin */}
          {isAdmin && (
            <>
              <button
                onClick={handleExportToUSB}
                disabled={!usbConnected || !selectedUSBPath || exportingUSB || tests.length === 0}
                style={{
                  padding: '8px 16px',
                  backgroundColor: (usbConnected && selectedUSBPath && !exportingUSB && tests.length > 0) ? colors.success : colors.grey,
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: (!usbConnected || !selectedUSBPath || exportingUSB || tests.length === 0) ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  opacity: (!usbConnected || !selectedUSBPath || exportingUSB || tests.length === 0) ? 0.6 : 1,
                }}
                title={
                  !usbConnected 
                    ? t('history.noUSBDevice') 
                    : tests.length === 0
                      ? t('history.noTestRecords')
                      : t('history.exportToUSB')
                }
              >
                {exportingUSB ? '⏳ Exporting...' : '💾 Export to USB'}
              </button>

              <button
                onClick={handleExportToExcel}
                disabled={!usbConnected || !selectedUSBPath || exportingExcel || tests.length === 0}
                style={{
                  padding: '8px 16px',
                  backgroundColor: (usbConnected && selectedUSBPath && !exportingExcel && tests.length > 0) ? colors.primary : colors.grey,
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: (!usbConnected || !selectedUSBPath || exportingExcel || tests.length === 0) ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  opacity: (!usbConnected || !selectedUSBPath || exportingExcel || tests.length === 0) ? 0.6 : 1,
                }}
                title={
                  !usbConnected 
                    ? t('history.noUSBDevice') 
                    : tests.length === 0
                      ? t('history.noTestRecords')
                      : t('history.exportToExcelUSB')
                }
              >
                {exportingExcel ? '⏳ Exporting...' : '📊 Export to Excel (USB)'}
              </button>
            </>
          )}
          
          <button
            onClick={handleApplyFilters}
            style={{
              padding: '8px 16px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              fontSize: '14px',
            }}
          >
            Apply Filters
          </button>
          <button
            onClick={handleClearFilters}
            style={{
              padding: '8px 16px',
              backgroundColor: colors.grey,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              cursor: 'pointer',
              fontSize: '14px',
            }}
          >
            Clear Filters
          </button>
        </div>
      </div>
      </div>

      {/* Scrollable Content Area */}
      <style>{`
        @keyframes pulse {
          0%, 100% { background-color: #FFF9C4; }
          50% { background-color: #FFE082; }
        }
        #test-row-${highlightedTestId} {
          animation: pulse 2s ease-in-out 3;
        }
      `}</style>
      <div 
        ref={historyScrollRef}
        className="scrollable-vertical" 
        style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', minHeight: 0, paddingRight: '25px', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' as any }}
      >
      {/* Test Records Table */}
      {loading && tests.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px' }}>
          <p style={{ color: colors.textSecondary }}>Loading test history...</p>
        </div>
      ) : tests.length === 0 ? (
        <div
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '40px',
            textAlign: 'center',
            border: `1px solid ${colors.border}`,
          }}
        >
          <p style={{ color: colors.textSecondary }}>No test records found</p>
        </div>
      ) : (
        <div
          className="history-view-table"
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '20px',
            border: `1px solid ${colors.border}`,
            overflowX: 'auto',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, minWidth: '1000px' }}>
            <thead>
              <tr style={{ backgroundColor: '#f5f5f5', borderBottom: `2px solid ${colors.border}` }}>
                <th style={{ padding: '16px 14px', textAlign: 'left', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Date & Time
                </th>
                <th style={{ padding: '16px 14px', textAlign: 'left', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Test ID
                </th>
                <th style={{ padding: '16px 14px', textAlign: 'left', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Operator ID
                </th>
                <th style={{ padding: '16px 14px', textAlign: 'left', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Operator Username
                </th>
                <th style={{ padding: '16px 14px', textAlign: 'left', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Reference
                </th>
                <th style={{ padding: '16px 14px', textAlign: 'left', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Test Mode
                </th>
                <th style={{ padding: '16px 14px', textAlign: 'center', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Duration
                </th>
                <th style={{ padding: '16px 14px', textAlign: 'center', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Result
                </th>
                {/* Hide "Chambers" column header when chamber_count is 1 */}
                {CHAMBER_COUNT !== 1 && (
                  <th style={{ padding: '16px 14px', textAlign: 'center', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                    Chambers
                  </th>
                )}
                <th style={{ padding: '16px 14px', textAlign: 'right', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {tests.map((test, index) => {
                const enabledChambers = Array.isArray(test.chambers)
                  ? test.chambers.filter((c) => c.enabled).length
                  : 0

                const isHighlighted = highlightedTestId === test.id
                const isEven = index % 2 === 0
                return (
                  <tr 
                    key={test.id} 
                    id={`test-row-${test.id}`}
                    style={{ 
                      backgroundColor: isHighlighted 
                        ? '#FFF9C4' 
                        : isEven 
                          ? colors.white 
                          : '#fafafa',
                      borderBottom: `1px solid ${colors.border}`,
                      transition: 'background-color 0.2s ease, transform 0.1s ease',
                      cursor: 'default',
                    }}
                    onMouseEnter={(e) => {
                      if (!isHighlighted) {
                        e.currentTarget.style.backgroundColor = '#f0f7ff'
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isHighlighted) {
                        e.currentTarget.style.backgroundColor = isEven ? colors.white : '#fafafa'
                      }
                    }}
                    ref={(el) => {
                      // Auto-scroll to highlighted test
                      if (isHighlighted && el) {
                        setTimeout(() => {
                          // Use improved scrollIntoView that finds the correct scrollable parent
                          const scrollableParent = el.closest('.scrollable-vertical') as HTMLElement || 
                                                 el.closest('.scrollable-container') as HTMLElement ||
                                                 el.parentElement
                          if (scrollableParent && (scrollableParent.scrollHeight > scrollableParent.clientHeight)) {
                            const parentRect = scrollableParent.getBoundingClientRect()
                            const elementRect = el.getBoundingClientRect()
                            const scrollTop = scrollableParent.scrollTop + 
                                             (elementRect.top - parentRect.top) + 
                                             (elementRect.height / 2) - 
                                             (parentRect.height / 2)
                            scrollableParent.scrollTo({ top: Math.max(0, scrollTop), behavior: 'smooth' })
                          } else {
                            el.scrollIntoView({ behavior: 'smooth', block: 'center' })
                          }
                        }, 300)
                      }
                    }}
                  >
                    <td style={{ padding: '14px', color: colors.text, fontSize: '15px', fontWeight: isHighlighted ? '500' : 'normal' }}>
                      {isHighlighted && <span style={{ color: '#FF6B00', fontWeight: '600', marginRight: '8px', fontSize: '14px' }}>● NEW</span>}
                      {new Date(test.timestamp).toLocaleString()}
                    </td>
                    <td style={{ padding: '14px', color: colors.text, fontSize: '15px' }}>
                      {test.id}
                    </td>
                    <td style={{ padding: '14px', color: colors.text, fontSize: '15px' }}>
                      {(() => {
                        const operatorId = test.operator_id_number || test.operator_id || ''
                        // Normalize 'current_user' to 'N/A'
                        if (operatorId === 'current_user' || operatorId === 'N/A' || !operatorId) {
                          return <span style={{ color: colors.textSecondary }}>N/A</span>
                        }
                        return operatorId
                      })()}
                    </td>
                    <td style={{ padding: '14px', color: colors.text, fontSize: '15px' }}>
                      {test.operator_name || <span style={{ color: colors.textSecondary }}>N/A</span>}
                    </td>
                    <td style={{ padding: '14px', color: colors.text, fontSize: '15px' }}>
                      {test.reference || <span style={{ color: colors.textSecondary }}>N/A</span>}
                    </td>
                    <td style={{ padding: '14px', color: colors.text, fontSize: '15px', textTransform: 'capitalize' }}>
                      {test.test_mode || <span style={{ color: colors.textSecondary }}>N/A</span>}
                    </td>
                    <td style={{ padding: '14px', color: colors.text, fontSize: '15px', textAlign: 'center' }}>
                      {test.test_duration}s
                    </td>
                    <td style={{ padding: '14px', textAlign: 'center' }}>
                      <span
                        style={{
                          padding: '6px 12px',
                          borderRadius: '6px',
                          fontSize: '14px',
                          fontWeight: '600',
                          display: 'inline-block',
                          backgroundColor: test.overall_result ? '#DFF0D8' : '#F2DEDE',
                          color: test.overall_result ? colors.success : colors.error,
                          border: `1px solid ${test.overall_result ? '#C3E6CB' : '#E8C5C5'}`,
                        }}
                      >
                        {test.overall_result ? 'PASS' : 'FAIL'}
                      </span>
                    </td>
                    {/* Hide "Chambers" column when chamber_count is 1 */}
                    {CHAMBER_COUNT !== 1 && (
                      <td style={{ padding: '14px', color: colors.text, fontSize: '15px', textAlign: 'center' }}>
                        {enabledChambers} active
                      </td>
                    )}
                    <td style={{ padding: '14px', textAlign: 'right' }}>
                      <button
                        onClick={() => handleViewDetails(test.id)}
                        style={{
                          padding: '8px 16px',
                          backgroundColor: colors.primary,
                          color: 'white',
                          border: 'none',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          fontSize: '14px',
                          fontWeight: '500',
                          transition: 'background-color 0.2s ease, transform 0.1s ease',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = '#0056b3'
                          e.currentTarget.style.transform = 'translateY(-1px)'
                          e.currentTarget.style.boxShadow = '0 2px 5px rgba(0,0,0,0.15)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = colors.primary
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.1)'
                        }}
                      >
                        View
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          {/* Pagination */}
          {total > (filters.limit || 50) && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px' }}>
              <p style={{ color: colors.textSecondary, fontSize: '14px' }}>
                Showing {(filters.offset || 0) + 1} to {Math.min((filters.offset || 0) + (filters.limit || 50), total)} of {total}
              </p>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  onClick={() => setFilters({ ...filters, offset: Math.max(0, (filters.offset || 0) - (filters.limit || 50)) })}
                  disabled={(filters.offset || 0) === 0}
                  style={{
                    padding: '8px 16px',
                    backgroundColor: colors.grey,
                    color: colors.text,
                    border: `1px solid ${colors.border}`,
                    borderRadius: '6px',
                    cursor: (filters.offset || 0) === 0 ? 'not-allowed' : 'pointer',
                    opacity: (filters.offset || 0) === 0 ? 0.6 : 1,
                  }}
                >
                  Previous
                </button>
                <button
                  onClick={() => setFilters({ ...filters, offset: (filters.offset || 0) + (filters.limit || 50) })}
                  disabled={(filters.offset || 0) + (filters.limit || 50) >= total}
                  style={{
                    padding: '8px 16px',
                    backgroundColor: colors.primary,
                    color: 'white',
                    border: 'none',
                    borderRadius: '6px',
                    cursor: (filters.offset || 0) + (filters.limit || 50) >= total ? 'not-allowed' : 'pointer',
                    opacity: (filters.offset || 0) + (filters.limit || 50) >= total ? 0.6 : 1,
                  }}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      </div>

      {/* Test Details Dialog */}
      {selectedTest && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
          onClick={() => setSelectedTest(null)}
        >
          <div
            className="history-view-modal scrollable-vertical"
            style={{
              backgroundColor: colors.white,
              borderRadius: '12px',
              padding: '32px',
              maxWidth: '1000px',
              maxHeight: '90vh',
              overflowY: 'auto',
              width: '90%',
              boxShadow: '0 10px 40px rgba(0, 0, 0, 0.2)',
              border: `2px solid ${colors.border}`,
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch' as any,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', paddingBottom: '20px', borderBottom: `2px solid ${colors.border}` }}>
              <div>
                <h3 style={{ fontSize: '28px', fontWeight: 'bold', color: colors.text, margin: 0, marginBottom: '5px' }}>Test Details</h3>
                <p style={{ fontSize: '14px', color: colors.textSecondary, margin: 0 }}>Test ID: {selectedTest.id}</p>
              </div>
              <button
                onClick={() => setSelectedTest(null)}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.grey,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '16px',
                  fontWeight: '500',
                  transition: 'background-color 0.2s',
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#e0e0e0'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = colors.grey}
              >
                Close
              </button>
            </div>

            {/* Test Information Card */}
            <div
              style={{
                backgroundColor: colors.grey,
                borderRadius: '10px',
                padding: '24px',
                marginBottom: '24px',
              }}
            >
              <h4 style={{ fontSize: '18px', fontWeight: 'bold', marginBottom: '20px', color: colors.text }}>Test Information</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '20px' }}>
                <div>
                  <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Date & Time</strong>
                  <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500' }}>
                    {new Date(selectedTest.timestamp).toLocaleString()}
                  </p>
                </div>
                <div>
                  <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Operator</strong>
                  <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500' }}>
                    {selectedTest.operator_id_number || selectedTest.operator_id 
                      ? `${selectedTest.operator_id_number || selectedTest.operator_id}${selectedTest.operator_name ? ` (${selectedTest.operator_name})` : ''}`
                      : 'N/A'}
                  </p>
                </div>
                <div>
                  <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Reference</strong>
                  <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500' }}>{selectedTest.reference || 'N/A'}</p>
                </div>
                <div>
                  <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Barcode</strong>
                  <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500' }}>{selectedTest.barcode || 'N/A'}</p>
                </div>
                <div>
                  <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Test Mode</strong>
                  <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500', textTransform: 'capitalize' }}>
                    {selectedTest.test_mode || 'N/A'}
                  </p>
                </div>
                <div>
                  <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Duration</strong>
                  <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500' }}>{selectedTest.test_duration}s</p>
                </div>
                <div>
                  <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Overall Result</strong>
                  <span
                    style={{
                      padding: '8px 16px',
                      borderRadius: '8px',
                      fontSize: '16px',
                      fontWeight: 'bold',
                      display: 'inline-block',
                      backgroundColor: selectedTest.overall_result ? '#DFF0D8' : '#F2DEDE',
                      color: selectedTest.overall_result ? colors.success : colors.error,
                    }}
                  >
                    {selectedTest.overall_result ? 'PASS' : 'FAIL'}
                  </span>
                </div>
                {/* Override Information - Show if override was applied */}
                {(() => {
                  // Check if override exists - counter_override can be 0 or 1 (number), so check explicitly
                  const hasOverride = Boolean(selectedTest.counter_override) || Boolean(selectedTest.override_reason) || Boolean(selectedTest.quality_override?.applied);
                  if (!hasOverride) return null;
                  
                  return (
                    <>
                      <div>
                        <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Counter Override</strong>
                        <span
                          style={{
                            padding: '6px 12px',
                            borderRadius: '6px',
                            fontSize: '14px',
                            fontWeight: 'bold',
                            display: 'inline-block',
                            backgroundColor: '#FFF3E0',
                            color: '#E65100',
                          }}
                        >
                          Applied
                        </span>
                      </div>
                      {/* Quality User - Always show if override exists and we have the info */}
                      {(selectedTest.quality_override?.quality_user || selectedTest.quality_override?.quality_user_id) ? (
                        <div>
                          <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Quality User</strong>
                          <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500' }}>
                            {selectedTest.quality_override.quality_user || selectedTest.quality_override.quality_user_id || 'N/A'}
                          </p>
                        </div>
                      ) : null}
                      {/* Override Timestamp */}
                      {selectedTest.quality_override?.override_timestamp ? (
                        <div>
                          <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Override Applied At</strong>
                          <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500' }}>
                            {new Date(selectedTest.quality_override.override_timestamp).toLocaleString()}
                          </p>
                        </div>
                      ) : null}
                      {selectedTest.quality_override?.error_code ? (
                        <div>
                          <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Error Code</strong>
                          <span
                            style={{
                              padding: '6px 12px',
                              borderRadius: '6px',
                              fontSize: '14px',
                              fontWeight: 'bold',
                              display: 'inline-block',
                              backgroundColor: '#FFF3E0',
                              color: '#E65100',
                            }}
                          >
                            {selectedTest.quality_override.error_code}
                          </span>
                        </div>
                      ) : null}
                      {(selectedTest.quality_override?.reason || selectedTest.override_reason) ? (
                        <div style={{ gridColumn: '1 / -1' }}>
                          <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Override Reason</strong>
                          <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500', lineHeight: '1.5' }}>
                            {selectedTest.quality_override?.reason || selectedTest.override_reason}
                          </p>
                        </div>
                      ) : null}
                    </>
                  );
                })()}
              </div>
            </div>

            {/* Chamber Results */}
            <div>
              <h4
                style={{
                  fontSize: '20px',
                  fontWeight: 'bold',
                  marginBottom: '16px',
                  color: colors.text,
                }}
              >
                Chamber Results
              </h4>
              <div
                style={{
                  backgroundColor: colors.white,
                  border: `2px solid ${colors.border}`,
                  borderRadius: '10px',
                  overflow: 'hidden',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ backgroundColor: colors.grey }}>
                      {/* Hide "Chamber" column header when chamber_count is 1 */}
                      {CHAMBER_COUNT !== 1 && (
                        <th style={{ padding: '14px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px', borderBottom: `2px solid ${colors.border}` }}>
                          Chamber
                        </th>
                      )}
                      <th style={{ padding: '14px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px', borderBottom: `2px solid ${colors.border}` }}>
                        Status
                      </th>
                      <th style={{ padding: '14px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px', borderBottom: `2px solid ${colors.border}` }}>
                        Target
                      </th>
                      <th style={{ padding: '14px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px', borderBottom: `2px solid ${colors.border}` }}>
                        Threshold
                      </th>
                      <th style={{ padding: '14px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px', borderBottom: `2px solid ${colors.border}` }}>
                        Initial
                      </th>
                      <th style={{ padding: '14px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px', borderBottom: `2px solid ${colors.border}` }}>
                        Final
                      </th>
                      <th style={{ padding: '14px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px', borderBottom: `2px solid ${colors.border}` }}>
                        Average
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedTest.chambers ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={CHAMBER_COUNT === 1 ? 6 : 7} style={{ padding: '24px', textAlign: 'center', color: colors.textSecondary, fontSize: '16px' }}>
                          No chamber data available for this test
                        </td>
                      </tr>
                    ) : (
                      (selectedTest.chambers ?? []).map((chamber, idx, chamberArray) => (
                        <tr
                          key={idx}
                          style={{
                            borderBottom: idx < chamberArray.length - 1 ? `1px solid ${colors.border}` : 'none',
                            backgroundColor: idx % 2 === 0 ? colors.white : '#fafafa',
                          }}
                        >
                          {/* Hide "Chamber" column when chamber_count is 1 */}
                          {CHAMBER_COUNT !== 1 && (
                            <td style={{ padding: '14px', color: colors.text, fontWeight: 'bold', fontSize: '16px' }}>
                              {(() => {
                                // CRITICAL: chamber.chamber from database is already 1-based (1, 2, 3)
                                // Do NOT add 1 - use it directly
                                const chamberNum = chamber?.chamber ?? chamber?.chamber_number ?? (idx + 1)
                                return `Chamber ${chamberNum}`
                              })()}
                            </td>
                          )}
                          <td style={{ padding: '14px' }}>
                            {chamber?.enabled ? (
                              <span
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  fontSize: '14px',
                                  fontWeight: 'bold',
                                  backgroundColor: colors.success,
                                  color: 'white',
                                }}
                              >
                                Enabled
                              </span>
                            ) : (
                              <span
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  fontSize: '14px',
                                  fontWeight: 'bold',
                                  backgroundColor: colors.grey,
                                  color: colors.textSecondary,
                                }}
                              >
                                Disabled
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '14px', color: colors.text, fontSize: '16px' }}>
                            {chamber?.pressure_target !== undefined && chamber?.pressure_target !== null
                              ? `${Number(chamber.pressure_target).toFixed(1)} mbar`
                              : 'N/A'}
                          </td>
                          <td style={{ padding: '14px', color: colors.text, fontSize: '16px' }}>
                            {chamber?.pressure_threshold !== undefined && chamber?.pressure_threshold !== null
                              ? `${Number(chamber.pressure_threshold).toFixed(1)} mbar`
                              : 'N/A'}
                          </td>
                          <td style={{ padding: '14px', color: colors.text, fontSize: '16px', fontWeight: '500' }}>
                            {chamber?.initial_pressure !== undefined && chamber?.initial_pressure !== null
                              ? `${Number(chamber.initial_pressure).toFixed(2)} mbar`
                              : 'N/A'}
                          </td>
                          <td style={{ padding: '14px' }}>
                            {chamber?.enabled ? (
                              // CRITICAL: Only show FAIL if result is explicitly false
                              // If result is null/undefined, show N/A (empty) - chamber didn't fail but test was stopped
                              chamber?.result === false ? (
                                <span
                                  style={{
                                    padding: '6px 12px',
                                    borderRadius: '6px',
                                    fontSize: '16px',
                                    fontWeight: 'bold',
                                    backgroundColor: '#F2DEDE',
                                    color: colors.error,
                                  }}
                                >
                                  FAIL
                                </span>
                              ) : chamber?.result === true ? (
                                <span
                                  style={{
                                    padding: '6px 12px',
                                    borderRadius: '6px',
                                    fontSize: '16px',
                                    fontWeight: 'bold',
                                    backgroundColor: '#DFF0D8',
                                    color: colors.success,
                                  }}
                                >
                                  PASS
                                </span>
                              ) : (
                                // result is null or undefined - show empty/N/A
                                <span style={{ color: colors.textSecondary, fontSize: '16px' }}>N/A</span>
                              )
                            ) : (
                              <span style={{ color: colors.textSecondary, fontSize: '16px' }}>N/A</span>
                            )}
                          </td>
                          <td style={{ padding: '14px', color: colors.text, fontSize: '16px', fontWeight: '500' }}>
                            {chamber?.average_pressure !== undefined && chamber?.average_pressure !== null
                              ? `${Number(chamber.average_pressure).toFixed(2)} mbar`
                              : 'N/A'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
