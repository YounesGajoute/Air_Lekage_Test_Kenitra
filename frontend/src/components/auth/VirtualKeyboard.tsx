import { useState } from 'react'
import { colors } from '../../lib/colors'

interface VirtualKeyboardProps {
  onKeyPress: (key: string) => void
  onBackspace: () => void
  onClear?: () => void
  onEnter?: () => void
  onClose?: () => void
}

export default function VirtualKeyboard({ onKeyPress, onBackspace, onClear, onEnter, onClose }: VirtualKeyboardProps) {
  const [isShift, setIsShift] = useState(false)
  const [isCapsLock, setIsCapsLock] = useState(false)
  const [isNumbers, setIsNumbers] = useState(false)

  const handleKeyClick = (key: string) => {
    if (isShift && !isNumbers && !isCapsLock) {
      onKeyPress(key.toUpperCase())
      setIsShift(false) // Shift off after one key (unless caps lock)
    } else if (isCapsLock && !isNumbers && key.match(/[a-z]/)) {
      onKeyPress(key.toUpperCase())
    } else {
      onKeyPress(key)
    }
  }

  const handleShiftClick = () => {
    setIsShift(!isShift)
    // Caps lock takes precedence
    if (isCapsLock) {
      setIsCapsLock(false)
    }
  }

  const handleCapsLockClick = () => {
    setIsCapsLock(!isCapsLock)
    setIsShift(false) // Shift off when caps lock is toggled
  }

  const handleNumbersToggle = () => {
    setIsNumbers(!isNumbers)
    setIsShift(false)
  }

  const handleBackspaceClick = () => {
    onBackspace()
  }

  const handleClearClick = () => {
    if (onClear) {
      onClear()
    }
  }

  const handleEnterClick = () => {
    if (onEnter) {
      onEnter()
    }
  }

  const qwertyLayout = [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm']
  ]

  const numbersLayout = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['-', '/', ':', ';', '(', ')', '$', '&', '@', '"'],
    ['.', ',', '?', '!', "'", '[', ']', '{', '}', '#']
  ]

  const currentLayout = isNumbers ? numbersLayout : qwertyLayout

  // Determine if key should be uppercase
  const shouldUpperCase = (key: string) => {
    if (isNumbers) return false
    if (isCapsLock && key.match(/[a-z]/)) return true
    if (isShift && key.match(/[a-z]/)) return true
    return false
  }

  const getKeyStyle = (key: string, isSpecial: boolean = false, isActive: boolean = false) => {
    const baseStyle: React.CSSProperties = {
      minWidth: isSpecial ? '100px' : '75px',
      minHeight: '75px',
      padding: '16px 20px',
      borderRadius: '12px',
      fontSize: isSpecial ? '18px' : '24px',
      fontWeight: isSpecial ? '600' : 'bold',
      border: 'none',
      cursor: 'pointer',
      transition: 'all 0.15s ease-out',
      touchAction: 'manipulation',
      WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
      userSelect: 'none',
      boxShadow: isActive ? '0 4px 12px rgba(0, 178, 227, 0.4)' : '0 2px 6px rgba(0, 0, 0, 0.15)',
    }

    if (shouldUpperCase(key) || isActive) {
      return {
        ...baseStyle,
        background: `linear-gradient(135deg, ${colors.primary} 0%, ${colors.primaryDark} 100%)`,
        color: colors.white,
        transform: 'scale(1.05)',
        boxShadow: '0 4px 12px rgba(0, 178, 227, 0.5)',
      }
    }

    return {
      ...baseStyle,
      background: colors.white,
      color: colors.text,
      border: `2px solid ${colors.border}`,
    }
  }

  const getSpecialButtonStyle = (isActive: boolean, variant: 'primary' | 'warning' | 'default' = 'default') => {
    const baseStyle: React.CSSProperties = {
      minWidth: '110px',
      minHeight: '75px',
      padding: '16px 24px',
      borderRadius: '12px',
      fontSize: '18px',
      fontWeight: '600',
      border: 'none',
      cursor: 'pointer',
      transition: 'all 0.15s ease-out',
      touchAction: 'manipulation',
      WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
      userSelect: 'none',
      boxShadow: isActive ? '0 4px 12px rgba(0, 0, 0, 0.3)' : '0 2px 6px rgba(0, 0, 0, 0.15)',
    }

    if (variant === 'primary' || isActive) {
      return {
        ...baseStyle,
        background: `linear-gradient(135deg, ${colors.primary} 0%, ${colors.primaryDark} 100%)`,
        color: colors.white,
        boxShadow: isActive ? '0 4px 12px rgba(0, 178, 227, 0.5)' : '0 2px 6px rgba(0, 178, 227, 0.3)',
      }
    }

    if (variant === 'warning') {
      return {
        ...baseStyle,
        background: `linear-gradient(135deg, #FFF3E0 0%, #FFE0B2 100%)`,
        color: colors.error,
        border: `2px solid ${colors.error}40`,
      }
    }

    return {
      ...baseStyle,
      background: colors.white,
      color: colors.text,
      border: `2px solid ${colors.border}`,
    }
  }

  return (
    <div
      className="keyboard-container"
      style={{
        background: 'transparent',
        padding: '24px 32px 32px 32px',
        width: '100%',
      }}
    >
      <div style={{ maxWidth: '1600px', margin: '0 auto' }}>
        {/* Keyboard Layout */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {currentLayout.map((row, rowIndex) => (
            <div
              key={rowIndex}
              style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: '16px',
                flexWrap: 'wrap',
              }}
            >
              {row.map((key) => {
                const isUppercase = shouldUpperCase(key)
                return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleKeyClick(key)}
                  onTouchEnd={(e) => {
                    e.preventDefault()
                    handleKeyClick(key)
                  }}
                    onMouseDown={(e) => {
                      e.currentTarget.style.transform = 'scale(0.95)'
                    }}
                    onMouseUp={(e) => {
                      e.currentTarget.style.transform = shouldUpperCase(key) ? 'scale(1.05)' : 'scale(1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = shouldUpperCase(key) ? 'scale(1.05)' : 'scale(1)'
                    }}
                    style={getKeyStyle(key, false, isUppercase)}
                >
                    {isUppercase ? key.toUpperCase() : key}
                </button>
                )
              })}
            </div>
          ))}

          {/* Bottom Row - Special Keys */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: '16px',
              flexWrap: 'wrap',
              paddingTop: '16px',
            }}
          >
            {/* Shift Button */}
            <button
              type="button"
              onClick={handleShiftClick}
              onTouchEnd={(e) => {
                e.preventDefault()
                handleShiftClick()
              }}
              onMouseDown={(e) => {
                e.currentTarget.style.transform = 'scale(0.95)'
              }}
              onMouseUp={(e) => {
                e.currentTarget.style.transform = isShift && !isCapsLock ? 'scale(1.05)' : 'scale(1)'
              }}
              style={getSpecialButtonStyle(isShift && !isCapsLock, 'default')}
            >
              ⇧ Shift
            </button>

            {/* Caps Lock Button */}
            <button
              type="button"
              onClick={handleCapsLockClick}
              onTouchEnd={(e) => {
                e.preventDefault()
                handleCapsLockClick()
              }}
              onMouseDown={(e) => {
                e.currentTarget.style.transform = 'scale(0.95)'
              }}
              onMouseUp={(e) => {
                e.currentTarget.style.transform = isCapsLock ? 'scale(1.05)' : 'scale(1)'
              }}
              style={{
                ...getSpecialButtonStyle(isCapsLock, 'default'),
                boxShadow: isCapsLock ? '0 4px 12px rgba(0, 178, 227, 0.5), 0 0 0 2px rgba(0, 178, 227, 0.3)' : undefined,
              }}
            >
              ⇪ Caps
            </button>

            {/* Numbers Toggle */}
            <button
              type="button"
              onClick={handleNumbersToggle}
              onTouchEnd={(e) => {
                e.preventDefault()
                handleNumbersToggle()
              }}
              onMouseDown={(e) => {
                e.currentTarget.style.transform = 'scale(0.95)'
              }}
              onMouseUp={(e) => {
                e.currentTarget.style.transform = isNumbers ? 'scale(1.05)' : 'scale(1)'
              }}
              style={getSpecialButtonStyle(isNumbers, 'default')}
            >
              {isNumbers ? 'ABC' : '123'}
            </button>

            {/* Space Button */}
            <button
              type="button"
              onClick={() => handleKeyClick(' ')}
              onTouchEnd={(e) => {
                e.preventDefault()
                handleKeyClick(' ')
              }}
              onMouseDown={(e) => {
                e.currentTarget.style.transform = 'scale(0.95)'
              }}
              onMouseUp={(e) => {
                e.currentTarget.style.transform = 'scale(1)'
              }}
              style={{
                ...getSpecialButtonStyle(false, 'default'),
                minWidth: '250px',
                flex: 1,
                maxWidth: '400px',
              }}
            >
              Space
            </button>

            {/* Clear Button */}
            <button
              type="button"
              onClick={handleClearClick}
              onTouchEnd={(e) => {
                e.preventDefault()
                handleClearClick()
              }}
              onMouseDown={(e) => {
                e.currentTarget.style.transform = 'scale(0.95)'
              }}
              onMouseUp={(e) => {
                e.currentTarget.style.transform = 'scale(1)'
              }}
              style={getSpecialButtonStyle(false, 'warning')}
            >
              Clear
            </button>

            {/* Backspace Button */}
            <button
              type="button"
              onClick={handleBackspaceClick}
              onTouchEnd={(e) => {
                e.preventDefault()
                handleBackspaceClick()
              }}
              onMouseDown={(e) => {
                e.currentTarget.style.transform = 'scale(0.95)'
              }}
              onMouseUp={(e) => {
                e.currentTarget.style.transform = 'scale(1)'
              }}
              style={{
                ...getSpecialButtonStyle(false, 'default'),
                fontSize: '28px',
              }}
            >
              ←
            </button>

            {/* Enter Button */}
            <button
              type="button"
              onClick={handleEnterClick}
              onTouchEnd={(e) => {
                e.preventDefault()
                handleEnterClick()
              }}
              onMouseDown={(e) => {
                e.currentTarget.style.transform = 'scale(0.95)'
              }}
              onMouseUp={(e) => {
                e.currentTarget.style.transform = 'scale(1.05)'
              }}
              style={{
                ...getSpecialButtonStyle(true, 'primary'),
                boxShadow: '0 4px 12px rgba(0, 178, 227, 0.4)',
              }}
            >
              Enter
            </button>

            {/* Close Button */}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                onTouchEnd={(e) => {
                  e.preventDefault()
                  onClose()
                }}
                onMouseDown={(e) => {
                  e.currentTarget.style.transform = 'scale(0.95)'
                }}
                onMouseUp={(e) => {
                  e.currentTarget.style.transform = 'scale(1)'
                }}
                style={{
                  ...getSpecialButtonStyle(false, 'default'),
                  background: colors.grey,
                  color: colors.textSecondary,
                  fontSize: '22px',
                }}
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Pulse animation for active indicators */}
        <style>{`
          @keyframes pulse {
            0%, 100% {
              opacity: 1;
            }
            50% {
              opacity: 0.5;
            }
          }
        `}</style>
      </div>
    </div>
  )
}
