/**
 * Service Control Tab Component
 * Control system services
 */

import React, { useEffect, useState } from 'react'
import { Card } from '../../../../../ui/Card'
import { Power, Play, Square, RotateCw } from 'lucide-react'
import { colors } from '../../../../../../lib/colors'
import ipcClient from '../../../../../../services/ipcClient'
import type { SystemResetState, SystemResetAction, ServiceInfo } from '../../types'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function ServiceControlTab({ state, dispatch }: Props) {
  const [services, setServices] = useState<ServiceInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [controlling, setControlling] = useState<string | null>(null)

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

  const handleServiceControl = async (serviceName: string, action: 'start' | 'stop' | 'restart') => {
    try {
      setControlling(serviceName)
      setError(null)
      setSuccess(null)
      const result = await ipcClient.controlService(serviceName, action)
      if (result && result.success) {
        setSuccess(`Service ${action}ed successfully`)
        setTimeout(() => setSuccess(null), 3000)
        await loadServices() // Refresh list
      } else {
        setError(result?.error || `Failed to ${action} service`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action} service`)
    } finally {
      setControlling(null)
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
        title="Service Control"
        icon={Power}
        description="Start, stop, and restart system services"
      >
        {services.length === 0 ? (
          <p style={{ color: colors.textSecondary, fontSize: '14px', textAlign: 'center', padding: '40px' }}>
            No services found
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {services.map((service, index) => {
              const isActive = service.status === 'active'
              const isControlling = controlling === service.name

              return (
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
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: '600', color: colors.text, fontSize: '16px' }}>
                      {service.displayName || service.name}
                    </div>
                    <div style={{ color: colors.textSecondary, fontSize: '14px', marginTop: '4px' }}>
                      Status: <span style={{ textTransform: 'capitalize' }}>{service.status || 'unknown'}</span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {!isActive && (
                      <button
                        onClick={() => handleServiceControl(service.name, 'start')}
                        disabled={isControlling}
                        style={{
                          padding: '8px 16px',
                          backgroundColor: colors.success,
                          color: colors.white,
                          border: 'none',
                          borderRadius: '6px',
                          fontSize: '14px',
                          fontWeight: '500',
                          cursor: isControlling ? 'not-allowed' : 'pointer',
                          opacity: isControlling ? 0.5 : 1,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <Play size={16} />
                        Start
                      </button>
                    )}
                    {isActive && (
                      <button
                        onClick={() => handleServiceControl(service.name, 'stop')}
                        disabled={isControlling}
                        style={{
                          padding: '8px 16px',
                          backgroundColor: colors.error,
                          color: colors.white,
                          border: 'none',
                          borderRadius: '6px',
                          fontSize: '14px',
                          fontWeight: '500',
                          cursor: isControlling ? 'not-allowed' : 'pointer',
                          opacity: isControlling ? 0.5 : 1,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <Square size={16} />
                        Stop
                      </button>
                    )}
                    <button
                      onClick={() => handleServiceControl(service.name, 'restart')}
                      disabled={isControlling}
                      style={{
                        padding: '8px 16px',
                        backgroundColor: colors.warning,
                        color: colors.white,
                        border: 'none',
                        borderRadius: '6px',
                        fontSize: '14px',
                        fontWeight: '500',
                        cursor: isControlling ? 'not-allowed' : 'pointer',
                        opacity: isControlling ? 0.5 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <RotateCw size={16} />
                      Restart
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
