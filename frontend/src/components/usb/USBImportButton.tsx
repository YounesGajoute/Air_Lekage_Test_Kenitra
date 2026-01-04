import { useState } from 'react'
import { USBFileBrowser } from '../reference/USBFileBrowser'
import { colors } from '../../lib/colors'
import { Upload, Usb } from 'lucide-react'

interface USBImportButtonProps {
  onImport: (filePath: string, fileName: string, content: string) => Promise<void>
  fileExtension?: string
  title?: string
  label?: string
  disabled?: boolean
  style?: React.CSSProperties
  iconSize?: number
  buttonStyle?: React.CSSProperties
}

export function USBImportButton({
  onImport,
  fileExtension = '.csv',
  title = 'Import File from USB',
  label = 'Import from USB',
  disabled = false,
  style,
  iconSize = 18,
  buttonStyle,
}: USBImportButtonProps) {
  const [showUSBFileBrowser, setShowUSBFileBrowser] = useState(false)

  const handleImportFromUSB = async (filePath: string, fileName: string, content: string) => {
    try {
      await onImport(filePath, fileName, content)
      setShowUSBFileBrowser(false)
    } catch (err) {
      // Error handling is done in the parent component via onImport
      // We keep the dialog open on error so user can try again
      console.error('Import error:', err)
    }
  }

  return (
    <>
      <button
        onClick={() => setShowUSBFileBrowser(true)}
        disabled={disabled}
        style={{
          padding: '10px 20px',
          backgroundColor: colors.primary,
          color: 'white',
          border: 'none',
          borderRadius: '6px',
          cursor: disabled ? 'not-allowed' : 'pointer',
          fontSize: '14px',
          fontWeight: 'bold',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          opacity: disabled ? 0.6 : 1,
          transition: 'all 0.2s',
          ...style,
          ...buttonStyle,
        }}
        title={disabled ? 'Import disabled' : title}
      >
        <Upload size={iconSize} />
        {label}
      </button>

      <USBFileBrowser
        open={showUSBFileBrowser}
        onClose={() => setShowUSBFileBrowser(false)}
        onSelectFile={handleImportFromUSB}
        fileExtension={fileExtension}
        title={title}
      />
    </>
  )
}

