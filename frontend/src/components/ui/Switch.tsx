import React, { forwardRef } from 'react'
import { colors } from '../../lib/colors'

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
  id?: string
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void
}

export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(
  ({ checked, onChange, label, disabled = false, id, onKeyDown }, ref) => {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {label && (
          <label
            htmlFor={id}
            style={{
              color: colors.text,
              fontSize: '14px',
              fontWeight: '500',
              cursor: disabled ? 'not-allowed' : 'pointer',
              userSelect: 'none',
            }}
          >
            {label}
          </label>
        )}
        <button
          ref={ref}
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          disabled={disabled}
          onClick={() => !disabled && onChange(!checked)}
          onKeyDown={onKeyDown}
          style={{
            position: 'relative',
            width: '48px',
            height: '24px',
            borderRadius: '12px',
            border: 'none',
            backgroundColor: checked
              ? colors.primary || '#1976D2'
              : colors.border || '#E0E0E0',
            cursor: disabled ? 'not-allowed' : 'pointer',
            padding: '2px',
            transition: 'background-color 0.2s',
            outline: 'none',
            opacity: disabled ? 0.6 : 1,
          }}
          onMouseEnter={(e) => {
            if (!disabled) {
              e.currentTarget.style.opacity = '0.9'
            }
          }}
          onMouseLeave={(e) => {
            if (!disabled) {
              e.currentTarget.style.opacity = '1'
            }
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: checked ? 'calc(100% - 20px)' : '2px',
              transform: 'translateY(-50%)',
              width: '20px',
              height: '20px',
              borderRadius: '50%',
              backgroundColor: 'white',
              transition: 'left 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
              boxShadow: '0 2px 4px rgba(0, 0, 0, 0.2)',
            }}
          />
        </button>
      </div>
    )
  }
)

Switch.displayName = 'Switch'

