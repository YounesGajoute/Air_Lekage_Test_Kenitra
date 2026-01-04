/**
 * SystemResetSection - Main orchestrator component
 * Refactored from 427+ lines to < 200 lines
 * All complex logic is in hooks and child components
 */

import { useReducer } from 'react'
import { useAuth } from '../../../../hooks/useAuth'
import { colors } from '../../../../lib/colors'
import { AlertTriangle } from 'lucide-react'
import { SystemResetErrorBoundary } from './components/SystemResetErrorBoundary'
import { TabNavigation } from './components/TabNavigation'
import { TabContent } from './components/TabContent'
import { ConfirmResetModal } from './components/modals/ConfirmResetModal'
import { systemResetReducer, initialState } from './state/reducer'
import { useSystemReset } from './hooks/useSystemReset'
import styles from './styles/SystemResetSection.module.css'

export default function SystemResetSection() {
  return (
    <SystemResetErrorBoundary>
      <SystemResetSectionContent />
    </SystemResetErrorBoundary>
  )
}

function SystemResetSectionContent() {
  const { user } = useAuth()
  const [state, dispatch] = useReducer(systemResetReducer, initialState)
  const { executeReset } = useSystemReset(dispatch)
  
  // Check admin bypass
  const isAdminBypassed = 
    user?.username === 'admin' && 
    (user?.is_bypassed === true || user?.is_bypassed === 1)
  
  if (!isAdminBypassed) {
    return <AccessDeniedScreen />
  }
  
  const handleConfirmReset = () => {
    executeReset(state.reset.options)
  }
  
  return (
    <div className={styles.container}>
      <h2
        style={{
          fontSize: '24px',
          fontWeight: 'bold',
          marginBottom: '20px',
          color: colors.text,
          fontFamily: 'Arial, sans-serif',
        }}
      >
        System Reset
      </h2>
      
      {state.ui.error && (
        <div
          style={{
            backgroundColor: '#F2DEDE',
            color: colors.error,
            padding: '12px',
            borderRadius: '6px',
            marginBottom: '20px',
            border: `1px solid ${colors.error}`,
          }}
          role="alert"
        >
          {state.ui.error}
        </div>
      )}
      
      {state.ui.success && (
        <div
          style={{
            backgroundColor: '#DFF0D8',
            color: colors.success,
            padding: '12px',
            borderRadius: '6px',
            marginBottom: '20px',
            border: `1px solid ${colors.success}`,
          }}
          role="alert"
        >
          {state.ui.success}
        </div>
      )}
      
      <TabNavigation
        activeTab={state.ui.activeTab}
        onTabChange={(tab) => dispatch({ type: 'SET_ACTIVE_TAB', payload: tab })}
      />
      
      <TabContent state={state} dispatch={dispatch} />
      
      {state.ui.modals.showConfirmation && (
        <ConfirmResetModal
          options={state.reset.options}
          onConfirm={handleConfirmReset}
          onCancel={() => dispatch({ type: 'CLOSE_MODAL', payload: 'showConfirmation' })}
        />
      )}
    </div>
  )
}

function AccessDeniedScreen() {
  return (
    <div className={styles.accessDenied}>
      <AlertTriangle size={48} className={styles.accessDeniedIcon} />
      <p style={{ fontSize: '18px', fontWeight: 'bold', color: colors.error }}>
        Access Denied
      </p>
      <p style={{ color: colors.textSecondary }}>
        System Reset is only available to bypass admin
      </p>
    </div>
  )
}

