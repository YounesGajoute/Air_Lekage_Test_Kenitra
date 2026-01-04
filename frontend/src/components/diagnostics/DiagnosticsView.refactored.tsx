/**
 * Diagnostics View Component
 * 
 * Refactored version with improved architecture:
 * - Custom hooks for domain logic (valve, pressure, LED, button)
 * - Centralized constants and types
 * - CSS modules for styling
 * - Better error handling and type safety
 */

import { useState, useEffect, useMemo } from 'react'
import { Activity, AlertTriangle, Gauge, Zap } from 'lucide-react'
import { colors } from '../../lib/colors'
import { useScrollable } from '../../hooks/useScrollable'
import { settingsApi } from '../../services/settingsApi'
import { hardwareApi } from '../../services/hardwareApi'
import { CHAMBER_COUNT } from '../../constants/chamberCount'
import { useAuth } from '../../hooks/useAuth'

// Import refactored modules
import { useValveControl, usePressureMonitoring, useLEDControl, useButtonMonitoring } from './hooks'
import { DEFAULT_GPIO_PINS, SWIPE_THRESHOLD, SWIPE_TIMEOUT } from './constants'
import type { GPIOConfig, SystemSettings, SensorData } from './types'
import styles from './Diagnostics.module.css'

/**
 * Error Banner Component
 * Displays error messages with dismiss functionality
 */
function ErrorBanner({ error, onDismiss }: { error: string | null; onDismiss: () => void }) {
  if (!error) return null

  return (
    <div className={styles.errorBanner} role="alert" aria-live="polite">
      <AlertTriangle size={20} aria-hidden="true" />
      <span className={styles.errorMessage}>{error}</span>
      <button
        onClick={onDismiss}
        className={styles.errorDismiss}
        aria-label="Dismiss error"
        type="button"
      >
        ×
      </button>
    </div>
  )
}

/**
 * Diagnostics Header Component
 */
function DiagnosticsHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.headerContent}>
        <Activity 
          size={40} 
          style={{ 
            color: colors.primary,
            filter: 'drop-shadow(0 2px 4px rgba(0, 178, 227, 0.3))'
          }}
          aria-hidden="true"
        />
        <div>
          <h1 className={styles.title}>System Diagnostics</h1>
          <p className={styles.subtitle}>
            Test and monitor hardware components in real-time
          </p>
        </div>
      </div>
    </header>
  )
}

/**
 * Main Diagnostics View Component
 * Refactored to use custom hooks and improved architecture
 */
export default function DiagnosticsView() {
  const { user } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [gpioPins, setGpioPins] = useState<GPIOConfig>({
    startButton: DEFAULT_GPIO_PINS.START_BTN,
    stopButton: DEFAULT_GPIO_PINS.STOP_BTN,
    statusLedGreen: DEFAULT_GPIO_PINS.STATUS_LED_GREEN,
    statusLedRed: DEFAULT_GPIO_PINS.STATUS_LED_RED,
    statusLedYellow: DEFAULT_GPIO_PINS.STATUS_LED_YELLOW,
  })
  const [, setSystemSettings] = useState<SystemSettings | null>(null)

  // Use custom hooks for domain logic
  const valveControl = useValveControl((err) => setError(err))
  const pressureMonitoring = usePressureMonitoring((err) => setError(err))
  const ledControl = useLEDControl(gpioPins, (err) => setError(err))
  const buttonMonitoring = useButtonMonitoring(gpioPins, (err) => setError(err))

  // Check if in development mode
  const isDevMode = useMemo(() => {
    return (
      (typeof import.meta !== 'undefined' && 
       (import.meta.env?.DEV || import.meta.env?.MODE === 'development')) ||
      (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development')
    )
  }, [])

  const isAdminBypassed = useMemo(() => {
    return user?.username === 'admin' && (user?.is_bypassed === true || user?.is_bypassed === 1)
  }, [user])

  // Setup scrollable container
  const diagnosticsScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: SWIPE_THRESHOLD,
      swipeTimeout: SWIPE_TIMEOUT,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  // Initialize component
  useEffect(() => {
    // Load GPIO config
    hardwareApi.getGPIOConfig()
      .then((config) => {
        setGpioPins({
          startButton: config.startButton,
          stopButton: config.stopButton,
          statusLedGreen: config.statusLedGreen,
          statusLedRed: config.statusLedRed,
          statusLedYellow: config.statusLedYellow ?? -1,
        })
      })
      .catch((err: unknown) => {
        const errorMsg = err instanceof Error ? err.message : String(err)
        console.error('Failed to load GPIO config:', errorMsg)
      })
    
    // Load system settings
    settingsApi.getSystemSettings()
      .then((settings) => {
        setSystemSettings(settings as SystemSettings)
      })
      .catch((err: unknown) => {
        console.error('Failed to load system settings:', err)
      })
    
    // Load initial states
    valveControl.loadValveStatus().catch(() => {
      // Silently handle errors - hooks handle error reporting
    })
    ledControl.loadLEDStates().catch(() => {
      // Silently handle errors - hooks handle error reporting
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Compute sensor data
  const sensorData: SensorData[] = useMemo(() => {
    return Array.from({ length: CHAMBER_COUNT }, (_, i) => ({
      chamber: i + 1,
      pressure: pressureMonitoring.pressures[i] ?? 0,
      status: pressureMonitoring.pressureErrors[i] ? 'error' : 'normal' as const,
    }))
  }, [pressureMonitoring.pressures, pressureMonitoring.pressureErrors])

  // LED configuration
  const ledConfigs = useMemo(() => [
    { 
      id: 'start' as const, 
      pin: gpioPins.statusLedGreen, 
      label: 'Start LED', 
      color: colors.success 
    },
    { 
      id: 'stop' as const, 
      pin: gpioPins.statusLedRed, 
      label: 'Stop LED', 
      color: colors.error 
    }
  ], [gpioPins])

  // Button configuration
  const buttonConfigs = useMemo(() => [
    { id: 'start' as const, label: 'Start Button', color: colors.success },
    { id: 'stop' as const, label: 'Stop Button', color: colors.error }
  ], [])

  return (
    <div className={styles.container}>
      <div 
        ref={diagnosticsScrollRef}
        className={styles.scrollableContainer}
      >
        <DiagnosticsHeader />
        <ErrorBanner error={error} onDismiss={() => setError(null)} />

        {/* Valve Control Section */}
        <section className={styles.section} style={{ animation: 'slideIn 0.6s ease-out 0.1s backwards' }}>
          <div className={styles.card}>
            <h2 className={styles.cardHeader}>
              <Gauge size={20} style={{ color: colors.primary }} aria-hidden="true" />
              Valve Control
            </h2>
            <div style={{ display: 'grid', gap: '1.5rem' }}>
              {Array.from({ length: CHAMBER_COUNT }, (_, i) => i + 1).map((chamber) => (
                <div key={chamber} className={styles.chamberCard}>
                  <h3 className={styles.chamberTitle}>Chamber {chamber}</h3>
                  <div className={styles.valveContainer}>
                    {/* Inlet Valve */}
                    <div className={styles.valveCard}>
                      <div className={styles.valveHeader}>
                        <div
                          className={`${styles.valveIndicator} ${valveControl.valveStates.inlet[chamber - 1] ? styles.valveIndicatorActive : ''}`}
                          style={{
                            background: valveControl.valveStates.inlet[chamber - 1] 
                              ? colors.success 
                              : '#94a3b8',
                          }}
                          aria-label={`Inlet valve ${valveControl.valveStates.inlet[chamber - 1] ? 'open' : 'closed'}`}
                        />
                        <span className={styles.valveLabel}>Inlet Valve</span>
                      </div>
                      <button
                        onClick={() => valveControl.testValve(chamber - 1, 'inlet')}
                        disabled={
                          valveControl.testingValve === `${chamber - 1}-inlet` || 
                          valveControl.valveLoading[`${chamber - 1}-inlet`]
                        }
                        className={`${styles.buttonPrimary} ${styles.valveTestButton}`}
                        style={{
                          background: valveControl.testingValve === `${chamber - 1}-inlet`
                            ? '#7c3aed'
                            : colors.primary,
                        }}
                        aria-label={`Test inlet valve for chamber ${chamber}`}
                      >
                        {valveControl.testingValve === `${chamber - 1}-inlet` ? (
                          <>
                            <div className={styles.spinner} aria-hidden="true" />
                            Testing...
                          </>
                        ) : (
                          <>
                            <Zap size={14} aria-hidden="true" />
                            Test (300ms)
                          </>
                        )}
                      </button>
                    </div>

                    {/* Outlet Valve */}
                    <div className={styles.valveCard}>
                      <div className={styles.valveHeader}>
                        <div
                          className={`${styles.valveIndicator} ${valveControl.valveStates.outlet[chamber - 1] ? styles.valveIndicatorActive : ''}`}
                          style={{
                            background: valveControl.valveStates.outlet[chamber - 1] 
                              ? colors.success 
                              : '#94a3b8',
                          }}
                          aria-label={`Outlet valve ${valveControl.valveStates.outlet[chamber - 1] ? 'open' : 'closed'}`}
                        />
                        <span className={styles.valveLabel}>Outlet Valve</span>
                      </div>
                      <button
                        onClick={() => valveControl.testValve(chamber - 1, 'outlet')}
                        disabled={
                          valveControl.testingValve === `${chamber - 1}-outlet` || 
                          valveControl.valveLoading[`${chamber - 1}-outlet`]
                        }
                        className={`${styles.buttonPrimary} ${styles.valveTestButton}`}
                        style={{
                          background: valveControl.testingValve === `${chamber - 1}-outlet`
                            ? '#7c3aed'
                            : colors.primary,
                        }}
                        aria-label={`Test outlet valve for chamber ${chamber}`}
                      >
                        {valveControl.testingValve === `${chamber - 1}-outlet` ? (
                          <>
                            <div className={styles.spinner} aria-hidden="true" />
                            Testing...
                          </>
                        ) : (
                          <>
                            <Zap size={14} aria-hidden="true" />
                            Test (300ms)
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Grid for LED, Pressure, and Button sections */}
        <div className={styles.grid}>
          {/* LED Control */}
          <section style={{ animation: 'slideIn 0.6s ease-out 0.2s backwards' }}>
            <div className={styles.card} style={{ height: '100%' }}>
              <h2 className={styles.cardHeader}>
                <Zap size={20} style={{ color: '#f59e0b' }} aria-hidden="true" />
                LED Control
              </h2>
              <div style={{ display: 'grid', gap: '1.5rem' }}>
                {ledConfigs.map((led) => {
                  const isOn = ledControl.ledStates[led.id]
                  return (
                    <div key={led.id} className={styles.ledCard}>
                      <div className={styles.ledHeader}>
                        <h3 className={styles.ledTitle}>{led.label}</h3>
                        <div
                          className={styles.ledStatusBadge}
                          style={{
                            background: isOn ? '#dcfce7' : 'white',
                            border: `1px solid ${isOn ? '#86efac' : '#e2e8f0'}`,
                            color: isOn ? '#16a34a' : '#64748b',
                          }}
                        >
                          {isOn ? 'ON' : 'OFF'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1.5rem' }}>
                        <div
                          className={`${styles.ledIndicator} ${isOn ? styles.ledIndicatorActive : ''}`}
                          style={{
                            background: isOn
                              ? `radial-gradient(circle, ${led.color} 0%, ${led.color}dd 50%, ${led.color}aa 100%)`
                              : 'radial-gradient(circle, #e2e8f0 0%, #cbd5e1 100%)',
                            borderColor: isOn ? led.color : '#94a3b8',
                            boxShadow: isOn
                              ? `0 0 20px ${led.color}80, 0 0 40px ${led.color}40, inset 0 0 20px ${led.color}cc`
                              : '0 2px 4px rgba(0, 0, 0, 0.1), inset 0 2px 4px rgba(0, 0, 0, 0.1)',
                          }}
                          role="status"
                          aria-label={`${led.label} is ${isOn ? 'on' : 'off'}`}
                        >
                          {isOn && <div className={styles.ledPulse} aria-hidden="true" />}
                        </div>
                      </div>
                      <button
                        onClick={() => ledControl.toggleLED(led.id)}
                        disabled={ledControl.ledLoading[led.id]}
                        className={`${styles.buttonPrimary} ${styles.ledToggleButton}`}
                        style={{
                          background: isOn ? colors.error : colors.success,
                        }}
                        aria-label={`Turn ${led.label} ${isOn ? 'off' : 'on'}`}
                      >
                        {ledControl.ledLoading[led.id] ? (
                          <div className={styles.spinner} aria-hidden="true" />
                        ) : (
                          `Turn ${isOn ? 'Off' : 'On'}`
                        )}
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>

          {/* Pressure Sensor */}
          <section style={{ animation: 'slideIn 0.6s ease-out 0.3s backwards' }}>
            <div className={styles.card} style={{ height: '100%' }}>
              <h2 className={styles.cardHeader}>
                <Gauge size={20} style={{ color: colors.success }} aria-hidden="true" />
                Pressure Sensor
              </h2>
              <div className={styles.pressureGrid}>
                {sensorData.map((sensor) => (
                  <div
                    key={sensor.chamber}
                    className={sensor.status === 'error' ? styles.pressureCardError : styles.pressureCardNormal}
                  >
                    <div className={styles.pressureLabel}>Chamber {sensor.chamber}</div>
                    {sensor.status === 'error' ? (
                      <div style={{ fontSize: '0.875rem', color: colors.error, fontWeight: '600' }}>
                        Error
                      </div>
                    ) : (
                      <>
                        <div className={styles.pressureValue}>
                          {typeof sensor.pressure === 'number' && isFinite(sensor.pressure) 
                            ? sensor.pressure.toFixed(1) 
                            : '---'}
                        </div>
                        <div className={styles.pressureUnit}>mbar</div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Button Monitoring */}
          <section style={{ animation: 'slideIn 0.6s ease-out 0.4s backwards' }}>
            <div className={styles.card} style={{ height: '100%' }}>
              <h2 className={styles.cardHeader}>
                <Activity size={20} style={{ color: '#6366f1' }} aria-hidden="true" />
                Button Monitoring
              </h2>
              <div style={{ display: 'grid', gap: '1.5rem' }}>
                {buttonConfigs.map((button) => {
                  const isPressed = buttonMonitoring.buttonStates[button.id] === 'Pressed'
                  return (
                    <div key={button.id} className={styles.ledCard}>
                      <div className={styles.ledHeader}>
                        <h3 className={styles.ledTitle}>{button.label}</h3>
                        <div className={styles.buttonStatusBadge}>
                          {buttonMonitoring.buttonStates[button.id]}
                        </div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
                        <div
                          className={styles.buttonIndicator}
                          style={{
                            background: isPressed
                              ? `radial-gradient(circle, ${button.color} 0%, ${button.color}dd 100%)`
                              : 'radial-gradient(circle, #e2e8f0 0%, #cbd5e1 100%)',
                            borderColor: isPressed ? button.color : '#94a3b8',
                            boxShadow: isPressed
                              ? `0 0 20px ${button.color}80`
                              : '0 2px 4px rgba(0, 0, 0, 0.1), inset 0 2px 4px rgba(0, 0, 0, 0.1)',
                          }}
                          role="status"
                          aria-label={`${button.label} is ${isPressed ? 'pressed' : 'released'}`}
                        >
                          <div
                            className={styles.buttonIndicatorInner}
                            style={{
                              background: isPressed
                                ? button.color
                                : 'linear-gradient(145deg, #cbd5e1, #94a3b8)',
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

