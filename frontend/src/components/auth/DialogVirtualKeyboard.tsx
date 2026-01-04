import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { colors } from '../../lib/colors'

interface DialogVirtualKeyboardProps {
  onKeyPress: (key: string) => void
  onBackspace: () => void
  onClear?: () => void
  onEnter?: () => void
  onClose?: () => void
  activeFieldLabel?: string
  numericOnly?: boolean
}

export default function DialogVirtualKeyboard({ 
  onKeyPress, 
  onBackspace, 
  onClear, 
  onEnter, 
  onClose,
  activeFieldLabel,
  numericOnly = false
}: DialogVirtualKeyboardProps) {
  const [isShift, setIsShift] = useState(false)
  const [isCapsLock, setIsCapsLock] = useState(false)
  const [isNumbers, setIsNumbers] = useState(numericOnly)
  const keyboardRef = useRef<HTMLDivElement>(null)

  // Sync isNumbers with numericOnly prop when it changes
  useEffect(() => {
    if (numericOnly) {
      // When numeric-only mode is enabled, force numbers mode and disable shift/caps
      setIsNumbers(true)
      setIsShift(false)
      setIsCapsLock(false)
    } else {
      // When numeric-only mode is disabled, reset to QWERTY layout for better UX
      setIsNumbers(false)
      setIsShift(false)
      // Note: We don't reset CapsLock here to preserve user's preference
    }
  }, [numericOnly])

  // Focus management: focus keyboard container when mounted
  useEffect(() => {
    if (keyboardRef.current) {
      keyboardRef.current.focus()
    }
  }, [])

  const handleKeyClick = useCallback((key: string) => {
    // In numeric-only mode, only allow digits
    if (numericOnly && !/^\d$/.test(key)) {
      return // Ignore non-digit keys
    }
    
    if (isShift && !isNumbers && !isCapsLock && !numericOnly) {
      onKeyPress(key.toUpperCase())
      setIsShift(false) // Shift off after one key (unless caps lock)
    } else if (isCapsLock && !isNumbers && !numericOnly && key.match(/[a-z]/)) {
      onKeyPress(key.toUpperCase())
    } else {
      onKeyPress(key)
    }
  }, [numericOnly, isShift, isNumbers, isCapsLock, onKeyPress])

  const handleShiftClick = useCallback(() => {
    setIsShift(prev => {
      const newShift = !prev
      // Caps lock takes precedence
      if (isCapsLock && newShift) {
        setIsCapsLock(false)
      }
      return newShift
    })
  }, [isCapsLock])

  const handleCapsLockClick = useCallback(() => {
    setIsCapsLock(prev => !prev)
    setIsShift(false) // Shift off when caps lock is toggled
  }, [])

  const handleNumbersToggle = useCallback(() => {
    if (numericOnly) return // Don't allow toggle in numeric-only mode
    setIsNumbers(prev => !prev)
    setIsShift(false)
  }, [numericOnly])

  const handleBackspaceClick = useCallback(() => {
    onBackspace()
  }, [onBackspace])

  const handleClearClick = useCallback(() => {
    if (onClear) {
      onClear()
    }
  }, [onClear])

  const handleEnterClick = useCallback(() => {
    if (onEnter) {
      onEnter()
    }
  }, [onEnter])

  const handleCloseClick = useCallback(() => {
    if (onClose) {
      onClose()
    }
  }, [onClose])

  // Keyboard navigation handler
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    // Allow Escape to close keyboard
    if (e.key === 'Escape' && onClose) {
      e.preventDefault()
      onClose()
    }
    // Allow Enter key from physical keyboard
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && onEnter) {
      e.preventDefault()
      onEnter()
    }
  }, [onClose, onEnter])

  const qwertyLayout = useMemo(() => [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm']
  ], [])

  const numbersLayout = useMemo(() => [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['-', '/', ':', ';', '(', ')', '$', '&', '@', '"'],
    ['.', ',', '?', '!', "'", '[', ']', '{', '}', '#']
  ], [])

  // Numeric-only layout (only digits)
  const numericOnlyLayout = useMemo(() => [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']
  ], [])

  const currentLayout = useMemo(() => {
    return numericOnly ? numericOnlyLayout : (isNumbers ? numbersLayout : qwertyLayout)
  }, [numericOnly, isNumbers, numericOnlyLayout, numbersLayout, qwertyLayout])

  // Determine if key should be uppercase
  const shouldUpperCase = useCallback((key: string) => {
    if (numericOnly || isNumbers) return false
    if (isCapsLock && key.match(/[a-z]/)) return true
    if (isShift && key.match(/[a-z]/)) return true
    return false
  }, [numericOnly, isNumbers, isCapsLock, isShift])

  const getKeyStyle = useCallback((key: string, isSpecial: boolean = false, isActive: boolean = false): React.CSSProperties => {
    const baseStyle: React.CSSProperties = {
      minWidth: isSpecial ? '80px' : '60px',
      minHeight: '60px',
      padding: '12px 16px',
      borderRadius: '10px',
      fontSize: isSpecial ? '16px' : '20px',
      fontWeight: isSpecial ? '600' : 'bold',
      border: 'none',
      cursor: 'pointer',
      transition: 'all 0.15s ease-out',
      touchAction: 'manipulation',
      WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
      userSelect: 'none',
      boxShadow: isActive ? '0 4px 12px rgba(0, 178, 227, 0.4)' : '0 2px 6px rgba(0, 0, 0, 0.15)',
    }

    const isUppercase = shouldUpperCase(key)
    if (isUppercase || isActive) {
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
  }, [shouldUpperCase])

  const getSpecialButtonStyle = useCallback((isActive: boolean, variant: 'primary' | 'warning' | 'default' = 'default'): React.CSSProperties => {
    const baseStyle: React.CSSProperties = {
      minWidth: '90px',
      minHeight: '60px',
      padding: '12px 20px',
      borderRadius: '10px',
      fontSize: '16px',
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
  }, [])

  return (
    <div
      ref={keyboardRef}
      className="dialog-keyboard-container"
      role="application"
      aria-label="Virtual keyboard"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      style={{
        background: `linear-gradient(to top, ${colors.background} 0%, ${colors.white} 100%)`,
        borderTop: `3px solid ${colors.primary}`,
        borderRadius: '0',
        padding: '20px',
        boxShadow: '0 -4px 20px rgba(0, 0, 0, 0.1)',
        width: '100%',
        flexShrink: 0,
        marginTop: 'auto',
        outline: 'none',
      }}
    >
      <div style={{ maxWidth: '100%', margin: '0 auto' }}>
        {/* Active Field Indicator */}
        {activeFieldLabel && (
          <div
            style={{
              marginBottom: '12px',
              padding: '10px 16px',
              background: `${colors.primary}15`,
              border: `2px solid ${colors.primary}40`,
              borderRadius: '8px',
              fontSize: '14px',
              fontWeight: '600',
              color: colors.primary,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <div
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                background: colors.primary,
                animation: 'pulse 2s infinite',
              }}
            />
            <span>Active: <strong>{activeFieldLabel}</strong></span>
          </div>
        )}

        {/* Keyboard Header - Status Indicators */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '12px',
            paddingBottom: '10px',
            borderBottom: `2px solid ${colors.border}40`,
          }}
        >
          <div style={{ fontSize: '13px', color: colors.textSecondary, fontWeight: '500' }}>
            Virtual Keyboard
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {isCapsLock && (
              <div
                style={{
                  padding: '5px 12px',
                  background: `${colors.primary}20`,
                  color: colors.primary,
                  borderRadius: '16px',
                  fontSize: '12px',
                  fontWeight: '600',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  border: `1px solid ${colors.primary}40`,
                }}
              >
                <div
                  style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    background: colors.primary,
                    animation: 'pulse 2s infinite',
                  }}
                />
                CAPS
              </div>
            )}
            {isShift && !isCapsLock && (
              <div
                style={{
                  padding: '5px 12px',
                  background: `${colors.primary}20`,
                  color: colors.primary,
                  borderRadius: '16px',
                  fontSize: '12px',
                  fontWeight: '600',
                  border: `1px solid ${colors.primary}40`,
                }}
              >
                SHIFT
              </div>
            )}
            {(isNumbers || numericOnly) && (
              <div
                style={{
                  padding: '5px 12px',
                  background: `${colors.primary}20`,
                  color: colors.primary,
                  borderRadius: '16px',
                  fontSize: '12px',
                  fontWeight: '600',
                  border: `1px solid ${colors.primary}40`,
                }}
              >
                {numericOnly ? 'NUMERIC ONLY' : 'NUM'}
              </div>
            )}
          </div>
        </div>

        {/* Keyboard Layout */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {currentLayout.map((row, rowIndex) => (
            <div
              key={rowIndex}
              style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              {row.map((key) => {
                const isUppercase = shouldUpperCase(key)
                return (
                  <button
                    key={key}
                    type="button"
                    aria-label={`Key ${isUppercase ? key.toUpperCase() : key}`}
                    onClick={() => handleKeyClick(key)}
                    onTouchEnd={(e) => {
                      e.preventDefault()
                      handleKeyClick(key)
                    }}
                    onMouseDown={(e) => {
                      e.currentTarget.style.transform = 'scale(0.95)'
                    }}
                    onMouseUp={(e) => {
                      e.currentTarget.style.transform = isUppercase ? 'scale(1.05)' : 'scale(1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = isUppercase ? 'scale(1.05)' : 'scale(1)'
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
              gap: '8px',
              flexWrap: 'wrap',
              paddingTop: '6px',
            }}
          >
            {/* Shift Button - Hidden when numericOnly is true */}
            {!numericOnly && (
              <button
                type="button"
                aria-label="Shift key"
                aria-pressed={isShift && !isCapsLock}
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
            )}

            {/* Caps Lock Button - Hidden when numericOnly is true */}
            {!numericOnly && (
              <button
                type="button"
                aria-label="Caps Lock key"
                aria-pressed={isCapsLock}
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
            )}

            {/* Numbers Toggle - Hidden when numericOnly is true */}
            {!numericOnly && (
              <button
                type="button"
                aria-label={`Switch to ${isNumbers ? 'letters' : 'numbers'}`}
                aria-pressed={isNumbers}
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
            )}

            {/* Space Button - Hidden when numericOnly is true */}
            {!numericOnly && (
              <button
                type="button"
                aria-label="Space"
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
                  minWidth: '180px',
                  flex: 1,
                  maxWidth: '280px',
                }}
              >
                Space
              </button>
            )}

            {/* Clear Button */}
            <button
              type="button"
              aria-label="Clear input"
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
              aria-label="Backspace"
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
                fontSize: '22px',
              }}
            >
              ←
            </button>

            {/* Enter Button */}
            <button
              type="button"
              aria-label="Enter"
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
                aria-label="Close keyboard"
                onClick={handleCloseClick}
                onTouchEnd={(e) => {
                  e.preventDefault()
                  handleCloseClick()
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
                  fontSize: '18px',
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

