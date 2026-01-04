import { useMemo, useEffect, useState, useRef } from 'react'
import { colors } from '../../lib/colors'

interface WarningState {
  pressureWarning: boolean
  criticalPressure: boolean
}

interface ChamberGaugeProps {
  chamberIndex: number
  currentPressure: number // in mbar (0-500)
  targetPressure?: number | null // in mbar
  thresholdPressure?: number | null // in mbar
  enabled: boolean
  animationDuration?: number
  onWarningStateChange?: (warningState: WarningState) => void
  tolerance?: number | null // in mbar
  failed?: boolean
  size?: number
  result?: boolean | null
  showWarnings?: boolean
}

const MAX_PRESSURE = 500 // mbar
const GAUGE_SIZE = 280

const palette = {
  neutralBorder: '#DDE3EA',
  neutralFill: '#F7FAFC',
  primary: '#2196F3',
  warning: '#FF9800',
  critical: '#F44336',
  pass: '#2E7D32',
  fail: '#C62828',
  disabledBorder: colors.border,
  disabledFill: '#F5F5F5',
}
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3)

export function ChamberGauge({
  chamberIndex,
  currentPressure,
  targetPressure,
  thresholdPressure,
  enabled,
  animationDuration = 300,
  onWarningStateChange,
  tolerance = 0,
  failed = false,
  size = GAUGE_SIZE,
  result = null,
  showWarnings = true,
}: ChamberGaugeProps) {
  // Warning states
  const [pressureWarning, setPressureWarning] = useState(false)
  const [criticalPressure, setCriticalPressure] = useState(false)
  const [resultStatus, setResultStatus] = useState<'pass' | 'fail' | null>(result === true ? 'pass' : result === false ? 'fail' : null)
  const [resultPulseKey, setResultPulseKey] = useState(0)
  const [animatedPressure, setAnimatedPressure] = useState(currentPressure)

  const pressureAnimationFrame = useRef<number | null>(null)
  const animatedPressureRef = useRef(currentPressure)
  const resultResetTimeout = useRef<number | null>(null)
  const previousResultRef = useRef<boolean | null>(null)

  useEffect(() => {
    animatedPressureRef.current = animatedPressure
  }, [animatedPressure])

  useEffect(() => {
    if (!enabled) {
      if (pressureAnimationFrame.current !== null) {
        cancelAnimationFrame(pressureAnimationFrame.current)
        pressureAnimationFrame.current = null
      }
      setAnimatedPressure(currentPressure)
      animatedPressureRef.current = currentPressure
      return
    }

    const from = animatedPressureRef.current
    const to = currentPressure

    if (Math.abs(to - from) < 0.01) {
      return
    }

    const duration = Math.max(180, animationDuration * 1.4)
    const start = performance.now()

    if (pressureAnimationFrame.current !== null) {
      cancelAnimationFrame(pressureAnimationFrame.current)
    }

    const animate = (now: number) => {
      const elapsed = now - start
      const progress = Math.min(1, elapsed / duration)
      const eased = easeOutCubic(progress)
      const value = from + (to - from) * eased

      setAnimatedPressure(value)
      animatedPressureRef.current = value

      if (progress < 1) {
        pressureAnimationFrame.current = requestAnimationFrame(animate)
      } else {
        pressureAnimationFrame.current = null
      }
    }

    pressureAnimationFrame.current = requestAnimationFrame(animate)

    return () => {
      if (pressureAnimationFrame.current !== null) {
        cancelAnimationFrame(pressureAnimationFrame.current)
        pressureAnimationFrame.current = null
      }
    }
  }, [currentPressure, enabled, animationDuration])

  const hasTargetPressure = typeof targetPressure === 'number' && !isNaN(targetPressure)
  const hasThresholdPressure = typeof thresholdPressure === 'number' && !isNaN(thresholdPressure)
  const effectiveTolerance = typeof tolerance === 'number' && !isNaN(tolerance) ? tolerance : null

  const targetPressureValue = hasTargetPressure ? targetPressure as number : null
  const thresholdPressureValue = hasThresholdPressure ? thresholdPressure as number : null
  const targetPressureDisplay = targetPressureValue !== null ? targetPressureValue.toFixed(0) : '--'
  const thresholdPressureDisplay = thresholdPressureValue !== null ? thresholdPressureValue.toFixed(0) : '--'

  // Check for warnings (only when enabled)
  useEffect(() => {
    if (!enabled) {
      if (pressureWarning) setPressureWarning(false)
      if (criticalPressure) setCriticalPressure(false)
      return
    }

    if (!showWarnings) {
      return
    }

    const newPressureWarning = targetPressureValue !== null ? animatedPressure > targetPressureValue * 1.1 : false
    const newCriticalPressure = animatedPressure > MAX_PRESSURE * 0.95

    if (newPressureWarning !== pressureWarning) {
      setPressureWarning(newPressureWarning)
    }

    if (newCriticalPressure !== criticalPressure) {
      setCriticalPressure(newCriticalPressure)
    }
  }, [enabled, animatedPressure, targetPressureValue, showWarnings, pressureWarning, criticalPressure])

  // Notify parent of warning state changes
  useEffect(() => {
    if (onWarningStateChange) {
      onWarningStateChange({
        pressureWarning,
        criticalPressure,
      })
    }
  }, [pressureWarning, criticalPressure, onWarningStateChange])

  const normalizedResult: boolean | null = failed ? false : (result ?? null)

  // Track result transitions to trigger pass/fail animations
  useEffect(() => {
    const previous = previousResultRef.current
    if (normalizedResult === previous) {
      return
    }

    previousResultRef.current = normalizedResult

    if (normalizedResult === true) {
      setResultStatus('pass')
      setResultPulseKey((key) => key + 1)
    } else if (normalizedResult === false) {
      setResultStatus('fail')
      setResultPulseKey((key) => key + 1)
    } else {
      setResultStatus(null)
    }
  }, [normalizedResult])

  useEffect(() => {
    if (resultStatus === 'pass' || resultStatus === 'fail') {
      if (resultResetTimeout.current !== null) {
        window.clearTimeout(resultResetTimeout.current)
      }

      resultResetTimeout.current = window.setTimeout(() => {
        setResultStatus(null)
      }, 5000)

      return () => {
        if (resultResetTimeout.current !== null) {
          window.clearTimeout(resultResetTimeout.current)
          resultResetTimeout.current = null
        }
      }
    }

    if (resultResetTimeout.current !== null) {
      window.clearTimeout(resultResetTimeout.current)
      resultResetTimeout.current = null
    }

    return () => {
      if (resultResetTimeout.current !== null) {
        window.clearTimeout(resultResetTimeout.current)
        resultResetTimeout.current = null
      }
    }
  }, [resultStatus])

  // Gauge configuration - using useMemo for performance
  const scaleFactor = size / GAUGE_SIZE

  const config = useMemo(() => ({
    radius: 110 * scaleFactor,
    innerRadius: 90 * scaleFactor,
    centerX: size / 2,
    centerY: size / 2,
    startAngle: 225, // Degrees (bottom-left)
    endAngle: -45,   // Degrees (bottom-right)
    sweepAngle: 270, // Total sweep angle
    maxPressure: MAX_PRESSURE,
    pressureTickCount: 10, // More granular pressure ticks (0, 50, 100, ..., 500)
    pressureLabelStep: 50,
  }), [size, scaleFactor])

  const chipIconSize = 20 * scaleFactor
  const iconStrokeWidth = 2 * scaleFactor

  const chipIcons = {
    target: (
      <svg width={chipIconSize} height={chipIconSize} viewBox="0 0 24 24" fill="none" stroke="#1976D2" strokeWidth={iconStrokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="7.5" />
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
        <circle cx="12" cy="12" r="2" fill="#1976D2" stroke="none" />
      </svg>
    ),
    threshold: (
      <svg width={chipIconSize} height={chipIconSize} viewBox="0 0 24 24" fill="none" stroke="#F57C00" strokeWidth={iconStrokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 18h12" />
        <path d="M12 6v8" />
        <polyline points="8 10 12 6 16 10" />
        <circle cx="12" cy="18" r="1.8" fill="#F57C00" stroke="none" />
      </svg>
    ),
    pass: (
      <svg width={chipIconSize} height={chipIconSize} viewBox="0 0 24 24" fill="none" stroke={palette.pass} strokeWidth={iconStrokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8" />
        <polyline points="8.5 12.5 11 15 15.5 9.5" />
      </svg>
    ),
    fail: (
      <svg width={chipIconSize} height={chipIconSize} viewBox="0 0 24 24" fill="none" stroke={palette.fail} strokeWidth={iconStrokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8" />
        <line x1="9" y1="9" x2="15" y2="15" />
        <line x1="15" y1="9" x2="9" y2="15" />
      </svg>
    ),
  }

  // Helper function - standalone to avoid circular dependency
  const polarToCartesian = useMemo(() => {
    return (centerX: number, centerY: number, radius: number, angleInDegrees: number) => {
      const angleInRadians = (angleInDegrees - 90) * Math.PI / 180.0
      return {
        x: centerX + (radius * Math.cos(angleInRadians)),
        y: centerY + (radius * Math.sin(angleInRadians))
      }
    }
  }, [])

  // Helper functions - wrapped in useMemo
  const helpers = useMemo(() => ({
    // Create SVG arc path
    describeArc: (x: number, y: number, radius: number, startAngle: number, endAngle: number) => {
      // Ensure angles are valid numbers
      if (isNaN(startAngle) || isNaN(endAngle) || !isFinite(startAngle) || !isFinite(endAngle)) {
        return "M 0 0" // Return a minimal valid path if angles are invalid
      }
      
      // Normalize angles to ensure proper arc rendering
      // If start and end are the same or very close, add a small offset to make it visible
      let normalizedEndAngle = endAngle
      if (Math.abs(endAngle - startAngle) < 0.1) {
        // If angles are too close, ensure at least a small visible arc
        normalizedEndAngle = startAngle + 0.5
      }
      
      const start = polarToCartesian(x, y, radius, normalizedEndAngle)
      const end = polarToCartesian(x, y, radius, startAngle)
      
      // Ensure coordinates are valid
      if (isNaN(start.x) || isNaN(start.y) || isNaN(end.x) || isNaN(end.y)) {
        return "M 0 0"
      }
      
      const angleDiff = normalizedEndAngle - startAngle
      const largeArcFlag = angleDiff <= 180 && angleDiff >= -180 ? "0" : "1"

      return [
        "M", start.x, start.y,
        "A", radius, radius, 0, largeArcFlag, 0, end.x, end.y
      ].join(" ")
    }
  }), [polarToCartesian])

  // Calculate progress values and angles
  const progressData = useMemo(() => {
    const zeroAngle = config.startAngle

    const baseState = {
      pressurePercentage: 0,
      pressureAngle: zeroAngle,
      targetPressureAngle: null as number | null,
      thresholdAngle: null as number | null,
      pressureIndicatorPos: polarToCartesian(config.centerX, config.centerY, config.radius, zeroAngle),
      targetPressurePos: null as { x: number; y: number } | null,
      thresholdPos: null as { x: number; y: number } | null,
    }

    if (!enabled) {
      return baseState
    }

    const pressurePercentage = config.maxPressure > 0
      ? Math.min(1, Math.max(0, animatedPressure / config.maxPressure))
      : 0

    const targetPressurePercentage = targetPressureValue !== null && config.maxPressure > 0
      ? Math.min(1, Math.max(0, targetPressureValue / config.maxPressure))
      : null

    const thresholdPercentage = thresholdPressureValue !== null && config.maxPressure > 0
      ? Math.min(1, Math.max(0, thresholdPressureValue / config.maxPressure))
      : null

    const pressureAngle = config.startAngle + (config.sweepAngle * pressurePercentage)
    const targetPressureAngle = targetPressurePercentage !== null
      ? config.startAngle + (config.sweepAngle * targetPressurePercentage)
      : null
    const thresholdAngle = thresholdPercentage !== null
      ? config.startAngle + (config.sweepAngle * thresholdPercentage)
      : null

    return {
      pressurePercentage,
      pressureAngle,
      targetPressureAngle,
      thresholdAngle,
      pressureIndicatorPos: polarToCartesian(config.centerX, config.centerY, config.radius, pressureAngle),
      targetPressurePos: targetPressureAngle !== null
        ? polarToCartesian(config.centerX, config.centerY, config.radius, targetPressureAngle)
        : null,
      thresholdPos: thresholdAngle !== null
        ? polarToCartesian(config.centerX, config.centerY, config.radius, thresholdAngle)
        : null,
    }
  }, [enabled, animatedPressure, targetPressureValue, thresholdPressureValue, config, polarToCartesian])

  // Generate background and progress arcs
  const arcPaths = useMemo(() => ({
    pressureArcBackground: helpers.describeArc(
      config.centerX,
      config.centerY,
      config.radius,
      config.startAngle,
      config.startAngle + config.sweepAngle
    ),
    pressureArcProgress: helpers.describeArc(
      config.centerX,
      config.centerY,
      config.radius,
      config.startAngle,
      progressData.pressureAngle
    )
  }), [config, helpers, progressData.pressureAngle])

  // Create tick marks and labels
  const pressureTicks = useMemo(() => {
    const ticks: JSX.Element[] = []

    const max = config.maxPressure
    const tickCount = config.pressureTickCount
    const labelStep = config.pressureLabelStep

    if (!max || max <= 0 || !tickCount || tickCount <= 0 || !labelStep || labelStep <= 0) {
      return ticks
    }

    const tickValueStep = max / tickCount

    for (let i = 0; i <= tickCount; i++) {
      const value = tickValueStep * i
      const angle = config.startAngle + (config.sweepAngle * (i / tickCount))
      const isMajor = Math.abs(value % labelStep) < 0.01 || i === 0 || i === tickCount

      const outerPoint = polarToCartesian(
        config.centerX,
        config.centerY,
        config.radius,
        angle
      )

      const innerPoint = polarToCartesian(
        config.centerX,
        config.centerY,
        config.radius - (isMajor ? 12 : 8) * scaleFactor,
        angle
      )

      ticks.push(
        <line
          key={`pressure-tick-${i}`}
          x1={innerPoint.x}
          y1={innerPoint.y}
          x2={outerPoint.x}
          y2={outerPoint.y}
          stroke={failed ? colors.error : palette.primary}
          strokeWidth={isMajor ? 2 : 1}
          opacity={isMajor ? 1 : 0.7}
        />
      )

      if (isMajor) {
        const labelPoint = polarToCartesian(
          config.centerX,
          config.centerY,
          config.radius - 18 * scaleFactor,
          angle
        )

        ticks.push(
          <text
            key={`pressure-label-${i}`}
            x={labelPoint.x}
            y={labelPoint.y}
            fill={failed ? colors.error : palette.primary}
            fontSize={10 * scaleFactor}
            fontWeight="600"
            fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {value.toFixed(0)}
          </text>
        )
      }
    }

    return ticks
  }, [config, polarToCartesian, failed, scaleFactor])

  // Determine colors based on warnings and state
  const pressureColor = resultStatus === 'pass'
    ? palette.pass
    : (failed || resultStatus === 'fail')
      ? palette.fail
      : criticalPressure
        ? palette.critical
        : pressureWarning
          ? palette.warning
          : palette.primary

  const resultStrokeColor = resultStatus === 'pass'
    ? palette.pass
    : resultStatus === 'fail'
      ? palette.fail
      : null

  const outerStrokeColor = resultStrokeColor
    ?? (failed ? palette.fail : (!enabled ? palette.disabledBorder : palette.neutralBorder))

  const outerFillColor = failed
    ? '#FFE6E6'
    : (!enabled
        ? palette.disabledFill
        : resultStatus === 'pass'
          ? '#E3F6EA'
          : resultStatus === 'fail'
            ? '#FDECEF'
            : palette.neutralFill)

  const panelStrokeColor = resultStrokeColor ?? ((pressureWarning || criticalPressure || failed) ? palette.warning : palette.neutralBorder)
  const innerPanelStrokeColor = resultStrokeColor ?? ((pressureWarning || criticalPressure || failed) ? palette.warning : '#C5CED6')
  const innerPanelFill = resultStatus === 'pass'
    ? '#F3FBF6'
    : resultStatus === 'fail'
      ? '#FFF2F4'
      : 'white'

  const statChips: Array<{ key: string; label: string; value: string; icon: JSX.Element; background?: string; textColor?: string; labelColor?: string; valueColor?: string }> = []
  if (enabled && targetPressureValue !== null) {
    statChips.push({
      key: 'target',
      icon: chipIcons.target,
      label: 'Target',
      value: `${targetPressureDisplay} mbar`,
      background: 'linear-gradient(135deg, #E3F2FD 0%, #BBDEFB 100%)',
      textColor: palette.primary,
      labelColor: '#1976D2',
      valueColor: '#0D47A1',
    })
  }
  if (enabled && thresholdPressureValue !== null) {
    statChips.push({
      key: 'threshold',
      icon: chipIcons.threshold,
      label: 'Threshold',
      value: `${thresholdPressureDisplay} mbar`,
      background: 'linear-gradient(135deg, #FFF3E0 0%, #FFE0B2 100%)',
      textColor: palette.warning,
      labelColor: '#F57C00',
      valueColor: '#E65100',
    })
  }
  if (resultStatus) {
    statChips.push({
      key: 'status',
      icon: resultStatus === 'pass' ? chipIcons.pass : chipIcons.fail,
      label: 'Status',
      value: resultStatus === 'pass' ? 'PASS' : 'FAIL',
      background: resultStatus === 'pass' ? '#C8E6C9' : '#FFCDD2',
      textColor: resultStatus === 'pass' ? palette.pass : palette.fail,
    })
  }

  const accessibleStatusParts: string[] = [`${Math.round(animatedPressure)} mbar`]
  if (enabled && targetPressureValue !== null) accessibleStatusParts.push(`target ${targetPressureDisplay} mbar`)
  if (enabled && thresholdPressureValue !== null) accessibleStatusParts.push(`threshold ${thresholdPressureDisplay} mbar`)
  if (pressureWarning) accessibleStatusParts.push('pressure warning')
  if (criticalPressure) accessibleStatusParts.push('critical pressure')
  if (!enabled) accessibleStatusParts.push('disabled')
  if (resultStatus === 'pass') accessibleStatusParts.push('result pass')
  if (resultStatus === 'fail' || failed) accessibleStatusParts.push('result fail')
  if (accessibleStatusParts.length === 1 && enabled) {
    accessibleStatusParts.push('status nominal')
  }
  const ariaLabel = `Chamber ${chamberIndex + 1} gauge ${accessibleStatusParts.join(', ')}`

  const iconOffset = 40 * scaleFactor
  const panelIconY = config.centerY - 22 * scaleFactor
  const warningIconFill = criticalPressure ? palette.critical : palette.warning
  const resultIconFill = resultStatus === 'pass' ? palette.pass : palette.fail
  const centralValueY = resultStatus ? config.centerY + 6 * scaleFactor : config.centerY
  const unitLabelY = centralValueY + 20 * scaleFactor
  // const deltaLabelY = unitLabelY + 12 * scaleFactor // Reserved for future use

  // Tolerance zone arc
  const toleranceArc = useMemo(() => {
    if (failed || !enabled || effectiveTolerance === null || effectiveTolerance <= 0 || targetPressureValue === null) {
      return null
    }

    const toleranceStart = Math.max(0, targetPressureValue - effectiveTolerance)
    const toleranceEnd = Math.min(MAX_PRESSURE, targetPressureValue + effectiveTolerance)
    const toleranceStartPercentage = toleranceStart / config.maxPressure
    const toleranceEndPercentage = toleranceEnd / config.maxPressure

    const toleranceStartAngle = config.startAngle + (config.sweepAngle * toleranceStartPercentage)
    const toleranceEndAngle = config.startAngle + (config.sweepAngle * toleranceEndPercentage)

    return helpers.describeArc(
      config.centerX,
      config.centerY,
      config.radius,
      toleranceStartAngle,
      toleranceEndAngle
    )
  }, [targetPressureValue, effectiveTolerance, config, helpers, failed, enabled])

  // SVG defs for filters and gradients
  const svgDefs = useMemo(() => (
    <defs>
      <filter id={`shadow-${chamberIndex}`} x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="3" stdDeviation="5" floodColor="rgba(0, 0, 0, 0.15)" />
      </filter>

      <filter id={`glow-blue-${chamberIndex}`}>
        <feGaussianBlur stdDeviation="3" result="blur" />
        <feFlood floodColor={pressureColor} floodOpacity="0.8" result="glow" />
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

      <linearGradient id={`pressureGradient-${chamberIndex}`} gradientTransform="rotate(90)">
        <stop offset="0%" stopColor={criticalPressure ? "#D32F2F" : (pressureWarning ? "#F57C00" : "#1565C0")} stopOpacity="0.95" />
        <stop offset="100%" stopColor={criticalPressure ? "#F44336" : (pressureWarning ? "#FF9800" : "#42A5F5")} stopOpacity="0.95" />
      </linearGradient>
      
      <pattern id={`subtlePattern-${chamberIndex}`} patternUnits="userSpaceOnUse" width="100" height="100" patternTransform="scale(0.5)">
        <rect width="100" height="100" fill="#FFFFFF"/>
        <circle cx="50" cy="50" r="40" fill="#F9F9F9"/>
      </pattern>
    </defs>
  ), [chamberIndex, pressureColor, criticalPressure, pressureWarning])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.7; }
        }
      `}</style>
      {/* Chamber Label */}
      <div style={{
        fontSize: `${12 * scaleFactor}px`,
        fontWeight: 'bold',
        color: colors.text,
        marginBottom: '5px',
        fontFamily: "'Roboto', 'Segoe UI', Arial, sans-serif"
      }}>
        Chamber {chamberIndex + 1}
      </div>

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
            transition: `all ${animationDuration}ms ease-in-out`
          }}
          aria-label={ariaLabel}
          role="img"
        >
          {svgDefs}

          {/* Outer container circle with shadow and subtle texture */}
          <circle
            cx={config.centerX}
            cy={config.centerY}
            r={config.radius + 15 * scaleFactor}
            fill={outerFillColor}
            stroke={outerStrokeColor}
            strokeWidth={failed ? 3 : 2}
            filter={`url(#shadow-${chamberIndex})`}
          />

          {resultStatus && resultStrokeColor && (
            <circle
              key={`result-pulse-${resultPulseKey}`}
              cx={config.centerX}
              cy={config.centerY}
              r={config.radius * 0.8}
              fill="none"
              stroke={resultStrokeColor}
              strokeWidth={4 * scaleFactor}
              opacity="0.6"
            >
              <animate
                attributeName="r"
                from={`${config.radius * 0.8}`}
                to={`${config.radius + 30 * scaleFactor}`}
                dur="5s"
                fill="freeze"
              />
              <animate
                attributeName="opacity"
                from="0.6"
                to="0"
                dur="5s"
                fill="freeze"
              />
            </circle>
          )}

          {/* Disabled state text - only show if not failed (failed state takes priority) */}
          {!enabled && !failed && (
            <text
              x={config.centerX}
              y={config.centerY}
              fill={colors.textSecondary}
              fontSize={14 * scaleFactor}
              fontWeight="bold"
              textAnchor="middle"
              dominantBaseline="middle"
              fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
            >
              Disabled
            </text>
          )}

          {/* Failed state text - shown when failed prop is true (during ANY test phase: FILLING, REGULATING, STABILIZING, TESTING, etc.) */}
          {/* Show error visuals even if chamber is disabled - failure takes priority */}
          {failed && (
            <>
              {/* Pulsing red circle behind FAILED text for emphasis */}
              <circle
                cx={config.centerX}
                cy={config.centerY - 25 * scaleFactor}
                r={35 * scaleFactor}
                fill={palette.fail}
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
                fill={colors.error}
                fontSize={16 * scaleFactor}
                fontWeight="bold"
                textAnchor="middle"
                dominantBaseline="middle"
                fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
                style={{ 
                  textShadow: '0 2px 4px rgba(0, 0, 0, 0.3)',
                  animation: 'pulse 1s ease-in-out infinite'
                }}
              >
                FAILED
              </text>
            </>
          )}

          <path
            d={arcPaths.pressureArcBackground}
            fill="none"
            stroke={failed ? palette.fail : '#D6EAFD'}
            strokeWidth={config.radius * 0.15}
            strokeLinecap="round"
            opacity={enabled ? 1 : 0.3}
          />

          {/* Tolerance zone background (light green) */}
          {toleranceArc && (
            <path
              d={toleranceArc}
              fill="none"
              stroke={resultStatus === 'pass' ? '#C8E6C9' : '#E8F5E9'}
              strokeWidth={config.radius * 0.2}
              strokeLinecap="round"
              opacity="0.6"
            />
          )}

          {/* Target markers */}
          {showWarnings && !failed && enabled && progressData.targetPressurePos && (
            <circle
              cx={progressData.targetPressurePos.x}
              cy={progressData.targetPressurePos.y}
              r={5 * scaleFactor}
              fill="none"
              stroke={palette.primary}
              strokeWidth={2 * scaleFactor}
              strokeDasharray="3 2"
              opacity="0.8"
            />
          )}

          {/* Threshold marker (red circle) */}
          {!failed && enabled && progressData.thresholdPos && (
            <circle
              cx={progressData.thresholdPos.x}
              cy={progressData.thresholdPos.y}
              r={5 * scaleFactor}
              fill="none"
              stroke={palette.fail}
              strokeWidth={2 * scaleFactor}
              strokeDasharray="3 2"
              opacity="0.8"
            />
          )}

          {/* Tick marks */}
          <g opacity={enabled ? 1 : 0.3}>
            {pressureTicks}
          </g>

          {/* Progress arcs with gradients - hide when failed to show error state clearly */}
          {enabled && !failed && (
            <>
              {/* Pressure progress arc */}
              {!isNaN(progressData.pressurePercentage) && progressData.pressurePercentage >= 0 && progressData.pressureAngle !== config.startAngle && (
                <path
                  d={arcPaths.pressureArcProgress}
                  fill="none"
                  stroke={`url(#pressureGradient-${chamberIndex})`}
                  strokeWidth={Math.max(8, config.radius * 0.15)}
                  strokeLinecap="round"
                  opacity={progressData.pressurePercentage > 0 ? 1 : 0.5}
                  style={{ 
                    transition: `opacity ${animationDuration}ms ease-in-out`
                  }}
                />
              )}
            </>
          )}
          
          {/* Error state progress arc - red when failed (shown in ANY phase when result === false) */}
          {/* Show error arc even if chamber appears disabled - failure takes priority */}
          {failed && (
            <>
              {/* Red error arc showing failed state - show even if pressure is 0 or low */}
              {!isNaN(progressData.pressurePercentage) && progressData.pressurePercentage >= 0 && (
                <>
                  {/* Show error arc based on current pressure, or minimum arc if pressure is 0 */}
                  {progressData.pressureAngle !== config.startAngle ? (
                    <path
                      d={arcPaths.pressureArcProgress}
                      fill="none"
                      stroke={palette.fail}
                      strokeWidth={Math.max(10, config.radius * 0.18)}
                      strokeLinecap="round"
                      opacity={0.8}
                      style={{ 
                        transition: `opacity ${animationDuration}ms ease-in-out`
                      }}
                    />
                  ) : (
                    /* Show minimum error indicator arc when pressure is 0 but failed */
                    <path
                      d={helpers.describeArc(
                        config.centerX,
                        config.centerY,
                        config.radius,
                        config.startAngle,
                        config.startAngle + (config.sweepAngle * 0.05)
                      )}
                      fill="none"
                      stroke={palette.fail}
                      strokeWidth={Math.max(10, config.radius * 0.18)}
                      strokeLinecap="round"
                      opacity={0.8}
                    />
                  )}
                </>
              )}
            </>
          )}

          {/* Moving indicators with glow effect - show red pulsing indicator when failed */}
          {/* Show error indicator even if chamber appears disabled - failure takes priority */}
          {!isNaN(progressData.pressurePercentage) && progressData.pressurePercentage > 0 && (
            <>
              {failed ? (
                <>
                  {/* Failed state - red pulsing indicator */}
                  <circle
                    cx={progressData.pressureIndicatorPos.x}
                    cy={progressData.pressureIndicatorPos.y}
                    r={12 * scaleFactor}
                    fill={palette.fail}
                    opacity="0.4"
                  />
                  <circle
                    cx={progressData.pressureIndicatorPos.x}
                    cy={progressData.pressureIndicatorPos.y}
                    r={8 * scaleFactor}
                    fill={palette.fail}
                    filter={`url(#pulse-${chamberIndex})`}
                  >
                    <animate
                      attributeName="r"
                      values={`${8 * scaleFactor};${12 * scaleFactor};${8 * scaleFactor}`}
                      dur="1s"
                      repeatCount="indefinite"
                    />
                  </circle>
                </>
              ) : (
                <>
                  {/* Normal state indicator */}
                  <circle
                    cx={progressData.pressureIndicatorPos.x}
                    cy={progressData.pressureIndicatorPos.y}
                    r={8 * scaleFactor}
                    fill={pressureColor}
                    opacity="0.3"
                  />
                  <circle
                    cx={progressData.pressureIndicatorPos.x}
                    cy={progressData.pressureIndicatorPos.y}
                    r={6 * scaleFactor}
                    fill={pressureColor}
                    filter={(criticalPressure || pressureWarning) ? `url(#pulse-${chamberIndex})` : `url(#glow-blue-${chamberIndex})`}
                  >
                    {(criticalPressure || pressureWarning) && (
                      <animate
                        attributeName="r"
                        values={`${6 * scaleFactor};${8 * scaleFactor};${6 * scaleFactor}`}
                        dur="0.8s"
                        repeatCount="indefinite"
                      />
                    )}
                  </circle>
                </>
              )}
            </>
          )}
          
          {/* Error indicator when failed but pressure is 0 or very low (e.g., during FILLING phase failure) */}
          {/* Show error indicator even if chamber appears disabled - failure takes priority */}
          {failed && (!isNaN(progressData.pressurePercentage) && progressData.pressurePercentage <= 0 || isNaN(progressData.pressurePercentage)) && (
            <>
              {/* Static red error indicator at start of arc when pressure is 0 */}
              {(() => {
                const errorIndicatorPos = polarToCartesian(
                  config.centerX,
                  config.centerY,
                  config.radius,
                  config.startAngle
                )
                return (
                  <>
                    <circle
                      cx={errorIndicatorPos.x}
                      cy={errorIndicatorPos.y}
                      r={12 * scaleFactor}
                      fill={palette.fail}
                      opacity="0.4"
                    />
                    <circle
                      cx={errorIndicatorPos.x}
                      cy={errorIndicatorPos.y}
                      r={8 * scaleFactor}
                      fill={palette.fail}
                      filter={`url(#pulse-${chamberIndex})`}
                    >
                      <animate
                        attributeName="r"
                        values={`${8 * scaleFactor};${12 * scaleFactor};${8 * scaleFactor}`}
                        dur="1s"
                        repeatCount="indefinite"
                      />
                    </circle>
                  </>
                )
              })()}
            </>
          )}

          {/* Enhanced central display panel - show even when failed to display error state */}
          {(enabled || failed) && (
            <>
              <rect
                x={config.centerX - 42 * scaleFactor}
                y={config.centerY - 32 * scaleFactor}
                width={84 * scaleFactor}
                height={64 * scaleFactor}
                rx={7 * scaleFactor}
                ry={7 * scaleFactor}
                fill="none"
                stroke={panelStrokeColor}
                strokeWidth={(resultStrokeColor || pressureWarning || criticalPressure || failed) ? 3 * scaleFactor : 2 * scaleFactor}
                opacity="0.5"
              />
              
              <rect
                x={config.centerX - 40 * scaleFactor}
                y={config.centerY - 30 * scaleFactor}
                width={80 * scaleFactor}
                height={60 * scaleFactor}
                rx={6 * scaleFactor}
                ry={6 * scaleFactor}
                fill={innerPanelFill}
                stroke={innerPanelStrokeColor}
                strokeWidth={2 * scaleFactor}
                filter={`url(#shadow-${chamberIndex})`}
              />
              {(pressureWarning || criticalPressure) && (
                <text
                  x={config.centerX - iconOffset}
                  y={panelIconY}
                  fill={warningIconFill}
                  fontSize={12 * scaleFactor}
                  fontWeight="bold"
                >
                  ⚠
                </text>
              )}

              {resultStatus && (
                <text
                  x={config.centerX + iconOffset}
                  y={panelIconY}
                  fill={resultIconFill}
                  fontSize={12 * scaleFactor}
                  fontWeight="bold"
                >
                  {resultStatus === 'pass' ? '✔' : '✖'}
                </text>
              )}

              {/* Only show resultStatus text if not in failed state (failed state shows "FAILED" separately) */}
              {resultStatus && !failed && (
                <text
                  x={config.centerX}
                  y={config.centerY - 18 * scaleFactor}
                  fill={resultStrokeColor ?? pressureColor}
                  fontSize={12 * scaleFactor}
                  fontWeight="700"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
                  letterSpacing="2"
                >
                  {resultStatus === 'pass' ? 'PASS' : 'FAIL'}
                </text>
              )}

              {/* Current pressure value - show in red when failed */}
              <text
                x={config.centerX}
                y={centralValueY}
                fill={failed ? palette.fail : pressureColor}
                fontSize={24 * scaleFactor}
                fontWeight="bold"
                textAnchor="middle"
                dominantBaseline="middle"
                fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
                style={failed ? { 
                  textShadow: '0 1px 3px rgba(244, 67, 54, 0.4)',
                } : undefined}
              >
                {Math.round(animatedPressure)}
              </text>
              <text
                x={config.centerX}
                y={unitLabelY}
                fill={failed ? palette.fail : pressureColor}
                fontSize={12 * scaleFactor}
                fontWeight="600"
                textAnchor="middle"
                dominantBaseline="middle"
                fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
              >
                mbar
              </text>
            </>
          )}
        </svg>

        {statChips.length > 0 && (
          <div
            style={{
              minWidth: `${130 * scaleFactor}px`,
              display: 'flex',
              flexDirection: 'column',
              gap: `${14 * scaleFactor}px`,
              padding: `${16 * scaleFactor}px`,
              backgroundColor: '#FFFFFF',
              border: `1px solid ${palette.neutralBorder}`,
              borderRadius: `${16 * scaleFactor}px`,
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1), 0 2px 4px rgba(0, 0, 0, 0.06)',
            }}
          >
            {statChips.map((chip) => (
              <div
                key={chip.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: `${12 * scaleFactor}px`,
                  padding: `${12 * scaleFactor}px ${14 * scaleFactor}px`,
                  borderRadius: `${12 * scaleFactor}px`,
                  background: chip.background ?? '#EEF2F6',
                  color: chip.textColor ?? '#1F2933',
                  boxShadow: '0 2px 4px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)',
                  border: `1px solid ${chip.key === 'target' ? 'rgba(33, 150, 243, 0.2)' : chip.key === 'threshold' ? 'rgba(255, 152, 0, 0.2)' : 'rgba(0, 0, 0, 0.1)'}`,
                  transition: 'all 0.2s ease',
                }}
              >
                <span style={{ 
                  fontSize: `${18 * scaleFactor}px`, 
                  lineHeight: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>{chip.icon}</span>
                <div style={{ 
                  display: 'flex', 
                  flexDirection: 'column', 
                  lineHeight: 1.3,
                  flex: 1,
                }}>
                  <span style={{ 
                    fontSize: `${10 * scaleFactor}px`, 
                    fontWeight: 500,
                    color: chip.labelColor || (chip.textColor ? `${chip.textColor}CC` : 'rgba(31, 41, 51, 0.7)'),
                    letterSpacing: '0.3px',
                    marginBottom: `${2 * scaleFactor}px`,
                  }}>{chip.label}</span>
                  <span style={{ 
                    fontSize: `${16 * scaleFactor}px`, 
                    fontWeight: 700,
                    color: chip.valueColor || chip.textColor || '#1F2933',
                    letterSpacing: '0.2px',
                  }}>{chip.value}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

        {/* Warning messages below gauge */}
        {showWarnings && (pressureWarning || criticalPressure) && enabled && (
          <div style={{
            marginTop: '8px',
            padding: '8px',
            borderRadius: '6px',
            backgroundColor: criticalPressure ? '#FFEBEE' : '#FFF3E0',
            border: `2px solid ${criticalPressure ? '#F44336' : '#FF9800'}`,
            maxWidth: `${size}px`,
            fontSize: `${10 * scaleFactor}px`,
          }}>
            {pressureWarning && !criticalPressure && (
              <div style={{ fontSize: `${10 * scaleFactor}px`, color: '#E65100', fontWeight: '600' }}>
                ⚠ Pressure: {currentPressure.toFixed(0)}/{targetPressureDisplay} mbar
              </div>
            )}
            {criticalPressure && (
              <div style={{ fontSize: `${10 * scaleFactor}px`, color: '#C62828', fontWeight: 'bold' }}>
                🔴 CRITICAL: {currentPressure.toFixed(0)}/{MAX_PRESSURE} mbar
              </div>
            )}
          </div>
        )}
    </div>
  )
}
