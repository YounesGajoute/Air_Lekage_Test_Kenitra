import { colors } from '../../lib/colors'
import type { Reference } from '../../types/reference.types'

interface ReferencePanelProps {
  reference: Reference | null
  onChangeReference: () => void
}

export function ReferencePanel({ reference, onChangeReference }: ReferencePanelProps) {
  // Get first enabled chamber or use default
  const chamber = reference?.chambers?.find(c => c.enabled) || reference?.chambers?.[0]
  
  return (
    <div
      style={{
        backgroundColor: colors.white,
        border: `2px solid ${colors.border}`,
        borderRadius: '10px',
        padding: '20px',
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'auto auto auto auto',
          gap: '15px',
          alignItems: 'end',
        }}
      >
        <div>
          <div
            style={{
              fontSize: '18px',
              color: colors.textSecondary,
              marginBottom: '5px',
              fontFamily: 'Arial, sans-serif',
            }}
          >
            Reference ID
          </div>
          <div
            style={{
              backgroundColor: colors.grey,
              padding: '8px 10px',
              borderRadius: '5px',
              fontSize: '20px',
              fontWeight: 'bold',
              color: colors.text,
              fontFamily: 'Arial, sans-serif',
              width: '120px',
            }}
          >
            {reference?.id || 'None'}
          </div>
        </div>
        <div>
          <div
            style={{
              fontSize: '18px',
              color: colors.textSecondary,
              marginBottom: '5px',
              fontFamily: 'Arial, sans-serif',
            }}
          >
            Pressure (mbar)
          </div>
          <div
            style={{
              backgroundColor: colors.grey,
              padding: '8px 10px',
              borderRadius: '5px',
              fontSize: '20px',
              fontWeight: 'bold',
              color: colors.text,
              fontFamily: 'Arial, sans-serif',
              width: '120px',
            }}
          >
            {chamber?.target_pressure ? Math.round(chamber.target_pressure).toString().padStart(3, '0') : '000'}
          </div>
        </div>
        <div>
          <div
            style={{
              fontSize: '18px',
              color: colors.textSecondary,
              marginBottom: '5px',
              fontFamily: 'Arial, sans-serif',
            }}
          >
            Duration (s)
          </div>
          <div
            style={{
              backgroundColor: colors.grey,
              padding: '8px 10px',
              borderRadius: '5px',
              fontSize: '20px',
              fontWeight: 'bold',
              color: colors.text,
              fontFamily: 'Arial, sans-serif',
              width: '120px',
            }}
          >
            {chamber?.test_duration ? chamber.test_duration.toFixed(0) : chamber?.inspection_time ? (chamber.inspection_time * 60).toFixed(0) : '0'}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', height: '100%' }}>
          <button
            onClick={onChangeReference}
            style={{
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              padding: '8px 20px',
              fontSize: '20px',
              fontWeight: 'bold',
              cursor: 'pointer',
              fontFamily: 'Arial, sans-serif',
              height: '42px',
              whiteSpace: 'nowrap',
            }}
          >
            Change Reference
          </button>
        </div>
      </div>
    </div>
  )
}

