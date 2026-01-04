/**
 * Input sanitization utilities
 * Prevents XSS and injection attacks
 */

/**
 * Sanitize user input to prevent XSS
 */
export function sanitizeInput(input: string): string {
  if (typeof input !== 'string') {
    return ''
  }
  
  return input
    .trim()
    .replace(/[<>]/g, '')           // Remove angle brackets
    .replace(/javascript:/gi, '')   // Remove javascript: protocol
    .replace(/on\w+=/gi, '')        // Remove event handlers
    .replace(/data:/gi, '')         // Remove data: protocol
    .slice(0, 1000)                 // Limit length
}

/**
 * Sanitize file path to prevent path traversal
 */
export function sanitizeFilePath(path: string): string {
  if (typeof path !== 'string') {
    return ''
  }
  
  return path
    .replace(/\.\./g, '')           // Remove ..
    .replace(/\/\//g, '/')          // Remove double slashes
    .replace(/\/$/, '')             // Remove trailing slash
    .trim()
}

/**
 * Sanitize shell command (basic sanitization)
 * Note: This should be used with whitelisting
 */
export function sanitizeShellCommand(cmd: string): string {
  if (typeof cmd !== 'string') {
    return ''
  }
  
  // Remove dangerous characters
  return cmd
    .replace(/[;&|`$(){}[\]]/g, '') // Remove command separators
    .replace(/</g, '')               // Remove input redirection
    .replace(/>/g, '')               // Remove output redirection
    .trim()
    .slice(0, 500)                   // Limit length
}

/**
 * Escape HTML special characters
 */
export function escapeHtml(text: string): string {
  if (typeof text !== 'string') {
    return ''
  }
  
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  }
  
  return text.replace(/[&<>"']/g, (m) => map[m])
}

/**
 * Sanitize SQL-like patterns (for file names, etc.)
 */
export function sanitizeForSQL(value: string): string {
  if (typeof value !== 'string') {
    return ''
  }
  
  return value
    .replace(/['";\\]/g, '')        // Remove SQL special characters
    .replace(/--/g, '')              // Remove SQL comments
    .replace(/\/\*/g, '')            // Remove SQL block comments
    .replace(/\*\//g, '')
    .trim()
    .slice(0, 255)                   // Limit length
}

