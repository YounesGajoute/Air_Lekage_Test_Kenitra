import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { settingsApi } from '../../../services/settingsApi'
import { hardwareApi } from '../../../services/hardwareApi'
import { colors } from '../../../lib/colors'
import { Switch } from '../../ui/Switch'
import { NumericKeypad } from '../../ui/NumericKeypad'
import { Plus, Trash2, Copy, Undo2, Redo2, Upload, Code, Eye, Printer, Grid, Move, Usb } from 'lucide-react'
import { USBFileBrowser } from '../../reference/USBFileBrowser'
import { usbService, type USBDevice } from '../../../services/usbService'
import { ipcClient } from '../../../services/ipcClient'
import { useScrollable } from '../../../hooks/useScrollable'
import type { LabelElement, LabelModeSettings, LabelSettings } from '../../../types/settings.types'

type LabelMode = 'manual' | 'reference' | 'sequential'

const AVAILABLE_VARIABLES = [
  '{{OPERATOR_ID}}',
  '{{DATE}}',
  '{{TIME}}',
  '{{STRIPPED_MODEL}}',
  '{{STRIPPED_BARCODE}}',
  '{{SEQUENTIAL_BARCODE}}',
]

// Default elements for each mode - ordered to match ZPL template files exactly
// Order: base text (y:5,30,55), mode-specific (y:100), DATE/TIME (y:150,175), GROMMET (y:200), barcodes (y:10,20)
const createDefaultElements = (mode: LabelMode): LabelElement[] => {
  // Base elements that appear in all modes (in ZPL order)
  const baseTextElements: LabelElement[] = [
    { id: '1', type: 'text', content: 'LEAR - KENITRA', x: 94, y: 5, fontSize: 25, fontWidth: 25, enabled: true },
    { id: '2', type: 'text', content: 'Body V216 L2', x: 94, y: 30, fontSize: 25, fontWidth: 25, enabled: true },
    { id: '3', type: 'variable', content: 'Op.Nr.{{OPERATOR_ID}}', x: 94, y: 55, fontSize: 25, fontWidth: 25, enabled: true },
  ]

  // Mode-specific element (appears at y:100 in ZPL, after base text)
  let modeElement: LabelElement
  if (mode === 'manual') {
    modeElement = { id: '4', type: 'text', content: 'Manual_Mode', x: 94, y: 100, fontSize: 40, fontWidth: 40, enabled: true }
  } else if (mode === 'reference') {
    modeElement = { id: '4', type: 'variable', content: '{{STRIPPED_MODEL}}', x: 94, y: 100, fontSize: 40, fontWidth: 40, enabled: true }
  } else {
    modeElement = { id: '4', type: 'text', content: 'Sequential Mode Test', x: 94, y: 100, fontSize: 40, fontWidth: 40, enabled: true }
  }

  // DATE/TIME and GROMMET elements
  const dateTimeElements: LabelElement[] = [
    { id: '5', type: 'variable', content: 'DATE:{{DATE}}', x: 94, y: 150, fontSize: 25, fontWidth: 25, enabled: true },
    { id: '6', type: 'variable', content: 'TIME:{{TIME}}', x: 94, y: 175, fontSize: 25, fontWidth: 25, enabled: true },
    { id: '7', type: 'text', content: 'GROMMET TEST PASS', x: 94, y: 200, fontSize: 40, fontWidth: 40, enabled: true },
  ]

  // Barcode elements (appear last in ZPL files, even though y:10,20)
  let barcodeElements: LabelElement[]
  if (mode === 'manual') {
    barcodeElements = [
      { id: '8', type: 'barcode', content: 'GManual_Mode', x: 594, y: 10, barcodeType: 'BCR', barcodeHeight: 60, barcodeModuleWidth: 2, enabled: true },
      { id: '9', type: 'barcode', content: 'GManual_Mode', x: 5, y: 20, barcodeType: 'BCR', barcodeHeight: 60, barcodeModuleWidth: 2, enabled: true },
    ]
  } else if (mode === 'reference') {
    barcodeElements = [
      { id: '8', type: 'barcode', content: 'G{{STRIPPED_BARCODE}}', x: 594, y: 10, barcodeType: 'BCR', barcodeHeight: 60, barcodeModuleWidth: 2, enabled: true },
      { id: '9', type: 'barcode', content: 'G{{STRIPPED_BARCODE}}', x: 5, y: 20, barcodeType: 'BCR', barcodeHeight: 60, barcodeModuleWidth: 2, enabled: true },
    ]
  } else {
    barcodeElements = [
      { id: '8', type: 'barcode', content: '{{SEQUENTIAL_BARCODE}}', x: 594, y: 10, barcodeType: 'BCR', barcodeHeight: 60, barcodeModuleWidth: 2, enabled: true },
      { id: '9', type: 'barcode', content: '{{SEQUENTIAL_BARCODE}}', x: 5, y: 20, barcodeType: 'BCR', barcodeHeight: 60, barcodeModuleWidth: 2, enabled: true },
    ]
  }

  // Return in ZPL file order: base text, mode element, date/time/grommet, then barcodes
  return [...baseTextElements, modeElement, ...dateTimeElements, ...barcodeElements]
}

const DEFAULT_LABEL_SETTINGS: LabelSettings = {
  manual: {
    elements: createDefaultElements('manual'),
    labelWidth: 799,
    labelHomeX: 94,
    labelHomeY: 10,
  },
  reference: {
    elements: createDefaultElements('reference'),
    labelWidth: 799,
    labelHomeX: 94,
    labelHomeY: 10,
  },
  sequential: {
    elements: createDefaultElements('sequential'),
    labelWidth: 799,
    labelHomeX: 94,
    labelHomeY: 10,
  },
}

type ViewMode = 'visual' | 'code' | 'list'

export default function LabelSettingsSection() {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Setup scrollable container for elements list
  const elementsListScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })
  const [success, setSuccess] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<LabelMode>('manual')
  const [viewMode, setViewMode] = useState<ViewMode>('visual')
  const [settings, setSettings] = useState<LabelSettings>(DEFAULT_LABEL_SETTINGS)
  const [hasChanges, setHasChanges] = useState(false)
  const [selectedElement, setSelectedElement] = useState<string | null>(null)
  const [history, setHistory] = useState<LabelSettings[]>([DEFAULT_LABEL_SETTINGS])
  const [historyIndex, setHistoryIndex] = useState(0)
  const [showGrid, setShowGrid] = useState(true)
  const snapToGrid = true
  const zoom = 1
  const [dragging, setDragging] = useState<string | null>(null)
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 })
  const canvasRef = useRef<HTMLDivElement>(null)
  const [usbConnected, setUsbConnected] = useState(false)
  const [_usbDevices, setUsbDevices] = useState<USBDevice[]>([])
  const [selectedUSBPath, setSelectedUSBPath] = useState<string | null>(null)
  const [exportingToUSB, setExportingToUSB] = useState(false)
  const [showUSBFileBrowser, setShowUSBFileBrowser] = useState(false)
  const selectedUSBPathRef = useRef<string | null>(null)
  const [showRemoveElementDialog, setShowRemoveElementDialog] = useState(false)
  const [elementToRemove, setElementToRemove] = useState<string | null>(null)
  const [showResetLabelDialog, setShowResetLabelDialog] = useState(false)

  useEffect(() => {
    loadSettings()
    
    // Solution 1.3: Initialize USB service and explicitly check status
    usbService.initialize()
    
    // Subscribe to USB status changes
    // Since we removed immediate callback with cached status, we must call checkStatus() explicitly
    const unsubscribe = usbService.onStatusChange((status) => {
      setUsbConnected(status.usb_connected)
      const newDevices = status.devices || []
      setUsbDevices(newDevices)
      
      if (newDevices.length > 0) {
        const currentSelectedPath = selectedUSBPathRef.current
        const currentDeviceStillExists = currentSelectedPath && 
          newDevices.some((d: USBDevice) => d.path === currentSelectedPath && d.available)
        
        if (!currentDeviceStillExists) {
          const writableDevice = newDevices.find((d: USBDevice) => d.writable && d.available)
          if (writableDevice) {
            setSelectedUSBPath(writableDevice.path)
          } else {
            const availableDevice = newDevices.find((d: USBDevice) => d.available)
            if (availableDevice) {
              setSelectedUSBPath(availableDevice.path)
            } else if (newDevices.length > 0) {
              setSelectedUSBPath(newDevices[0].path)
            }
          }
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
      // Errors are already handled silently by usbService
      // No need to retry - hotplug events will handle real-time updates
    })
    
    // Listen for settings update events to refresh
    const handleSettingsUpdate = (event: CustomEvent) => {
      if (event.detail?.type === 'labels') {
        loadSettings()
      }
    }
    
    window.addEventListener('settingsUpdated', handleSettingsUpdate as EventListener)
    
    return () => {
      unsubscribe()
      usbService.stopMonitoring()
      window.removeEventListener('settingsUpdated', handleSettingsUpdate as EventListener)
    }
  }, [])

  useEffect(() => {
    selectedUSBPathRef.current = selectedUSBPath
  }, [selectedUSBPath])

  const loadSettings = async () => {
    try {
      setLoading(true)
      setError(null)
      const data = await settingsApi.getLabelSettings()
      if (data && data.manual && data.reference && data.sequential) {
        const loaded = {
          manual: { ...DEFAULT_LABEL_SETTINGS.manual, ...data.manual },
          reference: { ...DEFAULT_LABEL_SETTINGS.reference, ...data.reference },
          sequential: { ...DEFAULT_LABEL_SETTINGS.sequential, ...data.sequential },
        }
        setSettings(loaded)
        setHistory([loaded])
        setHistoryIndex(0)
      } else {
        setSettings(DEFAULT_LABEL_SETTINGS)
      }
      setHasChanges(false)
    } catch (err) {
      // First time loading - no settings exist yet, this is normal
      // Only log in debug mode to avoid unnecessary warnings
      if (process.env.NODE_ENV === 'development') {
        console.debug('Label settings not found, using defaults (first time setup)')
      }
      setSettings(DEFAULT_LABEL_SETTINGS)
    } finally {
      setLoading(false)
    }
  }

  const saveToHistory = useCallback((newSettings: LabelSettings) => {
    const newHistory = history.slice(0, historyIndex + 1)
    newHistory.push(newSettings)
    if (newHistory.length > 50) newHistory.shift() // Limit history
    setHistory(newHistory)
    setHistoryIndex(newHistory.length - 1)
  }, [history, historyIndex])

  const updateElement = (elementId: string, updates: Partial<LabelElement>) => {
    setSettings((prev) => {
      const modeSettings = prev[activeTab]
      const updatedElements = modeSettings.elements.map((el) =>
        el.id === elementId ? { ...el, ...updates } : el
      )
      const newSettings = {
        ...prev,
        [activeTab]: {
          ...modeSettings,
          elements: updatedElements,
        },
      }
      saveToHistory(newSettings)
      return newSettings
    })
    setHasChanges(true)
    setSuccess(null)
    setError(null)
  }

  const addElement = (type: 'text' | 'barcode' | 'variable') => {
    const newElement: LabelElement = {
      id: Date.now().toString(),
      type,
      content: type === 'variable' ? '{{OPERATOR_ID}}' : 'New Text',
      x: 100,
      y: 100,
      fontSize: 25,
      fontWidth: 25,
      enabled: true,
      ...(type === 'barcode' && {
        barcodeType: 'BCR',
        barcodeHeight: 60,
        barcodeModuleWidth: 2,
      }),
    }
    setSettings((prev) => {
      const newSettings = {
        ...prev,
        [activeTab]: {
          ...prev[activeTab],
          elements: [...prev[activeTab].elements, newElement],
        },
      }
      saveToHistory(newSettings)
      return newSettings
    })
    setSelectedElement(newElement.id)
    setHasChanges(true)
  }

  const duplicateElement = (elementId: string) => {
    const element = settings[activeTab].elements.find((el) => el.id === elementId)
    if (element) {
      const newElement: LabelElement = {
        ...element,
        id: Date.now().toString(),
        x: element.x + 20,
        y: element.y + 20,
      }
      setSettings((prev) => {
        const newSettings = {
          ...prev,
          [activeTab]: {
            ...prev[activeTab],
            elements: [...prev[activeTab].elements, newElement],
          },
        }
        saveToHistory(newSettings)
        return newSettings
      })
      setSelectedElement(newElement.id)
      setHasChanges(true)
    }
  }

  const removeElement = (elementId: string) => {
    setElementToRemove(elementId)
    setShowRemoveElementDialog(true)
  }

  const handleRemoveElementConfirm = () => {
    if (!elementToRemove) return
    setSettings((prev) => {
      const newSettings = {
        ...prev,
        [activeTab]: {
          ...prev[activeTab],
          elements: prev[activeTab].elements.filter((el) => el.id !== elementToRemove),
        },
      }
      saveToHistory(newSettings)
      return newSettings
    })
    if (selectedElement === elementToRemove) {
      setSelectedElement(null)
    }
    setHasChanges(true)
    setShowRemoveElementDialog(false)
    setElementToRemove(null)
  }


  const handleUndo = () => {
    if (historyIndex > 0) {
      setHistoryIndex(historyIndex - 1)
      setSettings(history[historyIndex - 1])
      setHasChanges(true)
    }
  }

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      setHistoryIndex(historyIndex + 1)
      setSettings(history[historyIndex + 1])
      setHasChanges(true)
    }
  }

  const generateZPL = (): string => {
    const modeSettings = settings[activeTab]
    const enabledElements = modeSettings.elements.filter((el) => el.enabled)
    
    // Separate text/variable elements from barcodes to maintain ZPL file order
    const textElements = enabledElements.filter((el) => el.type === 'text' || el.type === 'variable')
    const barcodeElements = enabledElements.filter((el) => el.type === 'barcode')
    
    let zpl = '^XA\n'
    zpl += `^PW${modeSettings.labelWidth}^LH${modeSettings.labelHomeX},${modeSettings.labelHomeY}\n`
    
    // Generate text/variable elements first (in order they appear in array)
    textElements.forEach((el) => {
      const fontSize = el.fontSize || 25
      const fontWidth = el.fontWidth || 25
      zpl += `^A0N,${fontSize},${fontWidth}^FO${el.x},${el.y}^FD${el.content}^FS\n`
    })
    
    // Generate barcodes last (matching ZPL template file order)
    barcodeElements.forEach((el) => {
      const barcodeType = el.barcodeType || 'BCR'
      const height = el.barcodeHeight || 60
      const moduleWidth = el.barcodeModuleWidth || 2
      // Use ^FT for barcode positioning (field origin) - on separate line like in ZPL files
      // Format: ^BY{moduleWidth}^{barcodeType} - BCR means Code 128 Rotated (barcodeType already includes B prefix)
      zpl += `^FT${el.x},${el.y}\n`
      zpl += `^BY${moduleWidth}^${barcodeType},${height},Y,N,N^FD${el.content}^FS\n`
    })
    
    zpl += '^XZ\n'
    return zpl
  }

  const handleTestPrint = async () => {
    try {
      setTesting(true)
      setError(null)
      const zpl = generateZPL()
      
      // Replace variables with test values
      const now = new Date()
      const pad = (value: number) => value.toString().padStart(2, '0')
      const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`
      const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
      
      let testZpl = zpl
        .replace(/\{\{OPERATOR_ID\}\}/g, 'TEST123')
        .replace(/\{\{DATE\}\}/g, dateStr)
        .replace(/\{\{TIME\}\}/g, timeStr)
        .replace(/\{\{STRIPPED_MODEL\}\}/g, 'MODEL123')
        .replace(/\{\{STRIPPED_BARCODE\}\}/g, 'TEST123')
        .replace(/\{\{SEQUENTIAL_BARCODE\}\}/g, 'EBA00001')
      
      // Send the custom ZPL directly to the printer
      console.log('Generated ZPL for test print:', testZpl)
      const result = await hardwareApi.printCustomZPL(testZpl)
      
      if (result.success) {
        setSuccess('Test print sent to printer successfully.')
      } else {
        setError(result.message || 'Failed to send test print')
      }
      setTimeout(() => {
        setSuccess(null)
        setError(null)
      }, 5000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send test print')
    } finally {
      setTesting(false)
    }
  }

  const handleExportToUSB = async () => {
    if (!usbConnected || !selectedUSBPath) {
      setError('No USB device detected. Please insert a USB drive and wait for it to be detected.')
      return
    }

    try {
      setExportingToUSB(true)
      setError(null)

      const systemSettings = await settingsApi.getSystemSettings()
      const serialNumber = systemSettings.serial_number || ''
      
      const zplFiles = [
        { 
          mode: 'manual', 
          filename: serialNumber ? `Label_Manual_${serialNumber}.zpl` : 'Label_Manual_Mode.zpl', 
          zpl: generateZPLForMode('manual') 
        },
        { 
          mode: 'reference', 
          filename: serialNumber ? `Label_Reference_${serialNumber}.zpl` : 'Label_Referance_Mode.zpl', 
          zpl: generateZPLForMode('reference') 
        },
        { 
          mode: 'sequential', 
          filename: serialNumber ? `Label_Sequential_${serialNumber}.zpl` : 'Label_Sequential_Mode.zpl', 
          zpl: generateZPLForMode('sequential') 
        },
      ]

      const results = []
      for (const file of zplFiles) {
        try {
          const response = await ipcClient.exportToUSB(selectedUSBPath, file.zpl, file.filename)
          if (response.success) {
            results.push(file.filename)
          } else {
            throw new Error(response.message || `Failed to export ${file.filename}`)
          }
        } catch (err) {
          throw new Error(`Failed to export ${file.filename}: ${err instanceof Error ? err.message : 'Unknown error'}`)
        }
      }

      setSuccess('Successfully exported ZPL files to USB')
      setTimeout(() => setSuccess(null), 5000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export ZPL files to USB')
    } finally {
      setExportingToUSB(false)
    }
  }

  const generateZPLForMode = (mode: LabelMode): string => {
    const modeSettings = settings[mode]
    const enabledElements = modeSettings.elements.filter((el) => el.enabled)
    
    // Separate text/variable elements from barcodes to maintain ZPL file order
    const textElements = enabledElements.filter((el) => el.type === 'text' || el.type === 'variable')
    const barcodeElements = enabledElements.filter((el) => el.type === 'barcode')
    
    let zpl = '^XA\n'
    zpl += `^PW${modeSettings.labelWidth}^LH${modeSettings.labelHomeX},${modeSettings.labelHomeY}\n`
    
    // Generate text/variable elements first (in order they appear in array)
    textElements.forEach((el) => {
      const fontSize = el.fontSize || 25
      const fontWidth = el.fontWidth || 25
      zpl += `^A0N,${fontSize},${fontWidth}^FO${el.x},${el.y}^FD${el.content}^FS\n`
    })
    
    // Generate barcodes last (matching ZPL template file order)
    barcodeElements.forEach((el) => {
      const barcodeType = el.barcodeType || 'BCR'
      const height = el.barcodeHeight || 60
      const moduleWidth = el.barcodeModuleWidth || 2
      // Use ^FT for barcode positioning (field origin) - on separate line like in ZPL files
      // Format: ^BY{moduleWidth}^{barcodeType} - BCR means Code 128 Rotated (barcodeType already includes B prefix)
      zpl += `^FT${el.x},${el.y}\n`
      zpl += `^BY${moduleWidth}^${barcodeType},${height},Y,N,N^FD${el.content}^FS\n`
    })
    
    zpl += '^XZ\n'
    return zpl
  }

  const handleImportFromUSB = async (_filePath: string, fileName: string, content: string) => {
    try {
      setError(null)
      
      // Determine which mode based on filename
      let targetMode: LabelMode | null = null
      if (fileName.includes('Manual') || fileName.includes('manual')) {
        targetMode = 'manual'
      } else if (fileName.includes('Referance') || fileName.includes('Reference') || fileName.includes('referance') || fileName.includes('reference')) {
        targetMode = 'reference'
      } else if (fileName.includes('Sequential') || fileName.includes('sequential')) {
        targetMode = 'sequential'
      }

      if (!targetMode) {
        setError(t('labels.cannotDetermineMode'))
        return
      }

      // Parse ZPL and convert to elements
      const elements = parseZPLToElements(content)
      if (elements.length === 0) {
        setError('Failed to parse ZPL file. No valid elements found.')
        return
      }

      // Extract label dimensions from ZPL
      const labelWidthMatch = content.match(/\^PW(\d+)/)
      const labelHomeMatch = content.match(/\^LH(\d+),(\d+)/)
      
      const newModeSettings: LabelModeSettings = {
        elements,
        labelWidth: labelWidthMatch ? parseInt(labelWidthMatch[1]) : 799,
        labelHomeX: labelHomeMatch ? parseInt(labelHomeMatch[1]) : 94,
        labelHomeY: labelHomeMatch ? parseInt(labelHomeMatch[2]) : 10,
      }

      setSettings((prev) => {
        const newSettings = {
          ...prev,
          [targetMode]: newModeSettings,
        }
        saveToHistory(newSettings)
        return newSettings
      })

      setActiveTab(targetMode)
      setHasChanges(true)
      setSuccess(`Successfully imported ${fileName} for ${targetMode} mode`)
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import ZPL file')
    }
  }

  const parseZPLToElements = (zpl: string): LabelElement[] => {
    const lines = zpl.split('\n')
    let elementId = 1
    let lastBarcodePosition: { x: number; y: number } | null = null

    // Separate text/variable elements and barcodes to maintain order
    const textElements: LabelElement[] = []
    const barcodeElements: LabelElement[] = []

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      
      // Parse text/variable elements: ^A0N,25,25^FO94,5^FDLEAR - KENITRA^FS
      const textMatch = line.match(/\^A0N,(\d+),(\d+)\^FO(\d+),(\d+)\^FD(.+?)\^FS/)
      if (textMatch) {
        const fontSize = parseInt(textMatch[1])
        const fontWidth = parseInt(textMatch[2])
        const x = parseInt(textMatch[3])
        const y = parseInt(textMatch[4])
        const content = textMatch[5]
        const isVariable = content.includes('{{') && content.includes('}}')
        
        textElements.push({
          id: (elementId++).toString(),
          type: isVariable ? 'variable' : 'text',
          content,
          x,
          y,
          fontSize,
          fontWidth,
          enabled: true,
        })
      }

      // Parse barcode position: ^FT594,10 (can be on its own line)
      const barcodePosMatch = line.match(/\^FT(\d+),(\d+)/)
      if (barcodePosMatch) {
        lastBarcodePosition = {
          x: parseInt(barcodePosMatch[1]),
          y: parseInt(barcodePosMatch[2]),
        }
      }

      // Parse barcode command: ^BY2^BCR,60,Y,N,N^FDGManual_Mode^FS
      // Can be on same line as ^FT or next line (as in ZPL template files)
      const barcodeCmdMatch = line.match(/\^BY(\d+)\^B(BCR|BCB),(\d+),Y,N,N\^FD(.+?)\^FS/)
      if (barcodeCmdMatch) {
        // Use stored position if available, otherwise try to extract from current line
        let barcodeX = lastBarcodePosition?.x
        let barcodeY = lastBarcodePosition?.y
        
        // If position wasn't set, try to find ^FT on same line
        if (!barcodeX && !barcodeY) {
          const inlinePosMatch = line.match(/\^FT(\d+),(\d+)/)
          if (inlinePosMatch) {
            barcodeX = parseInt(inlinePosMatch[1])
            barcodeY = parseInt(inlinePosMatch[2])
          }
        }
        
        if (barcodeX !== undefined && barcodeY !== undefined) {
          const moduleWidth = parseInt(barcodeCmdMatch[1])
          const barcodeType = barcodeCmdMatch[2] as 'BCR' | 'BCB'
          const height = parseInt(barcodeCmdMatch[3])
          const content = barcodeCmdMatch[4]
          
          barcodeElements.push({
            id: (elementId++).toString(),
            type: 'barcode',
            content,
            x: barcodeX,
            y: barcodeY,
            barcodeType,
            barcodeHeight: height,
            barcodeModuleWidth: moduleWidth,
            enabled: true,
          })
          lastBarcodePosition = null // Reset after use
        }
      }
    }

    // Return elements in ZPL file order: text elements first, then barcodes
    return [...textElements, ...barcodeElements]
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      setError(null)
      await settingsApi.updateLabelSettings(settings)
      setSuccess('Label settings saved successfully')
      setHasChanges(false)
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save label settings')
    } finally {
      setSaving(false)
    }
  }

  const handleReset = () => {
    setShowResetLabelDialog(true)
  }

  const handleResetLabelConfirm = async () => {
    try {
      setSaving(true)
      setError(null)
      setSuccess(null)
      setShowResetLabelDialog(false)
      
      // Restore ZPL files from backup first
      const restoreResult = await ipcClient.restoreLabelZPLFiles()
      if (!restoreResult.success) {
          setError(restoreResult.message || 'Failed to restore ZPL files from backup')
          setSaving(false)
          setTimeout(() => setError(null), 5000)
          return
        }
        
        // Reset settings to defaults
        setSettings(DEFAULT_LABEL_SETTINGS)
        setHistory([DEFAULT_LABEL_SETTINGS])
        setHistoryIndex(0)
        setSelectedElement(null)
        
        // Save the default settings to database (this will also update ZPL files)
        await settingsApi.updateLabelSettings(DEFAULT_LABEL_SETTINGS)
        
        // Reload settings to get fresh data
        await loadSettings()
        
        setSuccess(restoreResult.message ? `${restoreResult.message}. Settings reset to defaults.` : 'ZPL files restored and settings reset to defaults')
        setHasChanges(false)
        
        setTimeout(() => {
          setSuccess(null)
          setError(null)
        }, 5000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset label settings')
      setTimeout(() => setError(null), 5000)
    } finally {
      setSaving(false)
    }
  }

  const handleMouseDown = (e: React.MouseEvent, elementId: string) => {
    const element = settings[activeTab].elements.find((el: LabelElement) => el.id === elementId)
    if (element && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect()
      const x = (e.clientX - rect.left) / zoom
      const y = (e.clientY - rect.top) / zoom
      setDragging(elementId)
      setDragOffset({
        x: x - element.x,
        y: y - element.y,
      })
      setSelectedElement(elementId)
    }
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    if (dragging && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect()
      let x = (e.clientX - rect.left) / zoom - dragOffset.x
      let y = (e.clientY - rect.top) / zoom - dragOffset.y
      
      if (snapToGrid) {
        x = Math.round(x / 10) * 10
        y = Math.round(y / 10) * 10
      }
      
      updateElement(dragging, { x: Math.max(0, x), y: Math.max(0, y) })
    }
  }

  const handleMouseUp = () => {
    setDragging(null)
  }

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '40px' }}>
        <p style={{ color: colors.textSecondary }}>Loading label settings...</p>
      </div>
    )
  }

  const currentSettings = settings[activeTab]
  const selectedEl = currentSettings.elements.find((el: LabelElement) => el.id === selectedElement)
  const enabledElements = currentSettings.elements.filter((el: LabelElement) => el.enabled)
  const zplCode = generateZPL()

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '10px' }}>
        <h2
          style={{
            fontSize: '24px',
            fontWeight: 'bold',
            color: colors.text,
            fontFamily: 'Arial, sans-serif',
            margin: 0,
          }}
        >
          Label Settings
        </h2>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            onClick={handleUndo}
            disabled={historyIndex === 0}
            style={{
              padding: '10px',
              backgroundColor: colors.grey,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              cursor: historyIndex === 0 ? 'not-allowed' : 'pointer',
              fontSize: '14px',
              opacity: historyIndex === 0 ? 0.5 : 1,
            }}
            title="Undo"
          >
            <Undo2 size={16} />
          </button>
          <button
            onClick={handleRedo}
            disabled={historyIndex === history.length - 1}
            style={{
              padding: '10px',
              backgroundColor: colors.grey,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              cursor: historyIndex === history.length - 1 ? 'not-allowed' : 'pointer',
              fontSize: '14px',
              opacity: historyIndex === history.length - 1 ? 0.5 : 1,
            }}
            title="Redo"
          >
            <Redo2 size={16} />
          </button>
          <button
            onClick={handleExportToUSB}
            disabled={!usbConnected || !selectedUSBPath || exportingToUSB}
            style={{
              padding: '10px',
              backgroundColor: usbConnected && selectedUSBPath ? colors.success : colors.grey,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: usbConnected && selectedUSBPath && !exportingToUSB ? 'pointer' : 'not-allowed',
              fontSize: '14px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              opacity: usbConnected && selectedUSBPath && !exportingToUSB ? 1 : 0.6,
            }}
            title={usbConnected && selectedUSBPath ? "Export ZPL Files to USB" : "No USB device detected"}
          >
            <Usb size={16} />
            {exportingToUSB ? 'Exporting...' : 'Export to USB'}
          </button>
          <button
            onClick={() => setShowUSBFileBrowser(true)}
            style={{
              padding: '10px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              fontSize: '14px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
            title="Import ZPL Files from USB"
          >
            <Upload size={16} />
            Import from USB
          </button>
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
              opacity: saving ? 0.6 : 1,
            }}
          >
            Reset
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !hasChanges}
            style={{
              padding: '10px 20px',
              backgroundColor: hasChanges ? colors.primary : colors.grey,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: hasChanges && !saving ? 'pointer' : 'not-allowed',
              fontSize: '14px',
              fontWeight: 'bold',
              opacity: hasChanges && !saving ? 1 : 0.6,
            }}
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>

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
            backgroundColor: '#DFF2BF',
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

      {/* Mode Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '10px',
          marginBottom: '20px',
          borderBottom: `2px solid ${colors.border}`,
        }}
      >
        {(['manual', 'reference', 'sequential'] as LabelMode[]).map((mode) => (
          <button
            key={mode}
            onClick={() => {
              setActiveTab(mode)
              setSelectedElement(null)
            }}
            style={{
              padding: '12px 24px',
              backgroundColor: activeTab === mode ? colors.primary : 'transparent',
              color: activeTab === mode ? 'white' : colors.text,
              border: 'none',
              borderBottom: activeTab === mode ? `3px solid ${colors.primaryDark}` : '3px solid transparent',
              cursor: 'pointer',
              fontSize: '16px',
              fontWeight: activeTab === mode ? 'bold' : 'normal',
              textTransform: 'capitalize',
              transition: 'all 0.2s ease',
            }}
          >
            {mode} Mode
          </button>
        ))}
      </div>

      {/* View Mode Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '10px',
          marginBottom: '20px',
        }}
      >
        <button
          onClick={() => setViewMode('visual')}
          style={{
            padding: '8px 16px',
            backgroundColor: viewMode === 'visual' ? colors.primary : colors.grey,
            color: viewMode === 'visual' ? 'white' : colors.text,
            border: 'none',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Eye size={16} />
          Visual Editor
        </button>
        <button
          onClick={() => setViewMode('list')}
          style={{
            padding: '8px 16px',
            backgroundColor: viewMode === 'list' ? colors.primary : colors.grey,
            color: viewMode === 'list' ? 'white' : colors.text,
            border: 'none',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Move size={16} />
          List View
        </button>
        <button
          onClick={() => setViewMode('code')}
          style={{
            padding: '8px 16px',
            backgroundColor: viewMode === 'code' ? colors.primary : colors.grey,
            color: viewMode === 'code' ? 'white' : colors.text,
            border: 'none',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Code size={16} />
          ZPL Code
        </button>
        <div style={{ flex: 1 }} />
        <button
          onClick={() => setShowGrid(!showGrid)}
          style={{
            padding: '8px 16px',
            backgroundColor: showGrid ? colors.primary : colors.grey,
            color: showGrid ? 'white' : colors.text,
            border: 'none',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
          title="Toggle Grid"
        >
          <Grid size={16} />
        </button>
        <button
          onClick={handleTestPrint}
          disabled={testing}
          style={{
            padding: '8px 16px',
            backgroundColor: colors.success,
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            cursor: testing ? 'not-allowed' : 'pointer',
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            opacity: testing ? 0.6 : 1,
          }}
          title="Test Print"
        >
          <Printer size={16} />
          {testing ? 'Printing...' : 'Test Print'}
        </button>
      </div>

      {/* Content Area */}
      {viewMode === 'visual' && (
        <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr 350px', gap: '20px' }}>
          {/* Left: Elements List */}
          <div>
            <div
              style={{
                backgroundColor: colors.white,
                borderRadius: '8px',
                padding: '20px',
                marginBottom: '20px',
                border: `1px solid ${colors.border}`,
              }}
            >
              <h3 style={{ fontSize: '18px', fontWeight: 'bold', color: colors.text, margin: '0 0 15px 0' }}>
                Add Elements
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  onClick={() => addElement('text')}
                  style={{
                    padding: '10px',
                    backgroundColor: colors.primary,
                    color: 'white',
                    border: 'none',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '14px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <Plus size={16} />
                  Add Text
                </button>
                <button
                  onClick={() => addElement('variable')}
                  style={{
                    padding: '10px',
                    backgroundColor: colors.primary,
                    color: 'white',
                    border: 'none',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '14px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <Plus size={16} />
                  Add Variable
                </button>
                <button
                  onClick={() => addElement('barcode')}
                  style={{
                    padding: '10px',
                    backgroundColor: colors.primary,
                    color: 'white',
                    border: 'none',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '14px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <Plus size={16} />
                  Add Barcode
                </button>
              </div>
            </div>

            <div
              style={{
                backgroundColor: colors.white,
                borderRadius: '8px',
                padding: '20px',
                border: `1px solid ${colors.border}`,
              }}
            >
              <h3 style={{ fontSize: '18px', fontWeight: 'bold', color: colors.text, margin: '0 0 15px 0' }}>
                Elements ({currentSettings.elements.length})
              </h3>
              <div 
                ref={elementsListScrollRef}
                className="scrollable-vertical"
                style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '500px', overflowY: 'auto', overflowX: 'hidden', paddingRight: '10px', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' as any }}
              >
                {currentSettings.elements.map((element) => (
                  <div
                    key={element.id}
                    onClick={() => setSelectedElement(element.id)}
                    style={{
                      padding: '10px',
                      backgroundColor: selectedElement === element.id ? colors.primary : colors.grey,
                      color: selectedElement === element.id ? 'white' : colors.text,
                      borderRadius: '6px',
                      cursor: 'pointer',
                      border: `2px solid ${selectedElement === element.id ? colors.primaryDark : 'transparent'}`,
                      fontSize: '12px',
                    }}
                  >
                    <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>
                      {element.type === 'variable' ? 'Variable' : element.type === 'barcode' ? 'Barcode' : 'Text'}
                    </div>
                    <div style={{ opacity: 0.9, fontSize: '11px', wordBreak: 'break-word' }}>
                      {element.content.length > 25 ? element.content.substring(0, 25) + '...' : element.content}
                    </div>
                    <div style={{ opacity: 0.8, fontSize: '10px', marginTop: '4px' }}>
                      ({element.x}, {element.y})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Center: Visual Canvas */}
          <div>
            <div
              style={{
                backgroundColor: colors.white,
                borderRadius: '8px',
                padding: '20px',
                border: `1px solid ${colors.border}`,
              }}
            >
              <div style={{ marginBottom: '15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ fontSize: '18px', fontWeight: 'bold', color: colors.text, margin: 0 }}>
                  Label Preview
                </h3>
                <div style={{ fontSize: '12px', color: colors.textSecondary }}>
                  {currentSettings.labelWidth} × 450 dots
                </div>
              </div>
              <div
                ref={canvasRef}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
                style={{
                  width: `${currentSettings.labelWidth * zoom}px`,
                  height: `${450 * zoom}px`,
                  backgroundColor: '#f5f5f5',
                  border: `2px solid ${colors.border}`,
                  position: 'relative',
                  overflow: 'hidden',
                  backgroundImage: showGrid
                    ? `linear-gradient(to right, rgba(0,0,0,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,0.05) 1px, transparent 1px)`
                    : 'none',
                  backgroundSize: showGrid ? `${10 * zoom}px ${10 * zoom}px` : 'auto',
                  margin: '0 auto',
                  boxShadow: 'inset 0 0 20px rgba(0,0,0,0.05), 0 2px 8px rgba(0,0,0,0.1)',
                  borderRadius: '6px',
                }}
              >
                {/* Label background - clean white area */}
                <div
                  style={{
                    position: 'absolute',
                    top: `${currentSettings.labelHomeY * zoom}px`,
                    left: `${currentSettings.labelHomeX * zoom}px`,
                    width: `${(currentSettings.labelWidth - currentSettings.labelHomeX) * zoom}px`,
                    height: `${(450 - currentSettings.labelHomeY) * zoom}px`,
                    backgroundColor: '#ffffff',
                    border: `1px solid rgba(0,0,0,0.1)`,
                    boxShadow: 'inset 0 0 10px rgba(0,0,0,0.02)',
                  }}
                />
                
                {enabledElements.map((element) => {
                  const isSelected = selectedElement === element.id
                  const isDragging = dragging === element.id
                  
                  if (element.type === 'barcode') {
                    const barcodeHeight = (element.barcodeHeight || 60) * zoom
                    // Barcode width depends on content length and module width
                    const contentLength = element.content.replace(/[{}]/g, '').length
                    const moduleWidth = element.barcodeModuleWidth || 2
                    // Approximate: each character needs ~7 modules, module width affects total width
                    const barcodeWidth = Math.max(barcodeHeight * 1.5, contentLength * moduleWidth * 7 * zoom)
                    const isRotated = element.barcodeType === 'BCR' // Right rotation means vertical barcode
                    
                    return (
                      <div
                        key={element.id}
                        onMouseDown={(e) => handleMouseDown(e, element.id)}
                        style={{
                          position: 'absolute',
                          left: `${element.x * zoom}px`,
                          top: `${element.y * zoom}px`,
                          width: isRotated ? `${barcodeHeight}px` : `${barcodeWidth}px`,
                          height: isRotated ? `${barcodeWidth}px` : `${barcodeHeight}px`,
                          border: `${isSelected ? '3px' : '2px'} solid ${isSelected ? colors.primary : '#999999'}`,
                          backgroundColor: isSelected ? `${colors.primary}10` : '#ffffff',
                          cursor: 'move',
                          display: 'flex',
                          flexDirection: isRotated ? 'row' : 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          opacity: isDragging ? 0.5 : 1,
                          borderRadius: '4px',
                          boxShadow: isSelected 
                            ? `0 0 0 3px ${colors.primary}30, 0 2px 6px rgba(0,0,0,0.15)` 
                            : '0 1px 4px rgba(0,0,0,0.12)',
                          transition: isDragging ? 'none' : 'all 0.2s ease',
                          transform: isRotated ? 'none' : 'none',
                        }}
                        title={`Barcode: ${element.content} | Position: (${element.x}, ${element.y}) | Type: ${element.barcodeType} | Height: ${element.barcodeHeight} | Module: ${element.barcodeModuleWidth}`}
                      >
                        {/* Barcode visual representation - more realistic */}
                        <div style={{
                          width: isRotated ? '85%' : '92%',
                          height: isRotated ? '92%' : '75%',
                          backgroundColor: '#000000',
                          display: 'flex',
                          flexDirection: isRotated ? 'row' : 'column',
                          justifyContent: 'space-between',
                          padding: isRotated ? '6px 4px' : '4px 6px',
                          borderRadius: '2px',
                          border: '1px solid #333333',
                        }}>
                          {/* Generate deterministic barcode pattern based on element ID */}
                          {(() => {
                            const seed = parseInt(element.id) || 1
                            const barCount = isRotated ? 12 : 10
                            const patterns = [
                              [true, false, true, true, false, true, false, true, true, false, true, false],
                              [true, true, false, true, false, false, true, true, false, true, true, false],
                              [false, true, true, false, true, true, false, true, false, true, true, true],
                            ]
                            const pattern = patterns[seed % patterns.length]
                            
                            return Array.from({ length: barCount }).map((_, i) => {
                              const isBlack = pattern[i % pattern.length]
                              const barWidth = isRotated ? `${8 + (i % 3) * 3}%` : '100%'
                              const barHeight = isRotated ? '100%' : `${15 + (i % 4) * 4}%`
                              
                              return (
                                <div
                                  key={i}
                                  style={{
                                    width: barWidth,
                                    height: barHeight,
                                    backgroundColor: isBlack ? '#000000' : '#ffffff',
                                    borderRadius: '1px',
                                    minWidth: isRotated ? '3px' : 'auto',
                                    minHeight: isRotated ? 'auto' : '4px',
                                  }}
                                />
                              )
                            })
                          })()}
                        </div>
                        {/* Barcode label */}
                        <div style={{
                          fontSize: `${Math.max(6, 7 * zoom)}px`,
                          color: isSelected ? colors.primary : '#555555',
                          fontWeight: '600',
                          marginTop: isRotated ? '0' : '3px',
                          marginLeft: isRotated ? '3px' : '0',
                          textAlign: 'center',
                          whiteSpace: 'nowrap',
                          transform: isRotated ? 'rotate(90deg)' : 'none',
                          transformOrigin: 'center',
                        }}>
                          {isRotated ? 'BAR' : 'BARCODE'}
                        </div>
                      </div>
                    )
                  } else {
                    const fontSize = (element.fontSize || 25) * zoom
                    const fontWidth = (element.fontWidth || 25) * zoom
                    const displayText = element.type === 'variable' 
                      ? element.content.replace(/[{}]/g, '') 
                      : element.content
                    
                    // Calculate text width more accurately
                    const textWidth = displayText.length * fontWidth * 0.55
                    const textHeight = fontSize * 1.15
                    
                    return (
                      <div
                        key={element.id}
                        onMouseDown={(e) => handleMouseDown(e, element.id)}
                        style={{
                          position: 'absolute',
                          left: `${element.x * zoom}px`,
                          top: `${element.y * zoom}px`,
                          fontSize: `${fontSize}px`,
                          fontFamily: 'Arial, sans-serif',
                          fontWeight: element.type === 'variable' ? '600' : '400',
                          color: element.type === 'variable' ? colors.primary : '#000000',
                          border: isSelected ? `2px solid ${colors.primary}` : 'none',
                          backgroundColor: isSelected ? `${colors.primary}10` : 'transparent',
                          padding: isSelected ? '1px 3px' : '0',
                          cursor: 'move',
                          whiteSpace: 'nowrap',
                          opacity: isDragging ? 0.5 : 1,
                          borderRadius: '2px',
                          boxShadow: isSelected 
                            ? `0 0 0 2px ${colors.primary}20, 0 1px 2px rgba(0,0,0,0.1)` 
                            : 'none',
                          minWidth: `${textWidth}px`,
                          minHeight: `${textHeight}px`,
                          display: 'flex',
                          alignItems: 'center',
                          lineHeight: 1,
                          transition: isDragging ? 'none' : 'all 0.15s ease',
                          textShadow: element.type === 'variable' ? 'none' : '0 0.5px 1px rgba(0,0,0,0.1)',
                        }}
                        title={`${element.type === 'variable' ? 'Variable' : 'Text'}: ${element.content} | Position: (${element.x}, ${element.y}) | Font: ${element.fontSize}×${element.fontWidth}`}
                      >
                        {displayText}
                      </div>
                    )
                  }
                })}
                
                {/* Coordinate helper - cleaner */}
                {showGrid && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: '8px',
                      right: '8px',
                      fontSize: `${9 * zoom}px`,
                      color: colors.textSecondary,
                      backgroundColor: 'rgba(255, 255, 255, 0.95)',
                      padding: '4px 8px',
                      borderRadius: '4px',
                      fontFamily: 'monospace',
                      border: `1px solid ${colors.border}`,
                      boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                    }}
                  >
                    {currentSettings.labelWidth} × 450
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: Element Editor */}
          <div>
            {selectedEl ? (
              <ElementEditor
                element={selectedEl}
                onUpdate={(updates) => updateElement(selectedEl.id, updates)}
                onDuplicate={() => duplicateElement(selectedEl.id)}
                onDelete={() => removeElement(selectedEl.id)}
                labelWidth={currentSettings.labelWidth}
              />
            ) : (
              <div
                style={{
                  backgroundColor: colors.white,
                  borderRadius: '8px',
                  padding: '40px',
                  border: `1px solid ${colors.border}`,
                  textAlign: 'center',
                  color: colors.textSecondary,
                }}
              >
                Select an element to edit
              </div>
            )}
          </div>
        </div>
      )}

      {viewMode === 'list' && (
        <ListView
          elements={currentSettings.elements}
          selectedElement={selectedElement}
          onSelect={setSelectedElement}
          onUpdate={(id, updates) => updateElement(id, updates)}
          onDuplicate={(id) => duplicateElement(id)}
          onDelete={(id) => removeElement(id)}
          onAdd={addElement}
          labelWidth={currentSettings.labelWidth}
        />
      )}

      {viewMode === 'code' && (
        <div
          style={{
            backgroundColor: colors.white,
            borderRadius: '8px',
            padding: '20px',
            border: `1px solid ${colors.border}`,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 'bold', color: colors.text, margin: 0 }}>
              Generated ZPL Code
            </h3>
          </div>
          <pre
            style={{
              backgroundColor: colors.grey,
              padding: '15px',
              borderRadius: '6px',
              overflow: 'auto',
              fontSize: '12px',
              fontFamily: 'monospace',
              maxHeight: '600px',
              margin: 0,
            }}
          >
            {zplCode}
          </pre>
        </div>
      )}

      {/* USB File Browser for Import */}
      <USBFileBrowser
        open={showUSBFileBrowser}
        onClose={() => setShowUSBFileBrowser(false)}
        onSelectFile={handleImportFromUSB}
        fileExtension=".zpl"
        title="Import ZPL File from USB"
      />

      {/* Remove Element Dialog */}
      {showRemoveElementDialog && (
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
              ⚠️ Warning: Remove Element
            </h3>

            <div style={{ marginBottom: '30px' }}>
              <p style={{ color: colors.text, marginBottom: '10px', fontSize: '16px', lineHeight: '1.6', fontWeight: '500' }}>
                Are you <strong>ABSOLUTELY SURE</strong> you want to remove this element?
              </p>
              <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5' }}>
                This action cannot be undone and will permanently remove this element from the label.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', position: 'relative', zIndex: 1 }}>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setShowRemoveElementDialog(false)
                  setElementToRemove(null)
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
                Cancel
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  handleRemoveElementConfirm()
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
                Confirm Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Label Settings Dialog */}
      {showResetLabelDialog && (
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
          onClick={() => setShowResetLabelDialog(false)}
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
              ⚠️ Warning: Reset Label Settings
            </h3>

            <div style={{ marginBottom: '30px' }}>
              <p style={{ color: colors.text, marginBottom: '10px', fontSize: '16px', lineHeight: '1.6', fontWeight: '500' }}>
                Are you <strong>ABSOLUTELY SURE</strong> you want to reset all label settings to defaults and restore ZPL files from backup?
              </p>
              <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5' }}>
                This action cannot be undone and will restore all label settings and ZPL files to their default state.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', position: 'relative', zIndex: 1 }}>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setShowResetLabelDialog(false)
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
                Cancel
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (!saving) {
                    handleResetLabelConfirm()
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
                {saving ? 'Resetting...' : 'Confirm Reset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Element Editor Component
function ElementEditor({
  element,
  onUpdate,
  onDuplicate,
  onDelete,
  labelWidth,
}: {
  element: LabelElement
  onUpdate: (updates: Partial<LabelElement>) => void
  onDuplicate: () => void
  onDelete: () => void
  labelWidth?: number
}) {
  const [keypadField, setKeypadField] = useState<string | null>(null)
  const [keypadValue, setKeypadValue] = useState<number>(0)
  const [keypadConfig, setKeypadConfig] = useState<{ min?: number; max?: number; title: string } | null>(null)

  const colors = {
    text: '#333',
    textSecondary: '#666',
    border: '#ddd',
    primary: '#007bff',
    grey: '#f5f5f5',
    error: '#dc3545',
    white: '#fff',
  }

  const openKeypad = (field: string, value: number, config: { min?: number; max?: number; title: string }) => {
    setKeypadField(field)
    setKeypadValue(value)
    setKeypadConfig(config)
  }

  const handleKeypadConfirm = (value: number) => {
    if (keypadField) {
      const updates: Partial<LabelElement> = {}
      switch (keypadField) {
        case 'x':
          updates.x = value
          break
        case 'y':
          updates.y = value
          break
        case 'fontSize':
          updates.fontSize = value
          break
        case 'fontWidth':
          updates.fontWidth = value
          break
        case 'barcodeHeight':
          updates.barcodeHeight = value
          break
        case 'barcodeModuleWidth':
          updates.barcodeModuleWidth = value
          break
      }
      onUpdate(updates)
    }
    setKeypadField(null)
    setKeypadConfig(null)
  }

  const handleKeypadClose = () => {
    setKeypadField(null)
    setKeypadConfig(null)
  }

  return (
    <div
      style={{
        backgroundColor: colors.grey,
        borderRadius: '8px',
        padding: '20px',
        border: `1px solid ${colors.border}`,
        position: 'sticky',
        top: '20px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h3 style={{ fontSize: '18px', fontWeight: 'bold', color: colors.text, margin: 0 }}>
          Edit Element
        </h3>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={onDuplicate}
            style={{
              padding: '6px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer',
            }}
            title="Duplicate"
          >
            <Copy size={14} />
          </button>
          <button
            onClick={onDelete}
            style={{
              padding: '6px',
              backgroundColor: colors.error,
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer',
            }}
            title="Delete"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* Content */}
      <div style={{ marginBottom: '15px' }}>
        <label style={{ color: colors.textSecondary, fontSize: '14px', display: 'block', marginBottom: '5px' }}>
          {element.type === 'variable' ? 'Variable' : element.type === 'barcode' ? 'Barcode Content' : 'Text Content'}
        </label>
        {element.type === 'variable' ? (
          <select
            value={element.content}
            onChange={(e) => onUpdate({ content: e.target.value })}
            style={{
              width: '100%',
              padding: '8px',
              fontSize: '14px',
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
            }}
          >
            {AVAILABLE_VARIABLES.map((varName) => (
              <option key={varName} value={varName}>
                {varName}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            value={element.content}
            onChange={(e) => onUpdate({ content: e.target.value })}
            style={{
              width: '100%',
              padding: '8px',
              fontSize: '14px',
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
            }}
          />
        )}
      </div>

      {/* Position */}
      <div style={{ marginBottom: '15px' }}>
        <label style={{ color: colors.textSecondary, fontSize: '14px', display: 'block', marginBottom: '8px' }}>
          Position
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          <div>
            <label style={{ color: colors.textSecondary, fontSize: '12px', display: 'block', marginBottom: '4px' }}>
              X
            </label>
            <button
              onClick={() => openKeypad('x', element.x, { min: 0, max: labelWidth || 799, title: 'X Position' })}
              style={{
                width: '100%',
                padding: '6px',
                fontSize: '14px',
                border: `1px solid ${colors.border}`,
                borderRadius: '6px',
                backgroundColor: colors.white,
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              {element.x}
            </button>
          </div>
          <div>
            <label style={{ color: colors.textSecondary, fontSize: '12px', display: 'block', marginBottom: '4px' }}>
              Y
            </label>
            <button
              onClick={() => openKeypad('y', element.y, { min: 0, max: 450, title: 'Y Position' })}
              style={{
                width: '100%',
                padding: '6px',
                fontSize: '14px',
                border: `1px solid ${colors.border}`,
                borderRadius: '6px',
                backgroundColor: colors.white,
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              {element.y}
            </button>
          </div>
        </div>
      </div>

      {/* Font Settings */}
      {element.type !== 'barcode' && (
        <div style={{ marginBottom: '15px' }}>
          <label style={{ color: colors.textSecondary, fontSize: '14px', display: 'block', marginBottom: '8px' }}>
            Font Size
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div>
              <label style={{ color: colors.textSecondary, fontSize: '12px', display: 'block', marginBottom: '4px' }}>
                Height
              </label>
              <button
                onClick={() => openKeypad('fontSize', element.fontSize || 25, { min: 10, max: 100, title: 'Font Height' })}
                style={{
                  width: '100%',
                  padding: '6px',
                  fontSize: '14px',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  backgroundColor: colors.white,
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                {element.fontSize || 25}
              </button>
            </div>
            <div>
              <label style={{ color: colors.textSecondary, fontSize: '12px', display: 'block', marginBottom: '4px' }}>
                Width
              </label>
              <button
                onClick={() => openKeypad('fontWidth', element.fontWidth || 25, { min: 10, max: 100, title: 'Font Width' })}
                style={{
                  width: '100%',
                  padding: '6px',
                  fontSize: '14px',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  backgroundColor: colors.white,
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                {element.fontWidth || 25}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Barcode Settings */}
      {element.type === 'barcode' && (
        <div style={{ marginBottom: '15px' }}>
          <label style={{ color: colors.textSecondary, fontSize: '14px', display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>
            Barcode Settings
          </label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              <label style={{ color: colors.textSecondary, fontSize: '12px', display: 'block', marginBottom: '4px' }}>
                Orientation
              </label>
              <select
                value={element.barcodeType || 'BCR'}
                onChange={(e) => onUpdate({ barcodeType: e.target.value as 'BCR' | 'BCB' })}
                style={{
                  width: '100%',
                  padding: '8px',
                  fontSize: '14px',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  backgroundColor: colors.white,
                }}
              >
                <option value="BCR">BCR - Right (Vertical)</option>
                <option value="BCB">BCB - Bottom (Horizontal)</option>
              </select>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label style={{ color: colors.textSecondary, fontSize: '12px' }}>
                  Height (dots)
                </label>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    onClick={() => onUpdate({ barcodeHeight: Math.max(20, (element.barcodeHeight || 60) - 5) })}
                    style={{
                      padding: '2px 8px',
                      fontSize: '12px',
                      backgroundColor: colors.grey,
                      border: `1px solid ${colors.border}`,
                      borderRadius: '4px',
                      cursor: 'pointer',
                    }}
                  >
                    -5
                  </button>
                  <button
                    onClick={() => onUpdate({ barcodeHeight: (element.barcodeHeight || 60) + 5 })}
                    style={{
                      padding: '2px 8px',
                      fontSize: '12px',
                      backgroundColor: colors.grey,
                      border: `1px solid ${colors.border}`,
                      borderRadius: '4px',
                      cursor: 'pointer',
                    }}
                  >
                    +5
                  </button>
                </div>
              </div>
              <button
                onClick={() => openKeypad('barcodeHeight', element.barcodeHeight || 60, { min: 20, max: 200, title: 'Barcode Height' })}
                style={{
                  width: '100%',
                  padding: '8px',
                  fontSize: '14px',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  backgroundColor: colors.white,
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                {element.barcodeHeight || 60}
              </button>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label style={{ color: colors.textSecondary, fontSize: '12px' }}>
                  Module Width (BY)
                </label>
                <span style={{ fontSize: '11px', color: colors.textSecondary }}>
                  {element.barcodeModuleWidth || 2}x
                </span>
              </div>
              <button
                onClick={() => openKeypad('barcodeModuleWidth', element.barcodeModuleWidth || 2, { min: 1, max: 10, title: 'Module Width' })}
                style={{
                  width: '100%',
                  padding: '8px',
                  fontSize: '14px',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  backgroundColor: colors.white,
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                {element.barcodeModuleWidth || 2}
              </button>
            </div>
            <div style={{ 
              padding: '10px', 
              backgroundColor: `${colors.primary}08`, 
              borderRadius: '6px',
              border: `1px solid ${colors.primary}20`,
            }}>
              <div style={{ fontSize: '11px', color: colors.textSecondary, marginBottom: '4px', fontWeight: 'bold' }}>
                Quick Position Adjustments
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
                <button
                  onClick={() => onUpdate({ x: Math.max(0, element.x - 10) })}
                  style={{ padding: '6px', fontSize: '11px', backgroundColor: colors.grey, border: `1px solid ${colors.border}`, borderRadius: '4px', cursor: 'pointer' }}
                  title="Move left 10px"
                >
                  ← Left
                </button>
                <button
                  onClick={() => onUpdate({ y: Math.max(0, element.y - 10) })}
                  style={{ padding: '6px', fontSize: '11px', backgroundColor: colors.grey, border: `1px solid ${colors.border}`, borderRadius: '4px', cursor: 'pointer' }}
                  title="Move up 10px"
                >
                  ↑ Up
                </button>
                <button
                  onClick={() => onUpdate({ x: element.x + 10 })}
                  style={{ padding: '6px', fontSize: '11px', backgroundColor: colors.grey, border: `1px solid ${colors.border}`, borderRadius: '4px', cursor: 'pointer' }}
                  title="Move right 10px"
                >
                  Right →
                </button>
                <button
                  onClick={() => onUpdate({ y: element.y + 10 })}
                  style={{ padding: '6px', fontSize: '11px', backgroundColor: colors.grey, border: `1px solid ${colors.border}`, borderRadius: '4px', cursor: 'pointer' }}
                  title="Move down 10px"
                >
                  ↓ Down
                </button>
                <button
                  onClick={() => {
                    if (labelWidth) {
                      onUpdate({ x: labelWidth - (element.barcodeHeight || 60) - 10 })
                    }
                  }}
                  style={{ padding: '6px', fontSize: '11px', backgroundColor: colors.primary, color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                  title="Align to right edge"
                >
                  → Right Edge
                </button>
                <button
                  onClick={() => onUpdate({ x: 10 })}
                  style={{ padding: '6px', fontSize: '11px', backgroundColor: colors.primary, color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                  title="Align to left edge"
                >
                  ← Left Edge
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Enable/Disable */}
      <div style={{ marginTop: '15px', paddingTop: '15px', borderTop: `1px solid ${colors.border}` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <label style={{ color: colors.text, fontSize: '14px', fontWeight: 'bold' }}>
            Enabled
          </label>
          <Switch
            checked={element.enabled}
            onChange={(checked) => onUpdate({ enabled: checked })}
          />
        </div>
      </div>

      {/* Numeric Keypad */}
      {keypadField && keypadConfig && (
        <NumericKeypad
          value={keypadValue}
          onChange={handleKeypadConfirm}
          onClose={handleKeypadClose}
          title={keypadConfig.title}
          min={keypadConfig.min}
          max={keypadConfig.max}
          step={1}
        />
      )}
    </div>
  )
}

// List View Component
function ListView({
  elements,
  selectedElement,
  onSelect,
  onUpdate,
  onDuplicate,
  onDelete,
  onAdd,
  labelWidth,
}: {
  elements: LabelElement[]
  selectedElement: string | null
  onSelect: (id: string) => void
  onUpdate: (id: string, updates: Partial<LabelElement>) => void
  onDuplicate: (id: string) => void
  onDelete: (id: string) => void
  onAdd: (type: 'text' | 'barcode' | 'variable') => void
  labelWidth?: number
}) {
  const colors = {
    text: '#333',
    textSecondary: '#666',
    border: '#ddd',
    primary: '#007bff',
    grey: '#f5f5f5',
    white: '#fff',
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 400px', gap: '20px' }}>
      <div
        style={{
          backgroundColor: colors.white,
          borderRadius: '8px',
          padding: '20px',
          border: `1px solid ${colors.border}`,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h3 style={{ fontSize: '18px', fontWeight: 'bold', color: colors.text, margin: 0 }}>
            All Elements ({elements.length})
          </h3>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={() => onAdd('text')}
              style={{
                padding: '8px 12px',
                backgroundColor: colors.primary,
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '12px',
              }}
            >
              + Text
            </button>
            <button
              onClick={() => onAdd('variable')}
              style={{
                padding: '8px 12px',
                backgroundColor: colors.primary,
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '12px',
              }}
            >
              + Variable
            </button>
            <button
              onClick={() => onAdd('barcode')}
              style={{
                padding: '8px 12px',
                backgroundColor: colors.primary,
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '12px',
              }}
            >
              + Barcode
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {elements.map((element) => (
            <div
              key={element.id}
              style={{
                padding: '15px',
                backgroundColor: selectedElement === element.id ? `${colors.primary}10` : colors.grey,
                borderRadius: '6px',
                border: `2px solid ${selectedElement === element.id ? colors.primary : 'transparent'}`,
                cursor: 'pointer',
              }}
              onClick={() => onSelect(element.id)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '10px' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 'bold', marginBottom: '4px', color: colors.text }}>
                    {element.type === 'variable' ? 'Variable' : element.type === 'barcode' ? 'Barcode' : 'Text'}
                  </div>
                  <div style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '8px' }}>
                    {element.content}
                  </div>
                  <div style={{ fontSize: '12px', color: colors.textSecondary }}>
                    Position: ({element.x}, {element.y})
                    {element.type !== 'barcode' && element.fontSize && ` | Font: ${element.fontSize}×${element.fontWidth}`}
                    {element.type === 'barcode' && ` | Height: ${element.barcodeHeight} | Type: ${element.barcodeType}`}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <Switch
                    checked={element.enabled}
                    onChange={(checked) => onUpdate(element.id, { enabled: checked })}
                  />
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onDuplicate(element.id)
                    }}
                    style={{
                      padding: '6px',
                      backgroundColor: colors.primary,
                      color: 'white',
                      border: 'none',
                      borderRadius: '4px',
                      cursor: 'pointer',
                    }}
                    title="Duplicate"
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onDelete(element.id)
                    }}
                    style={{
                      padding: '6px',
                      backgroundColor: '#dc3545',
                      color: 'white',
                      border: 'none',
                      borderRadius: '4px',
                      cursor: 'pointer',
                    }}
                    title="Delete"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {selectedElement && (
        <ElementEditor
          element={elements.find((el) => el.id === selectedElement)!}
          onUpdate={(updates) => onUpdate(selectedElement, updates)}
          onDuplicate={() => onDuplicate(selectedElement)}
          onDelete={() => onDelete(selectedElement)}
          labelWidth={labelWidth}
        />
      )}
    </div>
  )
}
