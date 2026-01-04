import { useState, useEffect, createContext, useContext } from 'react'
import type { User, LoginRequest, LoginResponse } from '../types/auth.types'
import apiClient from '../services/api'
import ipcClient from '../services/ipcClient'
import { cacheService } from '../services/cacheService'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

interface AuthContextType {
  isAuthenticated: boolean
  user: User | null
  isLoading: boolean
  login: (credentials: LoginRequest) => Promise<void>
  logout: () => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    // Always start at level 0 (logged out) - do not restore last login
    // Clear any stored user to ensure fresh start
    localStorage.removeItem('auth_user')
    setUser(null)
    setIsAuthenticated(false)
    setIsLoading(false)
  }, [])

  const login = async (credentials: LoginRequest) => {
    try {
      // Attempting login
      
      let response: LoginResponse
      let userInfo: User
      
      if (isElectron) {
        // Use IPC for login
        const loginResult = await ipcClient.login(credentials.username, credentials.password)
        if (!loginResult || !loginResult.success) {
          throw new Error(loginResult?.error || 'Login failed')
        }
        
        // Get current user via IPC
        const currentUserResponse = await ipcClient.getCurrentUser()
        
        // Debug logging for bypassed user (only in production to help diagnose)
        if (!import.meta.env.DEV) {
          console.log('[Auth] Login result is_bypassed:', loginResult.is_bypassed, typeof loginResult.is_bypassed)
          console.log('[Auth] Current user response is_bypassed:', currentUserResponse?.is_bypassed, typeof currentUserResponse?.is_bypassed)
        }
        
        if (!currentUserResponse || !currentUserResponse.success) {
          // If getCurrentUser returns null or failed, create user info from login result
          // Preserve original value (1 or 0) instead of converting to boolean
          const isBypassedValue = loginResult.is_bypassed === 1 || loginResult.is_bypassed === true ? 1 : 0
          if (!import.meta.env.DEV) {
            console.log('[Auth] Using login result, isBypassedValue:', isBypassedValue)
          }
          userInfo = {
            id: loginResult.user_id || loginResult.id || '1',
            username: credentials.username,
            id_number: loginResult.id_number || '',
            role: loginResult.role || 'operator',
            is_active: true,
            is_bypassed: isBypassedValue, // Store as 1 or 0 to match backend format
            email: '',
            created_at: new Date().toISOString(),
          }
        } else {
          // Transform response to User object
          // Use currentUserResponse first, fallback to loginResult
          const isBypassedValue = (currentUserResponse.is_bypassed === 1 || currentUserResponse.is_bypassed === true) || 
                                 (loginResult.is_bypassed === 1 || loginResult.is_bypassed === true) ? 1 : 0
          if (!import.meta.env.DEV) {
            console.log('[Auth] Using current user response, isBypassedValue:', isBypassedValue)
          }
          userInfo = {
            id: currentUserResponse.id || currentUserResponse.user_id || loginResult.id || '1',
            username: currentUserResponse.username || credentials.username,
            id_number: currentUserResponse.id_number || loginResult.id_number || '',
            role: currentUserResponse.role || loginResult.role || 'operator',
            is_active: true,
            is_bypassed: isBypassedValue, // Store as 1 or 0 to match backend format
            email: '',
            created_at: loginResult.created_at || new Date().toISOString(),
          }
        }
        
        if (!import.meta.env.DEV) {
          console.log('[Auth] Final userInfo.is_bypassed:', userInfo.is_bypassed, typeof userInfo.is_bypassed)
        }
      } else {
        // Use REST API
        response = await apiClient.post<LoginResponse>('/api/auth/login', credentials)
        
        // Login response received
        
        if (!response) {
          console.error('Invalid response from server:', response)
          throw new Error('Invalid response from server')
        }
        
        // Fetch user info
        userInfo = await apiClient.get<User>('/api/auth/me')
        
        if (!userInfo) {
          throw new Error('Failed to fetch user information')
        }
      }
      
      setUser(userInfo)
      localStorage.setItem('auth_user', JSON.stringify(userInfo))
      
      setIsAuthenticated(true)
      
      // Clear role tab access cache to ensure fresh permissions are fetched
      if (typeof window !== 'undefined') {
        cacheService.invalidateRoleAccess()
      }
      
      // Dispatch custom event to notify about login (for cache clearing)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('authStateChanged', {
          detail: { type: 'login', role: userInfo.role }
        }))
      }
      
      // Login successful
    } catch (error: any) {
      console.error('Login error:', error)
      // Extract error message from response
      const errorMessage = error?.message || error?.error || 'Login failed. Please check your credentials.'
      throw new Error(errorMessage)
    }
  }

  const logout = async () => {
    // Get current user role before clearing (for cache clearing)
    const previousRole = user?.role || 'NONE'
    
    if (isElectron) {
      try {
        await ipcClient.logout()
      } catch (error) {
        console.error('Error during logout:', error)
      }
    }
    setUser(null)
    setIsAuthenticated(false)
    localStorage.removeItem('auth_user')
    
    // Dispatch custom event to notify about logout (for cache clearing)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('authStateChanged', {
        detail: { type: 'logout', role: previousRole }
      }))
    }
  }

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        user,
        isLoading,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

