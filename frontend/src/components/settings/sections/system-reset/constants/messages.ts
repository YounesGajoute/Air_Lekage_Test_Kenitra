/**
 * User-facing messages and error messages
 */

export const MESSAGES = {
  // Success messages
  RESET_SUCCESS: 'System reset completed successfully',
  ARCHIVE_CREATED: 'Archive created successfully',
  ARCHIVE_EXPORTED: 'Archive exported successfully',
  ARCHIVE_RESTORED: 'Archive restored successfully',
  CONFIG_SAVED: 'Configuration saved successfully',
  SERVICE_STARTED: 'Service started successfully',
  SERVICE_STOPPED: 'Service stopped successfully',
  SERVICE_RESTARTED: 'Service restarted successfully',
  
  // Error messages
  RESET_FAILED: 'System reset failed',
  ARCHIVE_CREATE_FAILED: 'Failed to create archive',
  ARCHIVE_EXPORT_FAILED: 'Failed to export archive',
  ARCHIVE_RESTORE_FAILED: 'Failed to restore archive',
  CONFIG_SAVE_FAILED: 'Failed to save configuration',
  SERVICE_OPERATION_FAILED: 'Service operation failed',
  NETWORK_ERROR: 'Network error. Please check your connection.',
  PERMISSION_DENIED: 'Permission denied. Please log in again.',
  VALIDATION_ERROR: 'Validation error. Please check your input.',
  
  // Warning messages
  NO_BACKUP_WARNING: 'No backup will be created. This action cannot be undone.',
  DRY_RUN_INFO: 'Dry run mode: No changes will be made.',
  CONFIRM_RESET: 'Are you absolutely sure you want to perform a system reset?',
  CONFIRM_RESTORE: 'Are you sure you want to restore this archive?',
  
  // Info messages
  LOADING: 'Loading...',
  PROCESSING: 'Processing...',
  NO_SERVICES: 'No services found',
  NO_BACKUPS: 'No backups found',
  NO_DEVICES: 'No USB devices found',
  USB_NOT_CONNECTED: 'USB device not connected',
  
  // Access denied
  ACCESS_DENIED: 'Access Denied',
  ACCESS_DENIED_MESSAGE: 'System Reset is only available to bypass admin',
} as const

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  NETWORK_ERROR: 'NETWORK_ERROR',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  NOT_FOUND: 'NOT_FOUND',
  SERVER_ERROR: 'SERVER_ERROR',
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
} as const

