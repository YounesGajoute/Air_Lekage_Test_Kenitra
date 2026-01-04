/**
 * ErrorLogger - Comprehensive Error Logging System
 * 
 * Logs errors to console, file, and database
 * Hardware mode-aware logging with context
 */

import type { SystemError } from './SystemError'
import type { ErrorLogEntry } from '../types/errors'
import { HARDWARE_MODE } from '../constants/hardwareConfig'
import fs from 'fs'
import path from 'path'
import type { DatabaseManager } from '../database/DatabaseManager'

export interface LogOptions {
  console?: boolean
  file?: boolean
  database?: boolean
  databaseManager?: DatabaseManager
}

export class ErrorLogger {
  private static logDir: string | null = null
  private static logFile: string | null = null
  private static maxLogSize = 10 * 1024 * 1024 // 10MB
  private static maxLogFiles = 5

  /**
   * Initialize logger with log directory
   */
  static initialize(logDirectory?: string): void {
    if (logDirectory) {
      this.logDir = logDirectory
      if (!fs.existsSync(this.logDir)) {
        fs.mkdirSync(this.logDir, { recursive: true })
      }
      this.logFile = path.join(this.logDir, 'error.log')
    }
  }

  /**
   * Log error with all configured outputs
   */
  static async log(error: SystemError, options: LogOptions = {}): Promise<void> {
    const {
      console: logConsole = true,
      file: logFile = true,
      database: logDatabase = error.recovery.log_to_database !== false,
      databaseManager
    } = options

    // Console logging
    if (logConsole) {
      this.logToConsole(error)
    }

    // File logging
    if (logFile && this.logFile) {
      this.logToFile(error)
    }

    // Database logging
    if (logDatabase && databaseManager) {
      await this.logToDatabase(error, databaseManager)
    }
  }

  /**
   * Log error to console
   */
  private static logToConsole(error: SystemError): void {
    const timestamp = error.timestamp.toISOString()
    const severityIcon = this.getSeverityIcon(error.severity)
    const hardwareModePrefix = error.category === 'hardware' ? `[${HARDWARE_MODE.toUpperCase()}] ` : ''

    console.error(`${severityIcon} [${timestamp}] [${error.severity.toUpperCase()}] [${error.code}] ${hardwareModePrefix}${error.message}`)
    
    if (error.description && error.description !== error.message) {
      console.error(`   → ${error.description}`)
    }

    if (error.context && Object.keys(error.context).length > 0) {
      const contextStr = JSON.stringify(error.context, null, 2).split('\n').map(line => `   ${line}`).join('\n')
      console.error(`   Context: ${contextStr}`)
    }

    if (error.originalError?.stack) {
      console.error(`   Stack: ${error.originalError.stack}`)
    }

    if (error.recovery) {
      console.error(`   Recovery: ${error.recovery.action}${error.recovery.retry ? ` (retry: ${error.recovery.retry_attempts || 3} attempts)` : ''}`)
    }
  }

  /**
   * Log error to file
   */
  private static logToFile(error: SystemError): void {
    if (!this.logFile) return

    try {
      // Rotate log file if too large
      if (fs.existsSync(this.logFile)) {
        const stats = fs.statSync(this.logFile)
        if (stats.size > this.maxLogSize) {
          this.rotateLogFile()
        }
      }

      const logEntry = this.formatLogEntry(error)
      fs.appendFileSync(this.logFile, logEntry + '\n', 'utf8')
    } catch (err: any) {
      // Silently fail file logging to prevent recursive errors
      console.warn(`Failed to write to log file: ${err?.message}`)
    }
  }

  /**
   * Log error to database
   */
  private static async logToDatabase(error: SystemError, databaseManager: DatabaseManager): Promise<void> {
    try {
      const logEntry: ErrorLogEntry = {
        timestamp: error.timestamp,
        error_code: error.code,
        severity: error.severity,
        category: error.category,
        message: error.message,
        description: error.description,
        context: error.context,
        stack_trace: error.stack,
        recovery_action: error.recovery.action,
        test_id: error.context?.test_id,
        chamber_number: error.context?.chamber,
        phase: error.context?.phase as string | undefined
      }

      await databaseManager.saveError({
        error_message: error.message,
        error_type: error.description || error.message,
        error_code: error.code,
        severity: error.severity,
        test_id: error.context?.test_id,
        chamber_number: error.context?.chamber,
        phase: error.context?.phase as string | undefined,
        status_message: error.getStatusMessage(),
        failure_reason: error.originalError?.message || undefined,
        details: JSON.stringify(error.context)
      })
    } catch (err: any) {
      // Log database logging failure to console only
      console.error(`Failed to log error to database: ${err?.message}`)
    }
  }

  /**
   * Format log entry for file
   */
  private static formatLogEntry(error: SystemError): string {
    const lines: string[] = []
    const timestamp = error.timestamp.toISOString()
    const hardwareModePrefix = error.category === 'hardware' ? `[${HARDWARE_MODE.toUpperCase()}] ` : ''

    lines.push(`[${timestamp}] [${error.severity.toUpperCase()}] [${error.code}] ${hardwareModePrefix}${error.message}`)
    
    if (error.description && error.description !== error.message) {
      lines.push(`Description: ${error.description}`)
    }

    if (error.context && Object.keys(error.context).length > 0) {
      lines.push(`Context: ${JSON.stringify(error.context)}`)
    }

    if (error.stack) {
      lines.push(`Stack: ${error.stack}`)
    }

    if (error.recovery) {
      lines.push(`Recovery: ${error.recovery.action}${error.recovery.retry ? ` (retry: ${error.recovery.retry_attempts || 3} attempts)` : ''}`)
    }

    if (error.possible_causes && error.possible_causes.length > 0) {
      lines.push(`Possible Causes: ${error.possible_causes.join(', ')}`)
    }

    if (error.troubleshooting && error.troubleshooting.length > 0) {
      lines.push(`Troubleshooting: ${error.troubleshooting.join('; ')}`)
    }

    return lines.join('\n')
  }

  /**
   * Rotate log file
   */
  private static rotateLogFile(): void {
    if (!this.logFile || !this.logDir) return

    try {
      // Move current log to .1, .1 to .2, etc.
      for (let i = this.maxLogFiles - 1; i >= 1; i--) {
        const oldFile = `${this.logFile}.${i}`
        const newFile = `${this.logFile}.${i + 1}`
        
        if (fs.existsSync(oldFile)) {
          if (fs.existsSync(newFile)) {
            fs.unlinkSync(newFile)
          }
          fs.renameSync(oldFile, newFile)
        }
      }

      // Move current log to .1
      const firstBackup = `${this.logFile}.1`
      if (fs.existsSync(this.logFile)) {
        if (fs.existsSync(firstBackup)) {
          fs.unlinkSync(firstBackup)
        }
        fs.renameSync(this.logFile, firstBackup)
      }
    } catch (err: any) {
      console.warn(`Failed to rotate log file: ${err?.message}`)
    }
  }

  /**
   * Get severity icon for console
   */
  private static getSeverityIcon(severity: string): string {
    switch (severity) {
      case 'critical':
        return '❌'
      case 'high':
        return '⚠️'
      case 'medium':
        return '🔶'
      case 'low':
        return 'ℹ️'
      default:
        return '📌'
    }
  }

  /**
   * Get log file path
   */
  static getLogFilePath(): string | null {
    return this.logFile
  }
}

