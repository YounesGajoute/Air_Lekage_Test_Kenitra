/**
 * ErrorHandler - Centralized Error Handling System
 * 
 * Hardware mode-aware error handler that integrates with error.config.json
 * Provides error creation, validation, and hardware mode-specific error mapping
 */

import { SystemError } from './SystemError'
import type { ErrorSeverity, ErrorCategory, RecoveryConfig, ErrorContext, ErrorDisplayConfig } from '../types/errors'
import { loadErrorConfig, findErrorDefinition, type ErrorDefinition } from '../config/ErrorConfig'
import { HARDWARE_MODE, IS_ETHERCAT_MODE, IS_UART_MODE, IS_GPIO_MODE } from '../constants/hardwareConfig'

export class ErrorHandler {
  private static errorConfig = loadErrorConfig()

  /**
   * Create SystemError from error definition in config
   */
  static createErrorFromConfig(
    errorKey: string,
    category: ErrorCategory,
    context?: ErrorContext,
    originalError?: Error
  ): SystemError | null {
    const categoryErrors = this.errorConfig.error_config.error_categories[category]?.errors
    if (!categoryErrors) return null

    const errorDef = categoryErrors[errorKey]
    if (!errorDef) return null

    return this.createSystemError(errorDef, category, context, originalError)
  }

  /**
   * Create SystemError from error message (auto-detects from config)
   */
  static createErrorFromMessage(
    errorMessage: string,
    category: ErrorCategory = 'hardware',
    context?: ErrorContext,
    originalError?: Error
  ): SystemError {
    const errorDef = findErrorDefinition(errorMessage, this.errorConfig)

    if (errorDef) {
      return this.createSystemError(errorDef, category, context, originalError)
    }

    // Fallback: Create generic error
    return new SystemError({
      code: 'UNKNOWN_ERROR',
      severity: 'high',
      category,
      message: errorMessage,
      description: errorMessage,
      recovery: {
        action: 'log_and_continue',
        retry: false,
        notify_operator: true,
        log_to_database: true
      },
      context: context || {},
      originalError
    })
  }

  /**
   * Get hardware-specific error code based on current hardware mode
   */
  static getHardwareInitErrorCode(): string {
    if (IS_ETHERCAT_MODE) {
      return 'HW_021' // ETHERCAT_INIT_FAILED
    } else if (IS_UART_MODE) {
      return 'HW_011' // COMMUNICATION_IO_MODULE_INIT_FAILED
    } else if (IS_GPIO_MODE) {
      return 'HW_001' // GPIO_INIT_FAILED
    }
    return 'HW_001' // Default to GPIO
  }

  /**
   * Create hardware initialization error with mode-specific details
   */
  static createHardwareInitError(
    originalError: Error,
    context?: ErrorContext
  ): SystemError {
    const errorCode = this.getHardwareInitErrorCode()
    
    // Try to find error definition from config
    const errorDef = this.findErrorByCode(errorCode)
    
    if (errorDef) {
      return this.createSystemError(errorDef, 'hardware', {
        ...context,
        hardware_mode: HARDWARE_MODE,
        original_message: originalError.message
      }, originalError)
    }

    // Fallback error based on hardware mode
    let message: string
    let description: string
    let recovery: RecoveryConfig

    if (IS_ETHERCAT_MODE) {
      message = 'EtherCAT initialization failed'
      description = 'Failed to initialize EtherCAT manager or establish connection with EtherCAT slaves'
      recovery = {
        action: 'retry_with_backoff',
        retry: true,
        retry_attempts: 3,
        retry_delay_seconds: 2,
        notify_operator: true,
        log_to_database: true
      }
    } else if (IS_UART_MODE) {
      message = 'Communication with the IO module initialization failed'
      description = 'Failed to initialize serial communication with the IO module'
      recovery = {
        action: 'retry_with_backoff',
        retry: true,
        retry_attempts: 3,
        retry_delay_seconds: 2,
        notify_operator: true,
        log_to_database: true
      }
    } else {
      // GPIO mode
      message = 'GPIO initialization failed'
      description = 'Failed to initialize GPIO manager using all available methods'
      recovery = {
        action: 'fallback_to_mock',
        retry: true,
        retry_attempts: 3,
        retry_delay_seconds: 5,
        notify_operator: true,
        log_to_database: true
      }
    }

    return new SystemError({
      code: errorCode,
      severity: 'critical',
      category: 'hardware',
      message,
      description,
      recovery,
      context: {
        ...context,
        hardware_mode: HARDWARE_MODE,
        original_message: originalError.message
      },
      originalError
    })
  }

  /**
   * Find error definition by error code
   */
  private static findErrorByCode(errorCode: string): ErrorDefinition | null {
    const categories = this.errorConfig.error_config.error_categories

    for (const category of Object.values(categories)) {
      if (!category?.errors) continue

      for (const errorDef of Object.values(category.errors)) {
        if (errorDef.code === errorCode) {
          return errorDef
        }
      }
    }

    return null
  }

  /**
   * Create SystemError from ErrorDefinition
   */
  private static createSystemError(
    errorDef: ErrorDefinition,
    category: ErrorCategory,
    context?: ErrorContext,
    originalError?: Error
  ): SystemError {
    // Format message with context
    let message = errorDef.error_message_format || errorDef.message
    if (context && message) {
      for (const [key, value] of Object.entries(context)) {
        const placeholder = `{${key}}`
        if (message.includes(placeholder)) {
          message = message.replace(new RegExp(placeholder, 'g'), String(value))
        }
      }
    }

    // Convert recovery config
    const recovery: RecoveryConfig = {
      action: (errorDef.recovery?.action as any) || 'log_and_continue',
      retry: errorDef.recovery?.retry ?? false,
      retry_attempts: (errorDef.recovery as any)?.retry_attempts,
      retry_delay_seconds: (errorDef.recovery as any)?.retry_delay_seconds,
      notify_operator: errorDef.recovery?.notify_operator ?? true,
      log_to_database: errorDef.recovery?.log_to_database ?? true
    }

    // Convert display config
    const display: ErrorDisplayConfig | undefined = errorDef.ui_display?.status_control ? {
      main_message: errorDef.ui_display.status_control.main_message,
      status_message: errorDef.ui_display.status_control.status_message,
      color: errorDef.ui_display.status_control.color as 'red' | 'orange' | 'yellow',
      show_during_phase: errorDef.ui_display.status_control.show_during_phase
    } : undefined

    return new SystemError({
      code: errorDef.code,
      severity: errorDef.severity as ErrorSeverity,
      category,
      message,
      description: errorDef.description,
      recovery,
      context: {
        ...context,
        hardware_mode: category === 'hardware' ? HARDWARE_MODE : undefined
      },
      display,
      possible_causes: errorDef.possible_causes,
      troubleshooting: errorDef.troubleshooting,
      originalError
    })
  }

  /**
   * Get current hardware mode for context
   */
  static getHardwareMode(): 'gpio' | 'uart' | 'ethercat' {
    return HARDWARE_MODE
  }

  /**
   * Reload error configuration (useful for testing or config updates)
   */
  static reloadConfig(): void {
    const { clearErrorConfigCache } = require('../config/ErrorConfig')
    clearErrorConfigCache()
    this.errorConfig = loadErrorConfig()
  }
}

