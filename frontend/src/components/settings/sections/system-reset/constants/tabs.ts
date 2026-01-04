/**
 * Tab configuration constants
 */

import type { SystemTab } from '../types'

export const TABS: SystemTab[] = [
  'system-reset',
  'system-config',
  'test-timeouts',
  'gpio-config',
  'ethercat-config',
  'service-status',
  'service-control',
  'shell-scripts',
]

export const TAB_LABELS: Record<SystemTab, string> = {
  'system-reset': 'System Reset',
  'system-config': 'System Config',
  'test-timeouts': 'Test Timeouts',
  'gpio-config': 'GPIO Config',
  'ethercat-config': 'EtherCAT Config',
  'service-status': 'Service Status',
  'service-control': 'Service Control',
  'shell-scripts': 'Shell Scripts',
}

export const TAB_DESCRIPTIONS: Record<SystemTab, string> = {
  'system-reset': 'Reset system data and configurations',
  'system-config': 'Configure system settings',
  'test-timeouts': 'Configure test timeout values',
  'gpio-config': 'Configure GPIO pins',
  'ethercat-config': 'Configure EtherCAT settings',
  'service-status': 'View service status',
  'service-control': 'Control system services',
  'shell-scripts': 'Manage shell scripts',
}

