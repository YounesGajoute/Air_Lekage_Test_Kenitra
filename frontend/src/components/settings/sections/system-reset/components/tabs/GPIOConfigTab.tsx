/**
 * GPIO Config Tab Component
 * Configure GPIO pins
 * Based on DiagnosticsSection GPIO configuration
 */

import React, { useEffect, useState } from 'react'
import { Card } from '../../../../../ui/Card'
import { Cpu } from 'lucide-react'
import { colors } from '../../../../../../lib/colors'
import { hardwareApi } from '../../../../../../services/hardwareApi'
import type { SystemResetState, SystemResetAction } from '../../types'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function GPIOConfigTab({ state, dispatch }: Props) {
  const [gpioConfig, setGpioConfig] = useState({
    startButton: 22,
    stopButton: 10,
    statusLedGreen: 17,
    statusLedRed: 27,
    statusLedYellow: -1,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadGPIOConfig()
  }, [])

  const loadGPIOConfig = async () => {
    try {
      setLoading(true)
      const config = await hardwareApi.getGPIOConfig()
      setGpioConfig({
        startButton: config.startButton,
        stopButton: config.stopButton,
        statusLedGreen: config.statusLedGreen,
        statusLedRed: config.statusLedRed,
        statusLedYellow: config.statusLedYellow ?? -1,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load GPIO configuration')
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', color: colors.textSecondary }}>
        Loading...
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {error && (
        <div
          style={{
            backgroundColor: '#F2DEDE',
            color: colors.error,
            padding: '12px',
            borderRadius: '6px',
            border: `1px solid ${colors.error}`,
          }}
        >
          {error}
        </div>
      )}

      <Card
        title="GPIO Configuration"
        icon={Cpu}
        description="View GPIO pin configuration (read-only)"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.textSecondary, fontSize: '14px' }}>
              Start Button Pin
            </label>
            <div style={{
              padding: '12px',
              backgroundColor: colors.background,
              borderRadius: '6px',
              fontSize: '16px',
              color: colors.text,
              fontWeight: '500',
            }}>
              GPIO {gpioConfig.startButton}
            </div>
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.textSecondary, fontSize: '14px' }}>
              Stop Button Pin
            </label>
            <div style={{
              padding: '12px',
              backgroundColor: colors.background,
              borderRadius: '6px',
              fontSize: '16px',
              color: colors.text,
              fontWeight: '500',
            }}>
              GPIO {gpioConfig.stopButton}
            </div>
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.textSecondary, fontSize: '14px' }}>
              Status LED Green Pin
            </label>
            <div style={{
              padding: '12px',
              backgroundColor: colors.background,
              borderRadius: '6px',
              fontSize: '16px',
              color: colors.text,
              fontWeight: '500',
            }}>
              GPIO {gpioConfig.statusLedGreen}
            </div>
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.textSecondary, fontSize: '14px' }}>
              Status LED Red Pin
            </label>
            <div style={{
              padding: '12px',
              backgroundColor: colors.background,
              borderRadius: '6px',
              fontSize: '16px',
              color: colors.text,
              fontWeight: '500',
            }}>
              GPIO {gpioConfig.statusLedRed}
            </div>
          </div>

          {gpioConfig.statusLedYellow !== -1 && (
            <div>
              <label style={{ display: 'block', marginBottom: '8px', color: colors.textSecondary, fontSize: '14px' }}>
                Status LED Yellow Pin
              </label>
              <div style={{
                padding: '12px',
                backgroundColor: colors.background,
                borderRadius: '6px',
                fontSize: '16px',
                color: colors.text,
                fontWeight: '500',
              }}>
                GPIO {gpioConfig.statusLedYellow}
              </div>
            </div>
          )}

          <p style={{ color: colors.textSecondary, fontSize: '14px', marginTop: '16px', fontStyle: 'italic' }}>
            Note: GPIO configuration is managed in the system configuration files.
            To change GPIO pins, edit the configuration file and restart the system.
          </p>
        </div>
      </Card>
    </div>
  )
}
