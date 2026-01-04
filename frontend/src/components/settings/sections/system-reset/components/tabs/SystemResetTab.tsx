/**
 * System Reset Tab Component
 * Main tab for system reset functionality and archive management
 */

import React from 'react'
import type { SystemResetState, SystemResetAction } from '../../types'
import { ResetOptionsCard } from '../cards/ResetOptionsCard'
import { ArchiveManagementCard } from '../cards/ArchiveManagementCard'
import styles from '../../styles/SystemResetSection.module.css'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function SystemResetTab({ state, dispatch }: Props) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <ArchiveManagementCard state={state} dispatch={dispatch} />
      
      <ResetOptionsCard
        options={state.reset.options}
        dispatch={dispatch}
        loading={state.ui.loading}
      />
      
      {state.reset.output && (
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '8px',
            padding: '20px',
            marginBottom: '20px',
            border: '1px solid #e0e0e0',
          }}
        >
          <h3
            style={{
              fontSize: '18px',
              fontWeight: 'bold',
              marginBottom: '12px',
              color: '#333333',
            }}
          >
            Output
          </h3>
          <pre
            style={{
              backgroundColor: '#f8f9fa',
              padding: '12px',
              borderRadius: '4px',
              fontSize: '14px',
              fontFamily: 'monospace',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              color: '#333333',
              maxHeight: '400px',
              overflowY: 'auto',
              margin: 0,
            }}
          >
            {state.reset.output}
          </pre>
        </div>
      )}
    </div>
  )
}

