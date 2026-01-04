import { useState, useEffect } from 'react'
import { historyApi, type TestRecord, type HistoryFilters } from '../../../services/historyApi'
import { colors } from '../../../lib/colors'
import { usbService, type USBDevice, type ExportFilters } from '../../../services/usbService'
import { CHAMBER_COUNT } from '../../../constants/chamberCount'
import { useScrollable } from '../../../hooks/useScrollable'

export default function HistorySection() {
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
  const [resultFilter, setResultFilter] = useState<'PASS' | 'FAIL' | ''>('')
  const [usbConnected, setUsbConnected] = useState(false)
  const [usbDevices, setUsbDevices] = useState<USBDevice[]>([])
  const [selectedUSBPath, setSelectedUSBPath] = useState<string | null>(null)
  const [exportingUSB, setExportingUSB] = useState(false)
  const [exportSuccess, setExportSuccess] = useState<string | null>(null)

  // Setup scrollable containers
  const tableScrollRef = useScrollable({
    direction: 'horizontal',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: false,
      enableHorizontalSwipe: true,
    }
  })

  const detailDialogScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  useEffect(() => {
    // chamber_count now comes from build-time constant (CHAMBER_COUNT)
    loadHistory()
    
    // Solution 1.3: Initialize USB service and explicitly check status
    // Hotplug events handle real-time updates, polling is fallback only
    usbService.initialize()
    
    // Subscribe to USB status changes
    // Since we removed immediate callback with cached status, we must call checkStatus() explicitly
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
    
    // Start monitoring (sets up event listeners)
    usbService.startMonitoring(30000) // Fallback polling every 30 seconds (hotplug handles real-time)
    
    // Solution 1.3: Explicitly check status after subscribing to get fresh status
    // This ensures we don't use stale cached status from previous pages
    usbService.checkStatus().catch(() => {
      // Errors are already handled and logged by USB service
    })
    
    return () => {
      unsubscribe()
      usbService.stopMonitoring()
    }
  }, [filters])

  const loadHistory = async () => {
    try {
      setLoading(true)
      setError(null)
      const response = await historyApi.getTestHistory(filters)
      setTests(response.tests)
      setTotal(response.total)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load test history')
    } finally {
      setLoading(false)
    }
  }

  const handleDateFilterChange = (value: string) => {
    setDateFilter(value)
    const now = new Date()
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
      result: (resultFilter || undefined) as 'PASS' | 'FAIL' | undefined,
      offset: 0,
    })
  }

  const handleClearFilters = () => {
    setReferenceFilter('')
    setOperatorFilter('')
    setResultFilter('')
    setDateFilter('all')
    setFilters({
      limit: 50,
      offset: 0,
    })
  }


  const handleExportToUSB = async () => {
    if (!usbConnected || !selectedUSBPath) {
      setError('No USB device available. Please insert a USB drive.')
      return
    }

    try {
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

      await usbService.exportTestHistory(exportFilters, selectedUSBPath)
      
      setExportSuccess('Successfully exported Test History to USB')
      setTimeout(() => setExportSuccess(null), 5000)
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to export to USB'
      setError(errorMessage)
    } finally {
      setExportingUSB(false)
    }
  }

  const handleViewDetails = async (testId: number) => {
    try {
      const test = await historyApi.getTestDetails(testId.toString())
      setSelectedTest(test)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load test details')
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
            placeholder="Filter by reference ID"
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
            placeholder="Filter by operator ID"
            style={{
              padding: '8px 12px',
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              fontSize: '14px',
              minWidth: '150px',
            }}
          />

          <label style={{ color: colors.text, fontWeight: 'bold', minWidth: '100px' }}>Result:</label>
          <select
            value={resultFilter}
            onChange={(e) => setResultFilter(e.target.value as 'PASS' | 'FAIL' | '')}
            style={{
              padding: '8px 12px',
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              fontSize: '14px',
              minWidth: '150px',
            }}
          >
            <option value="">All Results</option>
            <option value="pass">Pass</option>
            <option value="fail">Fail</option>
          </select>
        </div>

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: '10px' }}>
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

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            {/* USB Status */}
            {usbConnected && usbDevices.length > 0 && (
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
            
            <button
              onClick={handleExportToUSB}
              disabled={!usbConnected || !selectedUSBPath || exportingUSB || loading || tests.length === 0}
              style={{
                padding: '8px 16px',
                backgroundColor: usbConnected && selectedUSBPath ? colors.success : colors.grey,
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: !usbConnected || !selectedUSBPath || exportingUSB || loading || tests.length === 0 ? 'not-allowed' : 'pointer',
                fontSize: '14px',
                opacity: !usbConnected || !selectedUSBPath || exportingUSB || loading || tests.length === 0 ? 0.6 : 1,
              }}
            >
              {exportingUSB ? '⏳ Exporting...' : '💾 Export to USB'}
            </button>
          </div>
        </div>
      </div>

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
          ref={tableScrollRef}
          className="history-section-table scrollable-horizontal"
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '20px',
            paddingRight: '10px',
            border: `1px solid ${colors.border}`,
            overflowX: 'auto',
            overflowY: 'hidden',
            minWidth: 0,
            touchAction: 'pan-x',
            WebkitOverflowScrolling: 'touch' as any,
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, minWidth: '950px' }}>
            <thead>
              <tr style={{ backgroundColor: '#f5f5f5', borderBottom: `2px solid ${colors.border}` }}>
                <th style={{ padding: '16px 14px', textAlign: 'left', color: colors.text, fontWeight: '600', fontSize: '15px', letterSpacing: '0.3px', borderBottom: `2px solid ${colors.border}` }}>
                  Date & Time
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

                const isEven = index % 2 === 0
                return (
                  <tr 
                    key={test.id} 
                    style={{ 
                      backgroundColor: isEven ? colors.white : '#fafafa',
                      borderBottom: `1px solid ${colors.border}`,
                      transition: 'background-color 0.2s ease, transform 0.1s ease',
                      cursor: 'default',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = '#f0f7ff'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = isEven ? colors.white : '#fafafa'
                    }}
                  >
                    <td style={{ padding: '14px', color: colors.text, fontSize: '15px' }}>
                      {new Date(test.timestamp).toLocaleString()}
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
                        View Details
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

      {/* Test Details Modal */}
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
            ref={detailDialogScrollRef}
            className="scrollable-vertical"
            style={{
              backgroundColor: colors.white,
              borderRadius: '12px',
              padding: '32px',
              paddingRight: '10px',
              maxWidth: '1000px',
              maxHeight: '90vh',
              overflowY: 'auto',
              overflowX: 'hidden',
              width: '90%',
              minHeight: 0,
              boxShadow: '0 10px 40px rgba(0, 0, 0, 0.2)',
              border: `2px solid ${colors.border}`,
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch' as any,
            }}
            onClick={(e) => e.stopPropagation()}
          >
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

            {/* Test Information */}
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
                {(selectedTest.counter_override || selectedTest.override_reason || selectedTest.quality_override) && (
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
                    {selectedTest.quality_override?.error_code && (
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
                    )}
                    {selectedTest.quality_override?.quality_user && (
                      <div>
                        <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Quality User</strong>
                        <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500' }}>
                          {selectedTest.quality_override.quality_user}
                        </p>
                      </div>
                    )}
                    {(selectedTest.quality_override?.reason || selectedTest.override_reason) && (
                      <div style={{ gridColumn: '1 / -1' }}>
                        <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Override Reason</strong>
                        <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500', lineHeight: '1.5' }}>
                          {selectedTest.quality_override?.reason || selectedTest.override_reason}
                        </p>
                      </div>
                    )}
                  </>
                )}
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
                      <th style={{ padding: '14px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px', borderBottom: `2px solid ${colors.border}` }}>
                        Result
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedTest.chambers ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={CHAMBER_COUNT === 1 ? 7 : 8} style={{ padding: '24px', textAlign: 'center', color: colors.textSecondary, fontSize: '16px' }}>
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
                            {chamber?.final_pressure !== undefined && chamber?.final_pressure !== null
                              ? `${Number(chamber.final_pressure).toFixed(2)} mbar`
                              : 'N/A'}
                          </td>
                          <td style={{ padding: '14px' }}>
                            {chamber?.enabled ? (
                              <span
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  fontSize: '16px',
                                  fontWeight: 'bold',
                                  backgroundColor: chamber?.result ? '#DFF0D8' : '#F2DEDE',
                                  color: chamber?.result ? colors.success : colors.error,
                                }}
                              >
                                {chamber?.result ? 'PASS' : 'FAIL'}
                              </span>
                            ) : (
                              <span style={{ color: colors.textSecondary, fontSize: '16px' }}>N/A</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

            {/* Quality Override Details */}
            {(selectedTest.override_reason || selectedTest.counter_override || selectedTest.quality_override) && (
              <div
                style={{
                  marginTop: '24px',
                  backgroundColor: '#E3F2FD',
                  border: `2px solid ${colors.primary}60`,
                  borderRadius: '10px',
                  padding: '24px',
                }}
              >
                <h4
                  style={{
                    fontSize: '20px',
                    fontWeight: 'bold',
                    marginBottom: '16px',
                    color: colors.primary,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <span style={{ fontSize: '24px' }}>🔐</span>
                  Quality Override Details
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '20px' }}>
                  <div>
                    <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Override Applied</strong>
                    <span
                      style={{
                        padding: '6px 12px',
                        borderRadius: '6px',
                        fontSize: '14px',
                        fontWeight: 'bold',
                        backgroundColor: colors.primary,
                        color: 'white',
                      }}
                    >
                      YES
                    </span>
                  </div>
                  {selectedTest.quality_override?.error_code && (
                    <div>
                      <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Error Code</strong>
                      <span
                        style={{
                          padding: '6px 12px',
                          borderRadius: '6px',
                          fontSize: '14px',
                          fontWeight: 'bold',
                          backgroundColor: '#FFF3E0',
                          color: '#E65100',
                        }}
                      >
                        {selectedTest.quality_override.error_code}
                      </span>
                    </div>
                  )}
                  {selectedTest.quality_override?.quality_user && (
                    <div>
                      <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Quality User</strong>
                      <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500' }}>
                        {selectedTest.quality_override.quality_user}
                      </p>
                    </div>
                  )}
                  {(selectedTest.quality_override?.reason || selectedTest.override_reason) && (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Override Reason</strong>
                      <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500', lineHeight: '1.5' }}>
                        {selectedTest.quality_override?.reason || selectedTest.override_reason}
                      </p>
                    </div>
                  )}
                  {selectedTest.quality_override?.comment && (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Comment</strong>
                      <p style={{ color: colors.text, fontSize: '16px', margin: 0, fontWeight: '500', lineHeight: '1.5' }}>
                        {selectedTest.quality_override.comment}
                      </p>
                    </div>
                  )}
                  {selectedTest.counter_override && (
                    <div>
                      <strong style={{ color: colors.textSecondary, fontSize: '13px', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Counter Override</strong>
                      <span
                        style={{
                          padding: '6px 12px',
                          borderRadius: '6px',
                          fontSize: '14px',
                          fontWeight: 'bold',
                          backgroundColor: '#FFF3E0',
                          color: '#E65100',
                        }}
                      >
                        Applied
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

              {/* Failure Reasons */}
              {(selectedTest.chambers ?? []).some((c: any) => c?.failure_reason) && (
                <div style={{ marginTop: '20px', padding: '16px', backgroundColor: '#FFF3CD', borderRadius: '8px', border: '1px solid #FFC107' }}>
                  <h5 style={{ fontSize: '16px', fontWeight: 'bold', marginBottom: '12px', color: '#856404' }}>Failure Details</h5>
                  {(selectedTest.chambers ?? []).map((chamber: any, idx: number) => {
                    if (chamber?.failure_reason) {
                      return (
                        <div key={idx} style={{ marginBottom: '8px', fontSize: '15px', color: '#856404' }}>
                          {(() => {
                            // When chamber_count is 1, don't show "Chamber" label at all
                            const isSingleChamber = CHAMBER_COUNT === 1
                            if (isSingleChamber) {
                              return <>{chamber.failure_reason}</> // Just show failure reason without "Chamber" label
                            }
                            // CRITICAL: chamber.chamber from database is already 1-based (1, 2, 3)
                            // Do NOT add 1 - use it directly
                            const chamberNum = chamber?.chamber ?? chamber?.chamber_number ?? (idx + 1)
                            return (
                              <>
                                <strong>Chamber {chamberNum}:</strong> {chamber.failure_reason}
                              </>
                            )
                          })()}
                        </div>
                      );
                    }
                    return null;
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
