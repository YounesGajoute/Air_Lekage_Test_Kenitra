/**
 * Error boundary for SystemResetSection
 * Prevents entire app crash on component errors
 */

import React, { Component, type ErrorInfo, type ReactNode } from 'react'
import { colors } from '../../../../../lib/colors'
import { AlertTriangle } from 'lucide-react'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
}

export class SystemResetErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }
  
  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }
  
  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('SystemResetSection error:', error, errorInfo)
    // TODO: Send to error logging service in production
    // if (process.env.NODE_ENV === 'production') {
    //   errorLoggingService.log(error, errorInfo)
    // }
  }
  
  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div style={{ 
          padding: '40px', 
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '20px',
        }}>
          <AlertTriangle size={48} color={colors.error} />
          <h2 style={{ 
            color: colors.error, 
            fontSize: '24px',
            fontWeight: 'bold',
            margin: 0,
          }}>
            Something went wrong
          </h2>
          <p style={{ 
            color: colors.textSecondary, 
            fontSize: '16px',
            margin: 0,
          }}>
            {this.state.error?.message || 'An unexpected error occurred'}
          </p>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null })
              window.location.reload()
            }}
            style={{
              padding: '12px 24px',
              backgroundColor: colors.primary,
              color: colors.white,
              border: 'none',
              borderRadius: '6px',
              fontSize: '16px',
              fontWeight: 'bold',
              cursor: 'pointer',
              marginTop: '10px',
            }}
          >
            Reload Page
          </button>
        </div>
      )
    }
    
    return this.props.children
  }
}

