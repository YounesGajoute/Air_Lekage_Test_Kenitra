/**
 * Error Type Definitions
 * 
 * Comprehensive error type system for Air Leakage Test System
 * Based on error.config.json v1.5.0
 */

export type ErrorSeverity = 'critical' | 'high' | 'medium' | 'low'
export type ErrorCategory = 'test_execution' | 'hardware' | 'database' | 'system' | 'configuration'

export type RecoveryAction =
  | 'fail_startup'
  | 'auto_empty'
  | 'complete_test_with_failure'
  | 'safe_shutdown'
  | 'fallback_to_mock'
  | 'reconnect'
  | 'retry_with_backoff'
  | 'log_and_continue'
  | 'reject_request'
  | 'use_last_known_value'
  | 'return_sentinel_value'
  | 'retry_read'

export interface RecoveryConfig {
  action: RecoveryAction
  retry?: boolean
  retry_attempts?: number
  retry_delay_seconds?: number
  notify_operator?: boolean
  log_to_database?: boolean
  max_consecutive_errors?: number
  mark_as_failed?: boolean
}

export interface ErrorContext {
  [key: string]: any
  chamber?: number
  chambers?: number[]
  phase?: string
  test_id?: number
  timeout?: number
  current?: number
  threshold?: number
  variation?: number
  error_details?: string
}

export interface ErrorDisplayConfig {
  main_message?: string
  status_message?: string
  color?: 'red' | 'orange' | 'yellow'
  show_during_phase?: string[]
}

export interface SystemErrorOptions {
  code: string
  severity: ErrorSeverity
  message: string
  description?: string
  category: ErrorCategory
  recovery: RecoveryConfig
  context?: ErrorContext
  display?: ErrorDisplayConfig
  possible_causes?: string[]
  troubleshooting?: string[]
  originalError?: Error
  timestamp?: Date
}

export interface ErrorLogEntry {
  id?: number
  timestamp: Date
  error_code: string
  severity: ErrorSeverity
  category: ErrorCategory
  message: string
  description?: string
  context?: ErrorContext
  stack_trace?: string
  recovery_action?: RecoveryAction
  recovery_success?: boolean
  test_id?: number
  chamber_number?: number
  phase?: string
  operator_id?: string
  operator_username?: string
}

