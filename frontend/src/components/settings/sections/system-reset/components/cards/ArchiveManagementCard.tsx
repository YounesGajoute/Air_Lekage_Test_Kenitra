/**
 * Archive Management Card Component
 * Handles archive creation, export, import/restore, and system update
 */

import React, { useEffect, useState } from 'react'
import { Card } from '../../../../../ui/Card'
import { Archive, Upload, Download, RotateCw, HardDrive, FolderOpen } from 'lucide-react'
import { colors } from '../../../../../../lib/colors'
import { useArchiveManagement } from '../../hooks/useArchiveManagement'
import { usbService, type USBDevice } from '../../../../../../services/usbService'
import { USBFileBrowser } from '../../../../../reference/USBFileBrowser'
import ipcClient from '../../../../../../services/ipcClient'
import type { SystemResetState, SystemResetAction } from '../../types'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function ArchiveManagementCard({ state, dispatch }: Props) {
  const { createArchive, exportArchiveToUSB, restoreArchive } = useArchiveManagement(dispatch)
  const [usbDevices, setUsbDevices] = useState<USBDevice[]>([])
  const [selectedUSBPath, setSelectedUSBPath] = useState<string | null>(null)
  const [showUSBFileBrowser, setShowUSBFileBrowser] = useState(false)
  const [showLocalFileBrowser, setShowLocalFileBrowser] = useState(false)
  const [showCreateAndExport, setShowCreateAndExport] = useState(false)
  const [fileBrowserAction, setFileBrowserAction] = useState<'restore' | 'update' | null>(null)
  const [fileBrowserSource, setFileBrowserSource] = useState<'usb' | 'local' | null>(null)

  useEffect(() => {
    usbService.initialize()
    
    const unsubscribe = usbService.onStatusChange((status) => {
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
    
    usbService.startMonitoring(30000)
    
    const checkStatus = async () => {
      try {
        const response = await usbService.checkStatus()
        setUsbDevices(response.devices || [])
        if (response.devices && response.devices.length > 0) {
          const writableDevice = response.devices.find(d => d.writable && d.available)
          if (writableDevice) {
            setSelectedUSBPath(writableDevice.path)
          } else if (response.devices.length > 0) {
            setSelectedUSBPath(response.devices[0].path)
          }
        }
      } catch (err) {
        console.error('Error checking USB status:', err)
      }
    }
    
    checkStatus()
    
    return () => {
      unsubscribe()
      usbService.stopMonitoring()
    }
  }, [])

  const handleCreateArchive = async () => {
    await createArchive()
  }

  const handleExportArchive = async () => {
    if (!selectedUSBPath) {
      dispatch({ type: 'SET_ERROR', payload: 'Please select a USB device first' })
      return
    }
    await exportArchiveToUSB(selectedUSBPath)
  }

  const handleCreateAndExportArchive = async () => {
    if (!selectedUSBPath) {
      dispatch({ type: 'SET_ERROR', payload: 'Please select a USB device first' })
      return
    }
    try {
      dispatch({ type: 'SET_ARCHIVE_CREATING', payload: true })
      dispatch({ type: 'SET_ARCHIVE_EXPORTING', payload: true })
      dispatch({ type: 'SET_ERROR', payload: null })
      
      const result = await ipcClient.createAndExportArchiveToUSB(selectedUSBPath)
      
      if (result.success) {
        dispatch({ type: 'SET_SUCCESS', payload: 'Archive created and exported successfully' })
        setTimeout(() => {
          dispatch({ type: 'SET_SUCCESS', payload: null })
        }, 5000)
      } else {
        dispatch({ type: 'SET_ERROR', payload: result.error || 'Failed to create and export archive' })
      }
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error instanceof Error ? error.message : 'Failed to create and export archive' })
    } finally {
      dispatch({ type: 'SET_ARCHIVE_CREATING', payload: false })
      dispatch({ type: 'SET_ARCHIVE_EXPORTING', payload: false })
      setShowCreateAndExport(false)
    }
  }

  const handleFileSelect = async (filePath: string, fileName: string) => {
    if (!fileBrowserAction || !fileBrowserSource) return
    
    setShowUSBFileBrowser(false)
    setShowLocalFileBrowser(false)
    
    if (fileBrowserAction === 'restore') {
      await restoreArchive(filePath)
    } else if (fileBrowserAction === 'update') {
      try {
        dispatch({ type: 'SET_ARCHIVE_RESTORING', payload: true })
        dispatch({ type: 'SET_ERROR', payload: null })
        
        const result = await ipcClient.systemUpdateFromUSB('', filePath, 'reboot')
        
        if (result.success) {
          dispatch({ type: 'SET_SUCCESS', payload: 'System update completed successfully. System will reboot.' })
          setTimeout(() => {
            dispatch({ type: 'SET_SUCCESS', payload: null })
          }, 5000)
        } else {
          dispatch({ type: 'SET_ERROR', payload: result.error || 'Failed to update system' })
        }
      } catch (error) {
        dispatch({ type: 'SET_ERROR', payload: error instanceof Error ? error.message : 'Failed to update system' })
      } finally {
        dispatch({ type: 'SET_ARCHIVE_RESTORING', payload: false })
      }
    }
    
    setFileBrowserAction(null)
    setFileBrowserSource(null)
  }

  const openFileBrowser = (action: 'restore' | 'update', source: 'usb' | 'local') => {
    setFileBrowserAction(action)
    setFileBrowserSource(source)
    if (source === 'usb') {
      setShowUSBFileBrowser(true)
    } else {
      setShowLocalFileBrowser(true)
    }
  }

  const isArchiveOperationInProgress = state.archive.creating || state.archive.exporting || state.archive.restoring

  return (
    <>
      <Card
        title="Archive Management"
        icon={Archive}
        description="Create, export, import, and restore system archives"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Create Archive Section */}
          <div>
            <h4 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '12px', color: colors.text }}>
              Create Archive
            </h4>
            <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '12px' }}>
              Create a system archive backup on the local system
            </p>
            <button
              onClick={handleCreateArchive}
              disabled={isArchiveOperationInProgress}
              style={{
                padding: '12px 24px',
                backgroundColor: colors.primary,
                color: colors.white,
                border: 'none',
                borderRadius: '6px',
                fontSize: '16px',
                fontWeight: 'bold',
                cursor: isArchiveOperationInProgress ? 'not-allowed' : 'pointer',
                opacity: isArchiveOperationInProgress ? 0.5 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Archive size={18} />
              {state.archive.creating ? 'Processing...' : 'Create Archive'}
            </button>
          </div>

          {/* USB Device Selection for Export */}
          {usbDevices.length > 0 && (
            <div>
              <h4 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '12px', color: colors.text }}>
                Select USB Device
              </h4>
              <select
                value={selectedUSBPath || ''}
                onChange={(e) => setSelectedUSBPath(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px',
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  fontSize: '14px',
                  backgroundColor: colors.white,
                  color: colors.text,
                }}
              >
                {usbDevices.map((device) => (
                  <option key={device.path} value={device.path}>
                    {device.label || device.path} {!device.writable && '(Read-only)'}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Export Archive Section */}
          <div>
            <h4 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '12px', color: colors.text }}>
              Export Archive
            </h4>
            <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '12px' }}>
              Export an existing archive to USB device
            </p>
            <button
              onClick={handleExportArchive}
              disabled={isArchiveOperationInProgress || !selectedUSBPath}
              style={{
                padding: '12px 24px',
                backgroundColor: colors.success,
                color: colors.white,
                border: 'none',
                borderRadius: '6px',
                fontSize: '16px',
                fontWeight: 'bold',
                cursor: (isArchiveOperationInProgress || !selectedUSBPath) ? 'not-allowed' : 'pointer',
                opacity: (isArchiveOperationInProgress || !selectedUSBPath) ? 0.5 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Download size={18} />
              {state.archive.exporting ? 'Processing...' : 'Export to USB'}
            </button>
          </div>

          {/* Create and Export Section */}
          <div>
            <h4 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '12px', color: colors.text }}>
              Create and Export
            </h4>
            <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '12px' }}>
              Create a new archive and export it to USB in one step
            </p>
            <button
              onClick={() => setShowCreateAndExport(true)}
              disabled={isArchiveOperationInProgress || !selectedUSBPath}
              style={{
                padding: '12px 24px',
                backgroundColor: colors.warning,
                color: colors.white,
                border: 'none',
                borderRadius: '6px',
                fontSize: '16px',
                fontWeight: 'bold',
                cursor: (isArchiveOperationInProgress || !selectedUSBPath) ? 'not-allowed' : 'pointer',
                opacity: (isArchiveOperationInProgress || !selectedUSBPath) ? 0.5 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <HardDrive size={18} />
              Create & Export to USB
            </button>
          </div>

          {/* Import/Restore Section */}
          <div style={{ borderTop: `1px solid ${colors.border}`, paddingTop: '24px' }}>
            <h4 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '12px', color: colors.text }}>
              Import/Restore Archive
            </h4>
            <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '12px' }}>
              Restore system from an archive file
            </p>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              <button
                onClick={() => openFileBrowser('restore', 'usb')}
                disabled={isArchiveOperationInProgress}
                style={{
                  padding: '12px 24px',
                  backgroundColor: colors.primary,
                  color: colors.white,
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '16px',
                  fontWeight: 'bold',
                  cursor: isArchiveOperationInProgress ? 'not-allowed' : 'pointer',
                  opacity: isArchiveOperationInProgress ? 0.5 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <Upload size={18} />
                Restore from USB
              </button>
              <button
                onClick={() => openFileBrowser('restore', 'local')}
                disabled={isArchiveOperationInProgress}
                style={{
                  padding: '12px 24px',
                  backgroundColor: colors.primary,
                  color: colors.white,
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '16px',
                  fontWeight: 'bold',
                  cursor: isArchiveOperationInProgress ? 'not-allowed' : 'pointer',
                  opacity: isArchiveOperationInProgress ? 0.5 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <FolderOpen size={18} />
                Restore from Local
              </button>
            </div>
          </div>

          {/* System Update Section */}
          <div style={{ marginTop: '16px', paddingTop: '24px', borderTop: `1px solid ${colors.border}` }}>
            <h4 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '12px', color: colors.text }}>
              System Update
            </h4>
            <p style={{ fontSize: '14px', color: colors.textSecondary, marginBottom: '12px' }}>
              Update system from an archive file. The system will reboot after update.
            </p>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              <button
                onClick={() => openFileBrowser('update', 'usb')}
                disabled={isArchiveOperationInProgress}
                style={{
                  padding: '12px 24px',
                  backgroundColor: colors.warning,
                  color: colors.white,
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '16px',
                  fontWeight: 'bold',
                  cursor: isArchiveOperationInProgress ? 'not-allowed' : 'pointer',
                  opacity: isArchiveOperationInProgress ? 0.5 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <RotateCw size={18} />
                Update from USB
              </button>
              <button
                onClick={() => openFileBrowser('update', 'local')}
                disabled={isArchiveOperationInProgress}
                style={{
                  padding: '12px 24px',
                  backgroundColor: colors.warning,
                  color: colors.white,
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '16px',
                  fontWeight: 'bold',
                  cursor: isArchiveOperationInProgress ? 'not-allowed' : 'pointer',
                  opacity: isArchiveOperationInProgress ? 0.5 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <RotateCw size={18} />
                Update from Local
              </button>
            </div>
          </div>

          {usbDevices.length === 0 && (
            <div style={{
              padding: '12px',
              backgroundColor: colors.background,
              borderRadius: '6px',
              border: `1px solid ${colors.border}`,
            }}>
              <p style={{ fontSize: '14px', color: colors.textSecondary, margin: 0 }}>
                No USB devices detected. Connect a USB device to export archives.
              </p>
            </div>
          )}
        </div>
      </Card>

      {/* USB File Browser */}
      {showUSBFileBrowser && (
        <USBFileBrowser
          open={showUSBFileBrowser}
          onClose={() => {
            setShowUSBFileBrowser(false)
            setFileBrowserAction(null)
            setFileBrowserSource(null)
          }}
          onSelectFilePath={handleFileSelect}
          fileExtension=".tar.gz"
          title={fileBrowserAction === 'update' ? 'Select Archive File from USB for Update' : 'Select Archive File from USB'}
          selectPathOnly={true}
        />
      )}

      {/* Local File Browser */}
      {showLocalFileBrowser && (
        <USBFileBrowser
          open={showLocalFileBrowser}
          onClose={() => {
            setShowLocalFileBrowser(false)
            setFileBrowserAction(null)
            setFileBrowserSource(null)
          }}
          onSelectFilePath={handleFileSelect}
          fileExtension=".tar.gz"
          title={fileBrowserAction === 'update' ? 'Select Archive File from Local System for Update' : 'Select Archive File from Local System'}
          selectPathOnly={true}
          localPath="/home/bot"
        />
      )}

      {/* Create and Export Confirmation */}
      {showCreateAndExport && (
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
          onClick={() => setShowCreateAndExport(false)}
        >
          <div
            style={{
              backgroundColor: colors.white,
              borderRadius: '8px',
              padding: '30px',
              minWidth: '500px',
              maxWidth: '90vw',
              border: `2px solid ${colors.primary}`,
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
                color: colors.text,
              }}
            >
              Create and Export Archive
            </h3>
            <div style={{ marginBottom: '30px' }}>
              <p style={{ color: colors.text, marginBottom: '10px', fontSize: '16px', lineHeight: '1.6' }}>
                This will create a new archive and export it to the selected USB device.
              </p>
              <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5', marginBottom: '10px' }}>
                This operation may take several minutes.
              </p>
              {selectedUSBPath && (
                <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5' }}>
                  USB Device: <strong>{selectedUSBPath}</strong>
                </p>
              )}
            </div>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button
                onClick={() => setShowCreateAndExport(false)}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.border,
                  color: colors.text,
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '16px',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleCreateAndExportArchive}
                disabled={isArchiveOperationInProgress}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.warning,
                  color: colors.white,
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '16px',
                  fontWeight: 'bold',
                  cursor: isArchiveOperationInProgress ? 'not-allowed' : 'pointer',
                  opacity: isArchiveOperationInProgress ? 0.5 : 1,
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

