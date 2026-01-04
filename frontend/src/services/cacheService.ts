/**
 * Centralized Cache Service
 * 
 * Provides intelligent caching for API responses to improve UI performance
 * and reduce unnecessary network requests.
 */

// Type definitions for event details
interface AuthStateChangedEventDetail {
  type: 'login' | 'logout'
  role?: string
}

// NOTE: ChamberCountChangedEventDetail removed - chamber_count is now a build-time constant
// and cannot change at runtime, so this event is no longer needed

interface CacheEntry<T> {
  data: T
  timestamp: number
  ttl: number // Time to live in milliseconds
}

class CacheService {
  private cache = new Map<string, CacheEntry<any>>()
  
  // Default TTL values (in milliseconds)
  private readonly DEFAULT_TTL = 5 * 60 * 1000 // 5 minutes
  private readonly SHORT_TTL = 1 * 60 * 1000 // 1 minute
  private readonly LONG_TTL = 30 * 60 * 1000 // 30 minutes
  
  // Log deduplication: track recent log messages to prevent duplicate logs from React.StrictMode
  private recentLogs = new Map<string, number>()
  private readonly LOG_DEDUP_WINDOW = 100 // 100ms window to deduplicate logs
  
  // Cache keys
  readonly KEYS = {
    SYSTEM_SETTINGS: 'system_settings',
    CHAMBER_SETTINGS: 'chamber_settings',
    ERROR_CONFIG: 'error_config',
    REFERENCES_LIST: 'references_list',
    REFERENCE: (id: string) => `reference_${id}`,
    GPIO_CONFIG: 'gpio_config',
    LABEL_SETTINGS: 'label_settings',
    ROLE_TAB_ACCESS: 'role_tab_access',
    USERS_LIST: 'users_list',
    DIAGNOSTICS: 'diagnostics',
  } as const

  /**
   * Deduplicate log messages to prevent React.StrictMode duplicate logs
   */
  private shouldLog(message: string): boolean {
    if (!import.meta.env.DEV) {
      return false
    }
    
    const now = Date.now()
    const lastLogTime = this.recentLogs.get(message)
    
    if (lastLogTime === undefined || (now - lastLogTime) > this.LOG_DEDUP_WINDOW) {
      this.recentLogs.set(message, now)
      // Clean up old entries periodically (keep only recent ones)
      if (this.recentLogs.size > 100) {
        const cutoff = now - this.LOG_DEDUP_WINDOW * 10
        for (const [msg, time] of this.recentLogs.entries()) {
          if (time < cutoff) {
            this.recentLogs.delete(msg)
          }
        }
      }
      return true
    }
    
    return false
  }

  /**
   * Get cached data if available and not expired
   */
  get<T>(key: string): T | null {
    const entry = this.cache.get(key)
    
    if (!entry) {
      return null
    }
    
    const now = Date.now()
    const age = now - entry.timestamp
    
    if (age > entry.ttl) {
      // Cache expired, remove it
      this.cache.delete(key)
      const logMsg = `[CacheService] Cache expired for key: ${key}`
      if (this.shouldLog(logMsg)) {
        console.log(logMsg)
      }
      return null
    }
    
    const logMsg = `[CacheService] Cache hit for key: ${key} (age: ${Math.round(age / 1000)}s)`
    if (this.shouldLog(logMsg)) {
      console.log(logMsg)
    }
    
    return entry.data as T
  }

  /**
   * Set cache entry with optional custom TTL
   */
  set<T>(key: string, data: T, ttl?: number): void {
    const entry: CacheEntry<T> = {
      data,
      timestamp: Date.now(),
      ttl: ttl ?? this.DEFAULT_TTL,
    }
    
    this.cache.set(key, entry)
    
    const logMsg = `[CacheService] Cache set for key: ${key} (TTL: ${Math.round(entry.ttl / 1000)}s)`
    if (this.shouldLog(logMsg)) {
      console.log(logMsg)
    }
  }

  /**
   * Remove specific cache entry
   */
  delete(key: string): void {
    const deleted = this.cache.delete(key)
    if (deleted) {
      const logMsg = `[CacheService] Cache deleted for key: ${key}`
      if (this.shouldLog(logMsg)) {
        console.log(logMsg)
      }
    }
  }

  /**
   * Clear all cache entries
   */
  clear(): void {
    const size = this.cache.size
    this.cache.clear()
    const logMsg = `[CacheService] Cache cleared (${size} entries)`
    if (this.shouldLog(logMsg)) {
      console.log(logMsg)
    }
  }

  /**
   * Clear cache entries matching a pattern
   */
  clearPattern(pattern: string | RegExp): void {
    const regex = typeof pattern === 'string' ? new RegExp(pattern) : pattern
    let count = 0
    
    for (const key of this.cache.keys()) {
      if (regex.test(key)) {
        this.cache.delete(key)
        count++
      }
    }
    
    if (count > 0) {
      const logMsg = `[CacheService] Cleared ${count} cache entries matching pattern: ${pattern}`
      if (this.shouldLog(logMsg)) {
        console.log(logMsg)
      }
    }
  }

  /**
   * Get cache statistics
   */
  getStats() {
    const now = Date.now()
    const entries = Array.from(this.cache.entries())
    
    return {
      totalEntries: entries.length,
      validEntries: entries.filter(([_, entry]) => (now - entry.timestamp) < entry.ttl).length,
      expiredEntries: entries.filter(([_, entry]) => (now - entry.timestamp) >= entry.ttl).length,
      keys: entries.map(([key]) => key),
    }
  }

  /**
   * Clean up expired entries (call periodically)
   */
  cleanup(): void {
    const now = Date.now()
    let cleaned = 0
    
    for (const [key, entry] of this.cache.entries()) {
      if (now - entry.timestamp > entry.ttl) {
        this.cache.delete(key)
        cleaned++
      }
    }
    
    if (cleaned > 0) {
      const logMsg = `[CacheService] Cleaned up ${cleaned} expired cache entries`
      if (this.shouldLog(logMsg)) {
        console.log(logMsg)
      }
    }
  }

  // Convenience methods for common cache operations
  
  /**
   * Cache system settings (long TTL - rarely changes)
   * NOTE: chamber_count is now a build-time constant (CHAMBER_COUNT) and is no longer
   * included in API responses, so change detection is no longer needed.
   */
  setSystemSettings<T>(data: T): void {
    this.set(this.KEYS.SYSTEM_SETTINGS, data, this.LONG_TTL)
  }
  
  /**
   * Invalidate caches that depend on chamber_count
   * NOTE: This is no longer automatically called since chamber_count is a build-time constant.
   * Kept for manual invalidation if needed (e.g., when chamber settings are updated).
   */
  invalidateChamberDependentCaches(): void {
    // Chamber settings are filtered by chamber_count (build-time constant), so invalidate them
    this.delete(this.KEYS.CHAMBER_SETTINGS)
    
    // Note: References might also be filtered by chamber_count (build-time constant) in some views
    // but we don't invalidate them here as they're not directly dependent
    
    const logMsg = '[CacheService] Chamber-dependent caches invalidated'
    if (this.shouldLog(logMsg)) {
      console.log(logMsg)
    }
  }

  /**
   * Cache chamber settings (medium TTL)
   */
  setChamberSettings<T>(data: T): void {
    this.set(this.KEYS.CHAMBER_SETTINGS, data, this.DEFAULT_TTL)
  }

  /**
   * Cache error config (long TTL - rarely changes)
   */
  setErrorConfig<T>(data: T): void {
    this.set(this.KEYS.ERROR_CONFIG, data, this.LONG_TTL)
  }

  /**
   * Cache references list (short TTL - may change when references are added/updated)
   */
  setReferencesList<T>(data: T): void {
    this.set(this.KEYS.REFERENCES_LIST, data, this.SHORT_TTL)
  }

  /**
   * Cache individual reference (medium TTL)
   */
  setReference<T>(id: string, data: T): void {
    this.set(this.KEYS.REFERENCE(id), data, this.DEFAULT_TTL)
  }

  /**
   * Cache GPIO config (long TTL - rarely changes)
   */
  setGPIOConfig<T>(data: T): void {
    this.set(this.KEYS.GPIO_CONFIG, data, this.LONG_TTL)
  }

  /**
   * Cache label settings (medium TTL)
   */
  setLabelSettings<T>(data: T): void {
    this.set(this.KEYS.LABEL_SETTINGS, data, this.DEFAULT_TTL)
  }

  /**
   * Invalidate all settings-related cache
   */
  invalidateSettings(): void {
    this.delete(this.KEYS.SYSTEM_SETTINGS)
    this.delete(this.KEYS.CHAMBER_SETTINGS)
    this.delete(this.KEYS.LABEL_SETTINGS)
    const logMsg = '[CacheService] Settings cache invalidated'
    if (this.shouldLog(logMsg)) {
      console.log(logMsg)
    }
  }

  /**
   * Invalidate all reference-related cache
   */
  invalidateReferences(): void {
    this.delete(this.KEYS.REFERENCES_LIST)
    this.clearPattern(/^reference_/)
    const logMsg = '[CacheService] References cache invalidated'
    if (this.shouldLog(logMsg)) {
      console.log(logMsg)
    }
  }

  /**
   * Invalidate a specific reference
   */
  invalidateReference(id: string): void {
    this.delete(this.KEYS.REFERENCE(id))
    // Also invalidate list since it may have changed
    this.delete(this.KEYS.REFERENCES_LIST)
  }

  /**
   * Invalidate role tab access cache
   * Called when user logs in or logs out to ensure fresh permissions are fetched
   */
  invalidateRoleAccess(): void {
    this.delete(this.KEYS.ROLE_TAB_ACCESS)
    const logMsg = '[CacheService] Role access cache invalidated'
    if (this.shouldLog(logMsg)) {
      console.log(logMsg)
    }
  }
}

// Export singleton instance
export const cacheService = new CacheService()

// Module-level variables for cleanup tracking
let cleanupIntervalId: ReturnType<typeof setInterval> | null = null
let authStateChangeHandler: ((event: Event) => void) | null = null

/**
 * Initialize cache service event listeners and cleanup tasks
 * This is called automatically when the module is loaded
 */
function initializeCacheService(): void {
  if (typeof window === 'undefined') {
    return
  }

  // Cleanup expired entries every 5 minutes
  cleanupIntervalId = setInterval(() => {
    try {
      cacheService.cleanup()
    } catch (error) {
      console.error('[CacheService] Error during cleanup:', error)
    }
  }, 5 * 60 * 1000)

  // Listen for auth state changes (login/logout) and invalidate role access cache
  // This ensures that role permissions are refreshed when users log in or log out
  authStateChangeHandler = (event: Event) => {
    try {
      // Type guard to ensure this is a CustomEvent with the expected detail
      if (!(event instanceof CustomEvent)) {
        return
      }

      const customEvent = event as CustomEvent<AuthStateChangedEventDetail>
      const { type } = customEvent.detail || {}

      if (type === 'login' || type === 'logout') {
        cacheService.invalidateRoleAccess()
        // Logging is handled by invalidateRoleAccess() method
      }
    } catch (error) {
      console.error('[CacheService] Error handling auth state change:', error)
    }
  }

  window.addEventListener('authStateChanged', authStateChangeHandler)
}

/**
 * Cleanup function to remove event listeners and intervals
 * Can be called if needed for testing or cleanup scenarios
 */
export function cleanupCacheService(): void {
  if (typeof window === 'undefined') {
    return
  }

  // Clear cleanup interval
  if (cleanupIntervalId !== null) {
    clearInterval(cleanupIntervalId)
    cleanupIntervalId = null
  }

  // Remove event listener
  if (authStateChangeHandler !== null) {
    window.removeEventListener('authStateChanged', authStateChangeHandler)
    authStateChangeHandler = null
  }
}

// Initialize the cache service when module loads
initializeCacheService()

