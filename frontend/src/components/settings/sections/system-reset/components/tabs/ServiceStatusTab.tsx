/**
 * Service Status Tab Component
 * View service status
 */

import React, { useEffect, useState } from 'react'
import { Card } from '../../../../../ui/Card'
import { Activity, CheckCircle, XCircle, AlertCircle } from 'lucide-react'
import { colors } from '../../../../../../lib/colors'
import ipcClient from '../../../../../../services/ipcClient'
import type { SystemResetState, SystemResetAction, ServiceInfo } from '../../types'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function ServiceStatusTab({ state, dispatch }: Props) {
  const [services, setServices] = useState<ServiceInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadServices()
  }, [])

  const loadServices = async () => {
    try {
      setLoading(true)
      setError(null)
      const result = await ipcClient.listServices()
      if (result && Array.isArray(result)) {
        setServices(result)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load services')
    } finally {
      setLoading(false)
    }
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'active':
        return <CheckCircle size={20} color={colors.success} />
      case 'inactive':
        return <XCircle size={20} color={colors.disabled} />
      case 'failed':
        return <AlertCircle size={20} color={colors.error} />
      default:
        return <AlertCircle size={20} color={colors.textSecondary} />
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return colors.success
      case 'inactive':
        return colors.disabled
      case 'failed':
        return colors.error
      default:
        return colors.textSecondary
    }
  }

  if (loading) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', color: colors.textSecondary }}>
        Loading services...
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
        title="Service Status"
        icon={Activity}
        description="View status of system services"
      >
        {services.length === 0 ? (
          <p style={{ color: colors.textSecondary, fontSize: '14px', textAlign: 'center', padding: '40px' }}>
            No services found
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {services.map((service, index) => (
              <div
                key={index}
                style={{
                  padding: '16px',
                  backgroundColor: colors.background,
                  borderRadius: '8px',
                  border: `1px solid ${colors.border}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1 }}>
                  {getStatusIcon(service.status || 'unknown')}
                  <div>
                    <div style={{ fontWeight: '600', color: colors.text, fontSize: '16px' }}>
                      {service.displayName || service.name}
                    </div>
                    {service.systemctlName && (
                      <div style={{ color: colors.textSecondary, fontSize: '14px', marginTop: '4px' }}>
                        {service.systemctlName}
                      </div>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span style={{
                    color: getStatusColor(service.status || 'unknown'),
                    fontWeight: '500',
                    fontSize: '14px',
                    textTransform: 'capitalize',
                  }}>
                    {service.status || 'unknown'}
                  </span>
                  {service.enabled && (
                    <span style={{
                      color: colors.textSecondary,
                      fontSize: '12px',
                      padding: '4px 8px',
                      backgroundColor: colors.background,
                      borderRadius: '4px',
                    }}>
                      Enabled
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
