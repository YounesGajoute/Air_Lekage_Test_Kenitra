import { useState, useEffect, useCallback, useMemo } from 'react'
import type React from 'react'
import { useTranslation } from 'react-i18next'
import { errorHistoryApi, type ErrorHistoryRecord, type ErrorHistoryFilters } from '../../services/errorHistoryApi'
import { settingsApi } from '../../services/settingsApi'
import { colors } from '../../lib/colors'
import { X, ChevronDown, ChevronUp } from 'lucide-react'
import { useScrollable } from '../../hooks/useScrollable'

export default function ErrorHistoryView() {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [errors, setErrors] = useState<ErrorHistoryRecord[]>([])
  const [total, setTotal] = useState(0)
  const [selectedError, setSelectedError] = useState<ErrorHistoryRecord | null>(null)
  const [errorConfig, setErrorConfig] = useState<any>(null)
  const [filters, setFilters] = useState<ErrorHistoryFilters>({
    limit: 50,
    offset: 0,
  })
  const [searchQuery, _setSearchQuery] = useState<string>('') // Search functionality ready but not yet connected to UI
  const [expandedSections, setExpandedSections] = useState<{
    basic: boolean
    testContext: boolean
    description: boolean
    causes: boolean
  }>({
    basic: true,
    testContext: true,
    description: true,
    causes: true,
  })

  // Load error config on mount
  useEffect(() => {
    settingsApi.getErrorConfig().then(setErrorConfig).catch(console.error)
  }, [])

  useEffect(() => {
    loadErrorHistory()
  }, [filters])

  const loadErrorHistory = async () => {
    try {
      setLoading(true)
      setError(null)
      
      // Validate filters before making request
      const validatedFilters: ErrorHistoryFilters = {
        limit: Math.max(1, Math.min(filters.limit || 50, 1000)),
        offset: Math.max(0, filters.offset || 0),
      }
      
      if (filters.severity) {
        const validSeverities = ['low', 'medium', 'high', 'critical']
        if (validSeverities.includes(filters.severity.toLowerCase())) {
          validatedFilters.severity = filters.severity.toLowerCase()
        }
      }
      
      if (filters.phase) {
        validatedFilters.phase = filters.phase
      }
      
      if (filters.chamber_number !== undefined && filters.chamber_number !== null) {
        const chamberNum = Number(filters.chamber_number)
        if (!isNaN(chamberNum) && chamberNum > 0) {
          validatedFilters.chamber_number = chamberNum
        }
      }
      
      if (filters.start_date) {
        validatedFilters.start_date = filters.start_date
      }
      
      if (filters.end_date) {
        validatedFilters.end_date = filters.end_date
      }
      
      const response = await errorHistoryApi.getErrorHistory(validatedFilters)
      
      // Validate response
      if (!response || typeof response !== 'object') {
        throw new Error(t('errorHistory.invalidResponse'))
      }
      
      // Ensure errors is an array
      const errorsArray = Array.isArray(response.errors) ? response.errors : []
      const totalCount = typeof response.total === 'number' ? response.total : 0
      
      setErrors(errorsArray)
      setTotal(totalCount)
      
      // Log warning if response structure is unexpected
      if (!Array.isArray(response.errors)) {
        console.warn('[ErrorHistoryView] Unexpected response structure:', response)
      }
    } catch (err: any) {
      const errorMessage = err instanceof Error ? err.message : t('errorHistory.failedToLoad')
      setError(errorMessage)
      console.error('[ErrorHistoryView] Error loading error history:', err)
      
      // Set empty state on error
      setErrors([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }


  // Removed unused handleClearFilters - filters are managed directly via setFilters


  // Filter errors by search query
  const filteredErrors = useMemo(() => {
    if (!searchQuery.trim()) return errors
    
    const query = searchQuery.toLowerCase()
    return errors.filter(err => 
      err.error_message?.toLowerCase().includes(query) ||
      err.error_code?.toLowerCase().includes(query) ||
      err.error_type?.toLowerCase().includes(query)
    )
  }, [errors, searchQuery])



  // Helper function to find error definition from config - memoized callback
  const findErrorInConfig = useCallback((errorMessage: string): any => {
    if (!errorConfig || !errorMessage) return null
    
    const lowerMessage = errorMessage.toLowerCase()
    const categories = errorConfig.error_config?.error_categories as any
    
    if (!categories) return null
    
    // Search through all error categories
    for (const category of Object.values(categories) as any[]) {
      if (!category?.errors) continue
      
      for (const [errorKey, errorDef] of Object.entries(category.errors) as [string, any][]) {
        // Priority 1: Match by match_patterns if available (most specific)
        if (errorDef?.match_patterns && Array.isArray(errorDef.match_patterns)) {
          for (const pattern of errorDef.match_patterns) {
            if (lowerMessage.includes(pattern.toLowerCase())) {
              return errorDef
            }
          }
        }
        
        // Priority 2: Match by error key name (e.g., FILL_TIMEOUT matches "fill timeout")
        const errorKeyLower = errorKey.toLowerCase().replace(/_/g, ' ')
        if (lowerMessage.includes(errorKeyLower)) {
          return errorDef
        }
        
        // Priority 3: Match by error message
        const messageLower = errorDef?.message?.toLowerCase() || ''
        if (messageLower && lowerMessage.includes(messageLower)) {
          return errorDef
        }
        
        // Priority 4: Match by code (e.g., TEST_001)
        if (errorDef?.code && lowerMessage.includes(errorDef.code.toLowerCase())) {
          return errorDef
        }
        
        // Priority 5: Match phase errors
        if (lowerMessage.includes('phase error')) {
          const phaseMatch = lowerMessage.match(/(fill|regulation|stabilization|testing|emptying)\s+phase\s+error/)
          if (phaseMatch) {
            const phase = phaseMatch[1]
            const errorPhase = errorKey.replace(/_PHASE_ERROR/i, '').replace(/_VALVE_CONTROL_ERROR/i, '').toLowerCase()
            if (errorPhase.includes(phase) || phase.includes(errorPhase)) {
              return errorDef
            }
          }
        }
        
        // Priority 6: Match valve control errors
        if (errorKey.includes('VALVE_CONTROL_ERROR') && (lowerMessage.includes('valve control error') || lowerMessage.includes('valve error'))) {
          return errorDef
        }
        
        // Priority 7: Match specific error patterns
        if (errorKey === 'FILL_TIMEOUT' && (lowerMessage.includes('fill timeout') || lowerMessage.includes('fill timeout exceeded'))) {
          return errorDef
        }
        if (errorKey === 'REGULATION_TIMEOUT' && (lowerMessage.includes('regulation timeout') || lowerMessage.includes('regulation timeout exceeded'))) {
          return errorDef
        }
        if (errorKey === 'STABILITY_FAILURE' && (lowerMessage.includes('stability variation') || lowerMessage.includes('stability failure'))) {
          return errorDef
        }
        if (errorKey === 'STABILITY_CHECK_ERROR' && lowerMessage.includes('stability check error')) {
          return errorDef
        }
        if (errorKey === 'PRESSURE_BELOW_THRESHOLD' && lowerMessage.includes('pressure below threshold')) {
          return errorDef
        }
        
        // Priority 8: Match hardware initialization errors
        if (errorKey === 'GPIO_INIT_FAILED' && (lowerMessage.includes('gpio') && lowerMessage.includes('initialization'))) {
          return errorDef
        }
        if (errorKey === 'PRESSURE_SENSOR_INIT_FAILED' && (lowerMessage.includes('pressure sensor') && lowerMessage.includes('initialization'))) {
          return errorDef
        }
        if (errorKey === 'COMMUNICATION_IO_MODULE_INIT_FAILED' && (lowerMessage.includes('uart') || lowerMessage.includes('arduino') || lowerMessage.includes('io module')) && lowerMessage.includes('initialization')) {
          return errorDef
        }
        if ((errorKey === 'ETHERCAT_INIT_FAILED' || errorKey === 'ETHERCAT_CONNECTION_FAILED' || errorKey === 'ETHERCAT_OPERATIONAL_ERROR') && lowerMessage.includes('ethercat')) {
          return errorDef
        }
      }
    }
    
    return null
  }, [errorConfig])

  // Parse error details for enhanced display using error config - memoized
  const parseErrorDetails = useCallback((errorRecord: ErrorHistoryRecord): { title: string; description: string; possibleCauses: string[]; troubleshooting: string[] } => {
    if (!errorRecord.error_message) {
      return { title: 'Error', description: '', possibleCauses: [], troubleshooting: [] }
    }
    
    // First, try to find error definition using error_code from database (most reliable)
    // If error_code is available, search by code first
    let errorDef: any = null
    if (errorRecord.error_code && errorConfig) {
      const categories = errorConfig.error_config?.error_categories as any
      if (categories) {
        for (const category of Object.values(categories) as any[]) {
          if (!category?.errors) continue
          for (const [, errorDefCandidate] of Object.entries(category.errors) as [string, any][]) {
            if (errorDefCandidate?.code === errorRecord.error_code) {
              errorDef = errorDefCandidate
              break
            }
          }
          if (errorDef) break
        }
      }
    }
    
    // If not found by code, try to find by error message
    if (!errorDef) {
      errorDef = findErrorInConfig(errorRecord.error_message)
    }
    if (errorDef) {
      // Extract information from error message
      const message = errorRecord.error_message
      const chamberMatch = message.match(/chamber\s+(\d+)/i) || 
                          message.match(/chambers?[:\s]+([\d,\s]+)/i) ||
                          message.match(/for chambers?[:\s]+([\d,\s]+)/i)
      const chamberNum = chamberMatch ? chamberMatch[1].trim() : null
      
      const timeoutMatch = message.match(/\((\d+)s\)/i) || message.match(/(\d+)s\s+for/i) || message.match(/timeout[:\s]+(\d+)/i)
      const timeoutSeconds = timeoutMatch ? timeoutMatch[1] : null
      
      const variationMatch = message.match(/variation\s+([\d.]+)\s+mbar/i) || 
                            message.match(/([\d.]+)\s+mbar\s*>/i)
      const variation = variationMatch ? variationMatch[1] : null
      
      const thresholdMatch = message.match(/>\s*([\d.]+)\s+mbar/i) || 
                            message.match(/threshold[:\s]+([\d.]+)/i)
      const threshold = thresholdMatch ? thresholdMatch[1] : null
      
      const pressureBelowMatch = message.match(/\(([\d.]+)\s*<\s*([\d.]+)\)/i)
      const currentPressure = pressureBelowMatch ? pressureBelowMatch[1] : null
      const thresholdPressure = pressureBelowMatch ? pressureBelowMatch[2] : null
      
      // Build title from error config
      let title = errorDef.message || 'Error'
      if (errorDef.display_message_format) {
        let formattedTitle = errorDef.display_message_format
        if (chamberNum) formattedTitle = formattedTitle.replace(/{chamber}/g, chamberNum)
        if (timeoutSeconds) formattedTitle = formattedTitle.replace(/{timeout}/g, timeoutSeconds)
        if (variation) formattedTitle = formattedTitle.replace(/{variation}/g, variation)
        if (threshold || thresholdPressure) formattedTitle = formattedTitle.replace(/{threshold}/g, threshold || thresholdPressure || '')
        if (currentPressure) formattedTitle = formattedTitle.replace(/{current}/g, currentPressure)
        if (chamberNum) formattedTitle = formattedTitle.replace(/{chambers}/g, chamberNum)
        formattedTitle = formattedTitle.replace(/{error_details}/g, message)
        title = formattedTitle
      }
      
      // Build description
      let description = errorDef.description || errorRecord.error_message
      if (chamberNum) description = description.replace(/{chamber}/g, chamberNum)
      if (timeoutSeconds) description = description.replace(/{timeout}/g, timeoutSeconds)
      if (variation) description = description.replace(/{variation}/g, variation)
      if (threshold || thresholdPressure) description = description.replace(/{threshold}/g, threshold || thresholdPressure || '')
      if (currentPressure) description = description.replace(/{current}/g, currentPressure)
      if (chamberNum) description = description.replace(/{chambers}/g, chamberNum)
      
      return {
        title,
        description,
        possibleCauses: errorDef.possible_causes || [],
        troubleshooting: errorDef.troubleshooting || [],
      }
    }
    
    // Fallback if no config match
    return {
      title: errorRecord.error_type || 'Error',
      description: errorRecord.error_message,
      possibleCauses: [],
      troubleshooting: [],
    }
  }, [findErrorInConfig])

  const getSeverityColor = (severity: string | null): string => {
    switch (severity) {
      case 'critical':
        return '#dc2626'
      case 'high':
        return '#ea580c'
      case 'medium':
        return '#f59e0b'
      case 'low':
        return '#3b82f6'
      default:
        return '#6b7280'
    }
  }

  const getSeverityBgColor = (severity: string | null): string => {
    switch (severity) {
      case 'critical':
        return '#fee2e2'
      case 'high':
        return '#fed7aa'
      case 'medium':
        return '#fef3c7'
      case 'low':
        return '#dbeafe'
      default:
        return '#f3f4f6'
    }
  }

  const formatTimestamp = (timestamp: string): string => {
    const date = new Date(timestamp)
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  }

  // Setup scrollable container with gesture support
  const errorHistoryScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  // Setup scrollable container for nested table (horizontal scrolling)
  const tableScrollRef = useScrollable({
    direction: 'horizontal',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: false,
      enableHorizontalSwipe: true,
    }
  })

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
      {/* Header and Messages - Fixed at top */}
      <div style={{ flexShrink: 0, marginBottom: '20px' }}>
        <h2 style={{ 
          fontSize: '28px', 
          fontWeight: 'bold', 
          marginBottom: '24px',
          color: colors.text,
          fontFamily: 'Arial, sans-serif',
        }}>
          Error History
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
      </div>

      {/* Scrollable Content Area */}
      <div 
        ref={errorHistoryScrollRef}
        className="scrollable-vertical" 
        style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', minHeight: 0, paddingRight: '10px', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' as any }}
      >
      {/* Error Records Table */}
      {loading && errors.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px' }}>
          <p style={{ color: colors.textSecondary }}>Loading error history...</p>
        </div>
      ) : errors.length === 0 ? (
        <div
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '40px',
            textAlign: 'center',
            border: `1px solid ${colors.border}`,
          }}
        >
          <p style={{ color: colors.textSecondary }}>No error records found</p>
        </div>
      ) : (
        <>

          <div
            ref={tableScrollRef}
            className="scrollable-horizontal"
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
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '1000px' }}>
              <thead>
                <tr style={{ backgroundColor: colors.grey, borderBottom: `2px solid ${colors.border}` }}>
                    <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px' }}>
                      Date & Time
                    </th>
                    <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px' }}>
                      Error Code
                    </th>
                    <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px' }}>
                      Error Message
                    </th>
                    <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px' }}>
                      Severity
                    </th>
                    <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px' }}>
                      Phase
                    </th>
                    <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '16px' }}>
                      Chamber
                    </th>
                    <th style={{ padding: '12px', textAlign: 'right', color: colors.text, fontWeight: 'bold', fontSize: '16px' }}>
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredErrors.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '60px', textAlign: 'center', color: colors.textSecondary }}>
                        <div style={{ fontSize: '16px', marginBottom: '8px' }}>No errors found</div>
                        <div style={{ fontSize: '14px' }}>
                          No errors match the current filters
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredErrors.map((err) => {
                      const errorDetails = parseErrorDetails(err)
                      return (
                        <tr
                          key={err.id}
                          style={{
                            borderBottom: `1px solid ${colors.border}`,
                          }}
                        >
                          <td style={{ padding: '12px', color: colors.text, fontSize: '16px' }}>
                            {formatTimestamp(err.timestamp)}
                          </td>
                          <td style={{ padding: '12px', color: colors.text, fontSize: '16px', fontFamily: 'monospace' }}>
                            {err.error_code || 'N/A'}
                          </td>
                          <td style={{ 
                            padding: '12px', 
                            color: colors.text, 
                            fontSize: '16px',
                            maxWidth: '400px',
                          }}>
                            <div style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}>
                              {errorDetails.title || err.error_message}
                            </div>
                          </td>
                          <td style={{ padding: '12px' }}>
                            {err.severity && (
                              <span
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '4px',
                                  fontSize: '16px',
                                  fontWeight: 'bold',
                                  backgroundColor: getSeverityBgColor(err.severity),
                                  color: getSeverityColor(err.severity),
                                }}
                              >
                                {err.severity.toUpperCase()}
                              </span>
                            )}
                            {!err.severity && <span style={{ color: colors.text, fontSize: '16px' }}>N/A</span>}
                          </td>
                          <td style={{ padding: '12px', color: colors.text, fontSize: '16px' }}>
                            {err.phase || 'N/A'}
                          </td>
                          <td style={{ padding: '12px', color: colors.text, fontSize: '16px' }}>
                            {err.chamber_number ? `Chamber ${err.chamber_number}` : 'N/A'}
                          </td>
                          <td style={{ padding: '12px', textAlign: 'right' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
                              {err.test_id && (
                                <span
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: '4px',
                                    fontSize: '12px',
                                    backgroundColor: '#e0f2fe',
                                    color: '#0369a1',
                                    fontWeight: 500,
                                  }}
                                  title={`Error occurred during test #${err.test_id}`}
                                >
                                  Test #{err.test_id}
                                </span>
                              )}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedError(err)
                                }}
                                style={{
                                  padding: '6px 12px',
                                  backgroundColor: colors.primary,
                                  color: 'white',
                                  border: 'none',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  fontSize: '16px',
                                }}
                              >
                                View
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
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
        </>
      )}
      </div>

      {/* Error Details Dialog */}
      {selectedError && (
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
            padding: '20px',
          }}
          onClick={() => setSelectedError(null)}
        >
          <div
            style={{
              backgroundColor: colors.white,
              borderRadius: '12px',
              padding: '32px',
              maxWidth: '900px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              border: `1px solid ${colors.border}`,
              boxShadow: '0 8px 32px rgba(0,0,0,0.2)',
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch' as any,
            }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ 
            display: 'flex', 
            justifyContent: 'space-between', 
            alignItems: 'center', 
            marginBottom: '24px',
            paddingBottom: '16px',
            borderBottom: `2px solid ${colors.border}`,
          }}>
            <h2 style={{ fontSize: '24px', fontWeight: 'bold', color: colors.text, margin: 0 }}>
              Error Details
            </h2>
            <button
              onClick={() => {
                setSelectedError(null)
                // Reset expanded sections when dialog closes
                setExpandedSections({
                  basic: true,
                  testContext: true,
                  description: true,
                  causes: true,
                })
              }}
              style={{
                padding: '8px',
                backgroundColor: 'transparent',
                color: colors.text,
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                transition: 'background-color 0.2s',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = colors.grey
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent'
              }}
            >
              <X size={20} />
            </button>
          </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {(() => {
                const errorDetails = parseErrorDetails(selectedError)
                
                // Helper function to create expandable section
                const ExpandableSection = ({ 
                  title, 
                  sectionKey, 
                  children, 
                  defaultExpanded = true 
                }: { 
                  title: string
                  sectionKey: keyof typeof expandedSections
                  children: React.ReactNode
                  defaultExpanded?: boolean
                }) => {
                  const isExpanded = expandedSections[sectionKey] ?? defaultExpanded
                  
                  return (
                    <div style={{
                      border: `1px solid ${colors.border}`,
                      borderRadius: '8px',
                      overflow: 'hidden',
                    }}>
                      <button
                        onClick={() => setExpandedSections(prev => ({
                          ...prev,
                          [sectionKey]: !prev[sectionKey]
                        }))}
                        style={{
                          width: '100%',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '16px',
                          backgroundColor: colors.background,
                          border: 'none',
                          cursor: 'pointer',
                          textAlign: 'left',
                          transition: 'background-color 0.2s',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = colors.grey
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = colors.background
                        }}
                      >
                        <span style={{ 
                          fontSize: '16px', 
                          fontWeight: 600, 
                          color: colors.text 
                        }}>
                          {title}
                        </span>
                        {isExpanded ? (
                          <ChevronUp size={20} color={colors.text} />
                        ) : (
                          <ChevronDown size={20} color={colors.text} />
                        )}
                      </button>
                      {isExpanded && (
                        <div style={{ padding: '20px', backgroundColor: colors.white }}>
                          {children}
                        </div>
                      )}
                    </div>
                  )
                }
                
                return (
                  <>
                    {/* Basic Information Section */}
                    <ExpandableSection title="Basic Information" sectionKey="basic">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        <div style={{
                          padding: '16px',
                          backgroundColor: getSeverityBgColor(selectedError.severity),
                          borderRadius: '8px',
                          border: `1px solid ${getSeverityColor(selectedError.severity)}`,
                        }}>
                          <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '4px' }}>
                            SEVERITY
                          </div>
                          <div style={{ fontSize: '18px', fontWeight: 'bold', color: getSeverityColor(selectedError.severity) }}>
                            {selectedError.severity ? selectedError.severity.toUpperCase() : 'UNKNOWN'}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                            TIMESTAMP
                          </div>
                          <div style={{ color: colors.text, fontSize: '14px' }}>
                            {formatTimestamp(selectedError.timestamp)}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                            ERROR CODE
                          </div>
                          <div style={{ 
                            color: colors.text, 
                            fontSize: '14px',
                            fontFamily: 'monospace',
                            padding: '12px',
                            backgroundColor: colors.background,
                            borderRadius: '6px',
                          }}>
                            {selectedError.error_code || '-'}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                            ERROR TITLE
                          </div>
                          <div style={{ 
                            color: colors.text, 
                            fontSize: '16px', 
                            fontWeight: 500,
                            padding: '12px', 
                            backgroundColor: colors.background, 
                            borderRadius: '6px',
                          }}>
                            {errorDetails.title}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                            ERROR MESSAGE
                          </div>
                          <div style={{ 
                            color: colors.text, 
                            fontSize: '14px',
                            padding: '12px', 
                            backgroundColor: colors.background, 
                            borderRadius: '6px',
                            whiteSpace: 'pre-wrap',
                          }}>
                            {selectedError.error_message}
                          </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                          {selectedError.phase && (
                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                                PHASE
                              </div>
                              <div style={{ color: colors.text, fontSize: '14px' }}>
                                {selectedError.phase}
                              </div>
                            </div>
                          )}

                          {selectedError.chamber_number && (
                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                                CHAMBER
                              </div>
                              <div style={{ color: colors.text, fontSize: '14px' }}>
                                Chamber {selectedError.chamber_number}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </ExpandableSection>

                    {/* Test Context Section - Show when error occurred during a test */}
                    {(selectedError.test_id || selectedError.test_timestamp || selectedError.test_mode || selectedError.operator_id || selectedError.reference_id) && (
                      <ExpandableSection title="Test Context" sectionKey="testContext">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                          {selectedError.test_id && (
                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                                TEST ID
                              </div>
                              <div style={{ 
                                color: colors.text, 
                                fontSize: '14px',
                                fontFamily: 'monospace',
                                padding: '12px',
                                backgroundColor: colors.background,
                                borderRadius: '6px',
                              }}>
                                #{selectedError.test_id}
                              </div>
                            </div>
                          )}

                          {selectedError.test_timestamp && (
                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                                TEST TIMESTAMP
                              </div>
                              <div style={{ color: colors.text, fontSize: '14px' }}>
                                {formatTimestamp(selectedError.test_timestamp)}
                              </div>
                            </div>
                          )}

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                            {selectedError.test_mode && (
                              <div>
                                <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                                  TEST MODE
                                </div>
                                <div style={{ color: colors.text, fontSize: '14px' }}>
                                  {selectedError.test_mode.charAt(0).toUpperCase() + selectedError.test_mode.slice(1)}
                                </div>
                              </div>
                            )}

                            {selectedError.operator_username && (
                              <div>
                                <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                                  OPERATOR
                                </div>
                                <div style={{ color: colors.text, fontSize: '14px' }}>
                                  {selectedError.operator_username}
                                  {selectedError.operator_id && (
                                    <span style={{ color: colors.textSecondary, fontSize: '12px', marginLeft: '8px' }}>
                                      ({selectedError.operator_id})
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>

                          {(selectedError.reference_id || selectedError.barcode) && (
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                              {selectedError.reference_id && (
                                <div>
                                  <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                                    REFERENCE ID
                                  </div>
                                  <div style={{ 
                                    color: colors.text, 
                                    fontSize: '14px',
                                    fontFamily: 'monospace',
                                    padding: '12px',
                                    backgroundColor: colors.background,
                                    borderRadius: '6px',
                                  }}>
                                    {selectedError.reference_id}
                                  </div>
                                </div>
                              )}

                              {selectedError.barcode && (
                                <div>
                                  <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                                    BARCODE
                                  </div>
                                  <div style={{ 
                                    color: colors.text, 
                                    fontSize: '14px',
                                    fontFamily: 'monospace',
                                    padding: '12px',
                                    backgroundColor: colors.background,
                                    borderRadius: '6px',
                                  }}>
                                    {selectedError.barcode}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {selectedError.details && (
                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, color: colors.textSecondary, marginBottom: '8px' }}>
                                ADDITIONAL DETAILS
                              </div>
                              <div style={{ 
                                color: colors.text, 
                                fontSize: '14px',
                                padding: '12px',
                                backgroundColor: colors.background,
                                borderRadius: '6px',
                                whiteSpace: 'pre-wrap',
                              }}>
                                {selectedError.details}
                              </div>
                            </div>
                          )}
                        </div>
                      </ExpandableSection>
                    )}

                    {/* Description Section */}
                    {errorDetails.description && (
                      <ExpandableSection title="Description" sectionKey="description">
                        <div style={{ 
                          color: colors.text, 
                          fontSize: '14px',
                          lineHeight: '1.6',
                        }}>
                          {errorDetails.description}
                        </div>
                      </ExpandableSection>
                    )}

                    {/* Possible Causes Section */}
                    {errorDetails.possibleCauses.length > 0 && (
                      <ExpandableSection title={`Possible Causes (${errorDetails.possibleCauses.length})`} sectionKey="causes">
                        <ul style={{ 
                          color: colors.text, 
                          fontSize: '14px',
                          paddingLeft: '24px',
                          lineHeight: '1.8',
                          margin: 0,
                        }}>
                          {errorDetails.possibleCauses.map((cause, idx) => (
                            <li key={idx} style={{ marginBottom: '8px' }}>{cause}</li>
                          ))}
                        </ul>
                      </ExpandableSection>
                    )}
                  </>
                )
              })()}
            </div>
          </div>
        </div>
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
