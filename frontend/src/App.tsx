import { HashRouter, Routes, Route, useLocation, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './hooks/useAuth'
import { SystemSettingsProvider } from './contexts/SystemSettingsContext'
import Header from './components/ui/Header'
import { ErrorBoundary } from './components/ui/ErrorBoundary'
import { useEffect, useState, useCallback, lazy, Suspense, useMemo, useRef } from 'react'
import './App.css'
import apiClient from './services/api'
import { settingsApi } from './services/settingsApi'
import { colors } from './lib/colors'
import { initDragToScroll } from './utils/initDragToScroll'

// Retry wrapper for lazy imports to handle module loading failures
const retryLazyImport = (importFn: () => Promise<any>, retries = 3, delay = 1000): Promise<any> => {
  return new Promise((resolve, reject) => {
    const attempt = (remaining: number) => {
      importFn()
        .then(resolve)
        .catch((error) => {
          if (remaining > 0) {
            console.warn(`Failed to load module, retrying... (${remaining} attempts left)`)
            setTimeout(() => attempt(remaining - 1), delay)
          } else {
            console.error('Failed to load module after all retries:', error)
            reject(error)
          }
        })
    }
    attempt(retries)
  })
}

// Lazy load all route components to reduce initial bundle size and improve page load performance
// Using retry wrapper to handle potential module loading failures
const LoginView = lazy(() => retryLazyImport(() => import('./components/auth/LoginView')))
const MainView = lazy(() => retryLazyImport(() => import('./components/main/MainView')))
const ReferenceManagementView = lazy(() => retryLazyImport(() => import('./components/reference/ReferenceManagementView')))
const CalibrationView = lazy(() => retryLazyImport(() => import('./components/calibration/CalibrationView')))
const SettingsView = lazy(() => retryLazyImport(() => import('./components/settings/SettingsView')))
const HistoryView = lazy(() => retryLazyImport(() => import('./components/history/HistoryView')))
const ErrorHistoryView = lazy(() => retryLazyImport(() => import('./components/error-history/ErrorHistoryView')))
const DiagnosticsView = lazy(() => retryLazyImport(() => import('./components/diagnostics/DiagnosticsView')))

// Use HashRouter for file:// protocol compatibility in Electron production builds
// BrowserRouter requires a server and doesn't work with file:// protocol
const Router = HashRouter

// Map routes to tab names for access control
const routeToTabMap: Record<string, string> = {
  '/': 'main',
  '/references': 'reference',
  '/calibration': 'calibration',
  '/settings': 'settings',
  '/history': 'main', // History uses 'main' tab permission
  '/error-history': 'error-history', // Error History has dedicated tab for access control
  '/diagnostics': 'main', // Diagnostics uses 'main' tab permission
  '/login': 'login',
}

// Default tabs based on roles (fallback if API fails)
const defaultRoleTabs: Record<string, string[]> = {
  'OPERATOR': ['login', 'main'],
  'QUALITY': ['login', 'main', 'reference', 'error-history'],
  'MAINTENANCE': ['login', 'main', 'calibration', 'settings', 'error-history'],
  'ADMIN': ['login', 'main', 'calibration', 'settings', 'reference', 'error-history'],
  'NONE': ['login'],
}

// Cache for role permissions to avoid repeated API calls
// No expiration - only invalidated explicitly on login/logout or permission updates
const rolePermissionsCache = new Map<string, { tabs: string[] }>()

// Function to clear role permissions cache (exported for use in auth hooks)
export function clearRolePermissionsCache() {
  rolePermissionsCache.clear()
  if (import.meta.env.DEV) {
    console.log('[App] Role permissions cache cleared')
  }
}

// Function to clear cache for a specific role
export function clearRolePermissionsCacheForRole(role: string) {
  rolePermissionsCache.delete(role)
  if (import.meta.env.DEV) {
    console.log('[App] Role permissions cache cleared for role:', role)
  }
}

interface RoleInfo {
  name: string
  level: number
  permissions: string[]
  tabs: string[]
}

interface RolesResponse {
  status: string
  roles: RoleInfo[]
}

function ProtectedRoute({ children, requiredTab }: { children: React.ReactNode; requiredTab?: string }) {
  const { user, isLoading } = useAuth()
  const location = useLocation()
  const [accessibleTabs, setAccessibleTabs] = useState<string[]>(['login'])
  // Don't block login page - allow immediate navigation
  const [isChecking, setIsChecking] = useState(() => {
    // If on login page, don't show loading - allow immediate access
    const path = location.pathname
    return !(path === '/login' || path === '/#/login')
  })

  // Track last checked pathname to avoid redundant checks
  const lastCheckedPathnameRef = useRef<string>('')
  const lastCheckedRoleRef = useRef<string | null>(null)

  // Extract permission checking logic into a reusable function with caching
  // This is called ONLY on mount and when user role changes (login/logout)
  // Navigation between pages doesn't trigger this - Header already handles tab visibility
  const checkAccess = useCallback(async () => {
    // Determine which role to check (NONE if no user, otherwise user's role)
    const roleToCheck = !user?.role ? 'NONE' : user.role

    // Normalize path to handle hash router variations
    const currentPath = location.pathname
    const normalizedPath = currentPath.replace(/^#/, '').replace(/^\/#/, '').replace(/^\/+/, '/')
    
    // If accessing login page, always allow (NONE role can access login)
    // Skip API call for login page - use defaults to reduce startup overhead
    // Set state immediately to prevent blocking
    if (normalizedPath === '/login' || currentPath === '/login' || currentPath === '/#/login' || currentPath === '#/login') {
      setAccessibleTabs(defaultRoleTabs['NONE'] || ['login'])
      setIsChecking(false)
      lastCheckedPathnameRef.current = currentPath
      lastCheckedRoleRef.current = roleToCheck
      return
    }

    // Check cache first to avoid unnecessary API calls
    // Cache doesn't expire - only invalidated explicitly on login/logout or permission updates
    // Since we only check on role change, we can safely use cache
    const cached = rolePermissionsCache.get(roleToCheck)
    if (cached) {
      setAccessibleTabs(cached.tabs)
      setIsChecking(false)
      lastCheckedPathnameRef.current = currentPath
      lastCheckedRoleRef.current = roleToCheck
      return
    }

    // Set checking state - this will be cleared when permissions are loaded
    // Don't block navigation, just check permissions in the background
    setIsChecking(true)
    try {
      // Fetch role permissions from database configuration
      // This is needed even when user is not logged in to determine NONE role permissions
      // NONE role permissions determine what routes are accessible before login
      let tabs: string[] = defaultRoleTabs[roleToCheck] || ['login']
      
      try {
        const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

        if (isElectron) {
          // In Electron, use IPC to get role tab access from database
          const roleAccess = await settingsApi.getRoleTabAccess()
          const roleAccessData = roleAccess[roleToCheck]

          if (roleAccessData && roleAccessData.tabs) {
            // ADMIN always has all tabs - ensure all available tabs are included
            if (roleToCheck === 'ADMIN' && roleAccessData.available_tabs) {
              tabs = roleAccessData.available_tabs
            } else {
              // Use configured tabs from database
              tabs = roleAccessData.tabs
            }
          } else {
            // Fallback to default tabs if not configured
            // ADMIN should get all available tabs if available_tabs exists
            if (roleToCheck === 'ADMIN' && roleAccessData?.available_tabs) {
              tabs = roleAccessData.available_tabs
            } else {
              tabs = defaultRoleTabs[roleToCheck] || ['login']
            }
          }
        } else {
          // In browser, use REST API
          const response = await apiClient.get<RolesResponse>('/api/auth/roles')

          if (response && response.roles) {
            // Find the role (NONE or user's role)
            const role = response.roles.find(r => r.name === roleToCheck)

            if (role && role.tabs) {
              // ADMIN always has all tabs - use available_tabs if present
              if (roleToCheck === 'ADMIN' && (role as any).available_tabs) {
                tabs = (role as any).available_tabs
              } else {
                tabs = role.tabs
              }
            }
          }
        }
      } catch (error) {
        console.warn('Failed to fetch role permissions from API, using defaults:', error)
        // Fallback to default tabs if API fails
        tabs = defaultRoleTabs[roleToCheck] || ['login']
      }

      // Cache the result (no expiration - only invalidated explicitly)
      // This cache persists across navigation - no need to re-check on every route change
      rolePermissionsCache.set(roleToCheck, { tabs })
      setAccessibleTabs(tabs)
      lastCheckedPathnameRef.current = currentPath
      lastCheckedRoleRef.current = roleToCheck
    } catch (error) {
      console.error('Error checking access:', error)
      // Fallback to default tabs
      const roleToCheck = !user?.role ? 'NONE' : user.role
      const tabs = defaultRoleTabs[roleToCheck] || ['login']
      setAccessibleTabs(tabs)
      lastCheckedPathnameRef.current = currentPath
      lastCheckedRoleRef.current = roleToCheck
    } finally {
      setIsChecking(false)
    }
  }, [user?.role])

  // Track previous user role to detect changes
  const previousUserRoleRef = useRef<string | null>(null)

  // Check access ONLY on mount and when user role changes (login/logout)
  // Do NOT check on every navigation - pages are already hidden/shown by Header based on role access
  useEffect(() => {
    // Normalize path to handle hash router variations
    const currentPath = location.pathname
    const normalizedPath = currentPath.replace(/^#/, '').replace(/^\/#/, '').replace(/^\/+/, '/')
    const isLoginPage = normalizedPath === '/login' || currentPath === '/login' || currentPath === '/#/login' || currentPath === '#/login'
    
    // If on login page, set permissions immediately and skip further checks
    // This allows navigation from login page to work correctly
    if (isLoginPage) {
      setAccessibleTabs(defaultRoleTabs['NONE'] || ['login'])
      setIsChecking(false)
      lastCheckedPathnameRef.current = currentPath
      lastCheckedRoleRef.current = !user?.role ? 'NONE' : user.role
      return
    }
    
    // Clear cache when user role changes (login/logout)
    const currentRole = !user?.role ? 'NONE' : user.role
    const previousRole = previousUserRoleRef.current
    
    if (previousRole !== null && previousRole !== currentRole) {
      // User role changed - clear cache for both old and new roles
      clearRolePermissionsCacheForRole(previousRole)
      clearRolePermissionsCacheForRole(currentRole)
      // Reset last checked to force re-check with new role
      lastCheckedPathnameRef.current = ''
      lastCheckedRoleRef.current = null
      if (import.meta.env.DEV) {
        console.log('[ProtectedRoute] User role changed, clearing cache:', { previousRole, currentRole })
      }
    }
    
    // Update previous role reference
    previousUserRoleRef.current = currentRole
    
    // Only check access if role changed or on initial mount
    // Navigation between pages doesn't require re-checking - Header already handles tab visibility
    checkAccess()
  }, [checkAccess, user?.role]) // Removed location.pathname - only check on role change

  // Listen for permission updates from UserManagementSection
  useEffect(() => {
    const handlePermissionUpdate = () => {
      // Clear cache when permissions are updated
      clearRolePermissionsCache()
      // Refresh permissions when they are updated
      checkAccess()
    }

    // Listen for custom event when permissions are updated
    window.addEventListener('rolePermissionsUpdated', handlePermissionUpdate)

    return () => {
      window.removeEventListener('rolePermissionsUpdated', handlePermissionUpdate)
    }
  }, [checkAccess])

  // Listen for login/logout events to clear cache
  useEffect(() => {
    const handleAuthChange = (event: CustomEvent) => {
      const { type, role } = event.detail
      if (type === 'login' || type === 'logout') {
        // Clear all cached permissions when login/logout happens
        // This ensures fresh permissions are fetched after login
        clearRolePermissionsCache()
        
        // Reset last checked to force fresh permission check
        lastCheckedPathnameRef.current = ''
        lastCheckedRoleRef.current = null
        
        if (import.meta.env.DEV) {
          console.log('[ProtectedRoute] Auth change detected, clearing all cached permissions:', { type, role })
        }
        
        // Refresh permissions - this will fetch fresh permissions for the logged-in user
        checkAccess()
      }
    }

    // Listen for custom event when auth state changes
    window.addEventListener('authStateChanged', handleAuthChange as EventListener)

    return () => {
      window.removeEventListener('authStateChanged', handleAuthChange as EventListener)
    }
  }, [checkAccess])


  // Determine required tab from route - memoized to prevent recalculation
  const tabName = useMemo(() => {
    return requiredTab || routeToTabMap[location.pathname] || routeToTabMap[location.pathname.replace(/^#/, '')] || 'main'
  }, [requiredTab, location.pathname])

  // Normalize path to handle hash router variations
  const currentPath = location.pathname
  const normalizedPath = currentPath.replace(/^#/, '').replace(/^\/#/, '').replace(/^\/+/, '/')
  const isLoginPage = normalizedPath === '/login' || currentPath === '/login' || currentPath === '/#/login' || currentPath === '#/login'
  
  // Always allow login page (NONE role has access to login tab) - check this first before loading state
  // This ensures login page is never blocked and navigation from login page works correctly
  if (isLoginPage) {
    return <>{children}</>
  }

  // Show loading state only if auth is loading
  // Don't block navigation - allow it to proceed and check permissions in the background
  // When navigating from login page, permissions are fetched in background without blocking
  if (isLoading) {
    return (
      <div style={{ 
        minHeight: '100vh', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center', 
        backgroundColor: colors.background 
      }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{
            display: 'inline-block',
            width: '32px',
            height: '32px',
            border: `3px solid ${colors.border}`,
            borderTop: `3px solid ${colors.primary}`,
            borderRadius: '50%',
            animation: 'spin 1s linear infinite',
            marginBottom: '16px'
          }}></div>
          <p style={{ color: colors.textSecondary }}>Loading...</p>
        </div>
      </div>
    )
  }

  // If no user (NONE role), check tab access based on NONE role permissions from database
  if (!user) {
    // If we're still checking permissions, allow navigation to proceed temporarily
    // This is especially important when navigating from login page
    // The permission check will complete and redirect if needed
    if (isChecking) {
      // Allow navigation to proceed while permissions are being fetched
      // This prevents blocking navigation from login page
      // Once permissions are loaded, the component will re-render and check access
      return <>{children}</>
    }
    
    // Check if NONE role has access to this tab (using accessibleTabs which is fetched from database)
    if (accessibleTabs.includes(tabName)) {
      return <>{children}</>
    }
    
    // NONE role doesn't have access to this tab - don't redirect, just block access
    // Show the page but it will be empty/blocked (or you can show a message)
    // This allows navigation attempts without redirecting to login
    return <>{children}</>
  }

  // Check if user has access to required tab
  if (!accessibleTabs.includes(tabName)) {
    // User doesn't have access - redirect to main
    return <Navigate to="/" replace />
  }

  return <>{children}</>
}

function LoginRoute() {
  const { user, isLoading } = useAuth()

  // If already logged in, redirect to main page (which will check tab access)
  if (!isLoading && user) {
    return <Navigate to="/" replace />
  }

  // Login page is accessible when not logged in (NONE role has 'login' tab access)
  // This doesn't need ProtectedRoute since NONE role always has login access
  return (
    <Suspense fallback={
      <div style={{ 
        minHeight: '100vh', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center', 
        backgroundColor: colors.background 
      }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{
            display: 'inline-block',
            width: '32px',
            height: '32px',
            border: `3px solid ${colors.border}`,
            borderTop: `3px solid ${colors.primary}`,
            borderRadius: '50%',
            animation: 'spin 1s linear infinite',
            marginBottom: '16px'
          }}></div>
          <p style={{ color: colors.textSecondary }}>Loading...</p>
        </div>
      </div>
    }>
      <LoginView />
    </Suspense>
  )
}

function App() {
  // Initialize global drag-to-scroll functionality
  useEffect(() => {
    const cleanup = initDragToScroll()
    return cleanup
  }, [])

  return (
    <ErrorBoundary>
      <AuthProvider>
        <SystemSettingsProvider>
          <Router
            future={{
              v7_startTransition: true,
              v7_relativeSplatPath: true,
            }}
          >
            <div 
              className="min-h-screen bg-background"
              style={{
                touchAction: 'pan-x pan-y' as const,
                pointerEvents: 'auto' as const,
                WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
              }}
            >
              <Routes>
            <Route path="/login" element={<LoginRoute />} />
            <Route
              path="/"
              element={
                <ProtectedRoute requiredTab="main">
                  <Header />
                  <Suspense fallback={
                    <div style={{ 
                      minHeight: '100vh', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      backgroundColor: colors.background 
                    }}>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{
                          display: 'inline-block',
                          width: '32px',
                          height: '32px',
                          border: `3px solid ${colors.border}`,
                          borderTop: `3px solid ${colors.primary}`,
                          borderRadius: '50%',
                          animation: 'spin 1s linear infinite',
                          marginBottom: '16px'
                        }}></div>
                        <p style={{ color: colors.textSecondary }}>Loading...</p>
                      </div>
                    </div>
                  }>
                    <MainView />
                  </Suspense>
                </ProtectedRoute>
              }
            />
            <Route
              path="/references"
              element={
                <ProtectedRoute requiredTab="reference">
                  <Header />
                  <Suspense fallback={
                    <div style={{ 
                      minHeight: '100vh', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      backgroundColor: colors.background 
                    }}>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{
                          display: 'inline-block',
                          width: '32px',
                          height: '32px',
                          border: `3px solid ${colors.border}`,
                          borderTop: `3px solid ${colors.primary}`,
                          borderRadius: '50%',
                          animation: 'spin 1s linear infinite',
                          marginBottom: '16px'
                        }}></div>
                        <p style={{ color: colors.textSecondary }}>Loading...</p>
                      </div>
                    </div>
                  }>
                    <ReferenceManagementView />
                  </Suspense>
                </ProtectedRoute>
              }
            />
            <Route
              path="/calibration"
              element={
                <ProtectedRoute requiredTab="calibration">
                  <Header />
                  <Suspense fallback={
                    <div style={{ 
                      minHeight: '100vh', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      backgroundColor: colors.background 
                    }}>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{
                          display: 'inline-block',
                          width: '32px',
                          height: '32px',
                          border: `3px solid ${colors.border}`,
                          borderTop: `3px solid ${colors.primary}`,
                          borderRadius: '50%',
                          animation: 'spin 1s linear infinite',
                          marginBottom: '16px'
                        }}></div>
                        <p style={{ color: colors.textSecondary }}>Loading...</p>
                      </div>
                    </div>
                  }>
                    <CalibrationView />
                  </Suspense>
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute requiredTab="settings">
                  <Header />
                  <Suspense fallback={
                    <div style={{ 
                      minHeight: '100vh', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      backgroundColor: colors.background 
                    }}>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{
                          display: 'inline-block',
                          width: '32px',
                          height: '32px',
                          border: `3px solid ${colors.border}`,
                          borderTop: `3px solid ${colors.primary}`,
                          borderRadius: '50%',
                          animation: 'spin 1s linear infinite',
                          marginBottom: '16px'
                        }}></div>
                        <p style={{ color: colors.textSecondary }}>Loading...</p>
                      </div>
                    </div>
                  }>
                    <SettingsView />
                  </Suspense>
                </ProtectedRoute>
              }
            />
            <Route
              path="/history"
              element={
                <ProtectedRoute requiredTab="main">
                  <Header />
                  <Suspense fallback={
                    <div style={{ 
                      minHeight: '100vh', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      backgroundColor: colors.background 
                    }}>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{
                          display: 'inline-block',
                          width: '32px',
                          height: '32px',
                          border: `3px solid ${colors.border}`,
                          borderTop: `3px solid ${colors.primary}`,
                          borderRadius: '50%',
                          animation: 'spin 1s linear infinite',
                          marginBottom: '16px'
                        }}></div>
                        <p style={{ color: colors.textSecondary }}>Loading...</p>
                      </div>
                    </div>
                  }>
                    <HistoryView />
                  </Suspense>
                </ProtectedRoute>
              }
            />
            <Route
              path="/error-history"
              element={
                <ProtectedRoute requiredTab="error-history">
                  <Header />
                  <Suspense fallback={
                    <div style={{ 
                      minHeight: '100vh', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      backgroundColor: colors.background 
                    }}>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{
                          display: 'inline-block',
                          width: '32px',
                          height: '32px',
                          border: `3px solid ${colors.border}`,
                          borderTop: `3px solid ${colors.primary}`,
                          borderRadius: '50%',
                          animation: 'spin 1s linear infinite',
                          marginBottom: '16px'
                        }}></div>
                        <p style={{ color: colors.textSecondary }}>Loading...</p>
                      </div>
                    </div>
                  }>
                    <ErrorHistoryView />
                  </Suspense>
                </ProtectedRoute>
              }
            />
            <Route
              path="/diagnostics"
              element={
                <ProtectedRoute requiredTab="main">
                  <Header />
                  <Suspense fallback={
                    <div style={{ 
                      minHeight: '100vh', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      backgroundColor: colors.background 
                    }}>
                      <div style={{ textAlign: 'center' }}>
                        <div style={{
                          display: 'inline-block',
                          width: '32px',
                          height: '32px',
                          border: `3px solid ${colors.border}`,
                          borderTop: `3px solid ${colors.primary}`,
                          borderRadius: '50%',
                          animation: 'spin 1s linear infinite',
                          marginBottom: '16px'
                        }}></div>
                        <p style={{ color: colors.textSecondary }}>Loading...</p>
                      </div>
                    </div>
                  }>
                    <DiagnosticsView />
                  </Suspense>
                </ProtectedRoute>
              }
            />
            </Routes>
          </div>
        </Router>
      </SystemSettingsProvider>
    </AuthProvider>
    </ErrorBoundary>
  )
}

export default App
