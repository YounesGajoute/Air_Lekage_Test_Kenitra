import { useEffect, useState } from 'react'
import { colors } from '../../lib/colors'
import { Loader2, CheckCircle, X, FileArchive } from 'lucide-react'

// Add CSS for spinner animation
if (typeof document !== 'undefined' && !document.getElementById('spinner-styles')) {
  const style = document.createElement('style')
  style.id = 'spinner-styles'
  style.textContent = `
    @keyframes spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
  `
  document.head.appendChild(style)
}

interface ArchiveProgress {
  progress: number
  message: string
  fileCount?: number
  archivePath?: string
  archiveSize?: number
}

interface ArchiveProgressModalProps {
  isOpen: boolean
  onClose: () => void
  onProgress: (progress: ArchiveProgress) => void
}

export default function ArchiveProgressModal({ isOpen, onClose, onProgress }: ArchiveProgressModalProps) {
  const [progress, setProgress] = useState<ArchiveProgress>({
    progress: 0,
    message: 'Initializing...',
  })
  const [isComplete, setIsComplete] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen) {
      // Reset state when modal closes
      setProgress({ progress: 0, message: 'Initializing...' })
      setIsComplete(false)
      setError(null)
      return
    }

    // Setup progress listener
    const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
    if (!isElectron) {
      setError('Not running in Electron')
      return
    }

    let cleanup: (() => void) | null = null

    if (window.electronAPI.onArchiveProgress) {
      cleanup = window.electronAPI.onArchiveProgress((progressData: ArchiveProgress) => {
        setProgress(progressData)
        onProgress(progressData)

        if (progressData.progress === 100 || progressData.archivePath) {
          setIsComplete(true)
        }
      })
    }

    return () => {
      if (cleanup) {
        cleanup()
      }
    }
  }, [isOpen, onProgress])

  if (!isOpen) return null

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  }

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10000,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && isComplete) {
          onClose()
        }
      }}
    >
      <div
        style={{
          backgroundColor: colors.white,
          padding: '40px',
          borderRadius: '12px',
          maxWidth: '500px',
          width: '90%',
          boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ marginBottom: '24px', textAlign: 'center' }}>
          <FileArchive size={48} color={isComplete ? colors.success : colors.primary} style={{ marginBottom: '16px' }} />
          <h3 style={{
            fontSize: '24px',
            fontWeight: 'bold',
            color: colors.text,
            marginBottom: '8px',
          }}>
            {isComplete ? 'Archive Created!' : 'Creating Archive'}
          </h3>
          <p style={{
            fontSize: '14px',
            color: colors.textSecondary,
            margin: 0,
          }}>
            {isComplete ? 'The archive has been created successfully' : 'Please wait while we create the archive...'}
          </p>
        </div>

        {/* Progress Bar */}
        {!isComplete && (
          <div style={{ marginBottom: '24px' }}>
            <div style={{
              width: '100%',
              height: '24px',
              backgroundColor: colors.grey,
              borderRadius: '12px',
              overflow: 'hidden',
              marginBottom: '12px',
            }}>
              <div
                style={{
                  width: `${progress.progress}%`,
                  height: '100%',
                  backgroundColor: colors.primary,
                  transition: 'width 0.3s ease',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  fontSize: '12px',
                  fontWeight: '600',
                }}
              >
                {progress.progress > 10 && `${progress.progress}%`}
              </div>
            </div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              color: colors.textSecondary,
              fontSize: '14px',
            }}>
              <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
              <span>{progress.message}</span>
            </div>
            {progress.fileCount !== undefined && (
              <p style={{
                fontSize: '12px',
                color: colors.textSecondary,
                textAlign: 'center',
                marginTop: '8px',
              }}>
                Processing files...
              </p>
            )}
          </div>
        )}

        {/* Success State */}
        {isComplete && progress.archivePath && (
          <div style={{
            padding: '16px',
            backgroundColor: '#EFE',
            border: `1px solid ${colors.success}`,
            borderRadius: '8px',
            marginBottom: '24px',
          }}>
            <div style={{ marginBottom: '12px' }}>
              <strong style={{ color: colors.success, display: 'block', marginBottom: '4px' }}>
                Archive Path:
              </strong>
              <code style={{
                fontSize: '12px',
                color: colors.text,
                wordBreak: 'break-all',
              }}>
                {progress.archivePath}
              </code>
            </div>
            {progress.archiveSize && (
              <div>
                <strong style={{ color: colors.success, display: 'block', marginBottom: '4px' }}>
                  Archive Size:
                </strong>
                <span style={{ fontSize: '14px', color: colors.text }}>
                  {formatFileSize(progress.archiveSize)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Error State */}
        {error && (
          <div style={{
            padding: '16px',
            backgroundColor: '#FEE',
            border: `1px solid ${colors.error}`,
            borderRadius: '8px',
            marginBottom: '24px',
            color: colors.error,
          }}>
            <strong>Error:</strong> {error}
          </div>
        )}

        {/* Close Button */}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            onClick={onClose}
            style={{
              padding: '12px 24px',
              fontSize: '16px',
              fontWeight: '600',
              color: 'white',
              backgroundColor: isComplete ? colors.success : colors.primary,
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            {isComplete ? (
              <>
                <CheckCircle size={20} />
                Close
              </>
            ) : (
              <>
                <X size={20} />
                Cancel
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

