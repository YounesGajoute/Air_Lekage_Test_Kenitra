import { useState, useEffect } from 'react'
import { colors } from '../../lib/colors'

interface NumericKeypadProps {
  value: number
  onChange: (value: number) => void
  onClose: () => void
  title: string
  min?: number
  max?: number
  step?: number
  unit?: string
}

export function NumericKeypad({ value, onChange, onClose, title, min, max, step: _step = 0.1, unit = '' }: NumericKeypadProps) {
  const isMbar = unit === 'mbar'
  const initialDisplayValue = isMbar ? Math.round(value).toString() : value.toString()
  const [displayValue, setDisplayValue] = useState(initialDisplayValue)
  const [hasStartedTyping, setHasStartedTyping] = useState(false)

  useEffect(() => {
    const newValue = isMbar ? Math.round(value).toString() : value.toString()
    setDisplayValue(newValue)
    setHasStartedTyping(false) // Reset when value changes from outside
  }, [value, isMbar])

  const handleKeyPress = (key: string) => {
    // For mbar, don't allow decimal points
    if (isMbar && key === '.') {
      return
    }
    
    if (key === '.' && displayValue.includes('.')) {
      return // Prevent multiple decimal points
    }
    
    // If user hasn't started typing yet, clear the old value first
    if (!hasStartedTyping) {
      setHasStartedTyping(true)
      if (key === '.') {
        setDisplayValue('0.')
      } else {
        setDisplayValue(key)
      }
      return
    }
    
    // Normal typing behavior after first key press
    if (displayValue === '0' && key !== '.') {
      setDisplayValue(key)
    } else {
      setDisplayValue(prev => prev + key)
    }
  }

  const handleBackspace = () => {
    if (displayValue.length > 1) {
      setDisplayValue(prev => prev.slice(0, -1))
    } else {
      setDisplayValue('0')
    }
  }

  const handleClear = () => {
    setDisplayValue('0')
    setHasStartedTyping(false)
  }

  const handleConfirm = () => {
    const numValue = isMbar ? parseInt(displayValue, 10) || 0 : parseFloat(displayValue) || 0
    let finalValue = numValue
    
    if (min !== undefined && finalValue < min) {
      finalValue = min
    }
    if (max !== undefined && finalValue > max) {
      finalValue = max
    }
    
    onChange(finalValue)
    onClose()
  }

  const handleCancel = () => {
    const cancelValue = isMbar ? Math.round(value).toString() : value.toString()
    setDisplayValue(cancelValue)
    onClose()
  }

  const numbers = [
    ['7', '8', '9'],
    ['4', '5', '6'],
    ['1', '2', '3'],
    isMbar ? ['0'] : ['0', '.'],
  ]

  return (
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
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: colors.white,
          borderRadius: '8px',
          padding: '24px',
          width: '90%',
          maxWidth: '400px',
          boxShadow: '0 4px 20px rgba(0, 0, 0, 0.3)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ fontSize: '18px', fontWeight: 'bold', marginBottom: '20px', color: colors.text, textAlign: 'center' }}>
          {title}
        </h3>

        {/* Display */}
        <div
          style={{
            backgroundColor: colors.grey,
            borderRadius: '6px',
            padding: '20px',
            marginBottom: '20px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '32px', fontWeight: 'bold', color: colors.text, marginBottom: '4px' }}>
            {isMbar ? Math.round(parseFloat(displayValue) || 0).toString().padStart(3, '0') : displayValue}{unit && ` ${unit}`}
          </div>
        </div>

        {/* Keypad */}
        <div style={{ marginBottom: '20px' }}>
          {numbers.map((row, rowIndex) => (
            <div key={rowIndex} style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
              {row.map((num) => (
                <button
                  key={num}
                  onClick={() => handleKeyPress(num)}
                  style={{
                    flex: num === '0' ? 2 : 1,
                    padding: '20px',
                    backgroundColor: colors.primary,
                    color: 'white',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '24px',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    minHeight: '60px',
                  }}
                >
                  {num}
                </button>
              ))}
            </div>
          ))}
        </div>

        {/* Control Buttons */}
        <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
          <button
            onClick={handleBackspace}
            style={{
              flex: 1,
              padding: '15px',
              backgroundColor: colors.grey,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              fontSize: '16px',
              fontWeight: 'bold',
              cursor: 'pointer',
            }}
          >
            ⌫ Backspace
          </button>
          <button
            onClick={handleClear}
            style={{
              flex: 1,
              padding: '15px',
              backgroundColor: colors.error,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              fontSize: '16px',
              fontWeight: 'bold',
              cursor: 'pointer',
            }}
          >
            Clear
          </button>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={handleCancel}
            style={{
              flex: 1,
              padding: '15px',
              backgroundColor: colors.grey,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: '6px',
              fontSize: '16px',
              fontWeight: 'bold',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            style={{
              flex: 1,
              padding: '15px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              fontSize: '16px',
              fontWeight: 'bold',
              cursor: 'pointer',
            }}
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  )
}

