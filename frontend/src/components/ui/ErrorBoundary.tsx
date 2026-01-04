import React, { Component, ErrorInfo, ReactNode } from 'react'
import { colors } from '../../lib/colors'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
  errorInfo: ErrorInfo | null
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    }
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      error,
      errorInfo: null,
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo)
    console.error('Error message:', error.message)
    console.error('Error stack:', error.stack)
    console.error('Component stack:', errorInfo.componentStack)
    this.setState({
      error,
      errorInfo,
    })
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      return (
        <div
          style={{
            padding: '40px',
            textAlign: 'center',
            color: colors.text,
            backgroundColor: colors.background,
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <h2 style={{ color: colors.error, marginBottom: '20px' }}>
            Something went wrong
          </h2>
          <p style={{ color: colors.textSecondary, marginBottom: '20px' }}>
            {this.state.error?.message || 'An unexpected error occurred'}
          </p>
          {this.state.error?.message?.includes('error #321') && (
            <div style={{ 
              marginBottom: '20px', 
              padding: '15px', 
              backgroundColor: '#FFF3CD', 
              border: '1px solid #FFC107',
              borderRadius: '5px',
              maxWidth: '600px'
            }}>
              <p style={{ margin: 0, fontWeight: 'bold', color: '#856404' }}>
                React Error #321: Invalid hook call or rendering issue
              </p>
              <p style={{ margin: '10px 0 0 0', fontSize: '14px', color: '#856404' }}>
                This usually indicates a React version mismatch, multiple React instances, 
                or hooks being called incorrectly. Check the console for more details.
              </p>
            </div>
          )}
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null, errorInfo: null })
              window.location.reload()
            }}
            style={{
              padding: '10px 20px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '5px',
              cursor: 'pointer',
              fontSize: '16px',
            }}
          >
            Reload Page
          </button>
          {(import.meta.env.DEV || process.env.NODE_ENV === 'development') && this.state.errorInfo && (
            <details style={{ marginTop: '20px', textAlign: 'left', maxWidth: '800px' }}>
              <summary style={{ cursor: 'pointer', marginBottom: '10px' }}>
                Error Details
              </summary>
              <pre
                style={{
                  backgroundColor: colors.grey,
                  padding: '15px',
                  borderRadius: '5px',
                  overflow: 'auto',
                  fontSize: '12px',
                }}
              >
                {this.state.error?.stack}
                {'\n\n'}
                {this.state.errorInfo.componentStack}
              </pre>
            </details>
          )}
        </div>
      )
    }

    return this.props.children
  }
}

