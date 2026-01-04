/**
 * System Settings Context
 * 
 * Provides system settings early in app initialization.
 * Settings are loaded once and cached, making them available throughout the app.
 * 
 * NOTE: chamber_count is now a build-time constant (CHAMBER_COUNT) and is no longer
 * part of system settings API. It's configured in config/system.config.json at build time.
 */

import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { settingsApi } from '../services/settingsApi'
import { cacheService } from '../services/cacheService'
import { CHAMBER_COUNT } from '../constants/chamberCount'
import type { SystemSettings } from '../types/settings.types'

interface SystemSettingsContextType {
  systemSettings: SystemSettings | null
  chamberCount: number
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

const SystemSettingsContext = createContext<SystemSettingsContextType | undefined>(undefined)

/**
 * System Settings Provider
 * Loads system settings early and makes them available to all components
 */
export function SystemSettingsProvider({ children }: { children: ReactNode }) {
  const [systemSettings, setSystemSettings] = useState<SystemSettings | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  // Initialize system settings on mount
  useEffect(() => {
    let isMounted = true

    const initializeSettings = async () => {
      try {
        setIsLoading(true)
        setError(null)

        // Check cache first - this is the key optimization
        const cached = cacheService.get<SystemSettings>(cacheService.KEYS.SYSTEM_SETTINGS)
        
        if (cached) {
          // Use cached settings immediately
          if (isMounted) {
            setSystemSettings(cached)
            setIsLoading(false)
            if (import.meta.env.DEV) {
              console.log('[SystemSettings] Loaded from cache:', JSON.stringify(cached, null, 2))
            }
          }
          
          // Refresh in background to ensure we have latest (but don't block UI)
          settingsApi.getSystemSettings(true).then((fresh) => {
            if (isMounted && fresh) {
              setSystemSettings(fresh)
            }
          }).catch((err) => {
            console.warn('[SystemSettings] Background refresh failed:', err)
          })
        } else {
          // No cache - fetch from API
          const settings = await settingsApi.getSystemSettings()
          if (isMounted) {
            setSystemSettings(settings)
            setIsLoading(false)
            if (import.meta.env.DEV) {
              console.log('[SystemSettings] Loaded from API:', JSON.stringify(settings, null, 2))
            }
          }
        }
      } catch (err) {
        console.error('[SystemSettings] Failed to load settings:', err)
        if (isMounted) {
          setError(err instanceof Error ? err : new Error('Failed to load system settings'))
          setIsLoading(false)
          // Set default system settings if loading fails
          setSystemSettings({
            require_login: false,
            session_timeout: 3600,
            test_mode: 'reference',
            test_duration: 30,
            // chamber_count is not set here - it's a build-time constant (CHAMBER_COUNT)
          })
        }
      }
    }

    initializeSettings()

    // Listen for system settings updates
    const handleSettingsUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<{ type: string }>
      if (customEvent.detail?.type === 'system') {
        // Refresh settings when they're updated
        settingsApi.getSystemSettings(true).then((settings) => {
          if (isMounted) {
            setSystemSettings(settings)
          }
        }).catch(console.error)
      }
    }

    window.addEventListener('settingsUpdated', handleSettingsUpdate)

    return () => {
      isMounted = false
      window.removeEventListener('settingsUpdated', handleSettingsUpdate)
    }
  }, [])

  const refresh = async () => {
    try {
      setIsLoading(true)
      setError(null)
      const settings = await settingsApi.getSystemSettings(true)
      setSystemSettings(settings)
      setIsLoading(false)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to refresh system settings'))
      setIsLoading(false)
    }
  }

  // Use build-time constant (primary source) with API value as validation
  // The API should match the build-time constant, but we use the constant as source of truth
  const chamberCount = CHAMBER_COUNT

  return (
    <SystemSettingsContext.Provider
      value={{
        systemSettings,
        chamberCount,
        isLoading,
        error,
        refresh,
      }}
    >
      {children}
    </SystemSettingsContext.Provider>
  )
}

/**
 * Hook to access system settings
 */
export function useSystemSettings() {
  const context = useContext(SystemSettingsContext)
  if (context === undefined) {
    throw new Error('useSystemSettings must be used within a SystemSettingsProvider')
  }
  return context
}

