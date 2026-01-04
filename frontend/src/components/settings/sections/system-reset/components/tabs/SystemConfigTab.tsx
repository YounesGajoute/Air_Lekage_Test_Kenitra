/**
 * System Config Tab Component
 * Configure system settings
 * Shows basic system information (read-only for now)
 */

import React, { useEffect, useState } from 'react'
import { Card } from '../../../../../ui/Card'
import { Settings, Info } from 'lucide-react'
import { colors } from '../../../../../../lib/colors'
import { settingsApi } from '../../../../../../services/settingsApi'
import type { SystemResetState, SystemResetAction } from '../../types'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function SystemConfigTab({ state, dispatch }: Props) {
  const [systemInfo, setSystemInfo] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadSystemInfo()
  }, [])

  const loadSystemInfo = async () => {
    try {
      setLoading(true)
      const settings = await settingsApi.getSystemSettings()
      setSystemInfo({
        test_mode: settings.test_mode || 'sequential',
        test_duration: settings.test_duration || 30,
        require_login: settings.require_login || false,
        session_timeout: settings.session_timeout || 28800,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load system information')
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
        title="System Configuration"
        icon={Settings}
        description="View system-wide configuration settings"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {systemInfo && (
            <>
              <div style={{
                padding: '16px',
                backgroundColor: colors.background,
                borderRadius: '8px',
                border: `1px solid ${colors.border}`,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                  <Info size={18} color={colors.primary} />
                  <div style={{ fontWeight: '600', color: colors.text }}>Test Mode</div>
                </div>
                <div style={{ color: colors.text, fontSize: '16px', textTransform: 'capitalize' }}>
                  {systemInfo.test_mode}
                </div>
              </div>

              <div style={{
                padding: '16px',
                backgroundColor: colors.background,
                borderRadius: '8px',
                border: `1px solid ${colors.border}`,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                  <Info size={18} color={colors.primary} />
                  <div style={{ fontWeight: '600', color: colors.text }}>Test Duration</div>
                </div>
                <div style={{ color: colors.text, fontSize: '16px' }}>
                  {systemInfo.test_duration} seconds
                </div>
              </div>

              <div style={{
                padding: '16px',
                backgroundColor: colors.background,
                borderRadius: '8px',
                border: `1px solid ${colors.border}`,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                  <Info size={18} color={colors.primary} />
                  <div style={{ fontWeight: '600', color: colors.text }}>Login Required</div>
                </div>
                <div style={{ color: colors.text, fontSize: '16px' }}>
                  {systemInfo.require_login ? 'Yes' : 'No'}
                </div>
              </div>

              <div style={{
                padding: '16px',
                backgroundColor: colors.background,
                borderRadius: '8px',
                border: `1px solid ${colors.border}`,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                  <Info size={18} color={colors.primary} />
                  <div style={{ fontWeight: '600', color: colors.text }}>Session Timeout</div>
                </div>
                <div style={{ color: colors.text, fontSize: '16px' }}>
                  {Math.floor(systemInfo.session_timeout / 3600)} hours
                </div>
              </div>
            </>
          )}

          <p style={{ color: colors.textSecondary, fontSize: '14px', marginTop: '16px', fontStyle: 'italic' }}>
            Note: To modify system settings, use the General Settings section.
            This view shows read-only system configuration information.
          </p>
        </div>
      </Card>
    </div>
  )
}
