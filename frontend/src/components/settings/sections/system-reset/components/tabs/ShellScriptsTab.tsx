/**
 * Shell Scripts Tab Component
 * Manage shell scripts
 */

import React, { useState } from 'react'
import { Card } from '../../../../../ui/Card'
import { Terminal } from 'lucide-react'
import { colors } from '../../../../../../lib/colors'
import ipcClient from '../../../../../../services/ipcClient'
import type { SystemResetState, SystemResetAction } from '../../types'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function ShellScriptsTab({ state, dispatch }: Props) {
  const [scriptPath, setScriptPath] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [output, setOutput] = useState<string>('')

  const handleExecute = async () => {
    if (!scriptPath.trim()) {
      setError('Please enter a script path')
      return
    }

    try {
      setLoading(true)
      setError(null)
      setSuccess(null)
      setOutput('')
      const result = await ipcClient.executeShellScript(scriptPath.trim())
      if (result && result.success) {
        setSuccess('Script executed successfully')
        setOutput(result.output || 'Script completed')
        setTimeout(() => setSuccess(null), 3000)
      } else {
        setError(result?.error || 'Script execution failed')
        setOutput(result?.output || '')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to execute script')
    } finally {
      setLoading(false)
    }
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
        title="Shell Scripts"
        icon={Terminal}
        description="Execute shell scripts on the system"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '8px', color: colors.text, fontWeight: '500' }}>
              Script Path
            </label>
            <input
              type="text"
              value={scriptPath}
              onChange={(e) => setScriptPath(e.target.value)}
              placeholder="/path/to/script.sh"
              style={{
                width: '100%',
                padding: '10px',
                border: `1px solid ${colors.border}`,
                borderRadius: '6px',
                fontSize: '16px',
                fontFamily: 'monospace',
              }}
            />
            <p style={{ color: colors.textSecondary, fontSize: '12px', marginTop: '4px' }}>
              Enter the full path to the shell script to execute
            </p>
          </div>

          <div style={{ display: 'flex', gap: '12px' }}>
            <button
              onClick={handleExecute}
              disabled={loading || !scriptPath.trim()}
              style={{
                padding: '12px 24px',
                backgroundColor: colors.primary,
                color: colors.white,
                border: 'none',
                borderRadius: '6px',
                fontSize: '16px',
                fontWeight: 'bold',
                cursor: (loading || !scriptPath.trim()) ? 'not-allowed' : 'pointer',
                opacity: (loading || !scriptPath.trim()) ? 0.5 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Terminal size={18} />
              {loading ? 'Executing...' : 'Execute Script'}
            </button>
          </div>

          {output && (
            <div
              style={{
                backgroundColor: colors.white,
                borderRadius: '8px',
                padding: '16px',
                border: `1px solid ${colors.border}`,
              }}
            >
              <div style={{ fontWeight: '600', marginBottom: '12px', color: colors.text }}>
                Output
              </div>
              <pre
                style={{
                  backgroundColor: colors.background,
                  padding: '12px',
                  borderRadius: '4px',
                  fontSize: '14px',
                  fontFamily: 'monospace',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  color: colors.text,
                  maxHeight: '400px',
                  overflowY: 'auto',
                  margin: 0,
                }}
              >
                {output}
              </pre>
            </div>
          )}
        </div>
      </Card>
    </div>
  )
}
