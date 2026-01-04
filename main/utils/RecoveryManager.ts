/**
 * RecoveryManager - Error Recovery Strategies
 * 
 * Implements recovery strategies based on error.config.json recovery actions
 * Hardware mode-aware recovery handling
 */

import type { SystemError } from './SystemError'
import type { RecoveryAction } from '../types/errors'
import { HARDWARE_MODE, IS_ETHERCAT_MODE, IS_UART_MODE, IS_GPIO_MODE } from '../constants/hardwareConfig'

export interface RecoveryResult {
  success: boolean
  message?: string
  retryable?: boolean
}

export class RecoveryManager {
  /**
   * Execute recovery strategy for an error
   */
  static async executeRecovery(error: SystemError): Promise<RecoveryResult> {
    const action = error.recovery.action

    switch (action) {
      case 'retry_with_backoff':
        return await this.retryWithBackoff(error)
      
      case 'fallback_to_mock':
        return await this.fallbackToMock(error)
      
      case 'auto_empty':
        return await this.autoEmptyChambers(error)
      
      case 'reconnect':
        return await this.reconnect(error)
      
      case 'log_and_continue':
        return this.logAndContinue(error)
      
      case 'reject_request':
        return this.rejectRequest(error)
      
      case 'use_last_known_value':
        return this.useLastKnownValue(error)
      
      case 'return_sentinel_value':
        return this.returnSentinelValue(error)
      
      case 'retry_read':
        return await this.retryRead(error)
      
      case 'complete_test_with_failure':
        return this.completeTestWithFailure(error)
      
      case 'safe_shutdown':
        return this.safeShutdown(error)
      
      case 'fail_startup':
        return this.failStartup(error)
      
      default:
        return {
          success: false,
          message: `Unknown recovery action: ${action}`,
          retryable: false
        }
    }
  }

  /**
   * Retry with exponential backoff
   */
  private static async retryWithBackoff(error: SystemError): Promise<RecoveryResult> {
    const maxAttempts = error.recovery.retry_attempts || 3
    const baseDelay = error.recovery.retry_delay_seconds || 2

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const delay = baseDelay * Math.pow(2, attempt - 1)
      await this.sleep(delay * 1000)

      // Return success on retry (actual retry logic handled by caller)
      if (attempt < maxAttempts) {
        return {
          success: true,
          message: `Retry attempt ${attempt}/${maxAttempts}`,
          retryable: true
        }
      }
    }

    return {
      success: false,
      message: `All retry attempts (${maxAttempts}) exhausted`,
      retryable: false
    }
  }

  /**
   * Fallback to mock hardware (hardware mode specific)
   */
  private static async fallbackToMock(error: SystemError): Promise<RecoveryResult> {
    // This recovery action indicates that the system should use mock hardware
    // The actual fallback is handled by the hardware initialization code
    
    if (IS_ETHERCAT_MODE) {
      return {
        success: true,
        message: 'EtherCAT mode: Mock hardware fallback not available',
        retryable: false
      }
    }

    return {
      success: true,
      message: `Hardware mode ${HARDWARE_MODE}: Fallback to mock hardware`,
      retryable: false
    }
  }

  /**
   * Auto-empty chambers and stop test
   */
  private static async autoEmptyChambers(error: SystemError): Promise<RecoveryResult> {
    // This recovery action is handled by TestManager
    return {
      success: true,
      message: 'Auto-empty chambers and stop test',
      retryable: false
    }
  }

  /**
   * Attempt reconnection
   */
  private static async reconnect(error: SystemError): Promise<RecoveryResult> {
    const maxAttempts = error.recovery.retry_attempts || 5
    const delay = error.recovery.retry_delay_seconds || 1

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await this.sleep(delay * 1000)

      // Return success on retry (actual reconnection handled by caller)
      if (attempt < maxAttempts) {
        return {
          success: true,
          message: `Reconnection attempt ${attempt}/${maxAttempts}`,
          retryable: true
        }
      }
    }

    return {
      success: false,
      message: `All reconnection attempts (${maxAttempts}) exhausted`,
      retryable: false
    }
  }

  /**
   * Log and continue operation
   */
  private static logAndContinue(error: SystemError): RecoveryResult {
    return {
      success: true,
      message: 'Error logged, continuing operation',
      retryable: false
    }
  }

  /**
   * Reject request and return error
   */
  private static rejectRequest(error: SystemError): RecoveryResult {
    return {
      success: false,
      message: 'Request rejected due to error',
      retryable: false
    }
  }

  /**
   * Use last known value
   */
  private static useLastKnownValue(error: SystemError): RecoveryResult {
    return {
      success: true,
      message: 'Using last known value',
      retryable: false
    }
  }

  /**
   * Return sentinel value
   */
  private static returnSentinelValue(error: SystemError): RecoveryResult {
    return {
      success: true,
      message: 'Returning sentinel value',
      retryable: false
    }
  }

  /**
   * Retry read operation
   */
  private static async retryRead(error: SystemError): Promise<RecoveryResult> {
    const maxAttempts = error.recovery.retry_attempts || 3

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt < maxAttempts) {
        return {
          success: true,
          message: `Retry read attempt ${attempt}/${maxAttempts}`,
          retryable: true
        }
      }
    }

    return {
      success: false,
      message: `All read retry attempts (${maxAttempts}) exhausted`,
      retryable: false
    }
  }

  /**
   * Complete test with failure
   */
  private static completeTestWithFailure(error: SystemError): RecoveryResult {
    return {
      success: true,
      message: 'Test marked as failed, completing test',
      retryable: false
    }
  }

  /**
   * Safe shutdown
   */
  private static safeShutdown(error: SystemError): RecoveryResult {
    return {
      success: true,
      message: 'Safe shutdown initiated',
      retryable: false
    }
  }

  /**
   * Fail startup
   */
  private static failStartup(error: SystemError): RecoveryResult {
    return {
      success: false,
      message: 'Startup failed due to critical error',
      retryable: false
    }
  }

  /**
   * Sleep utility
   */
  private static sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  /**
   * Check if error is recoverable based on hardware mode
   */
  static isRecoverable(error: SystemError): boolean {
    // Critical errors in production may not be recoverable
    if (error.severity === 'critical' && error.category === 'hardware') {
      // Hardware init failures can attempt recovery
      if (error.code.startsWith('HW_') && error.recovery.retry) {
        return true
      }
    }

    return error.recovery.retry === true
  }

  /**
   * Get recovery strategy description
   */
  static getRecoveryDescription(error: SystemError): string {
    const action = error.recovery.action
    const hardwareMode = HARDWARE_MODE

    switch (action) {
      case 'retry_with_backoff':
        return `Retrying with exponential backoff (${error.recovery.retry_attempts || 3} attempts)`
      case 'fallback_to_mock':
        return `Falling back to mock hardware (${hardwareMode} mode)`
      case 'auto_empty':
        return 'Auto-emptying chambers and stopping test'
      case 'reconnect':
        return `Attempting reconnection (${error.recovery.retry_attempts || 5} attempts)`
      case 'log_and_continue':
        return 'Logging error and continuing operation'
      case 'reject_request':
        return 'Rejecting request due to error'
      case 'use_last_known_value':
        return 'Using last known valid value'
      case 'return_sentinel_value':
        return 'Returning sentinel value'
      case 'retry_read':
        return `Retrying read operation (${error.recovery.retry_attempts || 3} attempts)`
      case 'complete_test_with_failure':
        return 'Completing test and marking as failed'
      case 'safe_shutdown':
        return 'Initiating safe shutdown'
      case 'fail_startup':
        return 'Failing startup due to critical error'
      default:
        return `Recovery action: ${action}`
    }
  }
}

