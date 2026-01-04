/**
 * EtherCAT Config Tab Component
 * Configure EtherCAT settings
 */

import React from 'react'
import { Card } from '../../../../../ui/Card'
import { Network } from 'lucide-react'
import { colors } from '../../../../../../lib/colors'
import type { SystemResetState, SystemResetAction } from '../../types'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function EthercatConfigTab({ state, dispatch }: Props) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <Card
        title="EtherCAT Configuration"
        icon={Network}
        description="Configure EtherCAT network settings"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <p style={{ color: colors.textSecondary, fontSize: '14px' }}>
            EtherCAT configuration is managed through system configuration files.
            The EtherCAT network interface and device settings are configured at the system level.
          </p>
          <div style={{
            padding: '16px',
            backgroundColor: colors.background,
            borderRadius: '8px',
            border: `1px solid ${colors.border}`,
          }}>
            <div style={{ color: colors.text, fontWeight: '500', marginBottom: '8px' }}>
              Configuration Location
            </div>
            <div style={{ color: colors.textSecondary, fontSize: '14px', fontFamily: 'monospace' }}>
              /home/bot/Air_Leakage_Test/config/ethercat.json
            </div>
          </div>
          <p style={{ color: colors.textSecondary, fontSize: '14px', fontStyle: 'italic', marginTop: '8px' }}>
            To modify EtherCAT settings, edit the configuration file and restart the system.
          </p>
        </div>
      </Card>
    </div>
  )
}
