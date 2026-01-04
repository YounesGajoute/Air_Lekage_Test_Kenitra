/**
 * Test Timeouts Tab Component
 * Configure test timeout values
 * Based on GeneralSettingsSection timeout configuration
 */

import React, { useEffect, useState } from 'react'
import { Card } from '../../../../../ui/Card'
import { Clock } from 'lucide-react'
import { colors } from '../../../../../../lib/colors'
import { settingsApi } from '../../../../../../services/settingsApi'
import type { SystemResetState, SystemResetAction } from '../../types'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function TestTimeoutsTab({ state, dispatch }: Props) {
  const [timeouts, setTimeouts] = useState({
    filling_timeout: 30,
    regulation_timeout: 30,
    stabilization_duration: 20,
    emptying_timeout: 10,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    loadTimeouts()
  }, [])

  const loadTimeouts = async () => {
    try {
      setLoading(true)
      const settings = await settingsApi.getSystemSettings()
      setTimeouts({
        filling_timeout: settings.filling_timeout || 30,
        regulation_timeout: settings.regulation_timeout || 30,
        stabilization_duration: settings.stabilization_duration || 20,
        emptying_timeout: settings.emptying_timeout || 10,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load timeouts')
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      setError(null)
      await settingsApi.updateSystemSettings(timeouts)
      setSuccess('Timeouts saved successfully')
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save timeouts')
    } finally {
      setSaving(false)
    }
  }

  const handleChange = (key: keyof typeof timeouts, value: number) => {
    setTimeouts(prev => ({ ...prev, [key]: value }))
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

      {success && (
        <div
          style={{
            backgroundColor: '#DFF0D8',
            color: colors.success,
            padding: '12px',
            borderRadius: '6px',
            border: `1px solid ${colors.success}`,
          }}
        >
          {success}
        </div>
      )}

      <Card
        title="Test Timeouts Configuration"
        icon={Clock}
        description="Configure timeout values for test operations"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.text, fontWeight: '500' }}>
              Filling Timeout (seconds)
            </label>
            <input
              type="number"
              value={timeouts.filling_timeout}
              onChange={(e) => handleChange('filling_timeout', parseInt(e.target.value) || 0)}
              style={{
                width: '100%',
                padding: '10px',
                border: `1px solid ${colors.border}`,
                borderRadius: '6px',
                fontSize: '16px',
              }}
              min="1"
            />
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.text, fontWeight: '500' }}>
              Regulation Timeout (seconds)
            </label>
            <input
              type="number"
              value={timeouts.regulation_timeout}
              onChange={(e) => handleChange('regulation_timeout', parseInt(e.target.value) || 0)}
              style={{
                width: '100%',
                padding: '10px',
                border: `1px solid ${colors.border}`,
                borderRadius: '6px',
                fontSize: '16px',
              }}
              min="1"
            />
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.text, fontWeight: '500' }}>
              Stabilization Duration (seconds)
            </label>
            <input
              type="number"
              value={timeouts.stabilization_duration}
              onChange={(e) => handleChange('stabilization_duration', parseInt(e.target.value) || 0)}
              style={{
                width: '100%',
                padding: '10px',
                border: `1px solid ${colors.border}`,
                borderRadius: '6px',
                fontSize: '16px',
              }}
              min="1"
            />
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.text, fontWeight: '500' }}>
              Emptying Timeout (seconds)
            </label>
            <input
              type="number"
              value={timeouts.emptying_timeout}
              onChange={(e) => handleChange('emptying_timeout', parseInt(e.target.value) || 0)}
              style={{
                width: '100%',
                padding: '10px',
                border: `1px solid ${colors.border}`,
                borderRadius: '6px',
                fontSize: '16px',
              }}
              min="1"
            />
          </div>

          <div style={{ marginTop: '24px', display: 'flex', gap: '12px' }}>
            <button
              onClick={handleSave}
              disabled={saving}
              style={{
                padding: '12px 24px',
                backgroundColor: colors.primary,
                color: colors.white,
                border: 'none',
                borderRadius: '6px',
                fontSize: '16px',
                fontWeight: 'bold',
                cursor: saving ? 'not-allowed' : 'pointer',
                opacity: saving ? 0.5 : 1,
              }}
            >
              {saving ? 'Saving...' : 'Save Timeouts'}
            </button>
          </div>
        </div>
      </Card>
    </div>
  )
}
