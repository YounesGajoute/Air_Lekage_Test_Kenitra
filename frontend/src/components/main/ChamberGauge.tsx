import { useMemo, useEffect, useState, useRef, useCallback, memo } from 'react'

// Types
interface WarningState {
  pressureWarning: boolean
  criticalPressure: boolean
}

interface ChamberGaugeProps {
  chamberIndex: number
  currentPressure: number
  targetPressure?: number | null
  thresholdPressure?: number | null
  enabled: boolean
  animationDuration?: number
  onWarningStateChange?: (warningState: WarningState) => void
  tolerance?: number | null
  failed?: boolean
  size?: number
  result?: boolean | null
  showWarnings?: boolean
  hideLabel?: boolean // Hide chamber label when chamber_count is 1
}

interface Point {
  x: number
  y: number
}

type ResultStatus = 'pass' | 'fail' | null

// Constants
const MAX_PRESSURE = 500
const DEFAULT_GAUGE_SIZE = 280
const TICK_COUNT = 10
const LABEL_STEP = 50

const PALETTE = {
  neutralBorder: '#DDE3EA',
  neutralFill: '#F7FAFC',
  primary: '#2196F3',
  primaryDark: '#1565C0',
  primaryLight: '#42A5F5',
  warning: '#FF9800',
  warningDark: '#F57C00',
  critical: '#F44336',
  criticalDark: '#D32F2F',
  pass: '#2E7D32',
  passLight: '#C8E6C9',
  passBg: '#E3F6EA',
  fail: '#C62828',
  failLight: '#FFCDD2',
  failBg: '#FDECEF',
  disabledBorder: '#E0E0E0',
  disabledFill: '#F5F5F5',
  white: '#FFFFFF',
  text: '#1F2933',
  textSecondary: '#616E7C',
  error: '#D32F2F',
} as const

// Utility functions
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3)

const polarToCartesian = (
  centerX: number,
  centerY: number,
  radius: number,
  angleInDegrees: number
): Point => {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180
  return {
    x: centerX + radius * Math.cos(angleInRadians),
    y: centerY + radius * Math.sin(angleInRadians),
  }
}

const describeArc = (
  x: number,
  y: number,
  radius: number,
  startAngle: number,
  endAngle: number
): string => {
  if (!isFinite(startAngle) || !isFinite(endAngle)) {
    return 'M 0 0'
  }

  const normalizedEndAngle =
    Math.abs(endAngle - startAngle) < 0.1 ? startAngle + 0.5 : endAngle

  const start = polarToCartesian(x, y, radius, normalizedEndAngle)
  const end = polarToCartesian(x, y, radius, startAngle)

  if (!isFinite(start.x) || !isFinite(start.y) || !isFinite(end.x) || !isFinite(end.y)) {
    return 'M 0 0'
  }

  const angleDiff = normalizedEndAngle - startAngle
  const largeArcFlag = angleDiff <= 180 && angleDiff >= -180 ? '0' : '1'

  return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

// Custom hooks
function useAnimatedValue(
  targetValue: number,
  enabled: boolean,
  duration: number
): number {
  const [animatedValue, setAnimatedValue] = useState(targetValue)
  const animationFrame = useRef<number | null>(null)
  const startValueRef = useRef<number>(targetValue)
  const targetValueRef = useRef<number>(targetValue)
  const animationStartTimeRef = useRef<number>(0)
  const currentAnimatedValueRef = useRef<number>(targetValue) // Track current animated value

  // Update ref whenever animated value changes
  useEffect(() => {
    currentAnimatedValueRef.current = animatedValue
  }, [animatedValue])

  useEffect(() => {
    if (!enabled) {
      if (animationFrame.current) {
        cancelAnimationFrame(animationFrame.current)
        animationFrame.current = null
      }
      setAnimatedValue(targetValue)
      startValueRef.current = targetValue
      targetValueRef.current = targetValue
      currentAnimatedValueRef.current = targetValue
      return
    }

    // No filtering - pressure values are raw readings from PressureSensor
    // Use targetValue directly to ensure gauge reacts to all pressure changes
    
    // Check if target changed
    if (targetValueRef.current !== targetValue) {
      // Cancel any ongoing animation
      if (animationFrame.current) {
        cancelAnimationFrame(animationFrame.current)
        animationFrame.current = null
      }
      
      // Get current animated value from ref (always up-to-date)
      const currentAnimated = currentAnimatedValueRef.current
      const diff = Math.abs(targetValue - currentAnimated)
      
      // Very low threshold (0.01 mbar) - if change is too small, set directly
      if (diff < 0.01) {
        setAnimatedValue(targetValue)
        startValueRef.current = targetValue
        targetValueRef.current = targetValue
        currentAnimatedValueRef.current = targetValue
        return
      }
      
      // Start new animation from current displayed value
      startValueRef.current = currentAnimated
      targetValueRef.current = targetValue
      
      // Start animation
      const animDuration = Math.max(50, duration * 0.5)
      animationStartTimeRef.current = performance.now()

      const animate = (now: number) => {
        const elapsed = now - animationStartTimeRef.current
        const progress = Math.min(1, elapsed / animDuration)
        const eased = easeOutCubic(progress)
        const value = startValueRef.current + (targetValueRef.current - startValueRef.current) * eased

        setAnimatedValue(value)
        currentAnimatedValueRef.current = value // Update ref as animation progresses

        if (progress < 1) {
          animationFrame.current = requestAnimationFrame(animate)
        } else {
          // Animation complete - set final value
          setAnimatedValue(targetValueRef.current)
          startValueRef.current = targetValueRef.current
          currentAnimatedValueRef.current = targetValueRef.current
          animationFrame.current = null
        }
      }

      animationFrame.current = requestAnimationFrame(animate)
    }

    return () => {
      if (animationFrame.current) {
        cancelAnimationFrame(animationFrame.current)
        animationFrame.current = null
      }
    }
  }, [targetValue, enabled, duration]) // Only react to targetValue changes, not animatedValue

  return animatedValue
}

function useResultStatus(
  result: boolean | null,
  failed: boolean
): [ResultStatus, number, number] {
  const [status, setStatus] = useState<ResultStatus>(null)
  const [pulseKey, setPulseKey] = useState(0)
  const [animationPhase, setAnimationPhase] = useState(0) // 0: idle, 1: initial burst, 2: sustained
  const previousRef = useRef<boolean | null>(null)
  const timeoutRef = useRef<number | null>(null)
  const phaseTimeoutRef = useRef<number | null>(null)

  const normalizedResult = failed ? false : result

  useEffect(() => {
    if (normalizedResult === previousRef.current) return
    previousRef.current = normalizedResult

    if (normalizedResult === true) {
      setStatus('pass')
      setPulseKey((k) => k + 1)
      setAnimationPhase(1)
      if (phaseTimeoutRef.current) clearTimeout(phaseTimeoutRef.current)
      phaseTimeoutRef.current = window.setTimeout(() => setAnimationPhase(2), 800)
    } else if (normalizedResult === false) {
      setStatus('fail')
      setPulseKey((k) => k + 1)
      setAnimationPhase(1)
      if (phaseTimeoutRef.current) clearTimeout(phaseTimeoutRef.current)
      phaseTimeoutRef.current = window.setTimeout(() => setAnimationPhase(2), 800)
    } else {
      setStatus(null)
      setAnimationPhase(0)
    }
  }, [normalizedResult])

  useEffect(() => {
    if (status === 'pass' || status === 'fail') {
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
      // Both pass and fail: Clear status after 10 seconds
      timeoutRef.current = window.setTimeout(() => {
        setStatus(null)
        setAnimationPhase(0)
      }, 10000) // 10 seconds
    }

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
      if (phaseTimeoutRef.current) {
        clearTimeout(phaseTimeoutRef.current)
        phaseTimeoutRef.current = null
      }
    }
  }, [status])

  return [status, pulseKey, animationPhase]
}

// Main component - memoized to prevent unnecessary re-renders
export const ChamberGauge = memo(function ChamberGauge({
  chamberIndex,
  currentPressure,
  targetPressure,
  thresholdPressure,
  enabled,
  animationDuration = 300,
  onWarningStateChange,
  tolerance = 0,
  failed = false,
  size = DEFAULT_GAUGE_SIZE,
  result = null,
  showWarnings = true,
  hideLabel = false,
}: ChamberGaugeProps) {
  // Animated pressure value
  const animatedPressure = useAnimatedValue(currentPressure, enabled, animationDuration)

  // Result status management
  const [resultStatus, resultPulseKey, animationPhase] = useResultStatus(result, failed)

  // Only show failed state if resultStatus is still active (not cleared after timeout)
  const showFailedState = resultStatus === 'fail' || (failed && resultStatus !== null)

  // Warning states
  const [pressureWarning, setPressureWarning] = useState(false)
  const [criticalPressure, setCriticalPressure] = useState(false)

  // Derived values
  const scaleFactor = size / DEFAULT_GAUGE_SIZE
  const targetValue = typeof targetPressure === 'number' && !isNaN(targetPressure) ? targetPressure : null
  const thresholdValue = typeof thresholdPressure === 'number' && !isNaN(thresholdPressure) ? thresholdPressure : null
  const toleranceValue = typeof tolerance === 'number' && !isNaN(tolerance) ? tolerance : null

  // Gauge configuration
  const config = useMemo(
    () => ({
      radius: 110 * scaleFactor,
      centerX: size / 2,
      centerY: size / 2,
      startAngle: 225,
      endAngle: -45,
      sweepAngle: 270,
    }),
    [size, scaleFactor]
  )

  // Warning state management
  useEffect(() => {
    if (!enabled) {
      if (pressureWarning) setPressureWarning(false)
      if (criticalPressure) setCriticalPressure(false)
      return
    }

    if (!showWarnings) return

    const newPressureWarning = targetValue !== null && animatedPressure > targetValue * 1.1
    const newCriticalPressure = animatedPressure > MAX_PRESSURE * 0.95

    if (newPressureWarning !== pressureWarning) setPressureWarning(newPressureWarning)
    if (newCriticalPressure !== criticalPressure) setCriticalPressure(newCriticalPressure)
  }, [enabled, animatedPressure, targetValue, showWarnings, pressureWarning, criticalPressure])

  // Notify parent of warning changes
  useEffect(() => {
    onWarningStateChange?.({ pressureWarning, criticalPressure })
  }, [pressureWarning, criticalPressure, onWarningStateChange])

  // Calculate progress data
  const progressData = useMemo(() => {
    const zeroAngle = config.startAngle
    const basePos = polarToCartesian(config.centerX, config.centerY, config.radius, zeroAngle)

    if (!enabled) {
      return {
        pressurePercentage: 0,
        pressureAngle: zeroAngle,
        targetAngle: null,
        thresholdAngle: null,
        pressurePos: basePos,
        targetPos: null,
        thresholdPos: null,
      }
    }

    const pressurePercentage = clamp(animatedPressure / MAX_PRESSURE, 0, 1)
    const targetPercentage = targetValue !== null ? clamp(targetValue / MAX_PRESSURE, 0, 1) : null
    const thresholdPercentage = thresholdValue !== null ? clamp(thresholdValue / MAX_PRESSURE, 0, 1) : null

    const pressureAngle = config.startAngle + config.sweepAngle * pressurePercentage
    const targetAngle = targetPercentage !== null
      ? config.startAngle + config.sweepAngle * targetPercentage
      : null
    const thresholdAngle = thresholdPercentage !== null
      ? config.startAngle + config.sweepAngle * thresholdPercentage
      : null

    return {
      pressurePercentage,
      pressureAngle,
      targetAngle,
      thresholdAngle,
      pressurePos: polarToCartesian(config.centerX, config.centerY, config.radius, pressureAngle),
      targetPos: targetAngle !== null
        ? polarToCartesian(config.centerX, config.centerY, config.radius, targetAngle)
        : null,
      thresholdPos: thresholdAngle !== null
        ? polarToCartesian(config.centerX, config.centerY, config.radius, thresholdAngle)
        : null,
    }
  }, [enabled, animatedPressure, targetValue, thresholdValue, config])

  // Arc paths
  const arcPaths = useMemo(
    () => ({
      background: describeArc(
        config.centerX,
        config.centerY,
        config.radius,
        config.startAngle,
        config.startAngle + config.sweepAngle
      ),
      progress: describeArc(
        config.centerX,
        config.centerY,
        config.radius,
        config.startAngle,
        progressData.pressureAngle
      ),
    }),
    [config, progressData.pressureAngle]
  )

  // Tolerance arc
  const toleranceArc = useMemo(() => {
    if (showFailedState || !enabled || !toleranceValue || toleranceValue <= 0 || targetValue === null) {
      return null
    }

    const start = Math.max(0, targetValue - toleranceValue)
    const end = Math.min(MAX_PRESSURE, targetValue + toleranceValue)
    const startAngle = config.startAngle + config.sweepAngle * (start / MAX_PRESSURE)
    const endAngle = config.startAngle + config.sweepAngle * (end / MAX_PRESSURE)

    return describeArc(config.centerX, config.centerY, config.radius, startAngle, endAngle)
  }, [targetValue, toleranceValue, config, showFailedState, enabled])

  // Generate tick marks
  const ticks = useMemo(() => {
    const elements: JSX.Element[] = []

    for (let i = 0; i <= TICK_COUNT; i++) {
      const value = (MAX_PRESSURE / TICK_COUNT) * i
      const angle = config.startAngle + config.sweepAngle * (i / TICK_COUNT)
      const isMajor = value % LABEL_STEP < 0.01 || i === 0 || i === TICK_COUNT

      const outer = polarToCartesian(config.centerX, config.centerY, config.radius, angle)
      const inner = polarToCartesian(
        config.centerX,
        config.centerY,
        config.radius - (isMajor ? 12 : 8) * scaleFactor,
        angle
      )

      elements.push(
        <line
          key={`tick-${i}`}
          x1={inner.x}
          y1={inner.y}
          x2={outer.x}
          y2={outer.y}
          stroke={showFailedState ? PALETTE.error : PALETTE.primary}
          strokeWidth={isMajor ? 2 : 1}
          opacity={isMajor ? 1 : 0.7}
        />
      )

      if (isMajor) {
        const labelPos = polarToCartesian(
          config.centerX,
          config.centerY,
          config.radius - 18 * scaleFactor,
          angle
        )

        elements.push(
          <text
            key={`label-${i}`}
            x={labelPos.x}
            y={labelPos.y}
            fill={showFailedState ? PALETTE.error : PALETTE.primary}
            fontSize={10 * scaleFactor}
            fontWeight="600"
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {value.toFixed(0)}
          </text>
        )
      }
    }

    return elements
  }, [config, scaleFactor, showFailedState])

  // Colors based on state
  const colors = useMemo(() => {
    const pressureColor =
      resultStatus === 'pass'
        ? PALETTE.pass
        : showFailedState
        ? PALETTE.fail
        : criticalPressure
        ? PALETTE.critical
        : pressureWarning
        ? PALETTE.warning
        : PALETTE.primary

    const resultStroke =
      resultStatus === 'pass' ? PALETTE.pass : resultStatus === 'fail' ? PALETTE.fail : null

    const outerStroke = resultStroke ?? (showFailedState ? PALETTE.fail : !enabled ? PALETTE.disabledBorder : PALETTE.neutralBorder)

    const outerFill = showFailedState
      ? '#FFE6E6'
      : !enabled
      ? PALETTE.disabledFill
      : resultStatus === 'pass'
      ? PALETTE.passBg
      : resultStatus === 'fail'
      ? PALETTE.failBg
      : PALETTE.neutralFill

    const panelStroke = resultStroke ?? (pressureWarning || criticalPressure || showFailedState ? PALETTE.warning : PALETTE.neutralBorder)
    const innerPanelStroke = resultStroke ?? (pressureWarning || criticalPressure || showFailedState ? PALETTE.warning : '#C5CED6')
    const innerPanelFill =
      resultStatus === 'pass' ? '#F3FBF6' : resultStatus === 'fail' ? '#FFF2F4' : PALETTE.white

    return {
      pressure: pressureColor,
      resultStroke,
      outerStroke,
      outerFill,
      panelStroke,
      innerPanelStroke,
      innerPanelFill,
    }
  }, [resultStatus, failed, criticalPressure, pressureWarning, enabled])

  // Stat chips
  const statChips = useMemo(() => {
    const chips: Array<{
      key: string
      label: string
      value: string
      background: string
      labelColor: string
      valueColor: string
      borderColor: string
    }> = []

    if (enabled && targetValue !== null) {
      chips.push({
        key: 'target',
        label: 'Target',
        value: `${targetValue.toFixed(0)} mbar`,
        background: 'linear-gradient(135deg, #E3F2FD 0%, #BBDEFB 100%)',
        labelColor: '#1976D2',
        valueColor: '#0D47A1',
        borderColor: 'rgba(33, 150, 243, 0.3)',
      })
    }

    if (enabled && thresholdValue !== null) {
      chips.push({
        key: 'threshold',
        label: 'Threshold',
        value: `${thresholdValue.toFixed(0)} mbar`,
        background: 'linear-gradient(135deg, #FFF3E0 0%, #FFE0B2 100%)',
        labelColor: '#F57C00',
        valueColor: '#E65100',
        borderColor: 'rgba(255, 152, 0, 0.3)',
      })
    }

    return chips
  }, [enabled, targetValue, thresholdValue])

  // Accessibility label
  const ariaLabel = useMemo(() => {
    const parts = [`${Math.round(animatedPressure)} mbar`]
    if (enabled && targetValue !== null) parts.push(`target ${targetValue.toFixed(0)} mbar`)
    if (enabled && thresholdValue !== null) parts.push(`threshold ${thresholdValue.toFixed(0)} mbar`)
    if (pressureWarning) parts.push('pressure warning')
    if (criticalPressure) parts.push('critical pressure')
    if (!enabled) parts.push('disabled')
    if (resultStatus) parts.push(`result ${resultStatus}`)
    else if (failed) parts.push('result fail')
    return `Chamber ${chamberIndex + 1} gauge ${parts.join(', ')}`
  }, [animatedPressure, enabled, targetValue, thresholdValue, pressureWarning, criticalPressure, resultStatus, failed, chamberIndex])

  // Render functions
  const renderDefs = useCallback(
    () => (
      <defs>
        <filter id={`shadow-${chamberIndex}`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="5" floodColor="rgba(0, 0, 0, 0.15)" />
        </filter>

        <filter id={`glow-${chamberIndex}`}>
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feFlood floodColor={colors.pressure} floodOpacity="0.8" result="glow" />
          <feComposite in="glow" in2="blur" operator="in" result="coloredBlur" />
          <feMerge>
            <feMergeNode in="coloredBlur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <filter id={`pulse-${chamberIndex}`}>
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feFlood floodColor="#FF5722" floodOpacity="0.9" result="glow" />
          <feComposite in="glow" in2="blur" operator="in" result="coloredBlur" />
          <feMerge>
            <feMergeNode in="coloredBlur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <filter id={`passGlow-${chamberIndex}`}>
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feFlood floodColor={PALETTE.pass} floodOpacity="0.9" result="glow" />
          <feComposite in="glow" in2="blur" operator="in" result="coloredBlur" />
          <feMerge>
            <feMergeNode in="coloredBlur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <filter id={`failGlow-${chamberIndex}`}>
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feFlood floodColor={PALETTE.fail} floodOpacity="0.9" result="glow" />
          <feComposite in="glow" in2="blur" operator="in" result="coloredBlur" />
          <feMerge>
            <feMergeNode in="coloredBlur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <linearGradient id={`gradient-${chamberIndex}`} gradientTransform="rotate(90)">
          <stop
            offset="0%"
            stopColor={
              criticalPressure
                ? PALETTE.criticalDark
                : pressureWarning
                ? PALETTE.warningDark
                : PALETTE.primaryDark
            }
            stopOpacity="0.95"
          />
          <stop
            offset="100%"
            stopColor={
              criticalPressure
                ? PALETTE.critical
                : pressureWarning
                ? PALETTE.warning
                : PALETTE.primaryLight
            }
            stopOpacity="0.95"
          />
        </linearGradient>
      </defs>
    ),
    [chamberIndex, colors.pressure, criticalPressure, pressureWarning]
  )

  const renderIndicator = useCallback(
    (pos: Point, isFailed: boolean) => {
      const baseRadius = isFailed ? 8 : 6
      const glowRadius = isFailed ? 12 : 8

      return (
        <>
          <circle
            cx={pos.x}
            cy={pos.y}
            r={glowRadius * scaleFactor}
            fill={isFailed ? PALETTE.fail : colors.pressure}
            opacity={isFailed ? 0.4 : 0.3}
          />
          <circle
            cx={pos.x}
            cy={pos.y}
            r={baseRadius * scaleFactor}
            fill={isFailed ? PALETTE.fail : colors.pressure}
            filter={
              isFailed || criticalPressure || pressureWarning
                ? `url(#pulse-${chamberIndex})`
                : `url(#glow-${chamberIndex})`
            }
          >
            {(isFailed || criticalPressure || pressureWarning) && (
              <animate
                attributeName="r"
                values={`${baseRadius * scaleFactor};${(baseRadius + 4) * scaleFactor};${baseRadius * scaleFactor}`}
                dur={isFailed ? '1s' : '0.8s'}
                repeatCount="indefinite"
              />
            )}
          </circle>
        </>
      )
    },
    [scaleFactor, colors.pressure, criticalPressure, pressureWarning, chamberIndex]
  )

  const centralValueY = resultStatus ? config.centerY + 6 * scaleFactor : config.centerY
  const unitLabelY = centralValueY + 20 * scaleFactor

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
      }}
    >
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.7; }
        }
        @keyframes passGlow {
          0% { 
            transform: scale(1);
            opacity: 1;
          }
          25% { 
            transform: scale(1.02);
            opacity: 1;
          }
          50% { 
            transform: scale(1);
            opacity: 1;
          }
          75% { 
            transform: scale(1.01);
            opacity: 1;
          }
          100% { 
            transform: scale(1);
            opacity: 1;
          }
        }
        @keyframes checkmarkDraw {
          0% { stroke-dashoffset: 24; }
          100% { stroke-dashoffset: 0; }
        }
        @keyframes crossDraw {
          0% { stroke-dashoffset: 17; }
          100% { stroke-dashoffset: 0; }
        }
        @keyframes bounceIn {
          0% { transform: scale(0); opacity: 0; }
          50% { transform: scale(1.2); }
          70% { transform: scale(0.9); }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes rippleOut {
          0% { 
            r: 0;
            opacity: 0.8;
          }
          100% { 
            r: 60;
            opacity: 0;
          }
        }
        @keyframes sustainedPulse {
          0%, 100% { 
            opacity: 0.6;
            transform: scale(1);
          }
          50% { 
            opacity: 0.8;
            transform: scale(1.05);
          }
        }
      `}</style>

      {/* Chamber Label */}
      {!hideLabel && (
        <div
          style={{
            fontSize: `${12 * scaleFactor}px`,
            fontWeight: 'bold',
            color: PALETTE.text,
            marginBottom: '5px',
            fontFamily: "'Roboto', 'Segoe UI', Arial, sans-serif",
          }}
        >
          Chamber {chamberIndex + 1}
        </div>
      )}

      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: `${24 * scaleFactor}px`,
        }}
      >
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${size} ${size}`}
          style={{
            maxWidth: `${size}px`,
            maxHeight: `${size}px`,
            transition: `all ${animationDuration}ms ease-in-out`,
          }}
          aria-label={ariaLabel}
          role="img"
        >
          {renderDefs()}

          {/* Outer container */}
          <circle
            cx={config.centerX}
            cy={config.centerY}
            r={config.radius + 15 * scaleFactor}
            fill={colors.outerFill}
            stroke={colors.outerStroke}
            strokeWidth={showFailedState ? 3 : resultStatus ? 2.5 : 2}
            filter={`url(#shadow-${chamberIndex})`}
            style={{
              transition: 'fill 0.3s ease, stroke 0.3s ease',
            }}
          />

          {/* Result pulse animation - enhanced with multiple ripples */}
          {resultStatus && colors.resultStroke && (
            <>
              {/* Initial burst ripples */}
              {animationPhase >= 1 && (
                <>
                  <circle
                    key={`ripple-1-${resultPulseKey}`}
                    cx={config.centerX}
                    cy={config.centerY}
                    r="0"
                    fill="none"
                    stroke={colors.resultStroke}
                    strokeWidth="6"
                    opacity="0"
                  >
                    <animate
                      attributeName="r"
                      values={`0;${config.radius + 40 * scaleFactor}`}
                      dur="0.8s"
                      fill="remove"
                    />
                    <animate
                      attributeName="opacity"
                      values="0.8;0.6;0"
                      dur="0.8s"
                      fill="remove"
                    />
                    <animate
                      attributeName="stroke-width"
                      values={`${6 * scaleFactor};${1 * scaleFactor}`}
                      dur="0.8s"
                      fill="remove"
                    />
                  </circle>
                  <circle
                    key={`ripple-2-${resultPulseKey}`}
                    cx={config.centerX}
                    cy={config.centerY}
                    r="0"
                    fill="none"
                    stroke={colors.resultStroke}
                    strokeWidth="4"
                    opacity="0"
                  >
                    <animate
                      attributeName="r"
                      values={`0;${config.radius + 30 * scaleFactor}`}
                      dur="0.6s"
                      begin="0.15s"
                      fill="remove"
                    />
                    <animate
                      attributeName="opacity"
                      values="0.6;0.4;0"
                      dur="0.6s"
                      begin="0.15s"
                      fill="remove"
                    />
                  </circle>
                  <circle
                    key={`ripple-3-${resultPulseKey}`}
                    cx={config.centerX}
                    cy={config.centerY}
                    r="0"
                    fill="none"
                    stroke={colors.resultStroke}
                    strokeWidth="3"
                    opacity="0"
                  >
                    <animate
                      attributeName="r"
                      values={`0;${config.radius + 20 * scaleFactor}`}
                      dur="0.5s"
                      begin="0.3s"
                      fill="remove"
                    />
                    <animate
                      attributeName="opacity"
                      values="0.5;0.3;0"
                      dur="0.5s"
                      begin="0.3s"
                      fill="remove"
                    />
                  </circle>
                </>
              )}
              
              {/* Sustained glow ring - only during phase 2 */}
              {animationPhase === 2 && resultStatus && (
                <circle
                  key={`sustained-glow-${resultPulseKey}`}
                  cx={config.centerX}
                  cy={config.centerY}
                  r={config.radius + 5 * scaleFactor}
                  fill="none"
                  stroke={colors.resultStroke}
                  strokeWidth={3 * scaleFactor}
                  opacity="0.4"
                  style={{
                    animation: 'sustainedPulse 2s ease-in-out infinite',
                    transformOrigin: `${config.centerX}px ${config.centerY}px`,
                  }}
                />
              )}
              
              {/* Inner glow effect - only during active phases */}
              {animationPhase >= 1 && (
                <circle
                  key={`inner-glow-${resultPulseKey}`}
                  cx={config.centerX}
                  cy={config.centerY}
                  r={config.radius * 0.6}
                  fill={colors.resultStroke}
                  opacity="0.08"
                >
                  {animationPhase === 1 && (
                    <>
                      <animate
                        attributeName="opacity"
                        values="0;0.15;0.08"
                        dur="0.6s"
                        fill="freeze"
                      />
                      <animate
                        attributeName="r"
                        values={`${config.radius * 0.3};${config.radius * 0.7};${config.radius * 0.6}`}
                        dur="0.6s"
                        fill="freeze"
                      />
                    </>
                  )}
                </circle>
              )}
            </>
          )}

          {/* Disabled state */}
          {!enabled && !failed && (
            <text
              x={config.centerX}
              y={config.centerY}
              fill={PALETTE.textSecondary}
              fontSize={14 * scaleFactor}
              fontWeight="bold"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              Disabled
            </text>
          )}

          {/* Failed state indicator */}
          {showFailedState && (
            <>
              <circle
                cx={config.centerX}
                cy={config.centerY - 25 * scaleFactor}
                r={35 * scaleFactor}
                fill={PALETTE.fail}
                opacity="0.15"
              >
                <animate
                  attributeName="r"
                  values={`${35 * scaleFactor};${42 * scaleFactor};${35 * scaleFactor}`}
                  dur="1.5s"
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="0.15;0.25;0.15"
                  dur="1.5s"
                  repeatCount="indefinite"
                />
              </circle>
              <text
                x={config.centerX}
                y={config.centerY - 25 * scaleFactor}
                fill={PALETTE.error}
                fontSize={16 * scaleFactor}
                fontWeight="bold"
                textAnchor="middle"
                dominantBaseline="middle"
                style={{
                  textShadow: '0 2px 4px rgba(0, 0, 0, 0.3)',
                  animation: 'pulse 1s ease-in-out infinite',
                }}
              >
                FAILED
              </text>
            </>
          )}

          {/* Background arc */}
          <path
            d={arcPaths.background}
            fill="none"
            stroke={showFailedState ? PALETTE.fail : '#D6EAFD'}
            strokeWidth={config.radius * 0.15}
            strokeLinecap="round"
            opacity={enabled ? 1 : 0.3}
          />

          {/* Tolerance zone */}
          {toleranceArc && (
            <path
              d={toleranceArc}
              fill="none"
              stroke={resultStatus === 'pass' ? PALETTE.passLight : '#E8F5E9'}
              strokeWidth={config.radius * 0.2}
              strokeLinecap="round"
              opacity="0.6"
            />
          )}

          {/* Target marker */}
          {showWarnings && !showFailedState && enabled && progressData.targetPos && (
            <circle
              cx={progressData.targetPos.x}
              cy={progressData.targetPos.y}
              r={5 * scaleFactor}
              fill="none"
              stroke={PALETTE.primary}
              strokeWidth={2 * scaleFactor}
              strokeDasharray="3 2"
              opacity="0.8"
            />
          )}

          {/* Threshold marker */}
          {!showFailedState && enabled && progressData.thresholdPos && (
            <circle
              cx={progressData.thresholdPos.x}
              cy={progressData.thresholdPos.y}
              r={5 * scaleFactor}
              fill="none"
              stroke={PALETTE.fail}
              strokeWidth={2 * scaleFactor}
              strokeDasharray="3 2"
              opacity="0.8"
            />
          )}

          {/* Tick marks */}
          <g opacity={enabled ? 1 : 0.3}>{ticks}</g>

          {/* Progress arc */}
          {enabled &&
            !showFailedState &&
            progressData.pressurePercentage > 0 &&
            progressData.pressureAngle !== config.startAngle && (
              <path
                d={arcPaths.progress}
                fill="none"
                stroke={`url(#gradient-${chamberIndex})`}
                strokeWidth={Math.max(8, config.radius * 0.15)}
                strokeLinecap="round"
              />
            )}

          {/* Error state arc */}
          {showFailedState && progressData.pressurePercentage >= 0 && (
            <path
              d={
                progressData.pressureAngle !== config.startAngle
                  ? arcPaths.progress
                  : describeArc(
                      config.centerX,
                      config.centerY,
                      config.radius,
                      config.startAngle,
                      config.startAngle + config.sweepAngle * 0.05
                    )
              }
              fill="none"
              stroke={PALETTE.fail}
              strokeWidth={Math.max(10, config.radius * 0.18)}
              strokeLinecap="round"
              opacity={0.8}
            />
          )}

          {/* Pressure indicator */}
          {progressData.pressurePercentage > 0 &&
            renderIndicator(progressData.pressurePos, showFailedState)}

          {/* Error indicator at start when pressure is 0 */}
          {showFailedState &&
            progressData.pressurePercentage <= 0 &&
            renderIndicator(
              polarToCartesian(config.centerX, config.centerY, config.radius, config.startAngle),
              true
            )}

          {/* Central display panel */}
          {(enabled || failed) && (
            <>
              <rect
                x={config.centerX - 42 * scaleFactor}
                y={config.centerY - 32 * scaleFactor}
                width={84 * scaleFactor}
                height={64 * scaleFactor}
                rx={7 * scaleFactor}
                fill="none"
                stroke={colors.panelStroke}
                strokeWidth={
                  (colors.resultStroke || pressureWarning || criticalPressure || showFailedState ? 3 : 2) *
                  scaleFactor
                }
                opacity="0.5"
              />

              <rect
                x={config.centerX - 40 * scaleFactor}
                y={config.centerY - 30 * scaleFactor}
                width={80 * scaleFactor}
                height={60 * scaleFactor}
                rx={6 * scaleFactor}
                fill={colors.innerPanelFill}
                stroke={colors.innerPanelStroke}
                strokeWidth={2 * scaleFactor}
                filter={`url(#shadow-${chamberIndex})`}
                style={{
                  transformOrigin: `${config.centerX}px ${config.centerY}px`,
                }}
              />

              {/* Warning icon */}
              {(pressureWarning || criticalPressure) && (
                <text
                  x={config.centerX - 40 * scaleFactor}
                  y={config.centerY - 22 * scaleFactor}
                  fill={criticalPressure ? PALETTE.critical : PALETTE.warning}
                  fontSize={12 * scaleFactor}
                  fontWeight="bold"
                >
                  ⚠
                </text>
              )}

              {/* Result icon - enhanced with draw animation */}
              {resultStatus && (
                <g
                  style={{
                    animation: animationPhase === 1 ? 'bounceIn 0.5s ease-out' : undefined,
                    transformOrigin: `${config.centerX + 40 * scaleFactor}px ${config.centerY - 22 * scaleFactor}px`,
                  }}
                >
                  {resultStatus === 'pass' ? (
                    <text
                      x={config.centerX + 40 * scaleFactor}
                      y={config.centerY - 22 * scaleFactor}
                      fill={PALETTE.pass}
                      fontSize={14 * scaleFactor}
                      fontWeight="bold"
                      style={{
                        filter: animationPhase >= 1 ? 'drop-shadow(0 0 4px rgba(46, 125, 50, 0.6))' : undefined,
                      }}
                    >
                      ✔
                    </text>
                  ) : (
                    <text
                      x={config.centerX + 40 * scaleFactor}
                      y={config.centerY - 22 * scaleFactor}
                      fill={PALETTE.fail}
                      fontSize={14 * scaleFactor}
                      fontWeight="bold"
                      style={{
                        filter: animationPhase >= 1 ? 'drop-shadow(0 0 4px rgba(198, 40, 40, 0.6))' : undefined,
                      }}
                    >
                      ✖
                    </text>
                  )}
                </g>
              )}

              {/* Result status text - enhanced with glow effect */}
              {resultStatus && (
                <text
                  x={config.centerX}
                  y={config.centerY - 18 * scaleFactor}
                  fill={colors.resultStroke ?? colors.pressure}
                  fontSize={13 * scaleFactor}
                  fontWeight="700"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  letterSpacing="2"
                  style={{
                    animation: animationPhase === 1 
                      ? 'passGlow 0.8s ease-out' 
                      : undefined,
                    filter: animationPhase >= 1 
                      ? `drop-shadow(0 0 6px ${
                          resultStatus === 'pass' 
                            ? 'rgba(46, 125, 50, 0.5)' 
                            : 'rgba(198, 40, 40, 0.5)'
                        })` 
                      : undefined,
                  }}
                >
                  {resultStatus.toUpperCase()}
                </text>
              )}

              {/* Pressure value */}
              <text
                x={config.centerX}
                y={centralValueY}
                fill={showFailedState ? PALETTE.fail : colors.pressure}
                fontSize={24 * scaleFactor}
                fontWeight="bold"
                textAnchor="middle"
                dominantBaseline="middle"
                style={{
                  textShadow: showFailedState 
                    ? '0 1px 3px rgba(244, 67, 54, 0.4)' 
                    : animationPhase >= 1
                    ? resultStatus === 'pass'
                      ? '0 0 8px rgba(46, 125, 50, 0.4)'
                      : resultStatus === 'fail'
                      ? '0 0 8px rgba(198, 40, 40, 0.4)'
                      : undefined
                    : undefined,
                  transition: 'text-shadow 0.3s ease',
                }}
              >
                {Math.round(animatedPressure)}
              </text>

              {/* Unit label */}
              <text
                x={config.centerX}
                y={unitLabelY}
                fill={showFailedState ? PALETTE.fail : colors.pressure}
                fontSize={12 * scaleFactor}
                fontWeight="600"
                textAnchor="middle"
                dominantBaseline="middle"
              >
                mbar
              </text>
            </>
          )}
        </svg>

        {/* Stat chips */}
        {statChips.length > 0 && (
          <div
            style={{
              minWidth: `${140 * scaleFactor}px`,
              display: 'flex',
              flexDirection: 'column',
              gap: `${8 * scaleFactor}px`,
              padding: `${12 * scaleFactor}px`,
              backgroundColor: PALETTE.white,
              border: `1px solid ${PALETTE.neutralBorder}`,
              borderRadius: `${18 * scaleFactor}px`,
              boxShadow: '0 4px 16px rgba(0, 0, 0, 0.08), 0 2px 8px rgba(0, 0, 0, 0.04)',
              marginTop: `${20 * scaleFactor}px`,
              marginLeft: `-${30 * scaleFactor}px`,
            }}
          >
            {statChips.map((chip) => (
              <div
                key={chip.key}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  padding: `${10 * scaleFactor}px ${12 * scaleFactor}px`,
                  borderRadius: `${14 * scaleFactor}px`,
                  background: chip.background,
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.06), 0 1px 3px rgba(0, 0, 0, 0.04)',
                  border: `2px solid ${chip.borderColor}`,
                  transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                <span
                  style={{
                    fontSize: `${11 * scaleFactor}px`,
                    fontWeight: 600,
                    color: chip.labelColor,
                    letterSpacing: '0.5px',
                    marginBottom: `${4 * scaleFactor}px`,
                    textTransform: 'uppercase',
                    opacity: 0.85,
                  }}
                >
                  {chip.label}
                </span>
                <span
                  style={{
                    fontSize: `${20 * scaleFactor}px`,
                    fontWeight: 800,
                    color: chip.valueColor,
                    letterSpacing: '0.3px',
                    lineHeight: 1.2,
                  }}
                >
                  {chip.value}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
})

export default ChamberGauge