/**
 * Tab Navigation Component
 * Handles tab switching
 */

import React from 'react'
import type { SystemTab } from '../types'
import { TABS, TAB_LABELS } from '../constants/tabs'
import styles from '../styles/SystemResetSection.module.css'

interface Props {
  activeTab: SystemTab
  onTabChange: (tab: SystemTab) => void
}

export function TabNavigation({ activeTab, onTabChange }: Props) {
  return (
    <div className={styles.tabNavigation} role="tablist">
      {TABS.map((tab) => (
        <button
          key={tab}
          onClick={() => onTabChange(tab)}
          className={`${styles.tabButton} ${activeTab === tab ? styles.tabButtonActive : ''}`}
          role="tab"
          aria-selected={activeTab === tab}
          aria-controls={`tab-panel-${tab}`}
        >
          {TAB_LABELS[tab]}
        </button>
      ))}
    </div>
  )
}

