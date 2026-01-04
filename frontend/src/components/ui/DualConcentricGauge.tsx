import { useMemo, useEffect, useState } from 'react'

interface DualConcentricGaugeProps {
  currentTime: number
  currentPressure: number
  targetTime: number
  targetPressure: number
  maxTime?: number
  maxPressure?: number
  size?: number
  showWarnings?: boolean
  animationDuration?: number
  onWarning?: (type: 'time' | 'pressure', message: string) => void
}

/**
 * DualConcentricGauge - Enhanced component that displays time and pressure values
 * with concentric circular gauges, digital display, and warning indicators.
 * NOTE: All pressure values are in mbar (not bar) - maxPressure default is 500 mbar
 */
export function DualConcentricGauge({
  currentTime,
  currentPressure,
  targetTime,
  targetPressure,
  maxTime = 15,
  maxPressure = 500, // mbar (changed from 4.5 bar)
  size = 550,
  showWarnings = true,
  animationDuration = 300,
  onWarning
}: DualConcentricGaugeProps) {
  const [timeWarning, setTimeWarning] = useState(false)
  const [pressureWarning, setPressureWarning] = useState(false)
  const [criticalPressure, setCriticalPressure] = useState(false)

  useEffect(() => {
    const newTimeWarning = currentTime > targetTime * 0.95
    const newPressureWarning = currentPressure > targetPressure * 1.1
    const newCriticalPressure = currentPressure > maxPressure * 0.95

    if (showWarnings) {
      if (newTimeWarning !== timeWarning) {
        setTimeWarning(newTimeWarning)
        if (newTimeWarning && onWarning) {
          onWarning('time', `Time approaching target: ${currentTime.toFixed(1)}/${targetTime} min`)
        }
      }

      if (newPressureWarning !== pressureWarning) {
        setPressureWarning(newPressureWarning)
        if (newPressureWarning && onWarning) {
          // Values are already in mbar - NO conversion needed
          const currentMbar = Math.round(currentPressure)
          const targetMbar = Math.round(targetPressure)
          onWarning('pressure', `Pressure exceeds target: ${currentMbar.toString().padStart(3, '0')}/${targetMbar.toString().padStart(3, '0')} mbar`)
        }
      }

      if (newCriticalPressure !== criticalPressure) {
        setCriticalPressure(newCriticalPressure)
        if (newCriticalPressure && onWarning) {
          // Values are already in mbar - NO conversion needed
          const currentMbar = Math.round(currentPressure)
          onWarning('pressure', `CRITICAL: Pressure near maximum: ${currentMbar.toString().padStart(3, '0')} mbar`)
        }
      }
    }
  }, [currentTime, currentPressure, targetTime, targetPressure, maxPressure, showWarnings, timeWarning, pressureWarning, criticalPressure, onWarning])

  const scaleFactor = size / 550
  const config = useMemo(() => ({
    radius: 180 * scaleFactor,
    innerRadius: 140 * scaleFactor,
    centerX: size / 2,
    centerY: size / 2,
    startAngle: 225,
    endAngle: -45,
    sweepAngle: 270,
    maxTime,
    maxPressure,
    timeTickCount: Math.min(15, maxTime),
    pressureTickCount: 9,
    timeLabelStep: Math.max(1, Math.floor(maxTime / 5)),
    pressureLabelStep: 1.5,
  }), [maxTime, maxPressure, size, scaleFactor])

  const helpers = useMemo(() => ({
    polarToCartesian: (centerX: number, centerY: number, radius: number, angleInDegrees: number) => {
      const angleInRadians = (angleInDegrees - 90) * Math.PI / 180.0
      return {
        x: centerX + (radius * Math.cos(angleInRadians)),
        y: centerY + (radius * Math.sin(angleInRadians))
      }
    },

    describeArc: (x: number, y: number, radius: number, startAngle: number, endAngle: number) => {
      const start = helpers.polarToCartesian(x, y, radius, endAngle)
      const end = helpers.polarToCartesian(x, y, radius, startAngle)
      const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1"

      return [
        "M", start.x, start.y,
        "A", radius, radius, 0, largeArcFlag, 0, end.x, end.y
      ].join(" ")
    }
  }), [])

  const progressData = useMemo(() => {
    const timePercentage = Math.min(1, Math.max(0, currentTime / config.maxTime))
    const pressurePercentage = Math.min(1, Math.max(0, currentPressure / config.maxPressure))
    
    const targetTimePercentage = Math.min(1, targetTime / config.maxTime)
    const targetPressurePercentage = Math.min(1, targetPressure / config.maxPressure)

    const timeAngle = config.startAngle + (config.sweepAngle * timePercentage)
    const pressureAngle = config.startAngle + (config.sweepAngle * pressurePercentage)
    const targetTimeAngle = config.startAngle + (config.sweepAngle * targetTimePercentage)
    const targetPressureAngle = config.startAngle + (config.sweepAngle * targetPressurePercentage)

    return {
      timePercentage,
      pressurePercentage,
      timeAngle,
      pressureAngle,
      targetTimeAngle,
      targetPressureAngle,
      timeIndicatorPos: helpers.polarToCartesian(
        config.centerX,
        config.centerY,
        config.radius,
        timeAngle
      ),
      pressureIndicatorPos: helpers.polarToCartesian(
        config.centerX,
        config.centerY,
        config.innerRadius,
        pressureAngle
      ),
      targetTimePos: helpers.polarToCartesian(
        config.centerX,
        config.centerY,
        config.radius,
        targetTimeAngle
      ),
      targetPressurePos: helpers.polarToCartesian(
        config.centerX,
        config.centerY,
        config.innerRadius,
        targetPressureAngle
      )
    }
  }, [currentTime, currentPressure, targetTime, targetPressure, config, helpers])

  const arcPaths = useMemo(() => ({
    timeArcBackground: helpers.describeArc(
      config.centerX,
      config.centerY,
      config.radius,
      config.startAngle,
      config.startAngle + config.sweepAngle
    ),
    pressureArcBackground: helpers.describeArc(
      config.centerX,
      config.centerY,
      config.innerRadius,
      config.startAngle,
      config.startAngle + config.sweepAngle
    ),
    timeArcProgress: helpers.describeArc(
      config.centerX,
      config.centerY,
      config.radius,
      config.startAngle,
      progressData.timeAngle
    ),
    pressureArcProgress: helpers.describeArc(
      config.centerX,
      config.centerY,
      config.innerRadius,
      config.startAngle,
      progressData.pressureAngle
    )
  }), [config, helpers, progressData.timeAngle, progressData.pressureAngle])

  const renderTicks = useMemo(() => {
    const createTicks = (radius: number, isTime: boolean) => {
      const ticks = []
      const max = isTime ? config.maxTime : config.maxPressure
      const tickCount = isTime ? config.timeTickCount : config.pressureTickCount
      const labelStep = isTime ? config.timeLabelStep : config.pressureLabelStep
      const tickValueStep = max / tickCount

      for (let i = 0; i <= tickCount; i++) {
        const value = tickValueStep * i
        const angle = config.startAngle + (config.sweepAngle * (i / tickCount))
        const isMajor = Math.abs(value % labelStep) < 0.01 || i === 0 || i === tickCount

        const outerPoint = helpers.polarToCartesian(
          config.centerX,
          config.centerY,
          radius + (isTime ? 8 : 0),
          angle
        )

        const innerPoint = helpers.polarToCartesian(
          config.centerX,
          config.centerY,
          radius - (isMajor ? 15 : 8),
          angle
        )

        ticks.push(
          <line
            key={`${isTime ? 'time' : 'pressure'}-tick-${i}`}
            x1={innerPoint.x}
            y1={innerPoint.y}
            x2={outerPoint.x}
            y2={outerPoint.y}
            stroke={isTime ? "#4CAF50" : "#2196F3"}
            strokeWidth={isMajor ? 2 : 1}
            opacity={isMajor ? 1 : 0.7}
          />
        )

        if (isMajor) {
          const labelRadius = isTime 
            ? radius + 50
            : radius - 34

          const labelPoint = helpers.polarToCartesian(
            config.centerX,
            config.centerY,
            labelRadius,
            angle
          )

          ticks.push(
            <text
              key={`${isTime ? 'time' : 'pressure'}-label-${i}`}
              x={labelPoint.x}
              y={labelPoint.y}
              fill={isTime ? "#4CAF50" : "#2196F3"}
              fontSize="26"
              fontWeight="600"
              fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {isTime ? value.toFixed(0) : Math.round(value).toString().padStart(3, '0')}
            </text>
          )
        }
      }

      return ticks
    }

    return {
      timeTicks: createTicks(config.radius, true),
      pressureTicks: createTicks(config.innerRadius, false)
    }
  }, [config, helpers])

  const timeColor = timeWarning ? "#FF9800" : "#4CAF50"
  const pressureColor = criticalPressure ? "#F44336" : (pressureWarning ? "#FF9800" : "#2196F3")

  const svgDefs = (
    <defs>
      <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="3" stdDeviation="5" floodColor="rgba(0, 0, 0, 0.15)" />
      </filter>

      <filter id="glow-green">
        <feGaussianBlur stdDeviation="3" result="blur" />
        <feFlood floodColor={timeColor} floodOpacity="0.8" result="glow" />
        <feComposite in="glow" in2="blur" operator="in" result="coloredBlur" />
        <feMerge>
          <feMergeNode in="coloredBlur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      <filter id="glow-blue">
        <feGaussianBlur stdDeviation="3" result="blur" />
        <feFlood floodColor={pressureColor} floodOpacity="0.8" result="glow" />
        <feComposite in="glow" in2="blur" operator="in" result="coloredBlur" />
        <feMerge>
          <feMergeNode in="coloredBlur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      <filter id="pulse">
        <feGaussianBlur stdDeviation="4" result="blur" />
        <feFlood floodColor="#FF5722" floodOpacity="0.9" result="glow" />
        <feComposite in="glow" in2="blur" operator="in" result="coloredBlur" />
        <feMerge>
          <feMergeNode in="coloredBlur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      <linearGradient id="timeGradient" gradientTransform="rotate(90)">
        <stop offset="0%" stopColor={timeWarning ? "#FF9800" : "#43A047"} stopOpacity="0.95" />
        <stop offset="100%" stopColor={timeWarning ? "#FFB74D" : "#8BC34A"} stopOpacity="0.95" />
      </linearGradient>

      <linearGradient id="pressureGradient" gradientTransform="rotate(90)">
        <stop offset="0%" stopColor={criticalPressure ? "#D32F2F" : (pressureWarning ? "#F57C00" : "#1565C0")} stopOpacity="0.95" />
        <stop offset="100%" stopColor={criticalPressure ? "#F44336" : (pressureWarning ? "#FF9800" : "#42A5F5")} stopOpacity="0.95" />
      </linearGradient>
      
      <pattern id="subtlePattern" patternUnits="userSpaceOnUse" width="100" height="100" patternTransform="scale(0.5)">
        <rect width="100" height="100" fill="#FFFFFF"/>
        <circle cx="50" cy="50" r="40" fill="#F9F9F9"/>
      </pattern>
    </defs>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
      <div style={{ position: 'relative' }}>
        <svg 
          width="100%" 
          height="100%" 
          viewBox={`0 0 ${size} ${size}`}
          style={{ 
            maxWidth: `${size}px`, 
            maxHeight: `${size}px`,
            transition: `all ${animationDuration}ms ease-in-out`
          }}
          aria-label={`Dual gauge showing ${currentTime.toFixed(1)} minutes and ${Math.round(currentPressure).toString().padStart(3, '0')} mbar pressure`}
          role="img"
        >
          {svgDefs}

          <circle
            cx={config.centerX}
            cy={config.centerY}
            r={config.radius + 28}
            fill="url(#subtlePattern)"
            stroke="#E0E0E0"
            strokeWidth="2"
            filter="url(#shadow)"
          />

          <path
            d={arcPaths.timeArcBackground}
            fill="none"
            stroke="#E8F5E9"
            strokeWidth="45"
            strokeLinecap="round"
          />

          <path
            d={arcPaths.pressureArcBackground}
            fill="none"
            stroke="#E3F2FD"
            strokeWidth="45"
            strokeLinecap="round"
          />

          {showWarnings && (
            <>
              <circle
                cx={progressData.targetTimePos.x}
                cy={progressData.targetTimePos.y}
                r="6"
                fill="none"
                stroke="#4CAF50"
                strokeWidth="2"
                strokeDasharray="3 2"
                opacity="0.8"
              />
              
              <circle
                cx={progressData.targetPressurePos.x}
                cy={progressData.targetPressurePos.y}
                r="6"
                fill="none"
                stroke="#2196F3"
                strokeWidth="2"
                strokeDasharray="3 2"
                opacity="0.8"
              />
            </>
          )}

          {renderTicks.timeTicks}
          {renderTicks.pressureTicks}

          {progressData.timePercentage > 0 && (
            <path
              d={arcPaths.timeArcProgress}
              fill="none"
              stroke="url(#timeGradient)"
              strokeWidth="40"
              strokeLinecap="round"
              style={{ 
                transition: `d ${animationDuration}ms ease-in-out`
              }}
            />
          )}

          {progressData.pressurePercentage > 0 && (
            <path
              d={arcPaths.pressureArcProgress}
              fill="none"
              stroke="url(#pressureGradient)"
              strokeWidth="40"
              strokeLinecap="round"
              style={{ 
                transition: `d ${animationDuration}ms ease-in-out`
              }}
            />
          )}

          {progressData.timePercentage > 0 && (
            <>
              <circle
                cx={progressData.timeIndicatorPos.x}
                cy={progressData.timeIndicatorPos.y}
                r="10"
                fill={timeColor}
                opacity="0.3"
              />
              <circle
                cx={progressData.timeIndicatorPos.x}
                cy={progressData.timeIndicatorPos.y}
                r="7"
                fill={timeColor}
                filter={timeWarning ? "url(#pulse)" : "url(#glow-green)"}
              >
                {timeWarning && (
                  <animate
                    attributeName="r"
                    values="7;9;7"
                    dur="1s"
                    repeatCount="indefinite"
                  />
                )}
              </circle>
            </>
          )}

          {progressData.pressurePercentage > 0 && (
            <>
              <circle
                cx={progressData.pressureIndicatorPos.x}
                cy={progressData.pressureIndicatorPos.y}
                r="10"
                fill={pressureColor}
                opacity="0.3"
              />
              <circle
                cx={progressData.pressureIndicatorPos.x}
                cy={progressData.pressureIndicatorPos.y}
                r="7"
                fill={pressureColor}
                filter={(criticalPressure || pressureWarning) ? "url(#pulse)" : "url(#glow-blue)"}
              >
                {(criticalPressure || pressureWarning) && (
                  <animate
                    attributeName="r"
                    values="7;10;7"
                    dur="0.8s"
                    repeatCount="indefinite"
                  />
                )}
              </circle>
            </>
          )}

          <rect
            x={config.centerX - 140}
            y={config.centerY - 90}
            width="280"
            height="180"
            rx="20"
            ry="20"
            fill="none"
            stroke={(timeWarning || pressureWarning || criticalPressure) ? "#FF9800" : "#E0E0E0"}
            strokeWidth={(timeWarning || pressureWarning || criticalPressure) ? "6" : "5"}
            opacity="0.5"
          />
          
          <rect
            x={config.centerX - 137}
            y={config.centerY - 87}
            width="274"
            height="174"
            rx="19"
            ry="19"
            fill="white"
            stroke={(timeWarning || pressureWarning || criticalPressure) ? "#FF9800" : "#BDBDBD"}
            strokeWidth="3"
            filter="url(#shadow)"
          />
          
          <line
            x1={config.centerX - 110}
            y1={config.centerY}
            x2={config.centerX + 110}
            y2={config.centerY}
            stroke="#E0E0E0"
            strokeWidth="2.5"
            strokeDasharray="5 5"
          />

          {timeWarning && (
            <text
              x={config.centerX - 125}
              y={config.centerY - 15}
              fill="#FF9800"
              fontSize="22"
              fontWeight="bold"
            >
              ⚠
            </text>
          )}

          {(pressureWarning || criticalPressure) && (
            <text
              x={config.centerX - 125}
              y={config.centerY + 65}
              fill={criticalPressure ? "#F44336" : "#FF9800"}
              fontSize="22"
              fontWeight="bold"
            >
              ⚠
            </text>
          )}

          <text
            x={config.centerX}
            y={config.centerY - 15}
            fill={timeColor}
            fontSize="60"
            fontWeight="bold"
            textAnchor="middle"
            fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
          >
            {currentTime.toFixed(1)}
          </text>

          <text
            x={config.centerX}
            y={config.centerY + 65}
            fill={pressureColor}
            fontSize="60"
            fontWeight="bold"
            textAnchor="middle"
            fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
          >
            {Math.round(currentPressure).toString().padStart(3, '0')}
          </text>

          <rect 
            x={config.centerX - 120} 
            y={config.centerY + 180} 
            width="240" 
            height="80" 
            rx="10" 
            fill="#ffffff" 
            stroke="#bdbdbd" 
            strokeWidth="2"
            filter="url(#shadow)"
          />

          <circle 
            cx={config.centerX - 85} 
            cy={config.centerY + 200} 
            r="10" 
            fill={pressureColor} 
            filter="url(#glow-blue)" 
          />
          <text 
            x={config.centerX - 65} 
            y={config.centerY + 205} 
            fill="#424242" 
            fontSize="22" 
            fontWeight="600"
            fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
          >
            Pressure Reading
          </text>

          <circle 
            cx={config.centerX - 85} 
            cy={config.centerY + 235} 
            r="10" 
            fill={timeColor} 
            filter="url(#glow-green)" 
          />
          <text 
            x={config.centerX - 65} 
            y={config.centerY + 240} 
            fill="#424242" 
            fontSize="22" 
            fontWeight="600"
            fontFamily="'Roboto', 'Segoe UI', Arial, sans-serif"
          >
            Time Progress
          </text>
        </svg>

        {showWarnings && (timeWarning || pressureWarning || criticalPressure) && (
          <div style={{
            marginTop: '16px',
            padding: '12px',
            borderRadius: '8px',
            backgroundColor: criticalPressure ? '#FFEBEE' : '#FFF3E0',
            border: `2px solid ${criticalPressure ? '#F44336' : '#FF9800'}`,
            maxWidth: `${size}px`
          }}>
            {timeWarning && (
              <div style={{ 
                fontSize: '14px', 
                color: '#E65100', 
                fontWeight: '600',
                marginBottom: pressureWarning || criticalPressure ? '8px' : '0'
              }}>
                ⚠ Time approaching target ({currentTime.toFixed(1)}/{targetTime} min)
              </div>
            )}
            {pressureWarning && !criticalPressure && (
              <div style={{ fontSize: '14px', color: '#E65100', fontWeight: '600' }}>
                ⚠ Pressure above target ({Math.round(currentPressure).toString().padStart(3, '0')}/{Math.round(targetPressure).toString().padStart(3, '0')} mbar)
              </div>
            )}
            {criticalPressure && (
              <div style={{ fontSize: '14px', color: '#C62828', fontWeight: 'bold' }}>
                🔴 CRITICAL: Pressure near maximum ({Math.round(currentPressure).toString().padStart(3, '0')}/{Math.round(maxPressure).toString().padStart(3, '0')} mbar)
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

