/**
 * SystemError Class
 * 
 * Standardized error class for Air Leakage Test System
 * Integrates with error.config.json for error definitions
 */

import type {
  ErrorSeverity,
  ErrorCategory,
  RecoveryConfig,
  ErrorContext,
  ErrorDisplayConfig,
  SystemErrorOptions
} from '../types/errors'

export class SystemError extends Error {
  public readonly code: string
  public readonly severity: ErrorSeverity
  public readonly category: ErrorCategory
  public readonly description?: string
  public readonly recovery: RecoveryConfig
  public readonly context: ErrorContext
  public readonly display?: ErrorDisplayConfig
  public readonly possible_causes?: string[]
  public readonly troubleshooting?: string[]
  public readonly originalError?: Error
  public readonly timestamp: Date

  constructor(options: SystemErrorOptions) {
    const message = options.message || `Error ${options.code}`
    super(message)

    this.name = 'SystemError'
    this.code = options.code
    this.severity = options.severity
    this.category = options.category
    this.description = options.description
    this.recovery = options.recovery
    this.context = options.context || {}
    this.display = options.display
    this.possible_causes = options.possible_causes
    this.troubleshooting = options.troubleshooting
    this.originalError = options.originalError
    this.timestamp = options.timestamp || new Date()

    // Preserve stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, SystemError)
    }

    // Include original error stack if available
    if (options.originalError?.stack) {
      this.stack = `${this.stack}\n--- Original Error ---\n${options.originalError.stack}`
    }
  }

  /**
   * Format error message with context
   */
  formatMessage(): string {
    let formatted = this.message

    // Replace placeholders in message with context values
    if (this.context) {
      for (const [key, value] of Object.entries(this.context)) {
        const placeholder = `{${key}}`
        if (formatted.includes(placeholder)) {
          formatted = formatted.replace(new RegExp(placeholder, 'g'), String(value))
        }
      }
    }

    return formatted
  }

  /**
   * Get user-friendly display message
   */
  getDisplayMessage(): string {
    if (this.display?.main_message) {
      let formatted = this.display.main_message
      if (this.context) {
        for (const [key, value] of Object.entries(this.context)) {
          const placeholder = `{${key}}`
          if (formatted.includes(placeholder)) {
            formatted = formatted.replace(new RegExp(placeholder, 'g'), String(value))
          }
        }
      }
      return formatted
    }
    return this.formatMessage()
  }

  /**
   * Get status message
   */
  getStatusMessage(): string {
    if (this.display?.status_message) {
      let formatted = this.display.status_message
      if (this.context) {
        for (const [key, value] of Object.entries(this.context)) {
          const placeholder = `{${key}}`
          if (formatted.includes(placeholder)) {
            formatted = formatted.replace(new RegExp(placeholder, 'g'), String(value))
          }
        }
      }
      return formatted
    }
    return this.description || this.message
  }

  /**
   * Convert to JSON for logging
   */
  toJSON(): any {
    return {
      code: this.code,
      severity: this.severity,
      category: this.category,
      message: this.message,
      description: this.description,
      context: this.context,
      recovery: this.recovery,
      timestamp: this.timestamp.toISOString(),
      stack: this.stack,
      originalError: this.originalError?.message,
    }
  }
}

