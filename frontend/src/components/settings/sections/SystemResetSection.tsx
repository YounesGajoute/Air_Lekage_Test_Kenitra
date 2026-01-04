import { useState, useEffect, useRef, useCallback } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { colors } from '../../../lib/colors'
import { AlertTriangle, Trash2, Database, RotateCcw, Settings, CheckSquare, Square, Play, FileArchive, Download, Upload, Save, HardDrive, TestTube, FileText, Timer, Cpu, Network, Activity, ToggleLeft, Terminal } from 'lucide-react'
import ipcClient from '../../../services/ipcClient'
import { settingsApi } from '../../../services/settingsApi'
import { usbService, type USBDevice } from '../../../services/usbService'
import { USBFileBrowser } from '../../reference/USBFileBrowser'
import { SystemOperationLoadingScreen } from '../../ui/SystemOperationLoadingScreen'
import DialogVirtualKeyboard from '../../auth/DialogVirtualKeyboard'
import { Dialog, DialogContent, DialogHeader, DialogDescription } from '../../ui/dialog'
import { Switch } from '../../ui/Switch'
import { CHAMBER_COUNT } from '../../../constants/chamberCount'
import { Card } from '../../ui/Card'
import { Button } from '../../ui/Button'
import { Section } from '../../ui/Section'

type SystemTab = 
  | 'system-reset'
  | 'system-config'
  | 'test-timeouts'
  | 'gpio-config'
  | 'ethercat-config'
  | 'service-status'
  | 'service-control'
  | 'shell-scripts'

interface ResetOptions {
  all: boolean
  testData: boolean
  calibration: boolean
  state: boolean
  config: boolean
  disableMock: boolean
  dryRun: boolean
  noBackup: boolean
  dbPath: string
  keepUsers: string
  removeUsers: string
  enableLogin: boolean
}

export default function SystemResetSection() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ success: boolean; output: string; error?: string } | null>(null)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const [creatingArchive, setCreatingArchive] = useState(false)
  const [usbConnected, setUsbConnected] = useState(false)
  const [, setUsbDevices] = useState<USBDevice[]>([])
  const [selectedUSBPath, setSelectedUSBPath] = useState<string | null>(null)
  const [exportingArchiveToUSB, setExportingArchiveToUSB] = useState(false)
  const selectedUSBPathRef = useRef<string | null>(null)
  const [showUpdateFileBrowser, setShowUpdateFileBrowser] = useState(false)
  const [showUpdateConfirmation, setShowUpdateConfirmation] = useState(false)
  const [selectedUpdateFile, setSelectedUpdateFile] = useState<{ path: string; name: string } | null>(null)
  const [postUpdateAction, setPostUpdateAction] = useState<'reboot' | 'build' | 'build-reboot'>('reboot')
  const [updating, setUpdating] = useState(false)
  const [showUpdateLoading, setShowUpdateLoading] = useState(false)
  const [exportingArchive, setExportingArchive] = useState(false)
  const [showExportLoading, setShowExportLoading] = useState(false)
  const [showRestoreLoading, setShowRestoreLoading] = useState(false)
  const [showCreateArchiveLoading, setShowCreateArchiveLoading] = useState(false)
  const [serialNumber, setSerialNumber] = useState('')
  const [savingSerialNumber, setSavingSerialNumber] = useState(false)
  const [quickpass, setQuickpass] = useState(false)
  const [savingQuickpass, setSavingQuickpass] = useState(false)
  const [showRestoreFileBrowser, setShowRestoreFileBrowser] = useState(false)
  const [showRestoreFileBrowserLocal, setShowRestoreFileBrowserLocal] = useState(false)
  const [showRestoreConfirmation, setShowRestoreConfirmation] = useState(false)
  const [selectedRestoreFile, setSelectedRestoreFile] = useState<{ path: string; name: string } | null>(null)
  const [restoringDatabase, setRestoringDatabase] = useState(false)
  const [databaseBackups, setDatabaseBackups] = useState<Array<{ name: string; path: string; size: number; modified: string }>>([])
  const [serialNumberInputActive, setSerialNumberInputActive] = useState(false)
  const serialNumberInputRef = useRef<HTMLInputElement | null>(null)
  const [mockTestConfigDialogOpen, setMockTestConfigDialogOpen] = useState(false)
  const [mockTestConfig, setMockTestConfig] = useState<any>(null)
  const [activeTab, setActiveTab] = useState<SystemTab>('system-reset')
  const [services, setServices] = useState<Array<{ 
    name: string; 
    displayName?: string;
    systemctlName?: string;
    active: boolean; 
    enabled: boolean; 
    status: string; 
    filePath: string;
    installed?: boolean;
    isTemplate?: boolean;
    activeInstances?: string[];
  }>>([])
  const [rules, setRules] = useState<Array<{ name: string; filePath: string }>>([])
  const [loadingServices, setLoadingServices] = useState(false)
  const [selectedService, setSelectedService] = useState<string | null>(null)
  const [serviceDetails, setServiceDetails] = useState<any>(null)
  const [shellScriptOutput, setShellScriptOutput] = useState<{ stdout: string; stderr: string; exitCode: number | null } | null>(null)
  const [executingScript, setExecutingScript] = useState(false)
  const [installingService, setInstallingService] = useState<string | null>(null)
  const [reloadingSystemd, setReloadingSystemd] = useState(false)
  const [installingRules, setInstallingRules] = useState<string | null>(null)
  const [buildingApp, setBuildingApp] = useState(false)
  const [systemConfig, setSystemConfig] = useState<any>(null)
  const [systemConfigLoading, setSystemConfigLoading] = useState(false)
  const [systemConfigEditing, setSystemConfigEditing] = useState(false)
  const [systemConfigContent, setSystemConfigContent] = useState('')
  const [testTimeoutsConfig, setTestTimeoutsConfig] = useState<any>(null)
  const [testTimeoutsLoading, setTestTimeoutsLoading] = useState(false)
  const [testTimeoutsEditing, setTestTimeoutsEditing] = useState(false)
  const [testTimeoutsContent, setTestTimeoutsContent] = useState('')
  const [gpioConfig, setGpioConfig] = useState<any>(null)
  const [gpioConfigLoading, setGpioConfigLoading] = useState(false)
  const [gpioConfigEditing, setGpioConfigEditing] = useState(false)
  const [gpioConfigContent, setGpioConfigContent] = useState('')
  const [ethercatConfig, setEthercatConfig] = useState<any>(null)
  const [ethercatConfigLoading, setEthercatConfigLoading] = useState(false)
  const [ethercatConfigEditing, setEthercatConfigEditing] = useState(false)
  const [ethercatConfigContent, setEthercatConfigContent] = useState('')
  const [savingConfig, setSavingConfig] = useState<string | null>(null)
  const [options, setOptions] = useState<ResetOptions>({
    all: false,
    testData: false,
    calibration: false,
    state: false,
    config: false,
    disableMock: false,
    dryRun: false,
    noBackup: false,
    dbPath: '',
    keepUsers: '',
    removeUsers: '',
    enableLogin: false,
  })

  const isAdminBypassed = (user?.username === 'admin' && (user?.is_bypassed === true || user?.is_bypassed === 1))

  useEffect(() => {
    if (isAdminBypassed) {
      loadSerialNumber()
      loadDatabaseBackups()
    }
  }, [isAdminBypassed])

  const loadSerialNumber = async () => {
    try {
      const settings = await settingsApi.getSystemSettings()
      setSerialNumber(settings.serial_number || '')
      setQuickpass(settings.quickpass ?? false)
    } catch (err) {
      console.error('Failed to load serial number:', err)
    }
  }

  const handleSaveSerialNumber = useCallback(async () => {
    try {
      setSavingSerialNumber(true)
      setError(null)
      await settingsApi.updateSystemSettings({ serial_number: serialNumber })
      setError(null)
      setSerialNumberInputActive(false)
    } catch (err: any) {
      setError(err.message || 'Failed to save serial number')
    } finally {
      setSavingSerialNumber(false)
    }
  }, [serialNumber])

  const handleQuickpassChange = useCallback(async (checked: boolean) => {
    const previousValue = quickpass
    try {
      setSavingQuickpass(true)
      setError(null)
      // Update optimistically
      setQuickpass(checked)
      await settingsApi.updateSystemSettings({ quickpass: checked })
      // Reload from server to ensure consistency
      const settings = await settingsApi.getSystemSettings(true) // force refresh
      setQuickpass(settings.quickpass ?? false)
      setError(null)
    } catch (err: any) {
      // Rollback on error
      setQuickpass(previousValue)
      setError(err.message || 'Failed to save QuickPass setting')
      console.error('Failed to save QuickPass setting:', err)
    } finally {
      setSavingQuickpass(false)
    }
  }, [quickpass])

  const handleSerialNumberKeyPress = useCallback((key: string) => {
    setSerialNumber(prev => prev + key)
    if (serialNumberInputRef.current) {
      serialNumberInputRef.current.focus()
    }
  }, [])

  const handleSerialNumberBackspace = useCallback(() => {
    setSerialNumber(prev => prev.slice(0, -1))
    if (serialNumberInputRef.current) {
      serialNumberInputRef.current.focus()
    }
  }, [])

  const handleSerialNumberClear = useCallback(() => {
    setSerialNumber('')
    if (serialNumberInputRef.current) {
      serialNumberInputRef.current.focus()
    }
  }, [])

  const handleSerialNumberEnter = useCallback(() => {
    // Just close keyboard - user can click Save button separately
    setSerialNumberInputActive(false)
  }, [])

  const handleCloseSerialNumberKeyboard = useCallback(() => {
    setSerialNumberInputActive(false)
  }, [])

  const loadDatabaseBackups = async () => {
    try {
      const response = await ipcClient.listDatabaseBackups()
      if (response.success) {
        setDatabaseBackups(response.backups || [])
      }
    } catch (err) {
      console.error('Failed to load database backups:', err)
    }
  }

  const handleRestoreFromLocal = () => {
    setShowRestoreFileBrowserLocal(true)
    setError(null)
  }

  const handleRestoreFromUSB = () => {
    if (!usbConnected || !selectedUSBPath) {
      setError('No USB device detected. Please insert a USB drive and wait for it to be detected.')
      return
    }
    setShowRestoreFileBrowser(true)
    setError(null)
  }

  const handleRestoreFileSelect = (filePath: string, fileName: string) => {
    setSelectedRestoreFile({ path: filePath, name: fileName })
    setShowRestoreFileBrowser(false)
    setShowRestoreConfirmation(true)
  }

  const handleRestoreConfirm = async () => {
    if (!selectedRestoreFile) {
      setError('No backup file selected')
      return
    }

    setShowRestoreConfirmation(false)
    setRestoringDatabase(true)
    setShowRestoreLoading(true)
    setError(null)

    try {
      const response = await ipcClient.restoreDatabase(selectedRestoreFile.path)
      
      if (response.success) {
        setShowRestoreLoading(false)
        setRestoringDatabase(false)
        setError(null)
        alert('Database restored successfully. The application may need to be restarted.')
        setSelectedRestoreFile(null)
        loadDatabaseBackups()
      } else {
        setShowRestoreLoading(false)
        setRestoringDatabase(false)
        setError(response.error || 'Database restore failed')
      }
    } catch (err: any) {
      setShowRestoreLoading(false)
      setRestoringDatabase(false)
      setError(err.message || 'Failed to restore database')
    }
  }

  const handleOpenMockTestConfig = async () => {
    try {
      const config = await settingsApi.getMockTestConfig()
      let chambersObj = config.chambers
      if (config.chambers instanceof Map) {
        chambersObj = {}
        config.chambers.forEach((value: any, key: number) => {
          chambersObj[key] = value
        })
      } else if (!config.chambers || typeof config.chambers !== 'object') {
        chambersObj = {}
      }
      
      setMockTestConfig({
        enabled: config.enabled ?? false,
        chambers: chambersObj,
      })
      setMockTestConfigDialogOpen(true)
    } catch (error: any) {
      setError(`Error loading mock test config: ${error.message}`)
    }
  }

  const handleSaveMockTestConfig = async () => {
    try {
      const configToSave = {
        enabled: mockTestConfig.enabled,
        chambers: new Map<number, any>(),
      }
      
      if (mockTestConfig.chambers && typeof mockTestConfig.chambers === 'object') {
        Object.keys(mockTestConfig.chambers).forEach((key) => {
          const chamberIdx = parseInt(key, 10)
          if (!isNaN(chamberIdx)) {
            configToSave.chambers.set(chamberIdx, mockTestConfig.chambers[key])
          }
        })
      }
      
      await settingsApi.updateMockTestConfig(configToSave)
      setMockTestConfigDialogOpen(false)
      setError(null)
    } catch (error: any) {
      setError(`Error saving mock test config: ${error.message}`)
    }
  }

  useEffect(() => {
    if (!isAdminBypassed) {
      return
    }

    usbService.initialize()
    
    // Subscribe to USB status changes
    let isSubscribed = true
    const unsubscribe = usbService.onStatusChange((status) => {
      if (!isSubscribed) return
      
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
    
    // Initial USB status check
    usbService.checkStatus().then((status) => {
      if (isSubscribed) {
        setUsbConnected(status.usb_connected)
        const devices = status.devices || []
        setUsbDevices(devices)
        if (devices.length > 0) {
          const writableDevice = devices.find((d: USBDevice) => d.writable && d.available)
          if (writableDevice) {
            setSelectedUSBPath(writableDevice.path)
          } else {
            const availableDevice = devices.find((d: USBDevice) => d.available)
            if (availableDevice) {
              setSelectedUSBPath(availableDevice.path)
            } else {
              setSelectedUSBPath(devices[0].path)
            }
          }
        }
      }
    }).catch((err) => {
      console.error('Error checking USB status:', err)
    })
    
    return () => {
      isSubscribed = false
      unsubscribe()
    }
  }, [user?.username, user?.is_bypassed])

  useEffect(() => {
    selectedUSBPathRef.current = selectedUSBPath
  }, [selectedUSBPath])
  if (!isAdminBypassed) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', color: colors.textSecondary }}>
        <AlertTriangle size={48} style={{ margin: '0 auto 20px', color: colors.error }} />
        <p style={{ fontSize: '18px', fontWeight: 'bold' }}>Access Denied</p>
        <p style={{ fontSize: '14px', marginTop: '10px' }}>
          System Reset is only available to bypass admin (username: 'admin' with bypass enabled)
        </p>
      </div>
    )
  }

  const handleOptionChange = (key: keyof ResetOptions, value: boolean | string) => {
    setOptions(prev => {
      const updated = { ...prev, [key]: value }
      
      if (key === 'all' && value === true) {
        updated.testData = false
        updated.calibration = false
        updated.state = false
        updated.config = false
      } else if (key !== 'all' && value === true) {
        updated.all = false
      }
      
      return updated
    })
  }

  const handleExecute = async () => {
    if (!options.all && !options.testData && !options.calibration && !options.state && !options.config) {
      setError('Please select at least one category to clear')
      return
    }

    setShowConfirmation(true)
    setError(null)
    setResult(null)
  }

  const handleConfirmExecute = async () => {
    setLoading(true)
    setError(null)
    setResult(null)
    setShowConfirmation(false)

    try {
      const response = await ipcClient.systemReset(options)
      
      setResult({
        success: response.success,
        output: response.success ? 'System reset completed successfully.' : '',
        error: response.error || undefined
      })

      if (!response.success) {
        setError(response.error || 'System reset failed')
      } else {
        setError(null)
      }
    } catch (err: any) {
      setError(err.message || 'Failed to execute system reset')
      setResult({
        success: false,
        output: '',
        error: err.message || 'Unknown error'
      })
    } finally {
      setLoading(false)
    }
  }

  const handleCreateArchive = async () => {
    let cleanupProgressListener: (() => void) | undefined = undefined

    try {
      setCreatingArchive(true)
      setShowCreateArchiveLoading(true)
      setError(null)

      // Set up progress listener
      if (typeof window !== 'undefined' && window.electronAPI && (window.electronAPI as any).onArchiveProgress) {
        cleanupProgressListener = (window.electronAPI as any).onArchiveProgress((progress: any) => {
          // Progress updates will be shown in the loading screen
          console.log('Archive progress:', progress)
        })
      }

      const response = await ipcClient.createArchive()
      
      if (cleanupProgressListener) {
        cleanupProgressListener()
        cleanupProgressListener = undefined
      }

      if (response.success) {
        // Close progress screen immediately after successful creation
        setShowCreateArchiveLoading(false)
        setCreatingArchive(false)
        setError(null)
      } else {
        setShowCreateArchiveLoading(false)
        setCreatingArchive(false)
        setError(response.error || 'Archive creation failed')
      }
    } catch (err: any) {
      if (cleanupProgressListener) {
        cleanupProgressListener()
      }
      setShowCreateArchiveLoading(false)
      setCreatingArchive(false)
      setError(err.message || 'Failed to create archive')
    }
  }


  const handleExportArchiveToUSB = async () => {
    if (!usbConnected || !selectedUSBPath) {
      setError('No USB device detected. Please insert a USB drive and wait for it to be detected.')
      return
    }

    let cleanupProgressListener: (() => void) | undefined = undefined

    try {
      setExportingArchive(true)
      setShowExportLoading(true)
      setError(null)

      // Set up progress listener
      if (typeof window !== 'undefined' && window.electronAPI && (window.electronAPI as any).onArchiveProgress) {
        cleanupProgressListener = (window.electronAPI as any).onArchiveProgress((progress: any) => {
          // Progress updates will be shown in the loading screen
          console.log('Archive progress:', progress)
        })
      }

      const response = await ipcClient.createAndExportArchiveToUSB(selectedUSBPath)
      
      if (cleanupProgressListener) {
        cleanupProgressListener()
        cleanupProgressListener = undefined
      }

      if (response.success) {
        // Close progress screen immediately after successful export
        setShowExportLoading(false)
        setExportingArchive(false)
        setError(null)
      } else {
        setShowExportLoading(false)
        setExportingArchive(false)
        setError(response.error || 'Failed to create and export archive to USB')
      }
    } catch (err: any) {
      if (cleanupProgressListener) {
        cleanupProgressListener()
        cleanupProgressListener = undefined
      }
      setShowExportLoading(false)
      setExportingArchive(false)
      setError(err.message || 'Failed to create and export archive to USB')
    }
  }

  const handleUpdateClick = () => {
    if (!usbConnected || !selectedUSBPath) {
      setError('No USB device detected. Please insert a USB drive and wait for it to be detected.')
      return
    }
    setShowUpdateFileBrowser(true)
    setError(null)
  }

  const handleUpdateFileSelect = (filePath: string, fileName: string) => {
    setSelectedUpdateFile({ path: filePath, name: fileName })
    setShowUpdateFileBrowser(false)
    setShowUpdateConfirmation(true)
  }

  const handleUpdateConfirm = async () => {
    if (!selectedUpdateFile || !selectedUSBPath) {
      setError('No file selected')
      return
    }

    setShowUpdateConfirmation(false)
    setUpdating(true)
    setShowUpdateLoading(true)
    setError(null)

    try {
      const response = await ipcClient.systemUpdateFromUSB(selectedUSBPath, selectedUpdateFile.path, postUpdateAction)
      
      if (!response.success) {
        setError(response.error || 'System update failed')
        setUpdating(false)
        setShowUpdateLoading(false)
      }
      // If successful, the system will reboot, so we don't need to reset these states
    } catch (err: any) {
      setError(err.message || 'Failed to perform system update')
      setUpdating(false)
      setShowUpdateLoading(false)
    }
  }

  const Checkbox = ({ 
    label, 
    checked, 
    onChange, 
    description,
    icon: Icon 
  }: { 
    label: string
    checked: boolean
    onChange: (checked: boolean) => void
    description?: string
    icon?: any
  }) => (
    <div style={{ 
      display: 'flex', 
      alignItems: 'flex-start', 
      gap: '12px',
      padding: '12px',
      backgroundColor: colors.white,
      border: `1px solid ${colors.border}`,
      borderRadius: '8px',
      cursor: 'pointer',
      transition: 'all 0.2s',
    }}
    onClick={() => onChange(!checked)}
    onMouseEnter={(e) => {
      e.currentTarget.style.backgroundColor = colors.grey
    }}
    onMouseLeave={(e) => {
      e.currentTarget.style.backgroundColor = colors.white
    }}
    >
      <div style={{ marginTop: '2px' }}>
        {checked ? (
          <CheckSquare size={24} color={colors.primary} />
        ) : (
          <Square size={24} color={colors.textSecondary} />
        )}
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ 
          display: 'flex', 
          alignItems: 'center', 
          gap: '8px',
          marginBottom: description ? '4px' : '0'
        }}>
          {Icon && <Icon size={18} color={colors.textSecondary} />}
          <label style={{ 
            fontSize: '16px', 
            fontWeight: '600', 
            color: colors.text,
            cursor: 'pointer',
            userSelect: 'none'
          }}>
            {label}
          </label>
        </div>
        {description && (
          <p style={{ 
            fontSize: '13px', 
            color: colors.textSecondary,
            margin: 0,
            lineHeight: '1.4'
          }}>
            {description}
          </p>
        )}
      </div>
    </div>
  )

  const TextInput = ({ 
    label, 
    value, 
    onChange, 
    placeholder,
    description 
  }: { 
    label: string
    value: string
    onChange: (value: string) => void
    placeholder?: string
    description?: string
  }) => (
    <div style={{ marginBottom: '16px' }}>
      <label style={{ 
        display: 'block', 
        marginBottom: '6px', 
        fontSize: '14px', 
        fontWeight: '600', 
        color: colors.text 
      }}>
        {label}
      </label>
      {description && (
        <p style={{ 
          fontSize: '12px', 
          color: colors.textSecondary, 
          marginBottom: '8px',
          marginTop: 0
        }}>
          {description}
        </p>
      )}
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          width: '100%',
          padding: '10px 12px',
          fontSize: '14px',
          border: `1px solid ${colors.border}`,
          borderRadius: '6px',
          backgroundColor: colors.white,
          color: colors.text,
        }}
      />
    </div>
  )

  const tabs = [
    { id: 'system-reset' as SystemTab, label: 'System Reset', icon: RotateCcw },
    { id: 'system-config' as SystemTab, label: 'System Config', icon: FileText },
    { id: 'test-timeouts' as SystemTab, label: 'Test Timeouts', icon: Timer },
    { id: 'gpio-config' as SystemTab, label: 'GPIO Config', icon: Cpu },
    { id: 'ethercat-config' as SystemTab, label: 'EtherCAT Config', icon: Network },
    { id: 'service-status' as SystemTab, label: 'Service Status', icon: Activity },
    { id: 'service-control' as SystemTab, label: 'Service Control', icon: ToggleLeft },
    { id: 'shell-scripts' as SystemTab, label: 'Shell Scripts', icon: Terminal },
  ]

  const renderSystemResetTab = () => {
    return (
      <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        <Section>
          <Card 
            title="Category Options" 
            icon={Database}
            description="Select which data categories to clear during system reset"
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <Checkbox
                label="Clear All Categories"
                checked={options.all}
                onChange={(checked) => handleOptionChange('all', checked)}
                description="Clears all categories: Test & Operational Data (test_runs, chamber_test_results, error_history, audit_log, scan_history, counter_overrides, sessions), Calibration & Reference Data (calibration_events, chamber_offsets, test_references, reference_chamber_settings), State Data (resets counter_state), and Configuration Data (cleans users and system_settings). This is equivalent to selecting all individual categories."
                icon={Trash2}
              />
              <Checkbox
                label="Test & Operational Data"
                checked={options.testData}
                onChange={(checked) => handleOptionChange('testData', checked)}
                description="Clears all test execution records and operational data: test_runs (all test executions), chamber_test_results (individual chamber results), error_history (all error logs), audit_log (audit trail), scan_history (barcode scans), counter_overrides (counter override records), sessions (all user sessions)"
                icon={Trash2}
              />
              <Checkbox
                label="Calibration & Reference Data"
                checked={options.calibration}
                onChange={(checked) => handleOptionChange('calibration', checked)}
                description="Clears all calibration and reference data: calibration_events (calibration event records), chamber_offsets (pressure offset values), test_references (test reference definitions), reference_chamber_settings (reference chamber configurations). Customer should perform their own calibration."
                icon={Database}
              />
              <Checkbox
                label="State Data"
                checked={options.state}
                onChange={(checked) => handleOptionChange('state', checked)}
                description="Resets counter_state table to initial values: current_counter = 0, last_barcode = NULL, last_reference_id = NULL, scan_count = 0, reset_pending = 0"
                icon={RotateCcw}
              />
              <Checkbox
                label="Configuration Data"
                checked={options.config}
                onChange={(checked) => handleOptionChange('config', checked)}
                description="Cleans configuration data: removes test user accounts (use keep-users or remove-users options to specify), resets user override statistics (override_count, last_override_date, is_bypassed), and updates system_settings (if disable-mock or enable-login options are selected)"
                icon={Settings}
              />
            </div>
            
            {/* Execute System Reset Button */}
            <div style={{ 
              marginTop: '24px',
              paddingTop: '24px',
              borderTop: `2px solid ${colors.border}`
            }}>
              <Button
                onClick={handleExecute}
                disabled={loading || (!options.all && !options.testData && !options.calibration && !options.state && !options.config)}
                variant="danger"
                size="lg"
                icon={Play}
                fullWidth
              >
                {loading ? 'Executing...' : options.dryRun ? 'Preview System Reset (Dry Run)' : 'Execute System Reset'}
              </Button>
            </div>
          </Card>
        </Section>

        <Section>
          <Card 
            title="Safety Options" 
            icon={AlertTriangle}
            description="Configure safety and preview options before executing reset"
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <Checkbox
                label="Dry Run (Preview Only)"
                checked={options.dryRun}
                onChange={(checked) => handleOptionChange('dryRun', checked)}
                description="Show what would be done without making changes. No data will be modified."
                icon={AlertTriangle}
              />
              <Checkbox
                label="Skip Backup"
                checked={options.noBackup}
                onChange={(checked) => handleOptionChange('noBackup', checked)}
                description="Skip automatic backup creation before reset (NOT RECOMMENDED)"
                icon={AlertTriangle}
              />
            </div>
          </Card>
        </Section>

        <Section>
          <Card 
            title="Database Options" 
            icon={Database}
            description="Configure database path and restore options"
          >
            <TextInput
              label="Database Path (Optional)"
              value={options.dbPath}
              onChange={(value) => handleOptionChange('dbPath', value)}
              placeholder="e.g., /home/bot/Air_Leakage_Test/data/techmac_unified.db"
              description="Custom database path. Leave empty to use default location."
            />
          </Card>
        </Section>

        <Section>
          <Card 
            title="User Management Options" 
            icon={Settings}
            description="Configure which users to keep or remove during reset"
          >
            <TextInput
              label="Keep Users (Optional)"
              value={options.keepUsers}
              onChange={(value) => handleOptionChange('keepUsers', value)}
              placeholder="e.g., 1,2,3,4"
              description="Comma-separated user IDs to keep during config reset. Default: 1,2,3,4 (admin, maintenance, operator, quality)"
            />
            <TextInput
              label="Remove Users (Optional)"
              value={options.removeUsers}
              onChange={(value) => handleOptionChange('removeUsers', value)}
              placeholder="e.g., 5,8,9,10,11"
              description="Comma-separated user IDs to remove during config reset. This overrides keep-users if both are specified."
            />
          </Card>
        </Section>

        <Section>
          <Card 
            title="System Settings" 
            icon={Settings}
            description="Configure system-level settings during reset"
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <Checkbox
                label="Disable Mock Hardware"
                checked={options.disableMock}
                onChange={(checked) => handleOptionChange('disableMock', checked)}
                description="Disable mock hardware in system settings (CRITICAL for production)"
              />
              <Checkbox
                label="Enable Login Requirement"
                checked={options.enableLogin}
                onChange={(checked) => handleOptionChange('enableLogin', checked)}
                description="Enable login requirement in system settings (recommended for production)"
              />
            </div>
          </Card>
        </Section>

        <Section>
          <Card 
            title="Machine Serial Number" 
            icon={Settings}
            description="Set the serial number for this machine. This will be included in exported file names."
          >
            {serialNumberInputActive && (
              <div style={{ 
                padding: '12px', 
                backgroundColor: `${colors.primary}15`, 
                borderRadius: '8px',
                marginBottom: '16px',
                border: `1px solid ${colors.primary}40`
              }}>
                <span style={{ color: colors.primary, fontWeight: '600', fontSize: '14px' }}>
                  Virtual Keyboard Active: Entering text in Serial Number field
                </span>
              </div>
            )}
            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-end' }}>
              <div style={{ flex: 1 }}>
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ 
                    display: 'block', 
                    marginBottom: '6px', 
                    fontSize: '14px', 
                    fontWeight: '600', 
                    color: colors.text 
                  }}>
                    Serial Number
                  </label>
                  <input
                    ref={serialNumberInputRef}
                    type="text"
                    value={serialNumber}
                    readOnly
                    onClick={() => setSerialNumberInputActive(true)}
                    placeholder="e.g., Leak-000-001"
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      fontSize: '14px',
                      border: `2px solid ${serialNumberInputActive ? colors.primary : colors.border}`,
                      borderRadius: '6px',
                      backgroundColor: serialNumberInputActive ? `${colors.primary}10` : colors.white,
                      color: colors.text,
                      cursor: 'pointer',
                      transition: 'all 0.2s',
                    }}
                  />
                </div>
              </div>
              <Button
                onClick={handleSaveSerialNumber}
                disabled={savingSerialNumber}
                icon={Save}
              >
                {savingSerialNumber ? 'Saving...' : 'Save'}
              </Button>
            </div>
            {serialNumberInputActive && (
              <DialogVirtualKeyboard
                onKeyPress={handleSerialNumberKeyPress}
                onBackspace={handleSerialNumberBackspace}
                onClear={handleSerialNumberClear}
                onEnter={handleSerialNumberEnter}
                onClose={handleCloseSerialNumberKeyboard}
                activeFieldLabel="Serial Number"
              />
            )}
          </Card>
        </Section>

        <Section>
          <Card 
            title="QuickPass" 
            icon={Settings}
            description="When enabled, the admin user password will be set to '9012'. When disabled, the password will be 'Techmac@@Gajoute'."
          >
            <div style={{ marginBottom: '15px' }}>
              <Switch
                checked={quickpass}
                onChange={handleQuickpassChange}
                disabled={savingQuickpass}
                label="QuickPass (Admin password: 9012 when enabled, Techmac@@Gajoute when disabled)"
              />
            </div>
          </Card>
        </Section>

        <Section>
          <Card 
            title="Database Backup & Restore" 
            icon={Database}
            description="Restore the working database from a backup file located in /home/bot/Air_Leakage_Test/data/ or from USB."
          >
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              <Button
                onClick={handleRestoreFromLocal}
                disabled={restoringDatabase}
                icon={Database}
                title="Restore database from local backups"
              >
                Restore from Local
              </Button>
              <Button
                onClick={handleRestoreFromUSB}
                disabled={restoringDatabase || !usbConnected || !selectedUSBPath}
                variant="warning"
                icon={HardDrive}
                title={!usbConnected ? 'No USB device detected' : !selectedUSBPath ? 'No USB path selected' : 'Restore database from USB'}
              >
                Restore from USB
              </Button>
            </div>
          </Card>
        </Section>

        <Section>
          <Card 
            title="Create Project Archive" 
            icon={FileArchive}
            description={
              <>
                Create a compressed archive (tar.gz) of the entire Air_Leakage_Test project directory and export it to USB.
                This creates the archive the same way as: <code style={{ 
                  padding: '2px 6px', 
                  backgroundColor: colors.grey, 
                  borderRadius: '4px',
                  fontSize: '13px',
                  fontFamily: 'monospace'
                }}>tar -czvf Air_Leakage_Test.tar.gz /home/bot/Air_Leakage_Test</code>
              </>
            }
          >
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
              <Button
                onClick={handleCreateArchive}
                disabled={creatingArchive || exportingArchive}
                icon={FileArchive}
              >
                {creatingArchive ? 'Creating Archive...' : 'Create Archive Locally'}
              </Button>
              <Button
                onClick={handleExportArchiveToUSB}
                disabled={exportingArchive || creatingArchive || !usbConnected || !selectedUSBPath}
                variant="success"
                icon={Download}
                title={!usbConnected ? 'No USB device detected' : !selectedUSBPath ? 'No USB path selected' : 'Create archive and export to USB'}
              >
                {exportingArchive ? 'Creating & Exporting...' : 'Create & Export to USB'}
              </Button>
            </div>
            {!usbConnected && (
              <p style={{ 
                fontSize: '12px', 
                color: colors.textSecondary,
                margin: 0,
                fontStyle: 'italic'
              }}>
                Insert a USB drive to enable export functionality
              </p>
            )}
          </Card>
        </Section>

        <Section>
          <Card 
            title="System Update" 
            icon={Upload}
            description={
              <>
                Update the system from a .tar.gz archive on USB. The existing installation will be backed up and the system will reboot after extraction.
                <div style={{ 
                  marginTop: '12px',
                  padding: '12px',
                  backgroundColor: `${colors.error}15`,
                  borderRadius: '8px',
                  border: `1px solid ${colors.error}40`
                }}>
                  <strong style={{ color: colors.error, fontSize: '14px' }}>
                    ⚠️ WARNING: This will replace the entire Air_Leakage_Test directory.
                  </strong>
                </div>
              </>
            }
          >
            <div style={{ marginBottom: '16px' }}>
              <p style={{ 
                fontSize: '14px', 
                fontWeight: '600',
                color: colors.text,
                marginBottom: '12px'
              }}>
                Post-Update Action:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <label 
                  onClick={() => !updating && setPostUpdateAction('reboot')}
                  style={{ 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'space-between',
                    padding: '10px 12px',
                    backgroundColor: colors.background,
                    borderRadius: '6px',
                    cursor: updating ? 'not-allowed' : 'pointer',
                    border: `1px solid ${colors.border}`,
                    opacity: updating ? 0.6 : 1
                  }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
                    <span style={{ fontSize: '14px', color: colors.text, fontWeight: '500' }}>
                      Reboot system immediately
                    </span>
                    <span style={{ fontSize: '12px', color: colors.textSecondary }}>
                      System will restart after update
                    </span>
                  </div>
                  <Switch
                    checked={postUpdateAction === 'reboot'}
                    onChange={(checked) => {
                      if (checked) {
                        setPostUpdateAction('reboot')
                      }
                    }}
                    disabled={updating}
                  />
                </label>
                
                <label 
                  onClick={() => !updating && setPostUpdateAction('build')}
                  style={{ 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'space-between',
                    padding: '10px 12px',
                    backgroundColor: colors.background,
                    borderRadius: '6px',
                    cursor: updating ? 'not-allowed' : 'pointer',
                    border: `1px solid ${colors.border}`,
                    opacity: updating ? 0.6 : 1
                  }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
                    <span style={{ fontSize: '14px', color: colors.text, fontWeight: '500' }}>
                      Build application only
                    </span>
                    <span style={{ fontSize: '12px', color: colors.textSecondary }}>
                      Run npm run build, no reboot
                    </span>
                  </div>
                  <Switch
                    checked={postUpdateAction === 'build'}
                    onChange={(checked) => {
                      if (checked) {
                        setPostUpdateAction('build')
                      }
                    }}
                    disabled={updating}
                  />
                </label>
                
                <label 
                  onClick={() => !updating && setPostUpdateAction('build-reboot')}
                  style={{ 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'space-between',
                    padding: '10px 12px',
                    backgroundColor: colors.background,
                    borderRadius: '6px',
                    cursor: updating ? 'not-allowed' : 'pointer',
                    border: `1px solid ${colors.border}`,
                    opacity: updating ? 0.6 : 1
                  }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
                    <span style={{ fontSize: '14px', color: colors.text, fontWeight: '500' }}>
                      Build then reboot
                    </span>
                    <span style={{ fontSize: '12px', color: colors.textSecondary }}>
                      Build application then restart system
                    </span>
                  </div>
                  <Switch
                    checked={postUpdateAction === 'build-reboot'}
                    onChange={(checked) => {
                      if (checked) {
                        setPostUpdateAction('build-reboot')
                      }
                    }}
                    disabled={updating}
                  />
                </label>
              </div>
            </div>
            
            <Button
              onClick={handleUpdateClick}
              disabled={updating || !usbConnected || !selectedUSBPath}
              variant="warning"
              icon={Upload}
              title={!usbConnected ? 'No USB device detected' : !selectedUSBPath ? 'No USB path selected' : 'Update system from USB archive'}
            >
              {updating ? 'Updating...' : 'Update System'}
            </Button>
            {!usbConnected && (
              <p style={{ 
                fontSize: '12px', 
                color: colors.textSecondary,
                marginTop: '12px',
                margin: 0,
                fontStyle: 'italic'
              }}>
                Insert a USB drive to enable update functionality
              </p>
            )}
          </Card>
        </Section>


        {error && (
          <Section>
            <div style={{
              padding: '20px',
              backgroundColor: '#FEE',
              border: `2px solid ${colors.error}`,
              borderRadius: '12px',
              color: colors.error
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <AlertTriangle size={20} />
                <strong style={{ fontSize: '16px' }}>Error</strong>
              </div>
              <p style={{ margin: 0, fontSize: '14px', lineHeight: '1.6' }}>{error}</p>
            </div>
          </Section>
        )}

        {/* Result Display */}
        {result && (
          <Section>
            <div style={{
              padding: '24px',
              backgroundColor: result.success ? '#EFE' : '#FEE',
              border: `2px solid ${result.success ? '#10B981' : colors.error}`,
              borderRadius: '12px'
            }}>
              <div style={{ 
                display: 'flex', 
                alignItems: 'center', 
                gap: '10px',
                marginBottom: '12px'
              }}>
                {result.success ? (
                  <CheckSquare size={20} color="#10B981" />
                ) : (
                  <AlertTriangle size={20} color={colors.error} />
                )}
                <strong style={{ 
                  fontSize: '18px',
                  color: result.success ? '#10B981' : colors.error
                }}>
                  {result.success ? 'Success' : 'Failed'}
                </strong>
              </div>
              {result.error && (
                <div style={{ 
                  marginTop: '12px',
                  padding: '12px',
                  backgroundColor: '#FEE',
                  borderRadius: '8px',
                  color: colors.error
                }}>
                  <strong>Error:</strong> {result.error}
                </div>
              )}
              {result.output && (
                <div style={{ 
                  marginTop: '12px',
                  padding: '12px',
                  backgroundColor: colors.white,
                  borderRadius: '8px',
                  border: `1px solid ${colors.border}`
                }}>
                  <pre style={{ 
                    margin: 0,
                    fontSize: '13px',
                    color: colors.text,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word'
                  }}>
                    {result.output}
                  </pre>
                </div>
              )}
            </div>
          </Section>
        )}
      </div>

      {/* Confirmation Dialog */}
      {showConfirmation && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000
        }}>
          <div style={{
            backgroundColor: colors.white,
            padding: '30px',
            borderRadius: '12px',
            maxWidth: '600px',
            width: '90%',
            boxShadow: '0 4px 20px rgba(0,0,0,0.3)'
          }}>
            <div style={{ marginBottom: '20px' }}>
              <AlertTriangle size={48} color={colors.error} style={{ marginBottom: '16px' }} />
              <h3 style={{ 
                fontSize: '24px', 
                fontWeight: 'bold', 
                color: colors.error,
                marginBottom: '12px'
              }}>
                ⚠️ DANGER: System Reset
              </h3>
              {options.dryRun ? (
                <div style={{
                  backgroundColor: '#FFF3CD',
                  border: `2px solid #FFC107`,
                  padding: '16px',
                  borderRadius: '8px',
                  marginBottom: '16px'
                }}>
                  <p style={{ 
                    fontSize: '16px', 
                    fontWeight: '600',
                    color: '#856404',
                    marginBottom: '8px'
                  }}>
                    🔍 DRY RUN MODE
                  </p>
                  <p style={{ 
                    fontSize: '14px', 
                    color: '#856404',
                    lineHeight: '1.6',
                    margin: 0
                  }}>
                    This is a preview run. <strong>No data will be modified.</strong> The system will show what would be done without making any changes.
                  </p>
                </div>
              ) : (
                <p style={{ 
                  fontSize: '16px', 
                  color: colors.text,
                  lineHeight: '1.6',
                  marginBottom: '16px'
                }}>
                  This action will <strong>permanently delete</strong> data from the database. This cannot be undone.
                </p>
              )}
              <p style={{ 
                fontSize: '14px', 
                color: colors.textSecondary,
                lineHeight: '1.6',
                marginBottom: '20px'
              }}>
                This feature is <strong>strictly restricted to bypass admin</strong>. 
                Normal admins cannot access this feature.
              </p>
              <div style={{ 
                backgroundColor: colors.background,
                padding: '16px',
                borderRadius: '8px',
                marginBottom: '20px'
              }}>
                <p style={{ 
                  fontSize: '14px', 
                  fontWeight: '600',
                  color: colors.text,
                  marginBottom: '8px'
                }}>
                  Selected Options:
                </p>
                <ul style={{ 
                  margin: 0,
                  paddingLeft: '20px',
                  color: colors.textSecondary,
                  fontSize: '13px',
                  lineHeight: '1.8'
                }}>
                  {options.all && <li>Clear All Categories</li>}
                  {options.testData && <li>Test & Operational Data</li>}
                  {options.calibration && <li>Calibration & Reference Data</li>}
                  {options.state && <li>State Data</li>}
                  {options.config && <li>Configuration Data</li>}
                  {options.disableMock && <li>Disable Mock Hardware</li>}
                  {options.enableLogin && <li>Enable Login Requirement</li>}
                  {options.noBackup && <li>Skip Backup (⚠️ Not Recommended)</li>}
                  {options.dbPath && <li>Database Path: {options.dbPath}</li>}
                  {options.keepUsers && <li>Keep Users: {options.keepUsers}</li>}
                  {options.removeUsers && <li>Remove Users: {options.removeUsers}</li>}
                </ul>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button
                onClick={() => {
                  setShowConfirmation(false)
                  setError(null)
                }}
                disabled={loading}
                style={{
                  padding: '12px 24px',
                  fontSize: '16px',
                  fontWeight: '600',
                  color: colors.text,
                  backgroundColor: colors.grey,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.6 : 1,
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmExecute}
                disabled={loading}
                style={{
                  padding: '12px 24px',
                  fontSize: '16px',
                  fontWeight: '600',
                  color: 'white',
                  backgroundColor: loading ? colors.textSecondary : colors.error,
                  border: 'none',
                  borderRadius: '6px',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.6 : 1,
                }}
              >
                {loading ? 'Executing...' : options.dryRun ? 'Confirm & Preview (Dry Run)' : 'Confirm & Execute'}
              </button>
            </div>
          </div>
        </div>
      )}


      {selectedUSBPath && (
        <USBFileBrowser
          open={showUpdateFileBrowser}
          onClose={() => setShowUpdateFileBrowser(false)}
          onSelectFilePath={handleUpdateFileSelect}
          fileExtension=".tar.gz"
          title="Select Update Archive from USB"
          selectPathOnly={true}
        />
      )}

      <USBFileBrowser
        open={showRestoreFileBrowser}
        onClose={() => setShowRestoreFileBrowser(false)}
        onSelectFilePath={handleRestoreFileSelect}
        fileExtension=".db"
        title="Select Database Backup from USB"
        selectPathOnly={true}
      />

      <USBFileBrowser
        open={showRestoreFileBrowserLocal}
        onClose={() => setShowRestoreFileBrowserLocal(false)}
        onSelectFilePath={handleRestoreFileSelect}
        fileExtension=".db"
        title="Select Database Backup from Local Directory"
        selectPathOnly={true}
        localPath="/home/bot/Air_Leakage_Test/data"
      />

      {showRestoreConfirmation && selectedRestoreFile && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000
        }}>
          <div style={{
            backgroundColor: colors.white,
            padding: '30px',
            borderRadius: '12px',
            maxWidth: '600px',
            width: '90%',
            boxShadow: '0 4px 20px rgba(0,0,0,0.3)'
          }}>
            <div style={{ marginBottom: '20px' }}>
              <AlertTriangle size={48} color={colors.error} style={{ marginBottom: '16px' }} />
              <h3 style={{ 
                fontSize: '24px', 
                fontWeight: 'bold', 
                color: colors.error,
                marginBottom: '12px'
              }}>
                ⚠️ DANGER: Database Restore
              </h3>
              <p style={{ 
                fontSize: '16px', 
                color: colors.text,
                lineHeight: '1.6',
                marginBottom: '16px'
              }}>
                This action will replace the current database with the selected backup. The current database will be backed up before restoration.
              </p>
              <div style={{ 
                backgroundColor: colors.background,
                padding: '16px',
                borderRadius: '8px',
                marginBottom: '20px'
              }}>
                <p style={{ 
                  fontSize: '14px', 
                  fontWeight: '600',
                  color: colors.text,
                  marginBottom: '8px'
                }}>
                  Selected Backup:
                </p>
                <p style={{ 
                  fontSize: '13px',
                  color: colors.textSecondary,
                  margin: 0,
                  wordBreak: 'break-word'
                }}>
                  {selectedRestoreFile.name}
                </p>
              </div>
              <p style={{ 
                fontSize: '14px', 
                color: colors.error,
                lineHeight: '1.6',
                marginBottom: '20px',
                fontWeight: 'bold'
              }}>
                ⚠️ This action cannot be undone. Make sure you have a current backup before proceeding.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button
                onClick={() => {
                  setShowRestoreConfirmation(false)
                  setSelectedRestoreFile(null)
                  setError(null)
                }}
                disabled={restoringDatabase}
                style={{
                  padding: '12px 24px',
                  fontSize: '16px',
                  fontWeight: '600',
                  color: colors.text,
                  backgroundColor: colors.grey,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: restoringDatabase ? 'not-allowed' : 'pointer',
                  opacity: restoringDatabase ? 0.6 : 1,
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleRestoreConfirm}
                disabled={restoringDatabase}
                style={{
                  padding: '12px 24px',
                  fontSize: '16px',
                  fontWeight: '600',
                  color: 'white',
                  backgroundColor: restoringDatabase ? colors.textSecondary : colors.error,
                  border: 'none',
                  borderRadius: '6px',
                  cursor: restoringDatabase ? 'not-allowed' : 'pointer',
                  opacity: restoringDatabase ? 0.6 : 1,
                }}
              >
                {restoringDatabase ? 'Restoring...' : 'Confirm & Restore'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Update Confirmation Dialog */}
      {showUpdateConfirmation && selectedUpdateFile && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000
        }}>
          <div style={{
            backgroundColor: colors.white,
            padding: '30px',
            borderRadius: '12px',
            maxWidth: '600px',
            width: '90%',
            boxShadow: '0 4px 20px rgba(0,0,0,0.3)'
          }}>
            <div style={{ marginBottom: '20px' }}>
              <AlertTriangle size={48} color={colors.error} style={{ marginBottom: '16px' }} />
              <h3 style={{ 
                fontSize: '24px', 
                fontWeight: 'bold', 
                color: colors.error,
                marginBottom: '12px'
              }}>
                ⚠️ DANGER: System Update
              </h3>
              <p style={{ 
                fontSize: '16px', 
                color: colors.text,
                lineHeight: '1.6',
                marginBottom: '16px'
              }}>
                This action will:
              </p>
              <ul style={{ 
                fontSize: '14px', 
                color: colors.text,
                lineHeight: '1.8',
                marginBottom: '16px',
                paddingLeft: '20px'
              }}>
                <li>Backup the existing directory (existing backups will be renamed with date stamps, max 3 backups kept)</li>
                <li>Extract the selected archive to <code>/home/bot/Air_Leakage_Test</code></li>
                <li>Perform the selected post-update action: <strong>{postUpdateAction === 'reboot' ? 'Reboot system' : postUpdateAction === 'build' ? 'Build application only' : 'Build then reboot'}</strong></li>
              </ul>
              <div style={{ 
                backgroundColor: colors.background,
                padding: '16px',
                borderRadius: '8px',
                marginBottom: '20px'
              }}>
                <p style={{ 
                  fontSize: '14px', 
                  fontWeight: '600',
                  color: colors.text,
                  marginBottom: '8px'
                }}>
                  Selected Archive:
                </p>
                <p style={{ 
                  fontSize: '13px',
                  color: colors.textSecondary,
                  margin: 0,
                  wordBreak: 'break-word'
                }}>
                  {selectedUpdateFile.name}
                </p>
              </div>
              <p style={{ 
                fontSize: '14px', 
                color: colors.error,
                lineHeight: '1.6',
                marginBottom: '20px',
                fontWeight: 'bold'
              }}>
                ⚠️ This action cannot be undone. Make sure you have a backup before proceeding.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button
                onClick={() => {
                  setShowUpdateConfirmation(false)
                  setSelectedUpdateFile(null)
                  setError(null)
                }}
                disabled={updating}
                style={{
                  padding: '12px 24px',
                  fontSize: '16px',
                  fontWeight: '600',
                  color: colors.text,
                  backgroundColor: colors.grey,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: updating ? 'not-allowed' : 'pointer',
                  opacity: updating ? 0.6 : 1,
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleUpdateConfirm}
                disabled={updating}
                style={{
                  padding: '12px 24px',
                  fontSize: '16px',
                  fontWeight: '600',
                  color: 'white',
                  backgroundColor: updating ? colors.textSecondary : colors.error,
                  border: 'none',
                  borderRadius: '6px',
                  cursor: updating ? 'not-allowed' : 'pointer',
                  opacity: updating ? 0.6 : 1,
                }}
              >
                {updating ? 'Updating...' : 'Confirm & Update'}
              </button>
            </div>
          </div>
        </div>
      )}

      <SystemOperationLoadingScreen
        open={showUpdateLoading}
        title="System Update in Progress"
        message={`Please wait while the system is being updated. The existing installation will be backed up, the archive will be extracted${postUpdateAction === 'build' || postUpdateAction === 'build-reboot' ? ', and the application will be built' : ''}${postUpdateAction === 'reboot' || postUpdateAction === 'build-reboot' ? ', then the system will reboot' : ''}.`}
        operation="update"
      />
      
      <SystemOperationLoadingScreen
        open={showExportLoading}
        title="Creating Archive and Exporting to USB"
        message="Please wait while the archive is being created and copied to the USB device. This may take a few minutes depending on the size of the project."
        operation="export"
      />

      <SystemOperationLoadingScreen
        open={showCreateArchiveLoading}
        title="Creating Archive"
        message="Please wait while the archive is being created locally. This may take a few minutes depending on the size of the project."
        operation="export"
      />

      <SystemOperationLoadingScreen
        open={showRestoreLoading}
        title="Restoring Database"
        message="Please wait while the database is being restored from the backup file. This may take a few moments."
        operation="update"
      />

      <div style={{ marginBottom: '30px', padding: '20px', backgroundColor: colors.white, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
        <h3 style={{ 
          fontSize: '20px', 
          fontWeight: '600', 
          color: colors.text,
          marginBottom: '16px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <TestTube size={20} />
          Mock Test Configuration
        </h3>
        <p style={{ 
          fontSize: '14px', 
          color: colors.textSecondary,
          marginBottom: '16px',
          lineHeight: '1.6'
        }}>
          Configure mock test behavior for testing and development purposes. This allows you to simulate pass/fail scenarios for each chamber and phase.
        </p>
        <button
          onClick={handleOpenMockTestConfig}
          style={{
            padding: '12px 24px',
            fontSize: '16px',
            fontWeight: '600',
            color: 'white',
            backgroundColor: colors.primary,
            border: 'none',
            borderRadius: '8px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            transition: 'all 0.2s',
          }}
        >
          <TestTube size={20} />
          Configure Mock Test
        </button>
      </div>

      <Dialog open={mockTestConfigDialogOpen} onOpenChange={setMockTestConfigDialogOpen}>
        <DialogContent style={{ maxWidth: '800px', maxHeight: '80vh' }}>
          <DialogHeader>
            <h2 style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '20px' }}>
              Mock Test Configuration
            </h2>
            <DialogDescription>
              Configure mock test behavior for testing and development purposes
            </DialogDescription>
          </DialogHeader>
          
          {mockTestConfig && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <label style={{ fontSize: '16px', fontWeight: '500' }}>
                  <input
                    type="checkbox"
                    checked={mockTestConfig.enabled}
                    onChange={(e) => {
                      setMockTestConfig({
                        ...mockTestConfig,
                        enabled: e.target.checked,
                      })
                    }}
                    style={{ marginRight: '8px', width: '18px', height: '18px' }}
                  />
                  Enable Mock Test Configuration
                </label>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                <div style={{ fontSize: '18px', fontWeight: '600', marginBottom: '10px' }}>
                  Configure Pass/Fail by Chamber and Phase:
                </div>
                
                {Array.from({ length: CHAMBER_COUNT }, (_, i) => i).map((chamberIdx) => {
                  const chamberNum = chamberIdx + 1
                  const chamberConfig = mockTestConfig.chambers?.[chamberIdx] || {
                    filling: 'pass',
                    regulating: 'pass',
                    stabilizing: 'pass',
                    testing: 'pass',
                  }
                  
                  return (
                    <div
                      key={chamberIdx}
                      style={{
                        border: `2px solid ${colors.border}`,
                        borderRadius: '8px',
                        padding: '15px',
                        backgroundColor: colors.background,
                      }}
                    >
                      <div style={{ fontSize: '16px', fontWeight: '600', marginBottom: '10px' }}>
                        Chamber {chamberNum}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                        {(['filling', 'regulating', 'stabilizing', 'testing'] as const).map((phase) => (
                          <div key={phase} style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                            <label style={{ fontSize: '14px', textTransform: 'capitalize' }}>
                              {phase}
                            </label>
                            <select
                              value={chamberConfig[phase] || 'pass'}
                              onChange={(e) => {
                                const newConfig = {
                                  ...mockTestConfig,
                                  chambers: {
                                    ...mockTestConfig.chambers,
                                    [chamberIdx]: {
                                      ...chamberConfig,
                                      [phase]: e.target.value as 'pass' | 'fail',
                                    },
                                  },
                                }
                                setMockTestConfig(newConfig)
                              }}
                              style={{
                                padding: '6px 10px',
                                borderRadius: '4px',
                                border: `1px solid ${colors.border}`,
                                fontSize: '14px',
                                backgroundColor: colors.white,
                                cursor: 'pointer',
                              }}
                            >
                              <option value="pass">Pass</option>
                              <option value="fail">Fail</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                <button
                  onClick={() => {
                    setMockTestConfigDialogOpen(false)
                  }}
                  style={{
                    padding: '10px 20px',
                    backgroundColor: colors.border,
                    color: colors.text,
                    border: 'none',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '14px',
                    fontWeight: '500',
                  }}
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveMockTestConfig}
                  style={{
                    padding: '10px 20px',
                    backgroundColor: colors.primary,
                    color: colors.white,
                    border: 'none',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '14px',
                    fontWeight: '500',
                  }}
                >
                  Save
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      </>
    )
  }

  const loadServices = async () => {
    try {
      setLoadingServices(true)
      setError(null)
      const response = await ipcClient.listServices()
      if (response.success) {
        setServices(response.services || [])
        setRules(response.rules || [])
      } else {
        setError(response.error || 'Failed to load services')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load services')
    } finally {
      setLoadingServices(false)
    }
  }

  const loadServiceDetails = async (serviceName: string) => {
    try {
      setSelectedService(serviceName)
      const response = await ipcClient.getServiceStatus(serviceName)
      if (response.success) {
        setServiceDetails(response)
      } else {
        setError(response.error || 'Failed to load service details')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load service details')
    }
  }

  const handleServiceAction = async (serviceName: string, action: 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'reload') => {
    try {
      setError(null)
      const response = await ipcClient.controlService(serviceName, action)
      if (response.success) {
        await loadServices()
        if (selectedService === serviceName) {
          await loadServiceDetails(serviceName)
        }
        setError(null)
      } else {
        setError(response.error || `Failed to ${action} service`)
      }
    } catch (err: any) {
      setError(err.message || `Failed to ${action} service`)
    }
  }

  const handleExecuteScript = async (scriptPath: string, args: string[] = []) => {
    try {
      setExecutingScript(true)
      setError(null)
      setShellScriptOutput(null)
      const response = await ipcClient.executeShellScript(scriptPath, args)
      if (response.success) {
        setShellScriptOutput({
          stdout: response.output || '',
          stderr: response.error || '',
          exitCode: response.exitCode || 0
        })
        setError(null)
      } else {
        setError(response.error || 'Script execution failed')
        setShellScriptOutput({
          stdout: response.output || '',
          stderr: response.error || '',
          exitCode: response.exitCode || 1
        })
      }
    } catch (err: any) {
      setError(err.message || 'Failed to execute script')
      setShellScriptOutput({
        stdout: '',
        stderr: err.message || 'Unknown error',
        exitCode: 1
      })
    } finally {
      setExecutingScript(false)
    }
  }

  const handleInstallService = async (serviceFilePath: string) => {
    try {
      setInstallingService(serviceFilePath)
      setError(null)
      const response = await ipcClient.installService(serviceFilePath)
      if (response.success) {
        setError(null)
        await loadServices()
        alert(response.message || 'Service installed successfully')
      } else {
        setError(response.error || 'Failed to install service')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to install service')
    } finally {
      setInstallingService(null)
    }
  }

  const handleReloadSystemd = async () => {
    try {
      setReloadingSystemd(true)
      setError(null)
      const response = await ipcClient.reloadSystemd()
      if (response.success) {
        setError(null)
        await loadServices()
        alert('Systemd daemon reloaded successfully')
      } else {
        setError(response.error || 'Failed to reload systemd')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to reload systemd')
    } finally {
      setReloadingSystemd(false)
    }
  }

  const handleInstallRules = async (rulesFilePath: string) => {
    try {
      setInstallingRules(rulesFilePath)
      setError(null)
      const response = await ipcClient.installUdevRules(rulesFilePath)
      if (response.success) {
        setError(null)
        alert(response.message || 'Udev rules installed successfully')
      } else {
        setError(response.error || 'Failed to install udev rules')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to install udev rules')
    } finally {
      setInstallingRules(null)
    }
  }

  const handleBuildAndStart = async () => {
    try {
      setBuildingApp(true)
      setError(null)
      const response = await ipcClient.buildAndStart()
      if (response.success) {
        setError(null)
        alert(response.message || 'Application built and started successfully')
      } else {
        setError(response.error || 'Failed to build and start application')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to build and start application')
    } finally {
      setBuildingApp(false)
    }
  }

  useEffect(() => {
    if (activeTab === 'service-status' || activeTab === 'service-control') {
      loadServices()
    }
    if (activeTab === 'system-config' && !systemConfig) {
      loadSystemConfig()
    }
    if (activeTab === 'test-timeouts' && !testTimeoutsConfig) {
      loadTestTimeoutsConfig()
    }
    if (activeTab === 'gpio-config' && !gpioConfig) {
      loadGPIOConfig()
    }
    if (activeTab === 'ethercat-config' && !ethercatConfig) {
      loadEtherCATConfig()
    }
  }, [activeTab])

  const loadSystemConfig = async () => {
    try {
      setSystemConfigLoading(true)
      setError(null)
      const response = await ipcClient.readConfigFile('system.config.json')
      if (response.success) {
        setSystemConfig(response.parsed)
        setSystemConfigContent(JSON.stringify(response.parsed, null, 2))
      } else {
        setError(response.error || 'Failed to load system config')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load system config')
    } finally {
      setSystemConfigLoading(false)
    }
  }

  const loadTestTimeoutsConfig = async () => {
    try {
      setTestTimeoutsLoading(true)
      setError(null)
      const response = await ipcClient.readConfigFile('test-timeouts.config.json')
      if (response.success) {
        setTestTimeoutsConfig(response.parsed)
        setTestTimeoutsContent(JSON.stringify(response.parsed, null, 2))
      } else {
        setError(response.error || 'Failed to load test timeouts config')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load test timeouts config')
    } finally {
      setTestTimeoutsLoading(false)
    }
  }

  const loadGPIOConfig = async () => {
    try {
      setGpioConfigLoading(true)
      setError(null)
      const response = await ipcClient.readConfigFile('gpio.config.json')
      if (response.success) {
        setGpioConfig(response.parsed)
        setGpioConfigContent(JSON.stringify(response.parsed, null, 2))
      } else {
        setError(response.error || 'Failed to load GPIO config')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load GPIO config')
    } finally {
      setGpioConfigLoading(false)
    }
  }

  const loadEtherCATConfig = async () => {
    try {
      setEthercatConfigLoading(true)
      setError(null)
      const response = await ipcClient.readConfigFile('ethercat.config.json')
      if (response.success) {
        setEthercatConfig(response.parsed)
        setEthercatConfigContent(JSON.stringify(response.parsed, null, 2))
      } else {
        setError(response.error || 'Failed to load EtherCAT config')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load EtherCAT config')
    } finally {
      setEthercatConfigLoading(false)
    }
  }

  const handleSaveConfig = async (configType: 'system' | 'test-timeouts' | 'gpio' | 'ethercat') => {
    try {
      setSavingConfig(configType)
      setError(null)

      let filePath: string
      let content: string

      switch (configType) {
        case 'system':
          filePath = 'system.config.json'
          content = systemConfigContent
          break
        case 'test-timeouts':
          filePath = 'test-timeouts.config.json'
          content = testTimeoutsContent
          break
        case 'gpio':
          filePath = 'gpio.config.json'
          content = gpioConfigContent
          break
        case 'ethercat':
          filePath = 'ethercat.config.json'
          content = ethercatConfigContent
          break
      }

      // Validate JSON
      try {
        JSON.parse(content)
      } catch (err) {
        setError(`Invalid JSON: ${err instanceof Error ? err.message : 'Unknown error'}`)
        setSavingConfig(null)
        return
      }

      const response = await ipcClient.writeConfigFile(filePath, content)
      if (response.success) {
        setError(null)
        setSystemConfigEditing(false)
        setTestTimeoutsEditing(false)
        setGpioConfigEditing(false)
        setEthercatConfigEditing(false)
        alert(response.message || 'Config file saved successfully')
        
        // Reload config after save
        switch (configType) {
          case 'system':
            await loadSystemConfig()
            break
          case 'test-timeouts':
            await loadTestTimeoutsConfig()
            break
          case 'gpio':
            await loadGPIOConfig()
            break
          case 'ethercat':
            await loadEtherCATConfig()
            break
        }
      } else {
        setError(response.error || 'Failed to save config file')
      }
    } catch (err: any) {
      setError(err.message || 'Failed to save config file')
    } finally {
      setSavingConfig(null)
    }
  }

  const renderServiceStatusTab = () => {
    const activeCount = services.filter(s => s.active).length
    const enabledCount = services.filter(s => s.enabled).length
    const inactiveCount = services.length - activeCount

    return (
      <div>
        <div style={{ marginBottom: '30px', padding: '20px', backgroundColor: colors.white, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: '600', color: colors.text }}>
              Service Status and Rules Statistics
            </h3>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={handleReloadSystemd}
                disabled={reloadingSystemd}
                style={{
                  padding: '8px 16px',
                  fontSize: '14px',
                  fontWeight: '600',
                  color: 'white',
                  backgroundColor: reloadingSystemd ? colors.textSecondary : '#FF9800',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: reloadingSystemd ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
                title="Reload systemd daemon to recognize new or changed service files"
              >
                <RotateCcw size={16} />
                {reloadingSystemd ? 'Reloading...' : 'Reload Systemd'}
              </button>
              <button
                onClick={loadServices}
                disabled={loadingServices}
                style={{
                  padding: '8px 16px',
                  fontSize: '14px',
                  fontWeight: '600',
                  color: 'white',
                  backgroundColor: loadingServices ? colors.textSecondary : colors.primary,
                  border: 'none',
                  borderRadius: '6px',
                  cursor: loadingServices ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <RotateCcw size={16} />
                Refresh
              </button>
            </div>
          </div>

          {/* Statistics */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '30px' }}>
            <div style={{ padding: '16px', backgroundColor: colors.background, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
              <div style={{ fontSize: '32px', fontWeight: 'bold', color: colors.primary }}>{services.length}</div>
              <div style={{ fontSize: '14px', color: colors.textSecondary, marginTop: '4px' }}>Total Services</div>
            </div>
            <div style={{ padding: '16px', backgroundColor: '#E8F5E9', borderRadius: '8px', border: `1px solid #4CAF50` }}>
              <div style={{ fontSize: '32px', fontWeight: 'bold', color: '#2E7D32' }}>{activeCount}</div>
              <div style={{ fontSize: '14px', color: '#2E7D32', marginTop: '4px' }}>Active Services</div>
            </div>
            <div style={{ padding: '16px', backgroundColor: '#FFF3E0', borderRadius: '8px', border: `1px solid #FF9800` }}>
              <div style={{ fontSize: '32px', fontWeight: 'bold', color: '#E65100' }}>{inactiveCount}</div>
              <div style={{ fontSize: '14px', color: '#E65100', marginTop: '4px' }}>Inactive Services</div>
            </div>
          </div>

          {/* Services List */}
          <div style={{ marginBottom: '30px' }}>
            <h4 style={{ fontSize: '16px', fontWeight: '600', color: colors.text, marginBottom: '12px' }}>Services</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {services.map((service) => (
                <div
                  key={service.name}
                  style={{
                    padding: '12px 16px',
                    backgroundColor: colors.background,
                    borderRadius: '6px',
                    border: `1px solid ${colors.border}`,
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                  onClick={() => loadServiceDetails(service.name)}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{ fontSize: '14px', fontWeight: '600', color: colors.text }}>{service.name}</div>
                      {service.isTemplate && (
                        <span style={{ 
                          fontSize: '10px', 
                          padding: '2px 6px', 
                          backgroundColor: '#E3F2FD', 
                          color: '#1976D2', 
                          borderRadius: '4px',
                          fontWeight: '600'
                        }}>
                          TEMPLATE
                        </span>
                      )}
                      {service.installed === false && (
                        <span style={{ 
                          fontSize: '10px', 
                          padding: '2px 6px', 
                          backgroundColor: '#FFF3E0', 
                          color: '#E65100', 
                          borderRadius: '4px',
                          fontWeight: '600'
                        }}>
                          NOT INSTALLED
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>
                      Status: <span style={{ color: service.active ? '#4CAF50' : '#F44336', fontWeight: '600' }}>
                        {service.active ? 'Active' : 'Inactive'}
                      </span>
                      {' • '}
                      Enabled: <span style={{ color: service.enabled ? '#4CAF50' : '#9E9E9E', fontWeight: '600' }}>
                        {service.enabled ? 'Yes' : 'No'}
                      </span>
                      {service.isTemplate && service.activeInstances && service.activeInstances.length > 0 && (
                        <>
                          {' • '}
                          <span style={{ color: '#2196F3', fontWeight: '600' }}>
                            {service.activeInstances.length} instance{service.activeInstances.length !== 1 ? 's' : ''}
                          </span>
                        </>
                      )}
                    </div>
                    {service.isTemplate && service.activeInstances && service.activeInstances.length > 0 && (
                      <div style={{ fontSize: '11px', color: colors.textSecondary, marginTop: '4px', fontStyle: 'italic' }}>
                        Active: {service.activeInstances.join(', ')}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleInstallService(service.filePath)
                      }}
                      disabled={installingService === service.filePath}
                      style={{
                        padding: '6px 12px',
                        fontSize: '12px',
                        color: 'white',
                        backgroundColor: installingService === service.filePath ? colors.textSecondary : '#2196F3',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: installingService === service.filePath ? 'not-allowed' : 'pointer',
                      }}
                      title="Install service to systemctl"
                    >
                      {installingService === service.filePath ? 'Installing...' : 'Install'}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        loadServiceDetails(service.name)
                      }}
                      style={{
                        padding: '6px 12px',
                        fontSize: '12px',
                        color: colors.primary,
                        backgroundColor: 'transparent',
                        border: `1px solid ${colors.primary}`,
                        borderRadius: '4px',
                        cursor: 'pointer',
                      }}
                    >
                      View Details
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Service Details */}
          {selectedService && serviceDetails && (
            <div style={{ marginTop: '30px', padding: '20px', backgroundColor: colors.background, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h4 style={{ fontSize: '18px', fontWeight: '600', color: colors.text }}>{selectedService}</h4>
                <button
                  onClick={() => {
                    setSelectedService(null)
                    setServiceDetails(null)
                  }}
                  style={{
                    padding: '6px 12px',
                    fontSize: '12px',
                    color: colors.textSecondary,
                    backgroundColor: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                  }}
                >
                  Close
                </button>
              </div>
              <div style={{ marginBottom: '12px' }}>
                <strong>Active:</strong> <span style={{ color: serviceDetails.active ? '#4CAF50' : '#F44336' }}>
                  {serviceDetails.active ? 'Yes' : 'No'}
                </span>
                {' • '}
                <strong>Enabled:</strong> <span style={{ color: serviceDetails.enabled ? '#4CAF50' : '#9E9E9E' }}>
                  {serviceDetails.enabled ? 'Yes' : 'No'}
                </span>
                {serviceDetails.isTemplate && (
                  <>
                    {' • '}
                    <strong>Type:</strong> <span style={{ color: '#2196F3', fontWeight: '600' }}>Template Service</span>
                  </>
                )}
              </div>
              {serviceDetails.isTemplate && serviceDetails.activeInstances && serviceDetails.activeInstances.length > 0 && (
                <div style={{ marginBottom: '12px', padding: '8px', backgroundColor: '#E3F2FD', borderRadius: '4px' }}>
                  <strong>Active Instances:</strong>
                  <div style={{ marginTop: '4px', fontSize: '12px' }}>
                    {serviceDetails.activeInstances.map((instance: string, idx: number) => (
                      <span key={idx} style={{ 
                        display: 'inline-block',
                        margin: '2px 4px',
                        padding: '2px 8px',
                        backgroundColor: '#1976D2',
                        color: 'white',
                        borderRadius: '4px',
                        fontSize: '11px'
                      }}>
                        {instance}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {serviceDetails.isTemplate && (!serviceDetails.activeInstances || serviceDetails.activeInstances.length === 0) && (
                <div style={{ marginBottom: '12px', padding: '8px', backgroundColor: '#FFF3E0', borderRadius: '4px', fontSize: '12px', color: '#E65100' }}>
                  <strong>Note:</strong> This is a template service. It will be automatically instantiated when devices are detected. No instances are currently active.
                </div>
              )}
              <div style={{ marginBottom: '12px' }}>
                <strong>Status Output:</strong>
                <pre style={{
                  padding: '12px',
                  backgroundColor: colors.white,
                  borderRadius: '4px',
                  fontSize: '12px',
                  overflowX: 'auto',
                  maxHeight: '200px',
                  overflowY: 'auto',
                  marginTop: '8px',
                  border: `1px solid ${colors.border}`,
                }}>
                  {serviceDetails.status || 'No status available'}
                </pre>
              </div>
              {serviceDetails.logs && (
                <div>
                  <strong>Recent Logs:</strong>
                  <pre style={{
                    padding: '12px',
                    backgroundColor: colors.white,
                    borderRadius: '4px',
                    fontSize: '12px',
                    overflowX: 'auto',
                    maxHeight: '300px',
                    overflowY: 'auto',
                    marginTop: '8px',
                    border: `1px solid ${colors.border}`,
                  }}>
                    {serviceDetails.logs}
                  </pre>
                </div>
              )}
            </div>
          )}

          {/* Rules List */}
          <div style={{ marginTop: '30px' }}>
            <h4 style={{ fontSize: '16px', fontWeight: '600', color: colors.text, marginBottom: '12px' }}>
              Udev Rules ({rules.length})
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {rules.map((rule) => (
                <div
                  key={rule.name}
                  style={{
                    padding: '12px 16px',
                    backgroundColor: colors.background,
                    borderRadius: '6px',
                    border: `1px solid ${colors.border}`,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '14px', fontWeight: '600', color: colors.text }}>{rule.name}</div>
                    <div style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>
                      {rule.filePath}
                    </div>
                  </div>
                  <button
                    onClick={() => handleInstallRules(rule.filePath)}
                    disabled={installingRules === rule.filePath}
                    style={{
                      padding: '6px 12px',
                      fontSize: '12px',
                      color: 'white',
                      backgroundColor: installingRules === rule.filePath ? colors.textSecondary : '#9C27B0',
                      border: 'none',
                      borderRadius: '4px',
                      cursor: installingRules === rule.filePath ? 'not-allowed' : 'pointer',
                    }}
                    title="Install udev rules to /etc/udev/rules.d/"
                  >
                    {installingRules === rule.filePath ? 'Installing...' : 'Install'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  const renderServiceControlTab = () => {
    return (
      <div>
        <div style={{ marginBottom: '30px', padding: '20px', backgroundColor: colors.white, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: '600', color: colors.text }}>
              Service and Rule Control
            </h3>
            <button
              onClick={loadServices}
              disabled={loadingServices}
              style={{
                padding: '8px 16px',
                fontSize: '14px',
                fontWeight: '600',
                color: 'white',
                backgroundColor: loadingServices ? colors.textSecondary : colors.primary,
                border: 'none',
                borderRadius: '6px',
                cursor: loadingServices ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <RotateCcw size={16} />
              Refresh
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {services.map((service) => (
              <div
                key={service.name}
                style={{
                  padding: '16px',
                  backgroundColor: colors.background,
                  borderRadius: '8px',
                  border: `1px solid ${colors.border}`,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{ fontSize: '16px', fontWeight: '600', color: colors.text }}>{service.name}</div>
                      {service.isTemplate && (
                        <span style={{ 
                          fontSize: '10px', 
                          padding: '2px 6px', 
                          backgroundColor: '#E3F2FD', 
                          color: '#1976D2', 
                          borderRadius: '4px',
                          fontWeight: '600'
                        }}>
                          TEMPLATE
                        </span>
                      )}
                      {service.installed === false && (
                        <span style={{ 
                          fontSize: '10px', 
                          padding: '2px 6px', 
                          backgroundColor: '#FFF3E0', 
                          color: '#E65100', 
                          borderRadius: '4px',
                          fontWeight: '600'
                        }}>
                          NOT INSTALLED
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>
                      Status: <span style={{ color: service.active ? '#4CAF50' : '#F44336', fontWeight: '600' }}>
                        {service.active ? 'Active' : 'Inactive'}
                      </span>
                      {' • '}
                      Enabled: <span style={{ color: service.enabled ? '#4CAF50' : '#9E9E9E', fontWeight: '600' }}>
                        {service.enabled ? 'Yes' : 'No'}
                      </span>
                      {service.isTemplate && service.activeInstances && service.activeInstances.length > 0 && (
                        <>
                          {' • '}
                          <span style={{ color: '#2196F3', fontWeight: '600' }}>
                            {service.activeInstances.length} instance{service.activeInstances.length !== 1 ? 's' : ''}
                          </span>
                        </>
                      )}
                    </div>
                    {service.isTemplate && service.activeInstances && service.activeInstances.length > 0 && (
                      <div style={{ fontSize: '11px', color: colors.textSecondary, marginTop: '4px', fontStyle: 'italic' }}>
                        Active: {service.activeInstances.join(', ')}
                      </div>
                    )}
                    {service.isTemplate && (
                      <div style={{ fontSize: '11px', color: '#FF9800', marginTop: '4px', fontStyle: 'italic' }}>
                        Template services are event-driven. Start/Stop/Restart actions are not available for templates.
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      onClick={() => handleInstallService(service.filePath)}
                      disabled={installingService === service.filePath}
                      style={{
                        padding: '6px 12px',
                        fontSize: '12px',
                        color: 'white',
                        backgroundColor: installingService === service.filePath ? colors.textSecondary : '#9C27B0',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: installingService === service.filePath ? 'not-allowed' : 'pointer',
                      }}
                      title="Install service to systemctl"
                    >
                      {installingService === service.filePath ? 'Installing...' : 'Install'}
                    </button>
                    {!service.isTemplate && (
                      <>
                        {service.active ? (
                          <>
                            <button
                              onClick={() => handleServiceAction(service.name, 'stop')}
                              style={{
                                padding: '6px 12px',
                                fontSize: '12px',
                                color: 'white',
                                backgroundColor: '#F44336',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: 'pointer',
                              }}
                            >
                              Stop
                            </button>
                            <button
                              onClick={() => handleServiceAction(service.name, 'restart')}
                              style={{
                                padding: '6px 12px',
                                fontSize: '12px',
                                color: 'white',
                                backgroundColor: '#FF9800',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: 'pointer',
                              }}
                            >
                              Restart
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => handleServiceAction(service.name, 'start')}
                            disabled={service.installed === false}
                            style={{
                              padding: '6px 12px',
                              fontSize: '12px',
                              color: 'white',
                              backgroundColor: service.installed === false ? colors.textSecondary : '#4CAF50',
                              border: 'none',
                              borderRadius: '4px',
                              cursor: service.installed === false ? 'not-allowed' : 'pointer',
                            }}
                            title={service.installed === false ? 'Service must be installed first' : 'Start service'}
                          >
                            Start
                          </button>
                        )}
                      </>
                    )}
                    {service.enabled ? (
                      <button
                        onClick={() => handleServiceAction(service.name, 'disable')}
                        style={{
                          padding: '6px 12px',
                          fontSize: '12px',
                          color: 'white',
                          backgroundColor: '#9E9E9E',
                          border: 'none',
                          borderRadius: '4px',
                          cursor: 'pointer',
                        }}
                      >
                        Disable
                      </button>
                    ) : (
                      <button
                        onClick={() => handleServiceAction(service.name, 'enable')}
                        disabled={service.installed === false}
                        style={{
                          padding: '6px 12px',
                          fontSize: '12px',
                          color: 'white',
                          backgroundColor: service.installed === false ? colors.textSecondary : '#2196F3',
                          border: 'none',
                          borderRadius: '4px',
                          cursor: service.installed === false ? 'not-allowed' : 'pointer',
                        }}
                        title={service.installed === false ? 'Service must be installed first' : 'Enable service'}
                      >
                        Enable
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  const renderShellScriptsTab = () => {
    const [scriptPath, setScriptPath] = useState('/home/bot/Air_Leakage_Test/services')
    const [scriptArgs, setScriptArgs] = useState('')

    return (
      <div>
        <div style={{ marginBottom: '30px', padding: '20px', backgroundColor: colors.white, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
          <h3 style={{ fontSize: '20px', fontWeight: '600', color: colors.text, marginBottom: '16px' }}>
            Shell Script Execution
          </h3>
          <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '20px' }}>
            Execute shell scripts and view their output. Enter the full path to the script and optional arguments.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '20px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '8px' }}>
                Script Path
              </label>
              <input
                type="text"
                value={scriptPath}
                onChange={(e) => setScriptPath(e.target.value)}
                placeholder="/home/bot/Air_Leakage_Test/services/script.sh"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  fontSize: '14px',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  backgroundColor: colors.white,
                  color: colors.text,
                }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '8px' }}>
                Arguments (space-separated)
              </label>
              <input
                type="text"
                value={scriptArgs}
                onChange={(e) => setScriptArgs(e.target.value)}
                placeholder="arg1 arg2 arg3"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  fontSize: '14px',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  backgroundColor: colors.white,
                  color: colors.text,
                }}
              />
            </div>
            <button
              onClick={() => handleExecuteScript(scriptPath, scriptArgs.trim() ? scriptArgs.trim().split(/\s+/) : [])}
              disabled={executingScript || !scriptPath}
              style={{
                padding: '12px 24px',
                fontSize: '16px',
                fontWeight: '600',
                color: 'white',
                backgroundColor: (executingScript || !scriptPath) ? colors.textSecondary : colors.primary,
                border: 'none',
                borderRadius: '8px',
                cursor: (executingScript || !scriptPath) ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
              }}
            >
              <Terminal size={20} />
              {executingScript ? 'Executing...' : 'Execute Script'}
            </button>
          </div>

          {shellScriptOutput && (
            <div style={{ marginTop: '20px' }}>
              <div style={{ marginBottom: '12px' }}>
                <strong>Exit Code:</strong> <span style={{ color: shellScriptOutput.exitCode === 0 ? '#4CAF50' : '#F44336', fontWeight: '600' }}>
                  {shellScriptOutput.exitCode}
                </span>
              </div>
              {shellScriptOutput.stdout && (
                <div style={{ marginBottom: '16px' }}>
                  <strong style={{ display: 'block', marginBottom: '8px' }}>Standard Output:</strong>
                  <pre style={{
                    padding: '12px',
                    backgroundColor: colors.background,
                    borderRadius: '4px',
                    fontSize: '12px',
                    overflowX: 'auto',
                    maxHeight: '400px',
                    overflowY: 'auto',
                    border: `1px solid ${colors.border}`,
                  }}>
                    {shellScriptOutput.stdout}
                  </pre>
                </div>
              )}
              {shellScriptOutput.stderr && (
                <div>
                  <strong style={{ display: 'block', marginBottom: '8px', color: '#F44336' }}>Error Output:</strong>
                  <pre style={{
                    padding: '12px',
                    backgroundColor: '#FFEBEE',
                    borderRadius: '4px',
                    fontSize: '12px',
                    overflowX: 'auto',
                    maxHeight: '400px',
                    overflowY: 'auto',
                    border: `1px solid #F44336`,
                    color: '#C62828',
                  }}>
                    {shellScriptOutput.stderr}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    )
  }

  const updateSystemConfig = (path: string[], value: any) => {
    if (!systemConfig) return
    const newConfig = JSON.parse(JSON.stringify(systemConfig))
    let current: any = newConfig
    for (let i = 0; i < path.length - 1; i++) {
      current = current[path[i]]
    }
    current[path[path.length - 1]] = value
    setSystemConfig(newConfig)
    setSystemConfigContent(JSON.stringify(newConfig, null, 2))
  }

  const updateTestTimeoutsConfig = (path: string[], value: any) => {
    if (!testTimeoutsConfig) return
    const newConfig = JSON.parse(JSON.stringify(testTimeoutsConfig))
    let current: any = newConfig
    for (let i = 0; i < path.length - 1; i++) {
      current = current[path[i]]
    }
    current[path[path.length - 1]] = value
    setTestTimeoutsConfig(newConfig)
    setTestTimeoutsContent(JSON.stringify(newConfig, null, 2))
  }

  const updateGPIOConfig = (path: string[], value: any) => {
    if (!gpioConfig) return
    const newConfig = JSON.parse(JSON.stringify(gpioConfig))
    let current: any = newConfig
    for (let i = 0; i < path.length - 1; i++) {
      current = current[path[i]]
    }
    current[path[path.length - 1]] = value
    setGpioConfig(newConfig)
    setGpioConfigContent(JSON.stringify(newConfig, null, 2))
  }

  const updateEthercatConfig = (path: string[], value: any) => {
    if (!ethercatConfig) return
    const newConfig = JSON.parse(JSON.stringify(ethercatConfig))
    let current: any = newConfig
    for (let i = 0; i < path.length - 1; i++) {
      current = current[path[i]]
    }
    current[path[path.length - 1]] = value
    setEthercatConfig(newConfig)
    setEthercatConfigContent(JSON.stringify(newConfig, null, 2))
  }

  const updateArrayElement = (configType: 'test-timeouts' | 'gpio' | 'ethercat', path: string[], index: number, value: any) => {
    let updateFn: (path: string[], value: any) => void
    switch (configType) {
      case 'test-timeouts':
        updateFn = updateTestTimeoutsConfig
        break
      case 'gpio':
        updateFn = updateGPIOConfig
        break
      case 'ethercat':
        updateFn = updateEthercatConfig
        break
    }
    if (!updateFn) return
    
    let config: any
    switch (configType) {
      case 'test-timeouts':
        config = testTimeoutsConfig
        break
      case 'gpio':
        config = gpioConfig
        break
      case 'ethercat':
        config = ethercatConfig
        break
    }
    if (!config) return

    const newConfig = JSON.parse(JSON.stringify(config))
    let current: any = newConfig
    for (let i = 0; i < path.length; i++) {
      current = current[path[i]]
    }
    if (Array.isArray(current)) {
      current[index] = value
      // Rebuild path for updateFn
      const parentPath = path.slice(0, -1)
      const arrayKey = path[path.length - 1]
      let parent: any = newConfig
      for (let i = 0; i < parentPath.length; i++) {
        parent = parent[parentPath[i]]
      }
      parent[arrayKey] = current
      updateFn(parentPath, parent)
    }
  }

  const renderSystemConfigTab = () => {
    const sys = systemConfig?.system

    return (
      <div>
        <div style={{ padding: '20px', backgroundColor: colors.white, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: '600', color: colors.text }}>
              System Configuration (system.config.json)
            </h3>
            <div style={{ display: 'flex', gap: '8px' }}>
              {systemConfigEditing && (
                <>
                  <button
                    onClick={() => {
                      setSystemConfigEditing(false)
                      setSystemConfig(JSON.parse(systemConfigContent))
                    }}
                    disabled={savingConfig === 'system'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: colors.text,
                      backgroundColor: colors.grey,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'system' ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleSaveConfig('system')}
                    disabled={savingConfig === 'system'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: 'white',
                      backgroundColor: savingConfig === 'system' ? colors.textSecondary : colors.primary,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'system' ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <Save size={16} />
                    {savingConfig === 'system' ? 'Saving...' : 'Save'}
                  </button>
                </>
              )}
              <button
                onClick={handleBuildAndStart}
                disabled={buildingApp}
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: '600',
                  color: 'white',
                  backgroundColor: buildingApp ? colors.textSecondary : '#4CAF50',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: buildingApp ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
                title="Build the application (npm run build) and then start it (npm run start:prod)"
              >
                <Play size={16} />
                {buildingApp ? 'Building & Starting...' : 'Build & Start'}
              </button>
            </div>
          </div>

          {systemConfigLoading ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <p style={{ color: colors.textSecondary }}>Loading configuration...</p>
            </div>
          ) : sys ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <div style={{ padding: '16px', backgroundColor: colors.background, borderRadius: '6px', border: `1px solid ${colors.border}` }}>
                <h4 style={{ fontSize: '16px', fontWeight: '600', color: colors.text, marginBottom: '16px' }}>System Settings</h4>
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                      Chamber Count (1-3)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="3"
                      value={sys.chamber_count || 1}
                      onChange={(e) => {
                        setSystemConfigEditing(true)
                        updateSystemConfig(['system', 'chamber_count'], parseInt(e.target.value) || 1)
                      }}
                      disabled={!systemConfigEditing}
                      style={{
                        width: '100%',
                        maxWidth: '200px',
                        padding: '8px 12px',
                        fontSize: '14px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '6px',
                        backgroundColor: systemConfigEditing ? colors.white : colors.grey,
                        color: colors.text,
                      }}
                    />
                    {sys.comment && <p style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>{sys.comment}</p>}
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '12px' }}>
                      Hardware Mode
                    </label>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: systemConfigEditing ? 'pointer' : 'default' }}>
                        <input
                          type="checkbox"
                          checked={sys.use_ethercat === 1}
                          onChange={(e) => {
                            setSystemConfigEditing(true)
                            updateSystemConfig(['system', 'use_ethercat'], e.target.checked ? 1 : 0)
                            if (e.target.checked) {
                              updateSystemConfig(['system', 'use_gpio'], 0)
                              updateSystemConfig(['system', 'use_arduino_uart'], 0)
                            }
                          }}
                          disabled={!systemConfigEditing}
                          style={{ cursor: systemConfigEditing ? 'pointer' : 'not-allowed' }}
                        />
                        <span style={{ fontSize: '14px', color: colors.text }}>EtherCAT</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: systemConfigEditing ? 'pointer' : 'default' }}>
                        <input
                          type="checkbox"
                          checked={sys.use_arduino_uart === 1}
                          onChange={(e) => {
                            setSystemConfigEditing(true)
                            updateSystemConfig(['system', 'use_arduino_uart'], e.target.checked ? 1 : 0)
                            if (e.target.checked) {
                              updateSystemConfig(['system', 'use_gpio'], 0)
                              updateSystemConfig(['system', 'use_ethercat'], 0)
                            }
                          }}
                          disabled={!systemConfigEditing}
                          style={{ cursor: systemConfigEditing ? 'pointer' : 'not-allowed' }}
                        />
                        <span style={{ fontSize: '14px', color: colors.text }}>Arduino UART</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: systemConfigEditing ? 'pointer' : 'default' }}>
                        <input
                          type="checkbox"
                          checked={sys.use_gpio === 1}
                          onChange={(e) => {
                            setSystemConfigEditing(true)
                            updateSystemConfig(['system', 'use_gpio'], e.target.checked ? 1 : 0)
                            if (e.target.checked) {
                              updateSystemConfig(['system', 'use_arduino_uart'], 0)
                              updateSystemConfig(['system', 'use_ethercat'], 0)
                            }
                          }}
                          disabled={!systemConfigEditing}
                          style={{ cursor: systemConfigEditing ? 'pointer' : 'not-allowed' }}
                        />
                        <span style={{ fontSize: '14px', color: colors.text }}>GPIO</span>
                      </label>
                    </div>
                    {sys.comment_hardware_mode && (
                      <p style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '8px' }}>{sys.comment_hardware_mode}</p>
                    )}
                  </div>

                  {sys.use_arduino_uart === 1 && (
                    <div>
                      <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                        Arduino UART Baud Rate
                      </label>
                      <input
                        type="number"
                        value={sys.arduino_uart_baud || 9600}
                        onChange={(e) => {
                          setSystemConfigEditing(true)
                          updateSystemConfig(['system', 'arduino_uart_baud'], parseInt(e.target.value) || 9600)
                        }}
                        disabled={!systemConfigEditing}
                        style={{
                          width: '100%',
                          maxWidth: '200px',
                          padding: '8px 12px',
                          fontSize: '14px',
                          border: `1px solid ${colors.border}`,
                          borderRadius: '6px',
                          backgroundColor: systemConfigEditing ? colors.white : colors.grey,
                          color: colors.text,
                        }}
                      />
                      {sys.comment_arduino && <p style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>{sys.comment_arduino}</p>}
                    </div>
                  )}

                  {sys.use_ethercat === 1 && (
                    <>
                      <div>
                        <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                          EtherCAT Interface
                        </label>
                        <input
                          type="text"
                          value={sys.ethercat_interface || 'eth0'}
                          onChange={(e) => {
                            setSystemConfigEditing(true)
                            updateSystemConfig(['system', 'ethercat_interface'], e.target.value)
                          }}
                          disabled={!systemConfigEditing}
                          style={{
                            width: '100%',
                            maxWidth: '200px',
                            padding: '8px 12px',
                            fontSize: '14px',
                            border: `1px solid ${colors.border}`,
                            borderRadius: '6px',
                            backgroundColor: systemConfigEditing ? colors.white : colors.grey,
                            color: colors.text,
                          }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                          EtherCAT Device Name
                        </label>
                        <input
                          type="text"
                          value={sys.ethercat_device_name || ''}
                          onChange={(e) => {
                            setSystemConfigEditing(true)
                            updateSystemConfig(['system', 'ethercat_device_name'], e.target.value)
                          }}
                          disabled={!systemConfigEditing}
                          style={{
                            width: '100%',
                            maxWidth: '400px',
                            padding: '8px 12px',
                            fontSize: '14px',
                            border: `1px solid ${colors.border}`,
                            borderRadius: '6px',
                            backgroundColor: systemConfigEditing ? colors.white : colors.grey,
                            color: colors.text,
                          }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                          EtherCAT XML Path
                        </label>
                        <input
                          type="text"
                          value={sys.ethercat_xml_path || ''}
                          onChange={(e) => {
                            setSystemConfigEditing(true)
                            updateSystemConfig(['system', 'ethercat_xml_path'], e.target.value)
                          }}
                          disabled={!systemConfigEditing}
                          style={{
                            width: '100%',
                            maxWidth: '400px',
                            padding: '8px 12px',
                            fontSize: '14px',
                            border: `1px solid ${colors.border}`,
                            borderRadius: '6px',
                            backgroundColor: systemConfigEditing ? colors.white : colors.grey,
                            color: colors.text,
                          }}
                        />
                      </div>
                      {sys.comment_ethercat && <p style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>{sys.comment_ethercat}</p>}
                    </>
                  )}
                </div>
              </div>

              {!systemConfigEditing && (
                <button
                  onClick={() => setSystemConfigEditing(true)}
                  style={{
                    padding: '10px 20px',
                    fontSize: '14px',
                    fontWeight: '600',
                    color: colors.primary,
                    backgroundColor: 'transparent',
                    border: `1px solid ${colors.primary}`,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    alignSelf: 'flex-start',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <FileText size={16} />
                  Edit Configuration
                </button>
              )}
            </div>
          ) : (
            <div>
              <p style={{ fontSize: '14px', color: colors.textSecondary }}>No configuration loaded</p>
            </div>
          )}
        </div>
      </div>
    )
  }

  const renderTestTimeoutsTab = () => {
    return (
      <div>
        <div style={{ padding: '20px', backgroundColor: colors.white, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: '600', color: colors.text }}>
              Test Timeouts Configuration (test-timeouts.config.json)
            </h3>
            <div style={{ display: 'flex', gap: '8px' }}>
              {!testTimeoutsEditing && (
                <button
                  onClick={() => setTestTimeoutsEditing(true)}
                  style={{
                    padding: '10px 20px',
                    fontSize: '14px',
                    fontWeight: '600',
                    color: colors.primary,
                    backgroundColor: 'transparent',
                    border: `1px solid ${colors.primary}`,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <FileText size={16} />
                  Edit
                </button>
              )}
              {testTimeoutsEditing && (
                <>
                  <button
                    onClick={() => {
                      setTestTimeoutsEditing(false)
                      setTestTimeoutsContent(JSON.stringify(testTimeoutsConfig, null, 2))
                    }}
                    disabled={savingConfig === 'test-timeouts'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: colors.text,
                      backgroundColor: colors.grey,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'test-timeouts' ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleSaveConfig('test-timeouts')}
                    disabled={savingConfig === 'test-timeouts'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: 'white',
                      backgroundColor: savingConfig === 'test-timeouts' ? colors.textSecondary : colors.primary,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'test-timeouts' ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <Save size={16} />
                    {savingConfig === 'test-timeouts' ? 'Saving...' : 'Save'}
                  </button>
                </>
              )}
              <button
                onClick={handleBuildAndStart}
                disabled={buildingApp}
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: '600',
                  color: 'white',
                  backgroundColor: buildingApp ? colors.textSecondary : '#4CAF50',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: buildingApp ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
                title="Build the application (npm run build) and then start it (npm run start:prod)"
              >
                <Play size={16} />
                {buildingApp ? 'Building & Starting...' : 'Build & Start'}
              </button>
            </div>
          </div>

          {testTimeoutsLoading ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <p style={{ color: colors.textSecondary }}>Loading configuration...</p>
            </div>
          ) : testTimeoutsConfig ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <div style={{ padding: '16px', backgroundColor: colors.background, borderRadius: '6px', border: `1px solid ${colors.border}` }}>
                <h4 style={{ fontSize: '16px', fontWeight: '600', color: colors.text, marginBottom: '16px' }}>Test Timeouts (seconds)</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                      Filling Timeout
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={testTimeoutsConfig.test_timeouts?.filling_timeout || 50}
                      onChange={(e) => {
                        setTestTimeoutsEditing(true)
                        updateTestTimeoutsConfig(['test_timeouts', 'filling_timeout'], parseInt(e.target.value) || 50)
                      }}
                      disabled={!testTimeoutsEditing}
                      style={{
                        width: '100%',
                        maxWidth: '200px',
                        padding: '8px 12px',
                        fontSize: '14px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '6px',
                        backgroundColor: testTimeoutsEditing ? colors.white : colors.grey,
                        color: colors.text,
                      }}
                    />
                    {testTimeoutsConfig.test_timeouts?.comment && (
                      <p style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>
                        {testTimeoutsConfig.test_timeouts.comment}
                      </p>
                    )}
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                      Regulation Timeout
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={testTimeoutsConfig.test_timeouts?.regulation_timeout || 30}
                      onChange={(e) => {
                        setTestTimeoutsEditing(true)
                        updateTestTimeoutsConfig(['test_timeouts', 'regulation_timeout'], parseInt(e.target.value) || 30)
                      }}
                      disabled={!testTimeoutsEditing}
                      style={{
                        width: '100%',
                        maxWidth: '200px',
                        padding: '8px 12px',
                        fontSize: '14px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '6px',
                        backgroundColor: testTimeoutsEditing ? colors.white : colors.grey,
                        color: colors.text,
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                      Emptying Timeout
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={testTimeoutsConfig.test_timeouts?.emptying_timeout || 15}
                      onChange={(e) => {
                        setTestTimeoutsEditing(true)
                        updateTestTimeoutsConfig(['test_timeouts', 'emptying_timeout'], parseInt(e.target.value) || 15)
                      }}
                      disabled={!testTimeoutsEditing}
                      style={{
                        width: '100%',
                        maxWidth: '200px',
                        padding: '8px 12px',
                        fontSize: '14px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '6px',
                        backgroundColor: testTimeoutsEditing ? colors.white : colors.grey,
                        color: colors.text,
                      }}
                    />
                  </div>
                </div>
              </div>

              <div style={{ padding: '16px', backgroundColor: colors.background, borderRadius: '6px', border: `1px solid ${colors.border}` }}>
                <h4 style={{ fontSize: '16px', fontWeight: '600', color: colors.text, marginBottom: '16px' }}>Test Thresholds (mbar)</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                      Stability Variation Threshold
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={testTimeoutsConfig.test_thresholds?.stability_variation_threshold || 20}
                      onChange={(e) => {
                        setTestTimeoutsEditing(true)
                        updateTestTimeoutsConfig(['test_thresholds', 'stability_variation_threshold'], parseInt(e.target.value) || 20)
                      }}
                      disabled={!testTimeoutsEditing}
                      style={{
                        width: '100%',
                        maxWidth: '200px',
                        padding: '8px 12px',
                        fontSize: '14px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '6px',
                        backgroundColor: testTimeoutsEditing ? colors.white : colors.grey,
                        color: colors.text,
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: colors.text, marginBottom: '6px' }}>
                      Regulation Tolerance
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={testTimeoutsConfig.test_thresholds?.regulation_tolerance || 20}
                      onChange={(e) => {
                        setTestTimeoutsEditing(true)
                        updateTestTimeoutsConfig(['test_thresholds', 'regulation_tolerance'], parseInt(e.target.value) || 20)
                      }}
                      disabled={!testTimeoutsEditing}
                      style={{
                        width: '100%',
                        maxWidth: '200px',
                        padding: '8px 12px',
                        fontSize: '14px',
                        border: `1px solid ${colors.border}`,
                        borderRadius: '6px',
                        backgroundColor: testTimeoutsEditing ? colors.white : colors.grey,
                        color: colors.text,
                      }}
                    />
                    {testTimeoutsConfig.test_thresholds?.comment && (
                      <p style={{ fontSize: '12px', color: colors.textSecondary, marginTop: '4px' }}>
                        {testTimeoutsConfig.test_thresholds.comment}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {!testTimeoutsEditing && (
                <button
                  onClick={() => setTestTimeoutsEditing(true)}
                  style={{
                    padding: '10px 20px',
                    fontSize: '14px',
                    fontWeight: '600',
                    color: colors.primary,
                    backgroundColor: 'transparent',
                    border: `1px solid ${colors.primary}`,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    alignSelf: 'flex-start',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <FileText size={16} />
                  Edit Configuration
                </button>
              )}

              {testTimeoutsEditing && (
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    onClick={() => {
                      setTestTimeoutsEditing(false)
                      setTestTimeoutsConfig(JSON.parse(testTimeoutsContent))
                    }}
                    disabled={savingConfig === 'test-timeouts'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: colors.text,
                      backgroundColor: colors.grey,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'test-timeouts' ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleSaveConfig('test-timeouts')}
                    disabled={savingConfig === 'test-timeouts'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: 'white',
                      backgroundColor: savingConfig === 'test-timeouts' ? colors.textSecondary : colors.primary,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'test-timeouts' ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <Save size={16} />
                    {savingConfig === 'test-timeouts' ? 'Saving...' : 'Save'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div>
              <p style={{ fontSize: '14px', color: colors.textSecondary }}>No configuration loaded</p>
            </div>
          )}
        </div>
      </div>
    )
  }

  const renderGPIOConfigTab = () => {
    return (
      <div>
        <div style={{ padding: '20px', backgroundColor: colors.white, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: '600', color: colors.text }}>
              GPIO Pin Configuration (gpio.config.json)
            </h3>
            <div style={{ display: 'flex', gap: '8px' }}>
              {!gpioConfigEditing && (
                <button
                  onClick={() => setGpioConfigEditing(true)}
                  style={{
                    padding: '10px 20px',
                    fontSize: '14px',
                    fontWeight: '600',
                    color: colors.primary,
                    backgroundColor: 'transparent',
                    border: `1px solid ${colors.primary}`,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <FileText size={16} />
                  Edit
                </button>
              )}
              {gpioConfigEditing && (
                <>
                  <button
                    onClick={() => {
                      setGpioConfigEditing(false)
                      setGpioConfigContent(JSON.stringify(gpioConfig, null, 2))
                    }}
                    disabled={savingConfig === 'gpio'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: colors.text,
                      backgroundColor: colors.grey,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'gpio' ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleSaveConfig('gpio')}
                    disabled={savingConfig === 'gpio'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: 'white',
                      backgroundColor: savingConfig === 'gpio' ? colors.textSecondary : colors.primary,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'gpio' ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <Save size={16} />
                    {savingConfig === 'gpio' ? 'Saving...' : 'Save'}
                  </button>
                </>
              )}
              <button
                onClick={handleBuildAndStart}
                disabled={buildingApp}
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: '600',
                  color: 'white',
                  backgroundColor: buildingApp ? colors.textSecondary : '#4CAF50',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: buildingApp ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
                title="Build the application (npm run build) and then start it (npm run start:prod)"
              >
                <Play size={16} />
                {buildingApp ? 'Building & Starting...' : 'Build & Start'}
              </button>
            </div>
          </div>

          {gpioConfigLoading ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <p style={{ color: colors.textSecondary }}>Loading configuration...</p>
            </div>
          ) : gpioConfigEditing ? (
            <div>
              <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '12px' }}>
                Edit the JSON configuration below. Changes will be saved to <code>config/gpio.config.json</code>
              </p>
              <textarea
                value={gpioConfigContent}
                onChange={(e) => setGpioConfigContent(e.target.value)}
                style={{
                  width: '100%',
                  minHeight: '600px',
                  padding: '12px',
                  fontSize: '13px',
                  fontFamily: 'monospace',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  resize: 'vertical',
                }}
              />
            </div>
          ) : (
            <div>
              <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '16px' }}>
                View and edit GPIO pin configuration. Click Edit to modify the configuration.
              </p>
              <pre style={{
                padding: '16px',
                backgroundColor: colors.background,
                borderRadius: '6px',
                border: `1px solid ${colors.border}`,
                fontSize: '13px',
                fontFamily: 'monospace',
                overflowX: 'auto',
                maxHeight: '600px',
                overflowY: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}>
                {gpioConfigContent || 'No configuration loaded'}
              </pre>
            </div>
          )}
        </div>
      </div>
    )
  }

  const renderEtherCATConfigTab = () => {
    return (
      <div>
        <div style={{ padding: '20px', backgroundColor: colors.white, borderRadius: '8px', border: `1px solid ${colors.border}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: '600', color: colors.text }}>
              EtherCAT Pin Configuration (ethercat.config.json)
            </h3>
            <div style={{ display: 'flex', gap: '8px' }}>
              {!ethercatConfigEditing && (
                <button
                  onClick={() => setEthercatConfigEditing(true)}
                  style={{
                    padding: '10px 20px',
                    fontSize: '14px',
                    fontWeight: '600',
                    color: colors.primary,
                    backgroundColor: 'transparent',
                    border: `1px solid ${colors.primary}`,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <FileText size={16} />
                  Edit
                </button>
              )}
              {ethercatConfigEditing && (
                <>
                  <button
                    onClick={() => {
                      setEthercatConfigEditing(false)
                      setEthercatConfigContent(JSON.stringify(ethercatConfig, null, 2))
                    }}
                    disabled={savingConfig === 'ethercat'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: colors.text,
                      backgroundColor: colors.grey,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'ethercat' ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleSaveConfig('ethercat')}
                    disabled={savingConfig === 'ethercat'}
                    style={{
                      padding: '10px 20px',
                      fontSize: '14px',
                      fontWeight: '600',
                      color: 'white',
                      backgroundColor: savingConfig === 'ethercat' ? colors.textSecondary : colors.primary,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingConfig === 'ethercat' ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <Save size={16} />
                    {savingConfig === 'ethercat' ? 'Saving...' : 'Save'}
                  </button>
                </>
              )}
              <button
                onClick={handleBuildAndStart}
                disabled={buildingApp}
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: '600',
                  color: 'white',
                  backgroundColor: buildingApp ? colors.textSecondary : '#4CAF50',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: buildingApp ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
                title="Build the application (npm run build) and then start it (npm run start:prod)"
              >
                <Play size={16} />
                {buildingApp ? 'Building & Starting...' : 'Build & Start'}
              </button>
            </div>
          </div>

          {ethercatConfigLoading ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <p style={{ color: colors.textSecondary }}>Loading configuration...</p>
            </div>
          ) : ethercatConfigEditing ? (
            <div>
              <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '12px' }}>
                Edit the JSON configuration below. Changes will be saved to <code>config/ethercat.config.json</code>
              </p>
              <textarea
                value={ethercatConfigContent}
                onChange={(e) => setEthercatConfigContent(e.target.value)}
                style={{
                  width: '100%',
                  minHeight: '600px',
                  padding: '12px',
                  fontSize: '13px',
                  fontFamily: 'monospace',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  resize: 'vertical',
                }}
              />
            </div>
          ) : (
            <div>
              <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '16px' }}>
                View and edit EtherCAT pin configuration. Click Edit to modify the configuration.
              </p>
              <pre style={{
                padding: '16px',
                backgroundColor: colors.background,
                borderRadius: '6px',
                border: `1px solid ${colors.border}`,
                fontSize: '13px',
                fontFamily: 'monospace',
                overflowX: 'auto',
                maxHeight: '600px',
                overflowY: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}>
                {ethercatConfigContent || 'No configuration loaded'}
              </pre>
            </div>
          )}
        </div>
      </div>
    )
  }

  const renderTabContent = () => {
    switch (activeTab) {
      case 'system-reset':
        return renderSystemResetTab()
      case 'system-config':
        return renderSystemConfigTab()
      case 'test-timeouts':
        return renderTestTimeoutsTab()
      case 'gpio-config':
        return renderGPIOConfigTab()
      case 'ethercat-config':
        return renderEtherCATConfigTab()
      case 'service-status':
        return renderServiceStatusTab()
      case 'service-control':
        return renderServiceControlTab()
      case 'shell-scripts':
        return renderShellScriptsTab()
      default:
        return null
    }
  }

  return (
    <div style={{ 
      padding: '32px', 
      maxWidth: '1400px', 
      margin: '0 auto',
      minHeight: '100vh',
      backgroundColor: colors.background || '#f5f5f5'
    }}>
      {/* Header */}
      <Section>
        <div style={{ 
          display: 'flex', 
          alignItems: 'center', 
          gap: '16px',
          marginBottom: '12px'
        }}>
          <div style={{
            padding: '12px',
            borderRadius: '12px',
            backgroundColor: `${colors.error}15`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <AlertTriangle size={32} color={colors.error} />
          </div>
          <div>
            <h1 style={{ 
              fontSize: '32px', 
              fontWeight: 'bold', 
              color: colors.text,
              margin: 0,
              marginBottom: '4px'
            }}>
              System Management
            </h1>
            <p style={{ 
              fontSize: '15px', 
              color: colors.textSecondary,
              margin: 0,
              lineHeight: '1.6'
            }}>
              System management and configuration. Restricted to bypass admin (User ID = 1).
            </p>
          </div>
        </div>
      </Section>

      {/* Tabs */}
      <div style={{ 
        display: 'flex', 
        gap: '4px', 
        marginBottom: '32px', 
        borderBottom: `2px solid ${colors.border}`, 
        overflowX: 'auto',
        paddingBottom: '4px'
      }}>
        {tabs.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                padding: '14px 24px',
                fontSize: '15px',
                fontWeight: isActive ? '600' : '500',
                color: isActive ? colors.primary : colors.textSecondary,
                backgroundColor: isActive ? `${colors.primary}10` : 'transparent',
                border: 'none',
                borderBottom: isActive ? `3px solid ${colors.primary}` : '3px solid transparent',
                borderRadius: '8px 8px 0 0',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                whiteSpace: 'nowrap',
                transition: 'all 0.2s',
                marginBottom: '-2px',
              }}
              onMouseEnter={(e) => {
                if (!isActive) {
                  e.currentTarget.style.color = colors.text
                  e.currentTarget.style.backgroundColor = colors.grey
                }
              }}
              onMouseLeave={(e) => {
                if (!isActive) {
                  e.currentTarget.style.color = colors.textSecondary
                  e.currentTarget.style.backgroundColor = 'transparent'
                }
              }}
            >
              <Icon size={18} />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Tab Content */}
      <div style={{ 
        backgroundColor: colors.white,
        borderRadius: '12px',
        padding: '32px',
        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)',
        border: `1px solid ${colors.border}`
      }}>
        {renderTabContent()}
      </div>
    </div>
  )
}


