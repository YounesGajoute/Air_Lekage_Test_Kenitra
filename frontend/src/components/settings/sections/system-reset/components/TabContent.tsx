/**
 * Tab Content Component
 * Renders content based on active tab
 */

import React from 'react'
import type { SystemResetState, SystemResetAction } from '../types'
import { SystemResetTab } from './tabs/SystemResetTab'
import { SystemConfigTab } from './tabs/SystemConfigTab'
import { TestTimeoutsTab } from './tabs/TestTimeoutsTab'
import { GPIOConfigTab } from './tabs/GPIOConfigTab'
import { EthercatConfigTab } from './tabs/EthercatConfigTab'
import { ServiceStatusTab } from './tabs/ServiceStatusTab'
import { ServiceControlTab } from './tabs/ServiceControlTab'
import { ShellScriptsTab } from './tabs/ShellScriptsTab'

interface Props {
  state: SystemResetState
  dispatch: React.Dispatch<SystemResetAction>
}

export function TabContent({ state, dispatch }: Props) {
  switch (state.ui.activeTab) {
    case 'system-reset':
      return <SystemResetTab state={state} dispatch={dispatch} />
    case 'system-config':
      return <SystemConfigTab state={state} dispatch={dispatch} />
    case 'test-timeouts':
      return <TestTimeoutsTab state={state} dispatch={dispatch} />
    case 'gpio-config':
      return <GPIOConfigTab state={state} dispatch={dispatch} />
    case 'ethercat-config':
      return <EthercatConfigTab state={state} dispatch={dispatch} />
    case 'service-status':
      return <ServiceStatusTab state={state} dispatch={dispatch} />
    case 'service-control':
      return <ServiceControlTab state={state} dispatch={dispatch} />
    case 'shell-scripts':
      return <ShellScriptsTab state={state} dispatch={dispatch} />
    default:
      return <SystemResetTab state={state} dispatch={dispatch} />
  }
}

