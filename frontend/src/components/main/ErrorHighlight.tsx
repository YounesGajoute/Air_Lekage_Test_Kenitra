import type { CSSProperties, ReactNode, MouseEvent, KeyboardEvent, FC } from 'react'
import { useState, useRef, useEffect, useMemo, useCallback, memo, forwardRef } from 'react'

import { colors } from '../../lib/colors'
import Box from '../ui/Box'

type ErrorVariant = 'error' | 'warning' | 'info' | 'success' | 'neutral'
type ErrorSize = 'small' | 'medium' | 'large'
type AnimationStyle = 'pulse' | 'bounce' | 'glow' | 'subtle' | 'none'

interface ErrorHighlightProps {
  message?: string
  title?: string
  errorCode?: string
  icon?: ReactNode
  actionLabel?: string
  onAction?: (event: MouseEvent<HTMLButtonElement>) => void
  secondaryActionLabel?: string
  onSecondaryAction?: (event: MouseEvent<HTMLButtonElement>) => void
  variant?: ErrorVariant
  size?: ErrorSize
  animation?: AnimationStyle
  dismissible?: boolean
  onDismiss?: () => void
  autoDismissAfter?: number
  className?: string
  testId?: string
  children?: ReactNode
  role?: string
  ariaLive?: 'off' | 'polite' | 'assertive'
  elevation?: 0 | 1 | 2 | 3 | 4
  bordered?: boolean
  rounded?: boolean | 'full'
  alignContent?: 'left' | 'center' | 'right'
  maxWidth?: string | number
}

interface VariantTokens {
  base: string
  onBase: string
  defaultIcon: ReactNode
  defaultTitle: string
  defaultAction?: string
  contrastColor?: string
}

const VARIANT_TOKENS: Record<ErrorVariant, VariantTokens> = {
  error: {
    base: colors.error,
    onBase: colors.white,
    defaultIcon: '!',
    defaultTitle: 'Error',
    defaultAction: 'Fix issue',
    contrastColor: '#FFF0F0',
  },
  warning: {
    base: '#FF9800',
    onBase: '#2D1B00',
    defaultIcon: '!',
    defaultTitle: 'Warning',
    defaultAction: 'Resolve',
    contrastColor: '#FFF8E1',
  },
  info: {
    base: colors.primary,
    onBase: colors.white,
    defaultIcon: 'i',
    defaultTitle: 'Information',
    defaultAction: 'Learn more',
    contrastColor: '#E1F5FE',
  },
  success: {
    base: '#4CAF50',
    onBase: colors.white,
    defaultIcon: '✓',
    defaultTitle: 'Success',
    defaultAction: 'Continue',
    contrastColor: '#E8F5E9',
  },
  neutral: {
    base: '#607D8B',
    onBase: colors.white,
    defaultIcon: '●',
    defaultTitle: 'Notice',
    defaultAction: 'Acknowledge',
    contrastColor: '#ECEFF1',
  },
}

const SIZE_TOKENS: Record<ErrorSize, {
  padding: string
  fontSize: string
  iconSize: string
  borderRadius: string
  sparkSizeMultiplier: number
}> = {
  small: {
    padding: '0.75rem',
    fontSize: '0.875rem',
    iconSize: '2rem',
    borderRadius: '0.375rem',
    sparkSizeMultiplier: 0.75,
  },
  medium: {
    padding: '1.5rem',
    fontSize: '1rem',
    iconSize: '3rem',
    borderRadius: '0.5rem',
    sparkSizeMultiplier: 1,
  },
  large: {
    padding: '5rem',
    fontSize: '1.3rem',
    iconSize: '6rem',
    borderRadius: '0.75rem',
    sparkSizeMultiplier: 1.5,
  },
}

const ELEVATION_TOKENS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'none',
  1: '0 2px 8px rgba(0,0,0,0.1)',
  2: '0 4px 16px rgba(0,0,0,0.12)',
  3: '0 8px 24px rgba(0,0,0,0.15)',
  4: '0 16px 48px rgba(0,0,0,0.18)',
}

const ANIMATION_CONFIG: Record<AnimationStyle, {
  keyframes: string
  duration: string
  timingFunction: string
  iterationCount: string
  sparkEnabled: boolean
}> = {
  pulse: {
    keyframes: 'error-highlight-pulse',
    duration: '2s',
    timingFunction: 'ease-in-out',
    iterationCount: 'infinite',
    sparkEnabled: true,
  },
  bounce: {
    keyframes: 'error-highlight-bounce',
    duration: '0.6s',
    timingFunction: 'cubic-bezier(0.68, -0.55, 0.265, 1.55)',
    iterationCount: '1',
    sparkEnabled: true,
  },
  glow: {
    keyframes: 'error-highlight-glow',
    duration: '2.5s',
    timingFunction: 'ease-in-out',
    iterationCount: 'infinite',
    sparkEnabled: true,
  },
  subtle: {
    keyframes: 'error-highlight-subtle',
    duration: '4s',
    timingFunction: 'ease',
    iterationCount: 'infinite',
    sparkEnabled: false,
  },
  none: {
    keyframes: '',
    duration: '0s',
    timingFunction: 'none',
    iterationCount: '0',
    sparkEnabled: false,
  },
}

// Color utility functions
function normalizeHex(hexColor: string): string {
  const value = hexColor.replace('#', '').trim()
  if (value.length === 3) {
    return value
      .split('')
      .map((char) => `${char}${char}`)
      .join('')
  }
  return value
}

function hexToRgb(hexColor: string): { r: number, g: number, b: number } {
  const normalized = normalizeHex(hexColor)
  const intValue = parseInt(normalized, 16)

  if (Number.isNaN(intValue) || (normalized.length !== 6 && normalized.length !== 3)) {
    return { r: 0, g: 0, b: 0 }
  }

  return {
    r: (intValue >> 16) & 255,
    g: (intValue >> 8) & 255,
    b: intValue & 255,
  }
}

function withAlpha(hexColor: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hexColor)
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`
}

function getLuminance(hexColor: string): number {
  const { r, g, b } = hexToRgb(hexColor)
  const rgb = [r, g, b].map((c) => {
    const val = c / 255
    return val <= 0.03928 ? val / 12.92 : Math.pow((val + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

function hasAdequateContrast(foreground: string, background: string): boolean {
  const lumA = getLuminance(foreground)
  const lumB = getLuminance(background)
  const contrast = (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05)
  return contrast >= 4.5
}

function ensureContrast(textColor: string, bgColor: string): string {
  if (hasAdequateContrast(textColor, bgColor)) {
    return textColor
  }

  const bgLuminance = getLuminance(bgColor)
  return bgLuminance > 0.5 ? '#000000' : '#FFFFFF'
}

// Icon component
const RoundedTriangleIcon: FC<{ baseColor: string; textColor: string }> = memo(({ baseColor, textColor }) => (
  <svg viewBox="0 0 120 120" role="presentation" aria-hidden="true" focusable="false">
    <defs>
      <filter id="triangleShadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor={withAlpha(baseColor, 0.4)} floodOpacity="0.7" />
      </filter>
      <linearGradient id="triangleHighlight" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stopColor={withAlpha('#FFFFFF', 0.3)} />
        <stop offset="60%" stopColor="transparent" />
      </linearGradient>
    </defs>
    <path
      d="M60 8c2.2 0 4.3 1.2 5.4 3.1l47 82.8c2.5 4.4-0.6 9.9-5.4 9.9H12.9c-4.8 0-7.9-5.5-5.4-9.9l47-82.8C55.6 9.2 57.8 8 60 8Z"
      fill={baseColor}
      filter="url(#triangleShadow)"
    />
    <path
      d="M60 15.5c1.4 0 2.7 0.8 3.4 1.9l42 73.9c1.6 2.9-0.4 6.4-3.4 6.4H18c-3 0-5-3.5-3.4-6.4l42-73.9c0.7-1.2 2-1.9 3.4-1.9Z"
      fill="url(#triangleHighlight)"
    />
    <rect x="56" y="40" width="8" height="38" rx="4" fill={textColor} />
    <circle cx="60" cy="86" r="6" fill={textColor} />
  </svg>
))

RoundedTriangleIcon.displayName = 'RoundedTriangleIcon'

export const ErrorHighlight = memo(forwardRef<HTMLDivElement, ErrorHighlightProps>(({
  message,
  title,
  errorCode,
  icon,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  variant = 'error',
  size = 'medium',
  animation = 'pulse',
  dismissible = false,
  onDismiss,
  autoDismissAfter,
  className = '',
  testId = 'error-highlight',
  children,
  role = 'alert',
  ariaLive = 'assertive',
  elevation = 2,
  bordered = true,
  rounded = true,
  alignContent = 'left',
  maxWidth,
}, ref) => {
  const [isVisible, setIsVisible] = useState(true)
  const [isFocused, setIsFocused] = useState(false)
  const autoDismissTimerRef = useRef<NodeJS.Timeout | null>(null)
  const previousMessageRef = useRef<string | undefined>(undefined)
  const previousTitleRef = useRef<string | undefined>(undefined)

  // Memoize tokens
  const palette = useMemo(() => VARIANT_TOKENS[variant], [variant])
  const sizeTokens = useMemo(() => SIZE_TOKENS[size], [size])
  const animationConfig = useMemo(() => ANIMATION_CONFIG[animation], [animation])

  // Parse padding value for calculations
  const paddingValue = useMemo(() => parseFloat(sizeTokens.padding), [sizeTokens.padding])

  // Process message - clean up common prefixes and UART-specific patterns
  const cleanMessage = useMemo(() => {
    if (!message) return undefined
    
    // Remove stack traces first (lines starting with "    at" or "at ")
    let cleaned = message
      .split('\n')
      .filter(line => {
        const trimmed = line.trim()
        return !trimmed.startsWith('at ') && 
               !trimmed.match(/^\s+at\s+/) &&
               !trimmed.match(/^at\s+\S+.*\(/) &&
               !trimmed.match(/^\s*\{.*code:/) // Remove error objects like "{ code: '...' }"
      })
      .join('\n')
    
    cleaned = cleaned
      // Basic error prefixes
      .replace(/^error:\s*/i, '')
      .replace(/^\[error\]\s*/i, '')
      .replace(/^error\s+/i, '')
      
      // Test phase errors
      .replace(/^\[FILLING\s+ERROR\]\s*/i, '')
      .replace(/^\[REGULATING\s+ERROR\]\s*/i, '')
      .replace(/^\[REGULATING\s+PHASE\s+ERROR\]\s*/i, '')
      .replace(/^\[STABILIZING\s+ERROR\]\s*/i, '')
      .replace(/^\[TESTING\s+ERROR\]\s*/i, '')
      .replace(/^\[EMPTYING\s+ERROR\]\s*/i, '')
      .replace(/^\[(\w+)\s+PHASE\s+ERROR\]\s*/i, '') // Generic [PHASE ERROR]
      .replace(/^\[(\w+)\s+ERROR\]\s*/i, '') // Generic [PHASE ERROR]
      
      // Database errors
      .replace(/^\[DatabaseManager\]\s*/i, '')
      .replace(/^\[Database\]\s*/i, '')
      .replace(/^\[Database\s+Manager\]\s*/i, '')
      .replace(/^SqliteError:\s*/i, '')
      .replace(/^SQLiteError:\s*/i, '')
      .replace(/^DatabaseError:\s*/i, '')
      .replace(/^(\w+)Error:\s*/i, '') // Generic ErrorType:
      
      // Function/context prefixes
      .replace(/^\[startTest\]\s*/i, '')
      .replace(/^\[saveError\]\s*/i, '')
      .replace(/^\[saveResults\]\s*/i, '')
      .replace(/^\[(\w+)\](\s+Failed\s+to)?\s*/i, '') // Generic [Function] or [Function] Failed to
      
      // Action prefixes (remove "Failed to ...:" prefixes)
      .replace(/^Failed\s+to\s+cleanup\s+old\s+errors:\s*/i, '')
      .replace(/^Failed\s+to\s+create\s+test\s+run\s+placeholder:\s*/i, '')
      .replace(/^Failed\s+to\s+\w+:\s*/i, '') // Generic "Failed to action:"
      
      // Communication with the IO module specific patterns
      .replace(/^communication\s+with\s+the\s+io\s+module\s+/i, '')
      .replace(/^communication\s+.*io\s+module\s+/i, '')
      .replace(/^io\s+module\s+/i, '')
      .replace(/^serial\s+port\s+/i, '')
      .replace(/^connection\s+(error|lost|failed):\s*/i, '')
      .replace(/^protocol\s+error:\s*/i, '')
      .replace(/^command\s+timeout:\s*/i, '')
      .replace(/^state\s+(desync|mismatch):\s*/i, '')
      .replace(/^buffer\s+overflow:\s*/i, '')
      .replace(/^sequence\s+collision:\s*/i, '')
      .replace(/^input\s+validation\s+error:\s*/i, '')
      .replace(/^reconnection\s+failed:\s*/i, '')
      .replace(/^parse\s+error:\s*/i, '')
      
      // Remove trailing error object notation
      .replace(/\s*\{\s*code:\s*'[^']+'\s*\}\s*$/i, '')
      .replace(/\s*code:\s*'[^']+'\s*$/i, '')
      
      .trim()
    
    // Remove duplicate phrases (e.g., "Chamber 1: Chamber 1:")
    cleaned = cleaned.replace(/(\w+(?:\s+\w+)*?):\s*\1:\s*/g, '$1: ')
    
    // Remove leading/trailing dots
    cleaned = cleaned.replace(/^\.+|\.+$/g, '')
    
    // Remove multiple consecutive spaces
    cleaned = cleaned.replace(/\s+/g, ' ')
    
    return cleaned || undefined
  }, [message])

  // Extract title from message if not provided
  const displayTitle = useMemo(() => {
    if (title) return title
    if (!cleanMessage) return palette.defaultTitle
    
    // Get first line or first sentence (avoid splitting on decimal numbers)
    const firstLine = cleanMessage.split('\n')[0].trim()
    const sentenceMatch = firstLine.match(/^(.{1,100})(?:\.\s|$)/)
    return sentenceMatch ? sentenceMatch[1].trim() : firstLine.substring(0, 100).trim()
  }, [title, cleanMessage, palette.defaultTitle])

  // Secondary message (full message if different from title)
  const secondaryMessage = useMemo(() => 
    cleanMessage && (title || cleanMessage !== displayTitle) ? cleanMessage : undefined,
    [cleanMessage, title, displayTitle]
  )

  const displayIcon = useMemo(() => 
    icon ?? <RoundedTriangleIcon baseColor={palette.base} textColor={palette.onBase} />,
    [icon, palette.base, palette.onBase]
  )

  const ctaLabel = useMemo(() => 
    actionLabel ?? palette.defaultAction ?? 'View details',
    [actionLabel, palette.defaultAction]
  )

  // Compute text color with proper contrast
  const textColor = useMemo(() => {
    const backgroundColor = palette.contrastColor || '#FFFFFF'
    return ensureContrast(palette.onBase, backgroundColor)
  }, [palette.onBase, palette.contrastColor])

  // Handle forwarded ref
  const setRef = useCallback((node: HTMLDivElement | null) => {
    if (typeof ref === 'function') {
      ref(node)
    } else if (ref) {
      (ref as React.MutableRefObject<HTMLDivElement | null>).current = node
    }
  }, [ref])
  
  // Reset visibility when message/title/errorCode changes
  useEffect(() => {
    const isNewError = message !== previousMessageRef.current || title !== previousTitleRef.current
    
    if (isNewError && (message || title || errorCode)) {
      setIsVisible(true)
      previousMessageRef.current = message
      previousTitleRef.current = title
      
      if (import.meta.env.DEV) {
        console.log('[ErrorHighlight] New error received:', { 
          title, 
          message: message?.substring(0, 100),
          errorCode
        })
      }
    }
  }, [message, title, errorCode])

  // Ensure visibility for new errors
  useEffect(() => {
    if ((message || title || errorCode) && !isVisible) {
      setIsVisible(true)
    }
  }, [message, title, errorCode, isVisible])

  // Auto-dismiss timer - reset when message/title/errorCode changes
  useEffect(() => {
    // Clear existing timer when new error arrives
    if (autoDismissTimerRef.current) {
      clearTimeout(autoDismissTimerRef.current)
      autoDismissTimerRef.current = null
    }

    // Set new timer if auto-dismiss is enabled and component is visible with content
    if (autoDismissAfter && isVisible && (message || title || errorCode)) {
      autoDismissTimerRef.current = setTimeout(() => {
        setIsVisible(false)
        onDismiss?.()
        autoDismissTimerRef.current = null
      }, autoDismissAfter)
    }

    return () => {
      if (autoDismissTimerRef.current) {
        clearTimeout(autoDismissTimerRef.current)
        autoDismissTimerRef.current = null
      }
    }
  }, [autoDismissAfter, isVisible, onDismiss, message, title, errorCode])

  // Spark configurations
  const sparkConfigs = useMemo(
    () => [
      { top: '18%', left: '12%', size: 10 * sizeTokens.sparkSizeMultiplier, delay: '0s', duration: '2.6s' },
      { top: '68%', left: '8%', size: 6 * sizeTokens.sparkSizeMultiplier, delay: '0.8s', duration: '2s' },
      { top: '22%', left: '82%', size: 8 * sizeTokens.sparkSizeMultiplier, delay: '0.4s', duration: '2.3s' },
      { top: '72%', left: '78%', size: 5 * sizeTokens.sparkSizeMultiplier, delay: '1.2s', duration: '1.8s' },
      { top: '40%', left: '92%', size: 7 * sizeTokens.sparkSizeMultiplier, delay: '0.6s', duration: '2.4s' },
      { top: '85%', left: '45%', size: 9 * sizeTokens.sparkSizeMultiplier, delay: '1.5s', duration: '2.2s' },
      { top: '15%', left: '50%', size: 6 * sizeTokens.sparkSizeMultiplier, delay: '0.3s', duration: '1.9s' },
      { top: '55%', left: '15%', size: 8 * sizeTokens.sparkSizeMultiplier, delay: '0.9s', duration: '2.1s' },
    ],
    [sizeTokens.sparkSizeMultiplier],
  )

  // Style objects - Root
  const rootStyle: CSSProperties = useMemo(() => ({
    position: 'relative',
    display: isVisible ? 'flex' : 'none',
    flexDirection: 'column',
    padding: sizeTokens.padding,
    borderRadius: rounded === true ? sizeTokens.borderRadius : rounded === 'full' ? '9999px' : '0',
    borderWidth: bordered ? '1px' : '0',
    borderStyle: 'solid',
    borderColor: withAlpha(palette.base, 0.25),
    background: `linear-gradient(135deg, ${withAlpha(palette.contrastColor || '#FFFFFF', 0.98)}, ${withAlpha(palette.contrastColor || '#FFFFFF', 0.95)})`,
    boxShadow: elevation ? ELEVATION_TOKENS[elevation] : 'none',
    textAlign: alignContent,
    maxWidth: maxWidth || 'none',
    minWidth: '300px',
    width: '100%',
    overflow: 'visible',
    writingMode: 'horizontal-tb',
    textOrientation: 'mixed',
    transition: 'opacity 0.2s ease, transform 0.2s ease',
    opacity: isFocused ? 0.98 : 1,
    transform: isFocused ? 'scale(0.995)' : 'scale(1)',
    animation: animationConfig.keyframes
      ? `${animationConfig.keyframes} ${animationConfig.duration} ${animationConfig.timingFunction} ${animationConfig.iterationCount}`
      : 'none',
    cursor: dismissible ? 'pointer' : 'default',
    willChange: 'transform, opacity',
  }), [isVisible, sizeTokens.padding, sizeTokens.borderRadius, rounded, bordered, palette.base, palette.contrastColor, elevation, alignContent, maxWidth, isFocused, animationConfig, dismissible])

  // Glow effect
  const glowStyle: CSSProperties = useMemo(() => ({
    position: 'absolute',
    top: '0',
    left: '0',
    right: '0',
    bottom: '0',
    pointerEvents: 'none',
    background: `radial-gradient(circle at 30% 30%, ${withAlpha(palette.base, 0.12)} 0%, transparent 60%)`,
    borderRadius: 'inherit',
  }), [palette.base])

  // Ring animations
  const primaryRingStyle: CSSProperties = useMemo(() => ({
    position: 'absolute',
    top: '-8%',
    left: '-8%',
    width: '116%',
    height: '116%',
    borderRadius: '50%',
    border: `1px solid ${withAlpha(palette.base, 0.3)}`,
    opacity: 0.6,
    pointerEvents: 'none',
    animation: 'error-highlight-ring-pulse 3s ease-out infinite',
  }), [palette.base])

  const secondaryRingStyle: CSSProperties = useMemo(() => ({
    position: 'absolute',
    top: '-12%',
    left: '-12%',
    width: '124%',
    height: '124%',
    borderRadius: '50%',
    border: `1px solid ${withAlpha(palette.base, 0.18)}`,
    opacity: 0.4,
    pointerEvents: 'none',
    animation: 'error-highlight-ring-pulse 3s ease-out infinite 1.5s',
  }), [palette.base])

  // Content container - horizontal layout
  const contentStyle: CSSProperties = useMemo(() => ({
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: size === 'large' ? '0.75rem' : `${paddingValue * 0.25}rem`,
    zIndex: 1,
    position: 'relative',
    width: '100%',
    marginTop: '0',
    marginBottom: '0',
    paddingTop: '0',
    paddingBottom: '0',
    paddingLeft: '0',
  }), [paddingValue, size])

  // Icon container - no box, positioned on left
  const iconStyle: CSSProperties = useMemo(() => ({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: sizeTokens.iconSize,
    height: sizeTokens.iconSize,
    minWidth: sizeTokens.iconSize,
    minHeight: sizeTokens.iconSize,
    borderRadius: '0',
    backgroundColor: 'transparent',
    boxShadow: 'none',
    padding: '0',
    flexShrink: 0,
    marginTop: '0',
    marginBottom: '0',
    marginLeft: size === 'large' ? '-1rem' : `-${paddingValue * 0.3}rem`,
    marginRight: '0',
    alignSelf: 'flex-start',
  }), [sizeTokens.iconSize, size, paddingValue])

  // Text container - vertical layout
  const textContainerStyle: CSSProperties = useMemo(() => ({
    display: 'flex',
    flexDirection: 'column',
    gap: '0',
    flex: 1,
    minWidth: '300px',
    width: '100%',
    maxWidth: '100%',
    overflow: 'visible',
    writingMode: 'horizontal-tb',
    textOrientation: 'mixed',
    alignItems: 'stretch',
    marginTop: '0',
    marginBottom: '0',
    paddingTop: '0',
    paddingBottom: '0',
  }), [])

  // Error code/message container - vertical layout
  const errorCodeMessageContainerStyle: CSSProperties = useMemo(() => ({
    display: 'flex',
    flexDirection: 'column',
    gap: size === 'large' ? '0.875rem' : `${paddingValue * 0.3}rem`,
    width: '100%',
    minWidth: '300px',
    maxWidth: '100%',
    marginTop: '0',
    marginBottom: '0',
    paddingTop: '0',
    paddingBottom: '0',
    writingMode: 'horizontal-tb',
    textOrientation: 'mixed',
    alignItems: 'stretch',
  }), [paddingValue, size])

  // Error field container
  const errorFieldContainerStyle: CSSProperties = useMemo(() => ({
    display: 'flex',
    flexDirection: 'column',
    gap: size === 'large' ? '0.3rem' : `${paddingValue * 0.18}rem`,
    width: '100%',
    minWidth: 0,
    marginTop: '0',
    marginBottom: '0',
    paddingTop: '0',
    paddingBottom: '0',
    writingMode: 'horizontal-tb',
    textOrientation: 'mixed',
    alignItems: 'stretch',
  }), [paddingValue, size])

  // Error label - matches error history page style
  const errorLabelStyle: CSSProperties = useMemo(() => ({
    fontSize: size === 'large' ? '0.7rem' : `${parseFloat(sizeTokens.fontSize) * 0.6}rem`,
    fontWeight: 600,
    color: withAlpha(textColor, 0.7),
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    marginBottom: size === 'large' ? '0.3rem' : `${paddingValue * 0.1}rem`,
    marginTop: '0',
    marginLeft: '0',
    marginRight: '0',
    paddingTop: '0',
    paddingBottom: '0',
    paddingLeft: '0',
    paddingRight: '0',
    writingMode: 'horizontal-tb',
    textOrientation: 'mixed',
    whiteSpace: 'normal',
    display: 'block',
    width: '100%',
    lineHeight: '1.25',
  }), [textColor, sizeTokens.fontSize, paddingValue, size])

  // Error code value - no box styling
  const errorCodeValueStyle: CSSProperties = useMemo(() => ({
    color: textColor,
    fontSize: size === 'large' ? '1rem' : `${parseFloat(sizeTokens.fontSize) * 0.85}rem`,
    fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
    padding: '0',
    backgroundColor: 'transparent',
    borderRadius: '0',
    border: 'none',
    wordBreak: 'break-word',
    wordWrap: 'break-word',
    overflowWrap: 'break-word',
    whiteSpace: 'normal',
    lineHeight: '1.4',
    writingMode: 'horizontal-tb',
    textOrientation: 'mixed',
    width: '100%',
    display: 'block',
    marginTop: '0',
    marginBottom: '0',
    marginLeft: '0',
    marginRight: '0',
  }), [textColor, sizeTokens.fontSize])

  // Error message value - no box styling
  const errorMessageValueStyle: CSSProperties = useMemo(() => ({
    color: textColor,
    fontSize: size === 'large' ? '1rem' : `${parseFloat(sizeTokens.fontSize) * 0.85}rem`,
    padding: '0',
    backgroundColor: 'transparent',
    borderRadius: '0',
    border: 'none',
    whiteSpace: 'pre-wrap',
    wordWrap: 'break-word',
    overflowWrap: 'break-word',
    wordBreak: 'normal',
    lineHeight: '1.4',
    writingMode: 'horizontal-tb',
    textOrientation: 'mixed',
    width: '100%',
    display: 'block',
    marginTop: '0',
    marginBottom: '0',
    marginLeft: '0',
    marginRight: '0',
  }), [textColor, sizeTokens.fontSize])

  // Title style
  const titleStyle: CSSProperties = useMemo(() => ({
    color: textColor,
    fontWeight: 600,
    fontSize: sizeTokens.fontSize,
    marginBottom: secondaryMessage ? `${paddingValue * 0.4}rem` : 0,
    lineHeight: '1.5',
    writingMode: 'horizontal-tb',
    textOrientation: 'mixed',
    whiteSpace: 'normal',
    wordWrap: 'break-word',
    overflowWrap: 'break-word',
    display: 'block',
    width: '100%',
  }), [textColor, sizeTokens.fontSize, secondaryMessage, paddingValue])

  // Message style
  const messageStyle: CSSProperties = useMemo(() => ({
    color: withAlpha(textColor, 0.85),
    fontSize: `${parseFloat(sizeTokens.fontSize) * 0.925}rem`,
    lineHeight: '1.6',
    wordWrap: 'break-word',
    overflowWrap: 'break-word',
    wordBreak: 'normal',
    whiteSpace: 'pre-wrap',
    maxWidth: '100%',
    width: '100%',
    writingMode: 'horizontal-tb',
    textOrientation: 'mixed',
    display: 'block',
  }), [textColor, sizeTokens.fontSize])

  // Action button style
  const actionStyle: CSSProperties = useMemo(() => ({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.base,
    color: palette.onBase,
    border: 'none',
    borderRadius: `calc(${sizeTokens.borderRadius} * 0.75)`,
    padding: `${paddingValue * 0.3}rem ${paddingValue * 0.6}rem`,
    fontSize: `${parseFloat(sizeTokens.fontSize) * 0.9}rem`,
    fontWeight: 500,
    cursor: 'pointer',
    transition: 'all 0.2s ease',
    boxShadow: `0 2px 8px ${withAlpha(palette.base, 0.2)}`,
    outline: 'none',
  }), [palette.base, palette.onBase, sizeTokens.fontSize, sizeTokens.borderRadius, paddingValue])

  // Secondary action style
  const secondaryActionStyle: CSSProperties = useMemo(() => ({
    ...actionStyle,
    backgroundColor: 'transparent',
    color: textColor,
    border: `1px solid ${withAlpha(palette.base, 0.3)}`,
    boxShadow: 'none',
  }), [actionStyle, textColor, palette.base])

  // Dismiss button style
  const dismissButtonStyle: CSSProperties = useMemo(() => ({
    position: 'absolute',
    top: `${paddingValue * 0.4}rem`,
    right: `${paddingValue * 0.4}rem`,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: `${parseFloat(sizeTokens.fontSize) * 1.75}rem`,
    height: `${parseFloat(sizeTokens.fontSize) * 1.75}rem`,
    borderRadius: '50%',
    border: 'none',
    backgroundColor: withAlpha(palette.base, 0.1),
    color: withAlpha(textColor, 0.7),
    cursor: 'pointer',
    padding: 0,
    transition: 'all 0.2s ease',
    fontSize: `${parseFloat(sizeTokens.fontSize) * 1.25}rem`,
    lineHeight: 1,
  }), [textColor, palette.base, sizeTokens.fontSize, paddingValue])

  // Actions container
  const actionsContainerStyle: CSSProperties = useMemo(() => ({
    display: 'flex',
    marginTop: `${paddingValue * 0.6}rem`,
    justifyContent: alignContent === 'center' ? 'center' : alignContent === 'right' ? 'flex-end' : 'flex-start',
    gap: `${paddingValue * 0.4}rem`,
    flexWrap: 'wrap',
  }), [alignContent, paddingValue])

  // Event handlers
  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && dismissible) {
      setIsVisible(false)
      onDismiss?.()
    }
  }, [dismissible, onDismiss])

  const handleDismiss = useCallback(() => {
    setIsVisible(false)
    onDismiss?.()
  }, [onDismiss])
  
  const handleComponentClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (target.closest('button') || target.closest('[role="button"]')) {
      return
    }
    
    if (dismissible) {
      handleDismiss()
    }
  }, [dismissible, handleDismiss])

  const handlePrimaryAction = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    onAction?.(event)
  }, [onAction])

  const handleSecondaryAction = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    onSecondaryAction?.(event)
  }, [onSecondaryAction])

  const ariaLabel = useMemo(() => 
    [displayTitle, secondaryMessage].filter(Boolean).join(': '),
    [displayTitle, secondaryMessage]
  )

  // Only return null if there's no content at all
  // Always show if we have message or errorCode (matching error history format)
  if (!message && !title && !errorCode && !children) {
    return null
  }

  return (
    <Box
      className={`error-highlight error-highlight--${variant} error-highlight--${size} ${className}`}
      role={role}
      aria-live={ariaLive}
      aria-label={ariaLabel}
      data-variant={variant}
      data-size={size}
      data-animation={animation}
      data-testid={testId}
      style={rootStyle}
      ref={setRef}
      tabIndex={0}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onKeyDown={handleKeyDown}
      onClick={dismissible ? handleComponentClick : undefined}
    >
      <Box className="error-highlight__glow" style={glowStyle} />

      {animation !== 'none' && animationConfig.sparkEnabled && (
        <>
          <Box className="error-highlight__ring" style={primaryRingStyle} />
          <Box className="error-highlight__ring error-highlight__ring--delayed" style={secondaryRingStyle} />
        </>
      )}

      {animationConfig.sparkEnabled &&
        sparkConfigs.map(({ top, left, size, delay, duration }, index) => (
          <Box
            key={index}
            as="span"
            className="error-highlight__spark"
            style={{
              position: 'absolute',
              top,
              left,
              width: size,
              height: size,
              borderRadius: '50%',
              opacity: 0,
              animationName: 'error-highlight-spark',
              animationDelay: delay,
              animationDuration: duration,
              animationIterationCount: 'infinite',
              background: palette.base,
              zIndex: 0,
              pointerEvents: 'none',
            }}
          />
        ))}

      <Box className="error-highlight__content" style={contentStyle}>
        <Box className="error-highlight__icon" style={iconStyle} aria-hidden="true">
          {displayIcon}
        </Box>

        <Box className="error-highlight__text" style={textContainerStyle}>
          {/* Always show error code and message format if we have errorCode or message */}
          {(errorCode || message || cleanMessage) ? (
            <Box className="error-highlight__error-info" style={errorCodeMessageContainerStyle}>
              {/* Always show Error Code field - matching error history format */}
              <Box className="error-highlight__error-field" style={errorFieldContainerStyle}>
                <Box className="error-highlight__error-label" style={errorLabelStyle}>
                  Error Code
                </Box>
                <Box className="error-highlight__error-code-value" style={errorCodeValueStyle}>
                  {errorCode || '-'}
                </Box>
              </Box>
              {/* Always show Error Message field - matching error history format */}
              <Box className="error-highlight__error-field" style={errorFieldContainerStyle}>
                <Box className="error-highlight__error-label" style={errorLabelStyle}>
                  Error Message
                </Box>
                <Box className="error-highlight__error-message-value" style={errorMessageValueStyle}>
                  {cleanMessage || message || '-'}
                </Box>
              </Box>
            </Box>
          ) : (
            <>
              {displayTitle && (
                <Box as="span" className="error-highlight__title" style={titleStyle}>
                  {displayTitle}
                </Box>
              )}

              {secondaryMessage && (
                <Box as="span" className="error-highlight__message" style={messageStyle}>
                  {secondaryMessage}
                </Box>
              )}
            </>
          )}

          {children && <Box className="error-highlight__children">{children}</Box>}
        </Box>
      </Box>

      {(onAction || onSecondaryAction) && (
        <Box className="error-highlight__actions" style={actionsContainerStyle}>
          {onAction && (
            <button
              type="button"
              className="error-highlight__action"
              onClick={handlePrimaryAction}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px)'
                e.currentTarget.style.boxShadow = `0 4px 12px ${withAlpha(palette.base, 0.3)}`
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)'
                e.currentTarget.style.boxShadow = `0 2px 8px ${withAlpha(palette.base, 0.2)}`
              }}
              style={actionStyle}
            >
              {ctaLabel}
            </button>
          )}

          {onSecondaryAction && secondaryActionLabel && (
            <button
              type="button"
              className="error-highlight__secondary-action"
              onClick={handleSecondaryAction}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = withAlpha(palette.base, 0.08)
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent'
              }}
              style={secondaryActionStyle}
            >
              {secondaryActionLabel}
            </button>
          )}
        </Box>
      )}

      {dismissible && (
        <button
          type="button"
          className="error-highlight__dismiss"
          aria-label="Dismiss"
          onClick={(e) => {
            e.stopPropagation()
            handleDismiss()
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = withAlpha(palette.base, 0.2)
            e.currentTarget.style.transform = 'scale(1.1)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = withAlpha(palette.base, 0.1)
            e.currentTarget.style.transform = 'scale(1)'
          }}
          style={dismissButtonStyle}
        >
          ×
        </button>
      )}

      <style>{`
        @keyframes error-highlight-pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.96; transform: scale(0.99); }
        }

        @keyframes error-highlight-bounce {
          0% { transform: translateY(10px); opacity: 0; }
          60% { transform: translateY(-5px); opacity: 1; }
          80% { transform: translateY(2px); }
          100% { transform: translateY(0); }
        }

        @keyframes error-highlight-glow {
          0%, 100% { box-shadow: 0 0 20px ${withAlpha(palette.base, 0.25)}; }
          50% { box-shadow: 0 0 35px ${withAlpha(palette.base, 0.4)}; }
        }

        @keyframes error-highlight-subtle {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.97; }
        }

        @keyframes error-highlight-spark {
          0% { transform: scale(0) translateY(0); opacity: 0; }
          20% { transform: scale(1) translateY(-8px); opacity: 0.9; }
          40% { transform: scale(0.85) translateY(-16px); opacity: 0.6; }
          60% { transform: scale(0.65) translateY(-24px); opacity: 0.35; }
          80% { transform: scale(0.45) translateY(-32px); opacity: 0.15; }
          100% { transform: scale(0) translateY(-40px); opacity: 0; }
        }

        @keyframes error-highlight-ring-pulse {
          0% { transform: scale(0.85); opacity: 0.6; }
          50% { transform: scale(1); opacity: 0.25; }
          100% { transform: scale(1.15); opacity: 0; }
        }

        @media (prefers-reduced-motion: reduce) {
          .error-highlight,
          .error-highlight__spark,
          .error-highlight__ring {
            animation: none !important;
          }
        }
      `}</style>
    </Box>
  )
}))

ErrorHighlight.displayName = 'ErrorHighlight'

// Factory function for creating configured variants
export function createErrorHighlight(config: Partial<ErrorHighlightProps> = {}) {
  return (props: Partial<ErrorHighlightProps> = {}) => <ErrorHighlight {...config} {...props} />
}

// Pre-configured variants
export const ErrorAlert = createErrorHighlight({ variant: 'error' })
export const WarningAlert = createErrorHighlight({ variant: 'warning' })
export const InfoAlert = createErrorHighlight({ variant: 'info' })
export const SuccessAlert = createErrorHighlight({ variant: 'success' })
export const NeutralAlert = createErrorHighlight({ variant: 'neutral' })

export const SmallErrorHighlight = createErrorHighlight({ size: 'small' })
export const LargeErrorHighlight = createErrorHighlight({ size: 'large' })

export const BounceErrorHighlight = createErrorHighlight({ animation: 'bounce' })
export const GlowErrorHighlight = createErrorHighlight({ animation: 'glow' })
export const SubtleErrorHighlight = createErrorHighlight({ animation: 'subtle' })
export const StaticErrorHighlight = createErrorHighlight({ animation: 'none' })

export const DismissibleErrorHighlight = createErrorHighlight({ 
  dismissible: true, 
  autoDismissAfter: 5000 
})

export const AccessibleErrorHighlight = createErrorHighlight({
  role: 'alertdialog',
  ariaLive: 'assertive',
  animation: 'subtle',
  elevation: 3,
  bordered: true,
})

export const ToastErrorHighlight = createErrorHighlight({
  size: 'small',
  animation: 'bounce',
  dismissible: true,
  autoDismissAfter: 4000,
  elevation: 4,
  alignContent: 'left',
  rounded: true,
  maxWidth: '500px',
})