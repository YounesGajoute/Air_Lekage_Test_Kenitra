import React from 'react'
import { Check, X } from 'lucide-react'
import { colors } from '../../lib/colors'

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  label?: string
  id?: string
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void
}

export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(({ 
  checked, 
  onChange, 
  disabled = false, 
  label,
  id,
  onKeyDown 
}, ref) => {
  const handleClick = () => {
    if (!disabled) {
      onChange(!checked)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onChange(!checked)
    }
    
    if (onKeyDown) {
      onKeyDown(e)
    }
  }

  return (
    <label 
      style={{ 
        display: 'flex', 
        alignItems: 'center', 
        gap: '10px', 
        cursor: disabled ? 'not-allowed' : 'pointer',
        userSelect: 'none',
      }}
    >
      <button
        ref={ref}
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        style={{
          position: 'relative',
          width: '52px',
          height: '28px',
          borderRadius: '14px',
          border: 'none',
          backgroundColor: checked 
            ? (colors.primary || '#1976D2') 
            : '#D1D5DB',
          cursor: disabled ? 'not-allowed' : 'pointer',
          outline: 'none',
          transition: 'background-color 0.3s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.3s cubic-bezier(0.4, 0, 0.2, 1), transform 0.2s ease',
          padding: 0,
          display: 'flex',
          alignItems: 'center',
          opacity: disabled ? 0.6 : 1,
          flexShrink: 0,
          boxShadow: checked 
            ? `0 2px 6px ${colors.primary ? `${colors.primary}40` : 'rgba(25, 118, 210, 0.4)'}` 
            : '0 1px 3px rgba(0,0,0,0.15)',
        }}
        onMouseEnter={(e) => {
          if (!disabled) {
            e.currentTarget.style.transform = 'scale(1.05)'
            e.currentTarget.style.boxShadow = checked 
              ? `0 3px 10px ${colors.primary ? `${colors.primary}50` : 'rgba(25, 118, 210, 0.5)'}` 
              : '0 2px 6px rgba(0,0,0,0.2)'
          }
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'scale(1)'
          e.currentTarget.style.boxShadow = checked 
            ? `0 2px 6px ${colors.primary ? `${colors.primary}40` : 'rgba(25, 118, 210, 0.4)'}` 
            : '0 1px 3px rgba(0,0,0,0.15)'
        }}
        onFocus={(e) => {
          e.currentTarget.style.boxShadow = checked
            ? `0 0 0 3px ${colors.primary ? `${colors.primary}40` : 'rgba(25, 118, 210, 0.4)'}`
            : `0 0 0 3px ${colors.border}80`
        }}
        onBlur={(e) => {
          e.currentTarget.style.boxShadow = checked
            ? `0 2px 6px ${colors.primary ? `${colors.primary}40` : 'rgba(25, 118, 210, 0.4)'}`
            : '0 1px 3px rgba(0,0,0,0.15)'
        }}
      >
        {/* Toggle Switch Thumb */}
        <div
          style={{
            position: 'absolute',
            top: '2px',
            left: checked ? '26px' : '2px',
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            backgroundColor: 'white',
            transition: 'left 0.3s cubic-bezier(0.4, 0, 0.2, 1), transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
            boxShadow: '0 2px 4px rgba(0,0,0,0.25)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: checked ? 'scale(1)' : 'scale(0.95)',
          }}
        >
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* Check Icon */}
            <div
              style={{
                position: 'absolute',
                opacity: checked ? 1 : 0,
                transform: checked ? 'scale(1) rotate(0deg)' : 'scale(0.5) rotate(-90deg)',
                transition: 'opacity 0.2s ease, transform 0.2s ease',
                pointerEvents: 'none',
              }}
            >
              <Check size={14} strokeWidth={3} style={{ color: colors.primary || '#1976D2' }} />
            </div>
            {/* X Icon */}
            <div
              style={{
                position: 'absolute',
                opacity: checked ? 0 : 1,
                transform: checked ? 'scale(0.5) rotate(90deg)' : 'scale(1) rotate(0deg)',
                transition: 'opacity 0.2s ease, transform 0.2s ease',
                pointerEvents: 'none',
              }}
            >
              <X size={12} strokeWidth={3} style={{ color: '#9CA3AF' }} />
            </div>
          </div>
        </div>
      </button>
      {label && (
        <span style={{ 
          color: disabled ? colors.textSecondary : colors.text,
          fontSize: '14px',
        }}>
          {label}
        </span>
      )}
    </label>
  )
})

Switch.displayName = 'Switch'

