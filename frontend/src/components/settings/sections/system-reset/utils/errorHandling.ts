/**
 * Error handling utilities
 * Provides consistent error handling and logging
 */

export interface ErrorInfo {
  message: string
  code?: string
  details?: unknown
  timestamp: string
}

/**
 * Format error for display
 */
export function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  
  if (typeof error === 'string') {
    return error
  }
  
  if (error && typeof error === 'object' && 'message' in error) {
    return String(error.message)
  }
  
  return 'An unknown error occurred'
}

/**
 * Create error info object
 */
export function createErrorInfo(error: unknown, code?: string): ErrorInfo {
  return {
    message: formatError(error),
    code,
    details: error,
    timestamp: new Date().toISOString(),
  }
}

/**
 * Check if error is a network error
 */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof Error) {
    return (
      error.message.includes('network') ||
      error.message.includes('fetch') ||
      error.message.includes('timeout') ||
      error.message.includes('ECONNREFUSED')
    )
  }
  return false
}

/**
 * Check if error is an authentication error
 */
export function isAuthError(error: unknown): boolean {
  if (error instanceof Error) {
    return (
      error.message.includes('401') ||
      error.message.includes('403') ||
      error.message.includes('unauthorized') ||
      error.message.includes('forbidden') ||
      error.message.toLowerCase().includes('permission')
    )
  }
  return false
}

/**
 * Get user-friendly error message
 */
export function getUserFriendlyError(error: unknown): string {
  const message = formatError(error)
  
  if (isNetworkError(error)) {
    return 'Network error. Please check your connection and try again.'
  }
  
  if (isAuthError(error)) {
    return 'Permission denied. Please log in again.'
  }
  
  // Return original message if it's already user-friendly
  if (message.length < 100 && !message.includes('Error:') && !message.includes('TypeError:')) {
    return message
  }
  
  // Generic fallback
  return 'An error occurred. Please try again or contact support.'
}

/**
 * Log error (can be extended to send to logging service)
 */
export function logError(error: unknown, context?: string): void {
  const errorInfo = createErrorInfo(error)
  const contextPrefix = context ? `[${context}] ` : ''
  
  console.error(`${contextPrefix}Error:`, {
    message: errorInfo.message,
    code: errorInfo.code,
    timestamp: errorInfo.timestamp,
    context,
    details: errorInfo.details,
  })
  
  // TODO: Send to logging service in production
  // if (process.env.NODE_ENV === 'production') {
  //   loggingService.logError(errorInfo, context)
  // }
}

