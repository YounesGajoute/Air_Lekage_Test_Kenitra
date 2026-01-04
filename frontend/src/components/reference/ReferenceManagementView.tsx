import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Download, Pencil, Trash2 } from 'lucide-react'
import { referenceApi } from '../../services/referenceApi'
import { settingsApi } from '../../services/settingsApi'
import { cacheService } from '../../services/cacheService'
import { colors } from '../../lib/colors'
import { NumericKeypad } from '../ui/NumericKeypad'
import { useAuth } from '../../hooks/useAuth'
import type { Reference, ReferenceCreateRequest, ChamberConfig } from '../../types/reference.types'
import { Switch } from '../ui/Switch'
import { ipcClient } from '../../services/ipcClient'
import { USBExportButton, USBImportButton } from '../usb'
import { CHAMBER_COUNT } from '../../constants/chamberCount'
import { useScrollable } from '../../hooks/useScrollable'

export default function ReferenceManagementView() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { user } = useAuth()
  // Initialize with cached data if available for instant display
  // This allows the page to render immediately with cached data
  const [references, setReferences] = useState<Reference[]>(() => {
    // Load from cache immediately for instant display
    const cached = cacheService.get<Reference[]>(cacheService.KEYS.REFERENCES_LIST)
    return cached || []
  })
  const [loading, setLoading] = useState(() => {
    // Only show loading if we don't have cached data
    // If cache exists (even if empty array), we can show the page immediately
    const cached = cacheService.get<Reference[]>(cacheService.KEYS.REFERENCES_LIST)
    return cached === null // Only show loading if cache doesn't exist (not just empty)
  })
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [selectedReference, setSelectedReference] = useState<Reference | null>(null)
  const [showEditDialog, setShowEditDialog] = useState(false)
  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [filterText, setFilterText] = useState('')
  const isAdmin = user?.role === 'ADMIN'
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [referenceToDelete, setReferenceToDelete] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    // chamber_count now comes from build-time constant (CHAMBER_COUNT) - no need to load system settings
    // Load references - if cache exists, this will be fast
    // If no cache, it will fetch from API and update
    loadReferences()
    
    // Listen for reference update events to refresh list
    const handleReferenceUpdate = () => {
      loadReferences()
    }
    
    window.addEventListener('referenceUpdated', handleReferenceUpdate)
    
    return () => {
      window.removeEventListener('referenceUpdated', handleReferenceUpdate)
    }
  }, [])


  const loadReferences = async () => {
    try {
      // Check if we have cached data - if not, show loading
      const cached = cacheService.get<Reference[]>(cacheService.KEYS.REFERENCES_LIST)
      if (cached === null) {
        setLoading(true)
      }
      setError(null)
      
      // This will return cached data immediately if available, or fetch from API
      // The API call uses request deduplication to prevent duplicate calls
      const refs = await referenceApi.getAllReferences()
      setReferences(refs)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('reference.failedToLoad'))
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = () => {
    setSelectedReference(null)
    setShowCreateDialog(true)
  }

  const handleEdit = async (reference: Reference) => {
    try {
      // Load full reference from database to ensure test_duration and chamber settings are loaded
      const fullReference = await referenceApi.getReference(reference.id)
      if (fullReference) {
        setSelectedReference(fullReference)
        setShowEditDialog(true)
      } else {
        setError(`Failed to load reference: ${reference.id}`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reference')
    }
  }

  const handleLoad = async (reference: Reference) => {
    try {
      // Check current test mode before loading reference
      const systemSettings = await settingsApi.getSystemSettings()
      if (systemSettings.test_mode === 'manual') {
        setError(`Cannot load reference in Manual mode. Please change the Test Mode to Reference or Sequential in Settings.`)
        setSuccess(null)
        return
      }
      
      // Save reference ID to localStorage for main view to use
      localStorage.setItem('lastReferenceId', reference.id)
      setSuccess(`Reference "${reference.id}" loaded successfully`)
      setError(null)
      // Navigate immediately for smooth user experience
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('reference.failedToLoadSingle'))
      setSuccess(null)
    }
  }

  const handleDelete = (referenceId: string) => {
    setReferenceToDelete(referenceId)
    setShowDeleteDialog(true)
  }

  const handleDeleteConfirm = async () => {
    if (!referenceToDelete) return

    try {
      setDeleting(true)
      setError(null)
      await referenceApi.deleteReference(referenceToDelete)
      setSuccess(`Reference "${referenceToDelete}" deleted successfully`)
      setShowDeleteDialog(false)
      setReferenceToDelete(null)
      loadReferences()
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('reference.failedToDelete'))
      setShowDeleteDialog(false)
      setReferenceToDelete(null)
    } finally {
      setDeleting(false)
    }
  }

  const handleSave = async (referenceData: ReferenceCreateRequest) => {
    try {
      setError(null)
      setSuccess(null)
      
      if (selectedReference) {
        await referenceApi.updateReference(selectedReference.id, referenceData)
        setSuccess(`Reference "${referenceData.id}" updated successfully`)
      } else {
        await referenceApi.createReference(referenceData)
        setSuccess(`Reference "${referenceData.id}" created successfully`)
      }
      setShowEditDialog(false)
      setShowCreateDialog(false)
      loadReferences()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('reference.failedToSave'))
    }
  }

  /**
   * Properly escape CSV value
   * Handles commas, quotes, and newlines
   */
  const escapeCSVValue = (value: any): string => {
    if (value === null || value === undefined) {
      return ''
    }
    
    const stringValue = String(value)
    
    // If value contains comma, quote, or newline, wrap in quotes and escape internal quotes
    if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n') || stringValue.includes('\r')) {
      return `"${stringValue.replace(/"/g, '""')}"`
    }
    
    return stringValue
  }

  const handleExportToUSB = async (usbPath: string) => {
    if (references.length === 0) {
      throw new Error(t('reference.noReferencesToExport'))
    }

    // Generate CSV content (same as handleExportToCSV)
    const csvRows: string[] = [
      'Reference ID,Name,Test Duration,Chamber,Enabled,Target Pressure,Threshold Pressure,Tolerance'
    ]
    
    // Use build-time chamber_count constant for filtering (1-based: 1 to CHAMBER_COUNT)
    references.forEach((ref) => {
      const testDuration = ref.test_duration || 90
      const chambers = (ref.chambers || []).filter(ch => ch.chamber >= 1 && ch.chamber <= CHAMBER_COUNT) // Filter by chamber_count (1-based)
      
      if (chambers.length === 0) {
        // Export default values when no chambers configured
        const row = [
          escapeCSVValue(ref.id),
          escapeCSVValue(ref.name || ''),
          escapeCSVValue(testDuration),
          escapeCSVValue(1), // 1-based: chamber 1
          escapeCSVValue(false), // Default to disabled
          escapeCSVValue(0),
          escapeCSVValue(0),
          escapeCSVValue(0)
        ]
        csvRows.push(row.join(','))
      } else {
        chambers.forEach((chamber) => {
          // Export actual enabled state - CHAMBER_COUNT only controls display, not enable/disable state
          const row = [
            escapeCSVValue(ref.id),
            escapeCSVValue(ref.name || ''),
            escapeCSVValue(testDuration),
            escapeCSVValue(chamber.chamber), // 1-based: 1, 2, 3
            escapeCSVValue(chamber.enabled),
            escapeCSVValue(chamber.target_pressure),
            escapeCSVValue(chamber.pressure_threshold),
            escapeCSVValue(chamber.pressure_tolerance)
          ]
          csvRows.push(row.join(','))
        })
      }
    })
    
    const csvContent = csvRows.join('\n')
    const BOM = '\uFEFF'
    const csvWithBOM = BOM + csvContent
    
    let timestamp: string
    try {
      const response = await settingsApi.getSystemTime()
      if (response.current_time) {
        timestamp = new Date(response.current_time).toISOString().replace(/[:.]/g, '-').slice(0, -5)
      } else {
        timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
      }
    } catch (err) {
      console.warn('Failed to get RTC time for export filename, using system time:', err)
      timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
    }

    const systemSettings = await settingsApi.getSystemSettings()
    const serialNumber = systemSettings.serial_number || ''
    const filename = serialNumber 
      ? `References_${serialNumber}_${timestamp}.csv`
      : `References_${timestamp}.csv`
    
    // Export to USB via IPC
    const response = await ipcClient.exportToUSB(usbPath, csvWithBOM, filename)
    
    if (!response.success) {
      throw new Error(response.message || t('reference.failedToExportUSB'))
    }
    
    setSuccess(`Successfully exported ${references.length} references to USB`)
    setTimeout(() => setSuccess(null), 5000)
  }

  const handleImportFromUSB = async (_filePath: string, _fileName: string, content: string) => {
    // Process the CSV content from USB
    await processCSVContent(content)
  }

  const processCSVContent = async (text: string) => {
    try {
      setError(null)
      setSuccess(null)
      
      // Use build-time chamber_count constant for validation
      
      // Remove BOM if present
      if (text.charCodeAt(0) === 0xFEFF) {
        text = text.slice(1)
      }
      
      const lines = text.split(/\r?\n/).filter(line => line.trim())
      
      if (lines.length < 2) {
        setError(t('reference.csvMustHaveHeader'))
        return
      }
      
      /**
       * Parse CSV line properly handling quoted fields
       */
      const parseCSVLine = (line: string): string[] => {
        const values: string[] = []
        let current = ''
        let inQuotes = false
        
        for (let i = 0; i < line.length; i++) {
          const char = line[i]
          
          if (char === '"') {
            if (inQuotes && line[i + 1] === '"') {
              // Escaped quote
              current += '"'
              i++ // Skip next quote
            } else {
              // Toggle quote state
              inQuotes = !inQuotes
            }
          } else if (char === ',' && !inQuotes) {
            // End of field
            values.push(current.trim())
            current = ''
          } else {
            current += char
          }
        }
        
        // Add last field
        values.push(current.trim())
        return values
      }
      
      // Parse headers
      const headers = parseCSVLine(lines[0]).map(h => h.trim())
      
      // Expected headers: Reference ID, Name, Test Duration, Chamber, Enabled, Target Pressure, Threshold Pressure, Tolerance
      const idIndex = headers.findIndex(h => h.toLowerCase().includes('reference id') || h.toLowerCase() === 'id')
      const nameIndex = headers.findIndex(h => h.toLowerCase() === 'name')
      const durationIndex = headers.findIndex(h => h.toLowerCase().includes('test duration') || h.toLowerCase().includes('duration'))
      const chamberIndex = headers.findIndex(h => h.toLowerCase() === 'chamber')
      const enabledIndex = headers.findIndex(h => h.toLowerCase() === 'enabled')
      const targetIndex = headers.findIndex(h => h.toLowerCase().includes('target'))
      const thresholdIndex = headers.findIndex(h => h.toLowerCase().includes('threshold'))
      const toleranceIndex = headers.findIndex(h => h.toLowerCase() === 'tolerance')
      
      if (idIndex === -1) {
        setError(t('reference.csvMustHaveReferenceId'))
        return
      }
      
      // Group rows by reference ID
      const referenceMap = new Map<string, { name: string; test_duration: number; chambers: ChamberConfig[] }>()
      
      for (let i = 1; i < lines.length; i++) {
        const values = parseCSVLine(lines[i])
        const refId = values[idIndex]?.trim()
        
        if (!refId) continue
        
        if (!referenceMap.has(refId)) {
          const name = nameIndex >= 0 ? values[nameIndex] || '' : ''
          const duration = durationIndex >= 0 ? parseInt(values[durationIndex]) || 90 : 90
          referenceMap.set(refId, { name, test_duration: duration, chambers: [] })
        }
        
        const ref = referenceMap.get(refId)!
        const chamberNum = chamberIndex >= 0 ? parseInt(values[chamberIndex] || '1', 10) || 1 : 1
        
        // Validate chamber number against configured chamber_count (1-based: 1 to CHAMBER_COUNT)
        if (chamberNum < 1 || chamberNum > CHAMBER_COUNT) {
          // Skip chambers beyond configured count
          console.warn(`Skipping chamber ${chamberNum} for reference ${refId} - exceeds configured chamber_count (${CHAMBER_COUNT}). Valid range: 1 to ${CHAMBER_COUNT}`)
          continue
        }
        
        const enabledValue = enabledIndex >= 0 ? values[enabledIndex]?.toLowerCase().trim() : 'false'
        const enabled = enabledValue === 'true' || enabledValue === '1' || enabledValue === 'yes'
        // Respect CSV enabled value - CHAMBER_COUNT only controls display, not enable/disable state
        
        const target = targetIndex >= 0 ? parseFloat(values[targetIndex] || '0') || 0 : 0
        const threshold = thresholdIndex >= 0 ? parseFloat(values[thresholdIndex] || '0') || 0 : 0
        const tolerance = toleranceIndex >= 0 ? parseFloat(values[toleranceIndex] || '0') || 0 : 0
        
        ref.chambers.push({
          chamber: chamberNum, // Now 1-based (1, 2, 3) instead of 0-based
          enabled,
          target_pressure: target,
          pressure_threshold: threshold,
          pressure_tolerance: tolerance,
        })
      }
      
      // Create/update references
      let successCount = 0
      let errorCount = 0
      
      for (const [refId, refData] of referenceMap.entries()) {
        try {
          // Use chambers as-is - CHAMBER_COUNT only controls display, not enable/disable state
          const processedChambers = refData.chambers
          
          // Check if reference exists
          const existing = await referenceApi.getReference(refId)
          
          if (existing) {
            // Update existing reference
            await referenceApi.updateReference(refId, {
              id: refId,
              name: refData.name,
              chambers: processedChambers,
              test_duration: refData.test_duration,
            })
          } else {
            // Create new reference
            await referenceApi.createReference({
              id: refId,
              name: refData.name,
              chambers: processedChambers,
              test_duration: refData.test_duration,
            })
          }
          successCount++
        } catch (err) {
          console.error(`Error importing reference ${refId}:`, err)
          errorCount++
        }
      }
      
      // Reload references
      await loadReferences()
      
      if (errorCount === 0) {
        setSuccess(`Successfully imported ${successCount} reference(s) from CSV`)
      } else {
        setSuccess(`Imported ${successCount} reference(s), ${errorCount} error(s)`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('reference.failedToImportCSV'))
    }
  }

  const filteredReferences = references.filter((ref) => {
    // Safety check: ensure id exists and is a string
    const id = ref?.id;
    if (!id || typeof id !== 'string') {
      return false;
    }
    return id.toLowerCase().includes(filterText.toLowerCase());
  })

  // Setup scrollable container with gesture support
  const referenceScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  // Setup scrollable container for nested table (both directions)
  const tableScrollRef = useScrollable({
    direction: 'both',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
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
      <div style={{ flexShrink: 0, marginBottom: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <h2
          style={{
            fontSize: '35px',
            fontWeight: 'bold',
            color: colors.text,
            fontFamily: 'Arial, sans-serif',
          }}
        >
          Reference Management
        </h2>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          {isAdmin && (
            <>
              <USBImportButton
                onImport={handleImportFromUSB}
                fileExtension=".csv"
                title="Import References from USB"
                label="Import from USB"
                disabled={!isAdmin}
                buttonStyle={{ fontSize: '18px' }}
              />
              <USBExportButton
                onExport={handleExportToUSB}
                disabled={!isAdmin}
                additionalDisabledCondition={references.length === 0}
                label="Export to USB"
                loadingLabel="Exporting..."
                successMessage={`Successfully exported ${references.length} references to USB`}
                onSuccess={(msg) => setSuccess(msg)}
                onError={(msg) => setError(msg)}
                style={{ fontSize: '18px' }}
              />
            </>
          )}
          <button
            onClick={handleCreate}
            style={{
              padding: '10px 20px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              fontSize: '14px',
              fontWeight: 'bold',
            }}
          >
            + Add Reference
          </button>
        </div>
        </div>
      </div>

      <div 
        ref={referenceScrollRef}
        className="scrollable-vertical" 
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', paddingRight: '10px', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' as any }}
      >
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

      {/* Filter */}
      <div
        style={{
          backgroundColor: colors.white,
          borderRadius: '8px',
          padding: '20px',
          marginBottom: '20px',
          border: `1px solid ${colors.border}`,
        }}
      >
        <div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
          <label style={{ color: colors.text, fontWeight: 'bold' }}>Filter:</label>
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Search by Reference ID..."
            style={{
              flex: 1,
              padding: '8px 12px',
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              fontSize: '14px',
            }}
          />
          <button
            onClick={loadReferences}
            disabled={loading}
            style={{
              padding: '8px 16px',
              backgroundColor: colors.grey,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              cursor: loading ? 'not-allowed' : 'pointer',
              fontSize: '14px',
            }}
          >
            🔄 Refresh
          </button>
        </div>
      </div>


      {/* References Table */}
      {loading && references.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px' }}>
          <p style={{ color: colors.textSecondary }}>Loading references...</p>
        </div>
      ) : filteredReferences.length === 0 ? (
        <div
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '40px',
            textAlign: 'center',
            border: `1px solid ${colors.border}`,
          }}
        >
          <p style={{ color: colors.textSecondary }}>
            {filterText ? 'No references match your filter' : 'No references found'}
          </p>
        </div>
      ) : (
        <div
          ref={tableScrollRef}
          className="scrollable-both"
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '20px',
            paddingRight: '10px',
            paddingBottom: '25px',
            border: `1px solid ${colors.border}`,
            overflowX: 'auto',
            overflowY: 'auto',
            minHeight: 0,
            touchAction: 'pan-x pan-y',
            WebkitOverflowScrolling: 'touch' as any,
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '1000px' }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${colors.border}` }}>
                <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold' }}>
                  Reference ID
                </th>
                    {/* Hide "Chambers" column header when chamber_count is 1 */}
                {CHAMBER_COUNT !== 1 && (
                  <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold' }}>
                    Chambers
                  </th>
                )}
                <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold' }}>
                  Created
                </th>
                <th style={{ padding: '12px', textAlign: 'right', color: colors.text, fontWeight: 'bold' }}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredReferences.map((ref) => {
                const enabledChambers = ref.chambers?.filter((c) => c.enabled) || []
                const chamberCount = enabledChambers.length

                return (
                  <tr key={ref.id} style={{ borderBottom: `1px solid ${colors.border}` }}>
                    <td style={{ padding: '12px', color: colors.text, fontWeight: 'bold' }}>{ref.id}</td>
                    {/* Hide "Chambers" column when chamber_count is 1 */}
                    {CHAMBER_COUNT !== 1 && (
                      <td style={{ padding: '12px', color: colors.text }}>
                        {chamberCount > 0 ? (
                          <span
                            style={{
                              padding: '4px 8px',
                              borderRadius: '4px',
                              fontSize: '15px',
                              backgroundColor: colors.statusBg,
                              color: colors.text,
                            }}
                          >
                            {chamberCount} active
                          </span>
                        ) : (
                          <span style={{ color: colors.textSecondary }}>No active chambers</span>
                        )}
                      </td>
                    )}
                    <td style={{ padding: '12px', color: colors.text }}>
                      {ref.created_at ? new Date(ref.created_at).toLocaleDateString() : '-'}
                    </td>
                    <td style={{ padding: '12px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                        <button
                          onClick={() => handleLoad(ref)}
                          title="Load Reference"
                          style={{
                            padding: '10px',
                            backgroundColor: '#10B981',
                            color: 'white',
                            border: 'none',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            width: '40px',
                            height: '40px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            transition: 'all 0.2s ease',
                            boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = '#059669'
                            e.currentTarget.style.transform = 'translateY(-2px)'
                            e.currentTarget.style.boxShadow = '0 4px 8px rgba(0, 0, 0, 0.15)'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = '#10B981'
                            e.currentTarget.style.transform = 'translateY(0)'
                            e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.1)'
                          }}
                        >
                          <Download size={18} strokeWidth={2.5} />
                        </button>
                        <button
                          onClick={() => handleEdit(ref)}
                          title="Edit Reference"
                          style={{
                            padding: '10px',
                            backgroundColor: '#3B82F6',
                            color: 'white',
                            border: 'none',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            width: '40px',
                            height: '40px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            transition: 'all 0.2s ease',
                            boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = '#2563EB'
                            e.currentTarget.style.transform = 'translateY(-2px)'
                            e.currentTarget.style.boxShadow = '0 4px 8px rgba(0, 0, 0, 0.15)'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = '#3B82F6'
                            e.currentTarget.style.transform = 'translateY(0)'
                            e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.1)'
                          }}
                        >
                          <Pencil size={18} strokeWidth={2.5} />
                        </button>
                        <button
                          onClick={() => handleDelete(ref.id)}
                          title="Delete Reference"
                          style={{
                            padding: '10px',
                            backgroundColor: '#EF4444',
                            color: 'white',
                            border: 'none',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            width: '40px',
                            height: '40px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            transition: 'all 0.2s ease',
                            boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = '#DC2626'
                            e.currentTarget.style.transform = 'translateY(-2px)'
                            e.currentTarget.style.boxShadow = '0 4px 8px rgba(0, 0, 0, 0.15)'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = '#EF4444'
                            e.currentTarget.style.transform = 'translateY(0)'
                            e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.1)'
                          }}
                        >
                          <Trash2 size={18} strokeWidth={2.5} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>

      {/* Create/Edit Dialog */}
      {(showCreateDialog || showEditDialog) && (
        <ReferenceEditDialog
          reference={selectedReference}
          onSave={handleSave}
          onClose={() => {
            setShowCreateDialog(false)
            setShowEditDialog(false)
            setSelectedReference(null)
          }}
        />
      )}


      {/* Delete Reference Dialog */}
      {showDeleteDialog && (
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
              ⚠️ Warning: Delete Reference
            </h3>

            <div style={{ marginBottom: '30px' }}>
              <p style={{ color: colors.text, marginBottom: '10px', fontSize: '16px', lineHeight: '1.6', fontWeight: '500' }}>
                Are you <strong>ABSOLUTELY SURE</strong> you want to delete reference <strong>"{referenceToDelete}"</strong>?
              </p>
              <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5' }}>
                This action cannot be undone and will permanently remove this reference and all associated data.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', position: 'relative', zIndex: 1 }}>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (!deleting) {
                    setShowDeleteDialog(false)
                    setReferenceToDelete(null)
                  }
                }}
                disabled={deleting}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.grey,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: deleting ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  opacity: deleting ? 0.6 : 1,
                  position: 'relative',
                  zIndex: 10,
                  pointerEvents: deleting ? 'none' : 'auto',
                  touchAction: 'manipulation',
                }}
              >
                Cancel
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (!deleting) {
                    handleDeleteConfirm()
                  }
                }}
                disabled={deleting}
                style={{
                  padding: '10px 20px',
                  backgroundColor: deleting ? colors.grey : (colors.error || '#DC3545'),
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: deleting ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  opacity: deleting ? 0.6 : 1,
                  position: 'relative',
                  zIndex: 10,
                  pointerEvents: deleting ? 'none' : 'auto',
                  touchAction: 'manipulation',
                }}
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

interface ReferenceEditDialogProps {
  reference: Reference | null
  onSave: (data: ReferenceCreateRequest) => void
  onClose: () => void
}

function ReferenceEditDialog({ reference, onSave, onClose }: ReferenceEditDialogProps) {
  // Setup scrollable container for dialog content
  const dialogScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })
  const [referenceId, setReferenceId] = useState(reference?.id || '')
  const [name, setName] = useState(reference?.name || '')
  const [description, setDescription] = useState(reference?.description || '')
  const [partNumber, setPartNumber] = useState(reference?.part_number || '')
  const referenceIdInputRef = useRef<HTMLInputElement>(null)
  // Initialize test_duration from reference level, or from first chamber for backward compatibility
  const initialTestDuration = reference?.test_duration || 
    (reference?.chambers?.[0]?.test_duration) || 90
  const [testDuration, setTestDuration] = useState(initialTestDuration)
  
  // Initialize chambers: when creating, all enabled by default; when editing, load from reference
  // Uses build-time CHAMBER_COUNT constant - now 1-based (1, 2, 3)
  // CHAMBER_COUNT only controls which chambers are displayed, not their enable/disable state
  // Matches ChamberSettingsSection behavior for enabled state handling
  const getInitialChambers = (ref: Reference | null): ChamberConfig[] => {
    if (ref?.chambers && ref.chambers.length > 0) {
      // When editing: show all chambers up to CHAMBER_COUNT, but only load values for chambers that exist in reference
      // For chambers not in reference, show them with 0 values (user can edit to add them)
      const defaultChambers: ChamberConfig[] = Array.from({ length: CHAMBER_COUNT }, (_, i) => ({
        chamber: i + 1, // 1-based: 1, 2, 3
        target_pressure: 0,
        pressure_threshold: 0,
        pressure_tolerance: 0,
        enabled: false,
      }))
      
      // Merge existing chamber data with defaults (preserve all existing properties including enabled state)
      // Handle enabled state conversion same as ChamberSettingsSection
      return defaultChambers.map((defaultChamber) => {
        const existingChamber = ref.chambers?.find((c) => c.chamber === defaultChamber.chamber)
        if (existingChamber) {
          // Convert enabled state to boolean (handle both boolean and integer 0/1 from database)
          // Match ChamberSettingsSection logic: convert is_enabled (INTEGER 0/1) to enabled (boolean)
          let enabledValue: boolean
          if (existingChamber.enabled !== undefined) {
            // Already boolean or needs conversion
            enabledValue = Boolean(existingChamber.enabled)
          } else {
            // Default to false if not provided (matches settings behavior for missing enabled state)
            enabledValue = false
          }
          
          // Use existing chamber data (preserves enabled state and all settings)
          return {
            ...existingChamber,
            enabled: enabledValue // Always boolean: true or false
          }
        }
        // For chambers not in the reference, show with 0 values (user can edit to configure them)
        // These won't be saved unless user edits them (handled in save logic)
        return {
          ...defaultChamber,
          enabled: false
        }
      })
    } else {
      // When creating: all chambers enabled by default with default chamber settings
      return Array.from({ length: CHAMBER_COUNT }, (_, i) => ({
        chamber: i + 1, // 1-based: 1, 2, 3
        target_pressure: 300,
        pressure_threshold: 280,
        pressure_tolerance: 20,
        enabled: true, // All chambers enabled by default when creating
      }))
    }
  }
  
  const [chambers, setChambers] = useState<ChamberConfig[]>(getInitialChambers(reference))
  const [showKeypad, setShowKeypad] = useState(false)
  const [keypadConfig, setKeypadConfig] = useState<{
    chamberIndex?: number
    field: 'target_pressure' | 'pressure_threshold' | 'pressure_tolerance' | 'test_duration'
    value: number
  } | null>(null)

  // Re-initialize all fields when reference changes (switching between create/edit)
  useEffect(() => {
    if (reference) {
      // When editing: load test duration and chamber settings from database
      setReferenceId(reference.id || '')
      // Load test_duration from reference (from database)
      setTestDuration(reference.test_duration ?? 90)
      // Load chamber settings from reference (from database)
      setChambers(getInitialChambers(reference))
      // Don't load name, description, part_number when editing (not editable)
    } else {
      // When creating: initialize all fields
      setReferenceId('')
      setName('')
      setDescription('')
      setPartNumber('')
      setTestDuration(90)
      setChambers(getInitialChambers(null))
    }
  }, [reference])

  // Auto-focus Reference ID input when creating a new reference
  useEffect(() => {
    if (!reference) {
      // Focus the input after dialog is rendered
      setTimeout(() => {
        referenceIdInputRef.current?.focus()
      }, 100)
    }
  }, [reference])

  const handleSave = () => {
    if (!referenceId.trim()) {
      alert('Reference ID is required')
      return
    }

    // Filter chambers to only include configured ones (1-based: 1 to CHAMBER_COUNT)
    // CHAMBER_COUNT only controls which chambers are displayed, not their enable/disable state
    // IMPORTANT: Only save chambers that have been configured (non-zero values) or were in original reference
    // Don't save chambers with 0 values that weren't edited
    let filteredChambers = chambers.filter(ch => ch.chamber >= 1 && ch.chamber <= CHAMBER_COUNT)
    
    // When editing: only save chambers that have actual configured values (not 0) or were in original reference
    // When creating: save all chambers
    const chambersToSave = filteredChambers
      .filter((chamber) => {
        if (reference) {
          // When editing: only save chambers that have configured values (target_pressure > 0)
          // or were in the original reference (preserve original chambers even if not edited)
          const wasInOriginal = reference.chambers?.some((c) => c.chamber === chamber.chamber)
          const hasConfiguredValues = chamber.target_pressure > 0 || chamber.pressure_threshold > 0 || chamber.pressure_tolerance > 0
          return wasInOriginal || hasConfiguredValues
        } else {
          // When creating: save all chambers
          return true
        }
      })
      .map((chamber) => {
        const validatedChamber = {
          ...chamber,
          // Explicitly set enabled state (true or false, never undefined)
          enabled: chamber.enabled === true,
        }
        
        if (chamber.pressure_threshold >= chamber.target_pressure) {
          // Adjust Threshold Pressure to be less than Target Pressure
          return {
            ...validatedChamber,
            pressure_threshold: Math.max(0, chamber.target_pressure - 1),
          }
        }
        return validatedChamber
      })

    const referenceData: ReferenceCreateRequest = {
      id: referenceId.trim(),
      name: reference ? (reference.name || referenceId.trim()) : referenceId.trim(), // When editing, preserve existing name; when creating, use Reference ID as name
      description: reference ? reference.description : undefined, // When editing, preserve existing description; when creating, no description
      part_number: reference ? reference.part_number : undefined, // When editing, preserve existing part_number; when creating, no part number
      chambers: chambersToSave,
      test_duration: testDuration,
    }

    onSave(referenceData)
  }

  const openKeypad = (chamberIndex: number | undefined, field: 'target_pressure' | 'pressure_threshold' | 'pressure_tolerance' | 'test_duration') => {
    let displayValue: number
    if (field === 'test_duration') {
      displayValue = testDuration
    } else if (chamberIndex !== undefined) {
      // chamberIndex is now 1-based (chamber number: 1, 2, 3)
      const chamber = chambers.find((ch) => ch.chamber === chamberIndex)
      displayValue = chamber ? chamber[field] : 0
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
        setTestDuration(value)
      } else if (keypadConfig.chamberIndex !== undefined) {
        // chamberIndex is 1-based (chamber number: 1, 2, 3)
        const chamberIndex = keypadConfig.chamberIndex
        const currentChamber = chambers.find((ch) => ch.chamber === chamberIndex)
        if (!currentChamber) return
        
        if (keypadConfig.field === 'target_pressure') {
          // When setting Target Pressure, ensure Threshold Pressure is less than Target Pressure
          const updates: Partial<ChamberConfig> = { target_pressure: value }
          if (currentChamber.pressure_threshold >= value) {
            // Adjust Threshold Pressure to be less than Target Pressure (use 1 less, minimum 0)
            updates.pressure_threshold = Math.max(0, value - 1)
          }
          updateChamber(chamberIndex, updates)
        } else if (keypadConfig.field === 'pressure_threshold') {
          // When setting Threshold Pressure, ensure it's less than Target Pressure
          const maxThreshold = currentChamber.target_pressure - 1
          const adjustedValue = value >= currentChamber.target_pressure ? Math.max(0, maxThreshold) : value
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

  const updateChamber = (chamberIndex: number, updates: Partial<ChamberConfig>) => {
    // Reference Management allows multiple chambers to be enabled simultaneously (non-exclusive mode)
    // chamberIndex is 1-based (chamber number: 1, 2, 3) to match Settings behavior
    // Matches ChamberSettingsSection.updateChamber behavior
    setChambers((prev) => {
      return prev.map((ch) => {
        if (ch.chamber === chamberIndex) {
          // Ensure enabled state is always boolean when updating
          const updatedChamber = { ...ch, ...updates }
          if ('enabled' in updates) {
            updatedChamber.enabled = Boolean(updates.enabled)
          }
          return updatedChamber
        }
        return ch
      })
    })
  }

  return (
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
      }}
    >
      <div
        ref={dialogScrollRef}
        style={{
          backgroundColor: colors.white,
          borderRadius: '8px',
          padding: '24px',
          paddingRight: '10px',
          maxWidth: '800px',
          maxHeight: '90vh',
          overflowY: 'auto',
          overflowX: 'hidden',
          width: '90%',
          minHeight: 0,
          touchAction: 'pan-y',
          WebkitOverflowScrolling: 'touch' as any,
        }}
        className="scrollable-vertical"
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h3 style={{ fontSize: '25px', fontWeight: 'bold', color: colors.text }}>
            {reference ? 'Edit Reference' : 'Create Reference'}
          </h3>
          <button
            onClick={onClose}
            style={{
              padding: '8px 16px',
              backgroundColor: colors.grey,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              cursor: 'pointer',
            }}
          >
            Close
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Reference ID - Only show when creating new reference */}
          {!reference && (
            <div>
              <label style={{ display: 'block', marginBottom: '8px', color: colors.text, fontWeight: 'bold' }}>
                Reference ID *
              </label>
              <input
                ref={referenceIdInputRef}
                type="text"
                value={referenceId}
                onChange={(e) => {
                  // Accept any input: text, numbers, or alphanumeric combinations
                  // No filtering or restrictions - allow all characters
                  setReferenceId(e.target.value)
                }}
                onFocus={(e) => {
                  // Auto-select all text when input receives focus for easy replacement
                  e.target.select()
                }}
                autoComplete="off"
                autoFocus={true}
                placeholder="Enter Reference ID"
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  fontSize: '14px',
                  backgroundColor: colors.white,
                }}
              />
            </div>
          )}

          {/* Test Duration */}
          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.text, fontWeight: 'bold' }}>
              Test Duration (s)
            </label>
            <button
              onClick={() => openKeypad(undefined, 'test_duration')}
              style={{
                width: '100%',
                padding: '12px',
                border: `1px solid ${colors.border}`,
                borderRadius: '4px',
                fontSize: '20px',
                fontWeight: 'bold',
                backgroundColor: colors.white,
                color: colors.text,
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              {testDuration.toFixed(0)}
            </button>
          </div>

          {/* Chamber Settings - Show for both creating and editing */}
          <div>
            <h4 style={{ fontSize: '20px', fontWeight: 'bold', marginBottom: '15px', color: colors.text }}>
              Chamber Settings
            </h4>
            {chambers.map((chamber, index) => (
              <div
                key={index}
                style={{
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  padding: '15px',
                  marginBottom: '15px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <h5 style={{ fontSize: '18px', fontWeight: 'bold', color: colors.text }}>
                    {CHAMBER_COUNT === 1 && chamber.chamber === 1
                      ? ''
                      : `Chamber ${chamber.chamber}`}
                  </h5>
                  <Switch
                    checked={chamber.enabled ?? false}
                    onChange={(checked) => updateChamber(chamber.chamber, { enabled: checked })}
                    label="Enabled"
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '15px', color: colors.textSecondary }}>
                      Target Pressure (mbar)
                    </label>
                    <button
                      onClick={() => openKeypad(chamber.chamber, 'target_pressure')}
                      style={{
                        width: '100%',
                        padding: '12px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '4px',
                        fontSize: '20px',
                        fontWeight: 'bold',
                        backgroundColor: colors.white,
                        color: colors.text,
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      {Math.round(chamber.target_pressure)}
                    </button>
                  </div>
                  <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '15px', color: colors.textSecondary }}>
                      Threshold Pressure (mbar)
                    </label>
                    <button
                      onClick={() => openKeypad(chamber.chamber, 'pressure_threshold')}
                      style={{
                        width: '100%',
                        padding: '12px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '4px',
                        fontSize: '20px',
                        fontWeight: 'bold',
                        backgroundColor: colors.white,
                        color: colors.text,
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      {Math.round(chamber.pressure_threshold)}
                    </button>
                  </div>
                  <div>
                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '15px', color: colors.textSecondary }}>
                      Pressure Tolerance
                    </label>
                    <button
                      onClick={() => openKeypad(chamber.chamber, 'pressure_tolerance')}
                      style={{
                        width: '100%',
                        padding: '12px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '4px',
                        fontSize: '20px',
                        fontWeight: 'bold',
                        backgroundColor: colors.white,
                        color: colors.text,
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      {Math.round(chamber.pressure_tolerance)}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
            <button
              onClick={onClose}
              style={{
                padding: '10px 20px',
                backgroundColor: colors.grey,
                color: colors.text,
                border: `1px solid ${colors.border}`,
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '14px',
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              style={{
                padding: '10px 20px',
                backgroundColor: colors.primary,
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 'bold',
              }}
            >
              Save Reference
            </button>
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
            keypadConfig.field === 'test_duration' ? 'Test Duration' :
            keypadConfig.chamberIndex !== undefined ? (() => {
              // chamberIndex is 1-based (chamber number: 1, 2, 3)
              const chamberNum = keypadConfig.chamberIndex!
              return `Chamber ${chamberNum} - ${
                keypadConfig.field === 'target_pressure' ? 'Target Pressure' :
                keypadConfig.field === 'pressure_threshold' ? 'Threshold Pressure' :
                'Pressure Tolerance'
              }`
            })() : ''
          }
          min={
            keypadConfig.field === 'target_pressure' ? 0 :
            keypadConfig.field === 'pressure_threshold' ? 0 :
            keypadConfig.field === 'pressure_tolerance' ? 0 :
            0
          }
          max={
            keypadConfig.field === 'target_pressure' ? 450 :
            keypadConfig.field === 'pressure_threshold' ? 
              (keypadConfig.chamberIndex !== undefined ? 
                Math.max(0, chambers[keypadConfig.chamberIndex].target_pressure - 1) : 450) :
            keypadConfig.field === 'pressure_tolerance' ? 100 :
            7200
          }
          step={keypadConfig.field === 'pressure_tolerance' ? 1 : keypadConfig.field === 'test_duration' ? 1 : 1}
          unit={
            keypadConfig.field === 'target_pressure' ? 'mbar' :
            keypadConfig.field === 'pressure_threshold' ? 'mbar' :
            keypadConfig.field === 'pressure_tolerance' ? 'mbar' :
            's'
          }
        />
      )}
    </div>
  )
}
