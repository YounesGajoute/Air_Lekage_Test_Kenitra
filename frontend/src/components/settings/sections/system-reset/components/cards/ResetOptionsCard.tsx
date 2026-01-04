/**
 * Reset Options Card Component
 * Self-contained card for reset options selection
 */

import React from 'react'
import { Database } from 'lucide-react'
import { Card } from '../../../../../ui/Card'
import type { ResetOptions, SystemResetAction } from '../../types'
import styles from '../../styles/SystemResetSection.module.css'

interface Props {
  options: ResetOptions
  dispatch: React.Dispatch<SystemResetAction>
  loading?: boolean
}

export function ResetOptionsCard({ options, dispatch, loading = false }: Props) {
  const handleOptionChange = (option: keyof ResetOptions) => {
    const newValue = !options[option]
    
    if (option === 'all' && newValue) {
      // If "all" is selected, unselect individual options
      dispatch({
        type: 'UPDATE_RESET_OPTIONS',
        payload: {
          all: true,
          testData: false,
          calibration: false,
          state: false,
          config: false,
        }
      })
    } else {
      dispatch({
        type: 'UPDATE_RESET_OPTIONS',
        payload: { [option]: newValue }
      })
    }
  }
  
  const hasSelection = options.all || options.testData || options.calibration || options.state || options.config
  
  return (
    <Card
      title="Reset Options"
      icon={Database}
      description="Select which data categories to clear"
    >
      <div className={styles.checkboxGroup}>
        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={options.all}
            onChange={() => handleOptionChange('all')}
            className={styles.checkboxInput}
            aria-label="Reset all categories"
          />
          <span>Reset All</span>
        </label>

        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={options.testData}
            onChange={() => handleOptionChange('testData')}
            disabled={options.all}
            className={styles.checkboxInput}
            style={{ opacity: options.all ? 0.5 : 1 }}
            aria-label="Reset test data"
          />
          <span style={{ opacity: options.all ? 0.5 : 1 }}>Test Data</span>
        </label>

        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={options.calibration}
            onChange={() => handleOptionChange('calibration')}
            disabled={options.all}
            className={styles.checkboxInput}
            style={{ opacity: options.all ? 0.5 : 1 }}
            aria-label="Reset calibration data"
          />
          <span style={{ opacity: options.all ? 0.5 : 1 }}>Calibration</span>
        </label>

        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={options.state}
            onChange={() => handleOptionChange('state')}
            disabled={options.all}
            className={styles.checkboxInput}
            style={{ opacity: options.all ? 0.5 : 1 }}
            aria-label="Reset system state"
          />
          <span style={{ opacity: options.all ? 0.5 : 1 }}>State</span>
        </label>

        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={options.config}
            onChange={() => handleOptionChange('config')}
            disabled={options.all}
            className={styles.checkboxInput}
            style={{ opacity: options.all ? 0.5 : 1 }}
            aria-label="Reset configuration"
          />
          <span style={{ opacity: options.all ? 0.5 : 1 }}>Config</span>
        </label>

        <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid #e0e0e0' }}>
          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              checked={options.dryRun}
              onChange={() => handleOptionChange('dryRun')}
              className={styles.checkboxInput}
              aria-label="Dry run mode"
            />
            <span>Dry Run (Preview only, no changes)</span>
          </label>

          <label className={styles.checkboxLabel} style={{ marginTop: '12px' }}>
            <input
              type="checkbox"
              checked={options.noBackup}
              onChange={() => handleOptionChange('noBackup')}
              className={styles.checkboxInput}
              aria-label="Skip backup creation"
            />
            <span>No Backup (Skip backup creation)</span>
          </label>
        </div>
      </div>

      <div style={{ marginTop: '24px', display: 'flex', gap: '12px' }}>
        <button
          onClick={() => dispatch({ type: 'OPEN_MODAL', payload: 'showConfirmation' })}
          disabled={loading || !hasSelection}
          className={`${styles.button} ${options.dryRun ? styles.buttonPrimary : styles.buttonDanger}`}
          style={{
            opacity: (loading || !hasSelection) ? 0.5 : 1,
            cursor: (loading || !hasSelection) ? 'not-allowed' : 'pointer',
          }}
          aria-label={options.dryRun ? 'Preview reset' : 'Reset system'}
        >
          {loading ? 'Processing...' : (options.dryRun ? 'Preview Reset' : 'Reset System')}
        </button>
      </div>
    </Card>
  )
}

