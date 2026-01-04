import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog'
import { colors } from '../../lib/colors'
import { FileText, RefreshCw, Folder, ChevronRight, Home } from 'lucide-react'
import ipcClient from '../../services/ipcClient'
import type { USBDevice } from '../../services/usbService'

interface USBFile {
  name: string
  path: string
  size: number
  modified: string
  isDirectory?: boolean
}

interface USBFileBrowserProps {
  open: boolean
  onClose: () => void
  onSelectFile?: (filePath: string, fileName: string, content: string) => void
  onSelectFilePath?: (filePath: string, fileName: string) => void
  fileExtension?: string
  title?: string
  selectPathOnly?: boolean
  localPath?: string
}

export function USBFileBrowser({ 
  open, 
  onClose, 
  onSelectFile, 
  onSelectFilePath,
  fileExtension = '.csv',
  title = 'Select File from USB',
  selectPathOnly = false,
  localPath
}: USBFileBrowserProps) {
  const [usbDevices, setUsbDevices] = useState<USBDevice[]>([])
  const [selectedUSBPath, setSelectedUSBPath] = useState<string | null>(null)
  const [currentDirectory, setCurrentDirectory] = useState<string | null>(null)
  const [files, setFiles] = useState<USBFile[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      if (localPath) {
        setCurrentDirectory(localPath)
        setSelectedUSBPath(localPath)
      } else {
        loadUSBDevices()
      }
    }
  }, [open, localPath])

  useEffect(() => {
    if (selectedUSBPath && open) {
      setCurrentDirectory(selectedUSBPath)
    }
  }, [selectedUSBPath, open])

  useEffect(() => {
    if (currentDirectory && open) {
      loadFiles()
    }
  }, [currentDirectory, open])

  const loadUSBDevices = async () => {
    try {
      setLoading(true)
      setError(null)
      const status = await ipcClient.getUSBStatus()
      if (status && status.devices && status.devices.length > 0) {
        setUsbDevices(status.devices)
        // Auto-select first writable and available device, or first available device
        const writableDevice = status.devices.find((d: USBDevice) => d.writable && d.available)
        const availableDevice = status.devices.find((d: USBDevice) => d.available)
        const selectedDevice = writableDevice || availableDevice || status.devices[0]
        
        if (selectedDevice) {
          setSelectedUSBPath(selectedDevice.path)
        } else {
          setError('No accessible USB devices found.')
          setSelectedUSBPath(null)
        }
      } else {
        setError('No USB devices detected. Please insert a USB drive.')
        setUsbDevices([])
        setSelectedUSBPath(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load USB devices')
      setUsbDevices([])
      setSelectedUSBPath(null)
    } finally {
      setLoading(false)
    }
  }

  // System files and directories to filter out
  const isSystemFileOrDirectory = (name: string, isDirectory: boolean): boolean => {
    // System directory patterns
    const systemDirs = [
      /^System Volume Information$/i,
      /^\$RECYCLE\.BIN$/i,
      /^\.Trashes$/i,
      /^\.Spotlight-V100$/i,
      /^\.fseventsd$/i,
      /^\.TemporaryItems$/i,
    ]
    
    // System file patterns
    const systemFiles = [
      /^\./, // Hidden files/directories
      /^Thumbs\.db$/i,
      /^\.DS_Store$/i,
      /^\._.*$/,
      /^desktop\.ini$/i,
    ]
    
    if (isDirectory) {
      return systemDirs.some(pattern => pattern.test(name))
    } else {
      return systemFiles.some(pattern => pattern.test(name))
    }
  }

  const loadFiles = async () => {
    if (!currentDirectory) return

    try {
      setLoading(true)
      setError(null)
      const result = localPath 
        ? await ipcClient.listLocalFiles(currentDirectory, fileExtension)
        : await ipcClient.listUSBFiles(currentDirectory, fileExtension)
      if (result && result.files) {
        const filteredFiles = result.files.filter(
          (file: USBFile) => !isSystemFileOrDirectory(file.name, !!file.isDirectory)
        )
        setFiles(filteredFiles)
        if (filteredFiles.length === 0) {
          setError(`No ${fileExtension} files found in this directory`)
        }
      } else {
        setError(result?.message || 'Failed to load files')
        setFiles([])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to load files from ${localPath ? 'local directory' : 'USB'}`)
      setFiles([])
    } finally {
      setLoading(false)
    }
  }

  const handleSelectFile = async (file: USBFile) => {
    if (!selectedUSBPath && !localPath) return

    if (file.isDirectory) {
      setCurrentDirectory(file.path)
      if (localPath) {
        setSelectedUSBPath(file.path)
      }
      return
    }

    if (selectPathOnly && onSelectFilePath) {
      onSelectFilePath(file.path, file.name)
      onClose()
      return
    }

    try {
      setLoading(true)
      setError(null)
      const result = localPath
        ? { success: true, content: '' }
        : selectedUSBPath ? await ipcClient.readUSBFile(selectedUSBPath, file.path) : { success: false, message: 'No USB path selected' }
      if (result && result.content !== undefined) {
        if (onSelectFile) {
          onSelectFile(file.path, file.name, result.content)
          onClose()
        }
      } else {
        setError(result?.message || 'Failed to read file')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to read file from ${localPath ? 'local directory' : 'USB'}`)
    } finally {
      setLoading(false)
    }
  }

  const handleNavigateUp = () => {
    if (!currentDirectory) return
    
    const rootPath = localPath || selectedUSBPath
    if (!rootPath) return
    
    if (currentDirectory === rootPath) return
    
    const parentPath = currentDirectory.split('/').slice(0, -1).join('/') || rootPath
    if (parentPath.length < rootPath.length || !parentPath.startsWith(rootPath)) {
      setCurrentDirectory(rootPath)
    } else {
      setCurrentDirectory(parentPath)
    }
  }

  const getBreadcrumbs = (): string[] => {
    if (!currentDirectory) return []
    
    const rootPath = localPath || selectedUSBPath
    if (!rootPath) return []
    
    const rootName = localPath ? 'Local Directory' : (() => {
      const device = usbDevices.find(d => d.path === selectedUSBPath)
      return device?.label || device?.path.split('/').pop() || 'USB'
    })()
    
    if (currentDirectory === rootPath) {
      return [rootName]
    }
    
    const relativePath = currentDirectory.replace(rootPath, '').split('/').filter(p => p)
    return [rootName, ...relativePath]
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const formatDate = (dateString: string): string => {
    try {
      const date = new Date(dateString)
      return date.toLocaleString()
    } catch {
      return dateString
    }
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent style={{ maxWidth: '800px', maxHeight: '80vh' }}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Browse and select files from the USB device
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div
            style={{
              backgroundColor: '#F2DEDE',
              color: colors.error,
              padding: '12px',
              borderRadius: '6px',
              marginBottom: '15px',
              border: `1px solid ${colors.error}`,
            }}
          >
            {error}
          </div>
        )}

        {/* USB Device Info and Breadcrumbs */}
        {(selectedUSBPath || localPath) && (localPath || usbDevices.length > 0) && (
          <div
            style={{
              backgroundColor: colors.grey,
              padding: '12px 16px',
              borderRadius: '6px',
              marginBottom: '20px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '15px', color: colors.textSecondary, marginBottom: '4px' }}>
                  {localPath ? 'Local Directory:' : 'USB Device:'}
                </div>
                <div style={{ fontSize: '18px', fontWeight: '500', color: colors.text }}>
                  {localPath ? localPath : (() => {
                    const device = usbDevices.find(d => d.path === selectedUSBPath)
                    if (!device) return selectedUSBPath || ''
                    
                    const getBasename = (filePath: string) => {
                      const parts = filePath.split('/').filter(p => p)
                      return parts[parts.length - 1] || filePath
                    }
                    
                    const basename = getBasename(device.path)
                    const displayLabel = device.label && device.label !== basename
                      ? device.label
                      : basename
                    
                    return `${displayLabel}${device.filesystem ? ` (${device.filesystem})` : ''}`
                  })()}
                </div>
              </div>
              <button
                onClick={loadFiles}
                disabled={loading || !currentDirectory}
                style={{
                  padding: '8px 12px',
                  backgroundColor: colors.primary,
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: loading || !currentDirectory ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '13px',
                  fontWeight: '500',
                  opacity: loading || !currentDirectory ? 0.6 : 1,
                  transition: 'opacity 0.2s',
                }}
                title="Refresh file list"
              >
                <RefreshCw size={16} />
                Refresh
              </button>
            </div>
            
            {/* Breadcrumb Navigation */}
            {currentDirectory && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                <button
                  onClick={() => setCurrentDirectory(localPath || selectedUSBPath || '')}
                  disabled={currentDirectory === (localPath || selectedUSBPath) || loading}
                  style={{
                    padding: '4px 8px',
                    backgroundColor: currentDirectory === (localPath || selectedUSBPath) ? colors.primary : 'transparent',
                    color: currentDirectory === selectedUSBPath ? 'white' : colors.text,
                    border: `1px solid ${currentDirectory === selectedUSBPath ? colors.primary : colors.border}`,
                    borderRadius: '4px',
                    cursor: currentDirectory === selectedUSBPath || loading ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    opacity: loading ? 0.6 : 1,
                  }}
                  title="Go to root"
                >
                  <Home size={14} />
                </button>
                {currentDirectory !== selectedUSBPath && (
                  <button
                    onClick={handleNavigateUp}
                    disabled={loading}
                    style={{
                      padding: '4px 8px',
                      backgroundColor: 'transparent',
                      color: colors.text,
                      border: `1px solid ${colors.border}`,
                      borderRadius: '4px',
                      cursor: loading ? 'not-allowed' : 'pointer',
                      fontSize: '12px',
                      opacity: loading ? 0.6 : 1,
                    }}
                    title="Go up one level"
                  >
                    ↑ Up
                  </button>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: '8px', flexWrap: 'wrap' }}>
                  {getBreadcrumbs().map((crumb, index, array) => (
                    <div key={index} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ fontSize: '12px', color: colors.textSecondary }}>{crumb}</span>
                      {index < array.length - 1 && <ChevronRight size={14} color={colors.textSecondary} />}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* File List */}
        {currentDirectory ? (
          <div style={{ marginBottom: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
              <div>
                <label style={{ color: colors.text, fontWeight: 'bold', fontSize: '16px', display: 'block' }}>
                  Available Files
                </label>
                <span style={{ color: colors.textSecondary, fontSize: '12px' }}>
                  {fileExtension} files {localPath ? 'in local directory' : 'on USB device'}
                </span>
              </div>
              {files.length > 0 && (
                <div
                  style={{
                    backgroundColor: colors.primary,
                    color: 'white',
                    padding: '6px 12px',
                    borderRadius: '20px',
                    fontSize: '12px',
                    fontWeight: 'bold',
                  }}
                >
                  {files.length} file{files.length !== 1 ? 's' : ''}
                </div>
              )}
            </div>

            {loading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: colors.textSecondary }}>
                Loading files...
              </div>
            ) : files.length === 0 ? (
              <div
                style={{
                  backgroundColor: colors.grey,
                  padding: '40px 30px',
                  borderRadius: '8px',
                  textAlign: 'center',
                  color: colors.textSecondary,
                  border: `2px dashed ${colors.border}`,
                }}
              >
                <FileText size={48} style={{ marginBottom: '15px', opacity: 0.4, color: colors.textSecondary }} />
                <p style={{ fontSize: '14px', margin: 0, fontWeight: '500' }}>
                  No {fileExtension} files found
                </p>
                <p style={{ fontSize: '12px', margin: '8px 0 0 0', opacity: 0.8 }}>
                  {localPath ? 'Make sure your file is in the local directory' : 'Make sure your CSV file is on the USB device'}
                </p>
              </div>
            ) : (
              <div
                style={{
                  border: `1px solid ${colors.border}`,
                  borderRadius: '8px',
                  maxHeight: '400px',
                  overflowY: 'auto',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.05)',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ backgroundColor: colors.grey, borderBottom: `2px solid ${colors.border}` }}>
                      <th style={{ padding: '14px 12px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '13px' }}>
                        Name
                      </th>
                      <th style={{ padding: '14px 12px', textAlign: 'right', color: colors.text, fontWeight: 'bold', fontSize: '13px', width: '100px' }}>
                        Size
                      </th>
                      <th style={{ padding: '14px 12px', textAlign: 'left', color: colors.text, fontWeight: 'bold', fontSize: '13px', width: '180px' }}>
                        Modified
                      </th>
                      <th style={{ padding: '14px 12px', textAlign: 'center', color: colors.text, fontWeight: 'bold', fontSize: '13px', width: '120px' }}>
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {files.map((file, index) => (
                      <tr
                        key={file.path}
                        style={{
                          borderBottom: index < files.length - 1 ? `1px solid ${colors.border}` : 'none',
                          backgroundColor: index % 2 === 0 ? colors.white : colors.grey,
                          transition: 'background-color 0.2s',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = '#f0f0f0'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = index % 2 === 0 ? colors.white : colors.grey
                        }}
                      >
                        <td style={{ padding: '14px 12px', color: colors.text }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            {file.isDirectory ? (
                              <Folder size={18} color="#f59e0b" style={{ flexShrink: 0 }} />
                            ) : (
                              <FileText size={18} color={colors.primary} style={{ flexShrink: 0 }} />
                            )}
                            <span style={{ fontWeight: '500', fontSize: '14px' }}>{file.name}</span>
                            {file.isDirectory && (
                              <span style={{ fontSize: '11px', color: colors.textSecondary, marginLeft: '4px' }}>
                                (folder)
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: '14px 12px', textAlign: 'right', color: colors.textSecondary, fontSize: '13px' }}>
                          {file.isDirectory ? '—' : formatFileSize(file.size)}
                        </td>
                        <td style={{ padding: '14px 12px', color: colors.textSecondary, fontSize: '13px' }}>
                          {formatDate(file.modified)}
                        </td>
                        <td style={{ padding: '14px 12px', textAlign: 'center' }}>
                          {file.isDirectory ? (
                            <button
                              onClick={() => handleSelectFile(file)}
                              disabled={loading}
                              style={{
                                padding: '8px 20px',
                                backgroundColor: '#f59e0b',
                                color: 'white',
                                border: 'none',
                                borderRadius: '6px',
                                cursor: loading ? 'not-allowed' : 'pointer',
                                fontSize: '13px',
                                fontWeight: 'bold',
                                opacity: loading ? 0.6 : 1,
                                transition: 'all 0.2s',
                                boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
                              }}
                              onMouseEnter={(e) => {
                                if (!loading) {
                                  e.currentTarget.style.backgroundColor = '#d97706'
                                  e.currentTarget.style.transform = 'translateY(-1px)'
                                  e.currentTarget.style.boxShadow = '0 4px 6px rgba(0, 0, 0, 0.15)'
                                }
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.backgroundColor = '#f59e0b'
                                e.currentTarget.style.transform = 'translateY(0)'
                                e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.1)'
                              }}
                            >
                              Open
                            </button>
                          ) : (
                            <button
                              onClick={() => handleSelectFile(file)}
                              disabled={loading}
                              style={{
                                padding: '8px 20px',
                                backgroundColor: colors.primary,
                                color: 'white',
                                border: 'none',
                                borderRadius: '6px',
                                cursor: loading ? 'not-allowed' : 'pointer',
                                fontSize: '13px',
                                fontWeight: 'bold',
                                opacity: loading ? 0.6 : 1,
                                transition: 'all 0.2s',
                                boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
                              }}
                              onMouseEnter={(e) => {
                                if (!loading) {
                                  e.currentTarget.style.backgroundColor = '#2563eb'
                                  e.currentTarget.style.transform = 'translateY(-1px)'
                                  e.currentTarget.style.boxShadow = '0 4px 6px rgba(0, 0, 0, 0.15)'
                                }
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.backgroundColor = colors.primary
                                e.currentTarget.style.transform = 'translateY(0)'
                                e.currentTarget.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.1)'
                              }}
                            >
                              {loading ? 'Loading...' : 'Select'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div
            style={{
              backgroundColor: colors.grey,
              padding: '40px 30px',
              borderRadius: '8px',
              textAlign: 'center',
              color: colors.textSecondary,
              border: `2px dashed ${colors.border}`,
            }}
          >
            <FileText size={48} style={{ marginBottom: '15px', opacity: 0.4, color: colors.textSecondary }} />
            <p style={{ fontSize: '14px', margin: 0, fontWeight: '500' }}>
              {localPath ? 'Local directory not accessible' : 'No USB device detected'}
            </p>
            <p style={{ fontSize: '12px', margin: '8px 0 0 0', opacity: 0.8 }}>
              Please insert a USB drive and try again
            </p>
          </div>
        )}

        {/* Actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
          <button
            onClick={onClose}
            disabled={loading}
            style={{
              padding: '10px 20px',
              backgroundColor: colors.grey,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              cursor: loading ? 'not-allowed' : 'pointer',
              fontSize: '14px',
              fontWeight: 'bold',
              opacity: loading ? 0.6 : 1,
            }}
          >
            Cancel
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

