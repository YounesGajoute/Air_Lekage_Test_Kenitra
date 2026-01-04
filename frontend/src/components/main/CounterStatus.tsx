import { useState, useEffect, useCallback } from 'react'
import { colors } from '../../lib/colors'
import { counterApi } from '../../services/counterApi'
import type { CounterState } from '../../types/counter.types'

interface CounterStatusProps {
  visible: boolean
}

export function CounterStatus({ visible }: CounterStatusProps) {
  const [counterState, setCounterState] = useState<CounterState | null>(null)
  const [, setLoading] = useState(false)

  const loadCounterStatus = useCallback(async () => {
    setLoading(true)
    try {
      const status = await counterApi.getCounterStatus()
      setCounterState(status)
    } catch (error) {
      console.error('Error loading counter status:', error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!visible) return

    loadCounterStatus()
    const interval = setInterval(loadCounterStatus, 5000) // Refresh every 5 seconds

    return () => clearInterval(interval)
  }, [visible, loadCounterStatus])

  if (!visible || !counterState) {
    return null
  }

  return (
    <div
      style={{
        backgroundColor: colors.grey,
        border: `2px solid ${colors.border}`,
        borderRadius: '8px',
        padding: '15px',
        marginTop: '10px',
      }}
    >
      <div
        style={{
          fontSize: '18px',
          fontWeight: 'bold',
          color: colors.text,
          marginBottom: '10px',
          fontFamily: 'Arial, sans-serif',
        }}
      >
        Counter Status
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: '10px',
          fontSize: '16px',
          fontFamily: 'Arial, sans-serif',
        }}
      >
        <div>
          <span style={{ color: colors.textSecondary }}>Current Counter: </span>
          <span style={{ fontWeight: 'bold', color: colors.primary }}>
            {counterState.current_counter.toString().padStart(5, '0')}
          </span>
        </div>
        <div>
          <span style={{ color: colors.textSecondary }}>Expected Next: </span>
          <span style={{ fontWeight: 'bold', color: colors.success }}>
            {counterState.expected_next.toString().padStart(5, '0')}
          </span>
        </div>
        <div>
          <span style={{ color: colors.textSecondary }}>Scans Today: </span>
          <span style={{ fontWeight: 'bold', color: colors.text }}>
            {counterState.scans_today}
          </span>
        </div>
        {counterState.last_reference_id && (
          <div>
            <span style={{ color: colors.textSecondary }}>Last Reference: </span>
            <span style={{ fontWeight: 'bold', color: colors.text }}>
              {counterState.last_reference_id}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

