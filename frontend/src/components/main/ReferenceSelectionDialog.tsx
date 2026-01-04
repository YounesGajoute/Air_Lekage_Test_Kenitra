import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog'
import { colors } from '../../lib/colors'
import type { Reference } from '../../types/reference.types'
import { referenceApi } from '../../services/referenceApi'

interface ReferenceSelectionDialogProps {
  open: boolean
  onClose: () => void
  onSelect: (reference: Reference) => void
  currentReferenceId: string | null
}

export function ReferenceSelectionDialog({
  open,
  onClose,
  onSelect,
  currentReferenceId,
}: ReferenceSelectionDialogProps) {
  const [references, setReferences] = useState<Reference[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (open) {
      loadReferences()
    }
  }, [open])

  const loadReferences = async () => {
    setLoading(true)
    try {
      const refs = await referenceApi.getAllReferences()
      setReferences(refs)
    } catch (error) {
      console.error('Error loading references:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleSelect = (reference: Reference) => {
    onSelect(reference)
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent style={{ maxWidth: '600px' }}>
        <DialogHeader>
          <DialogTitle>Select Reference</DialogTitle>
          <DialogDescription>
            Choose a reference to use for the test
          </DialogDescription>
        </DialogHeader>
        <div style={{ maxHeight: '400px', overflowY: 'auto', overflowX: 'hidden', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' as any }}>
          {loading ? (
            <div style={{ padding: '20px', textAlign: 'center' }}>Loading...</div>
          ) : references.length === 0 ? (
            <div style={{ padding: '20px', textAlign: 'center', color: colors.textSecondary }}>
              No references available
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {references.map((ref) => {
                const chamber = ref.chambers?.find(c => c.enabled) || ref.chambers?.[0]
                const isSelected = ref.id === currentReferenceId
                
                // Support both new format (chambers) and legacy format (parameters)
                const pressure = chamber?.target_pressure || ref.parameters?.target_pressure || 0
                const duration = chamber?.test_duration || (chamber?.inspection_time ? chamber.inspection_time * 60 : ref.parameters?.inspection_time ? ref.parameters.inspection_time * 60 : 0)
                
                return (
                  <button
                    key={ref.id}
                    onClick={() => handleSelect(ref)}
                    style={{
                      backgroundColor: isSelected ? colors.statusBg : colors.white,
                      border: `2px solid ${isSelected ? colors.primary : colors.border}`,
                      borderRadius: '8px',
                      padding: '15px',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ fontWeight: 'bold', fontSize: '20px', marginBottom: '8px' }}>
                      {ref.id} {ref.name ? `- ${ref.name}` : ''}
                    </div>
                    <div style={{ display: 'flex', gap: '20px', fontSize: '18px', color: colors.textSecondary }}>
                      <span>Pressure: {Math.round(pressure).toString().padStart(3, '0')} mbar</span>
                      <span>Duration: {duration.toFixed(0)} s</span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

