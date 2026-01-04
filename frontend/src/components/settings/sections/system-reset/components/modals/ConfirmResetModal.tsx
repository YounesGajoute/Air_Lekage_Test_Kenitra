/**
 * Confirmation modal for system reset
 */

import React from 'react'
import { colors } from '../../../../../../lib/colors'
import type { ResetOptions, SystemResetAction } from '../../types'
import { MESSAGES } from '../../constants/messages'
import styles from '../../styles/SystemResetSection.module.css'

interface Props {
  options: ResetOptions
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmResetModal({ options, onConfirm, onCancel }: Props) {
  const selectedOptions: string[] = []
  if (options.all) selectedOptions.push('All data and configurations')
  if (options.testData) selectedOptions.push('Test data')
  if (options.calibration) selectedOptions.push('Calibration data')
  if (options.state) selectedOptions.push('System state')
  if (options.config) selectedOptions.push('Configuration')
  
  return (
    <div
      className={styles.modalOverlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-reset-title"
    >
      <div
        className={styles.modalContent}
        onClick={(e) => e.stopPropagation()}
      >
        <h3
          id="confirm-reset-title"
          className={styles.modalTitle}
        >
          ⚠️ Warning: System Reset
        </h3>

        <div className={styles.modalBody}>
          <p style={{ color: colors.text, marginBottom: '10px', fontSize: '16px', lineHeight: '1.6', fontWeight: '500' }}>
            Are you <strong>ABSOLUTELY SURE</strong> you want to perform a system reset?
          </p>
          <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5', marginBottom: '10px' }}>
            This action will reset the selected components:
          </p>
          <ul style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5', marginLeft: '20px', marginBottom: '10px' }}>
            {selectedOptions.map((opt, idx) => (
              <li key={idx}>{opt}</li>
            ))}
          </ul>
          {!options.noBackup && (
            <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5' }}>
              A backup will be created before reset.
            </p>
          )}
          {options.noBackup && (
            <p style={{ color: colors.error, fontSize: '14px', lineHeight: '1.5', fontWeight: 'bold' }}>
              ⚠️ {MESSAGES.NO_BACKUP_WARNING}
            </p>
          )}
          <p style={{ color: colors.error, fontSize: '14px', lineHeight: '1.5', marginTop: '10px', fontWeight: 'bold' }}>
            This action cannot be undone.
          </p>
        </div>

        <div className={styles.modalFooter}>
          <button
            onClick={onCancel}
            className={`${styles.button} ${styles.buttonSecondary}`}
            aria-label="Cancel reset"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className={`${styles.button} ${styles.buttonDanger}`}
            aria-label="Confirm system reset"
          >
            Confirm Reset
          </button>
        </div>
      </div>
    </div>
  )
}

