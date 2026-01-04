import React from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useEffect, useState, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Home, Settings, Book, Clock, Wrench, LogOut, User, Crown, Shield, UserCircle, AlertTriangle } from 'lucide-react'
import { colors } from '../../lib/colors'
import { useAuth } from '../../hooks/useAuth'
import apiClient from '../../services/api'
import ipcEvents from '../../services/ipcEvents'
import { mapStateToTestState } from '../../lib/testState'
import { settingsApi } from '../../services/settingsApi'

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

// Default tabs based on roles.py defaults (fallback if API fails)
const defaultRoleTabs: Record<string, string[]> = {
  'OPERATOR': ['login', 'main'],
  'QUALITY': ['login', 'main', 'settings', 'calibration', 'reference', 'error-history'],
  'MAINTENANCE': ['login', 'main', 'calibration', 'settings', 'error-history'],
  'ADMIN': ['login', 'main', 'calibration', 'settings', 'reference', 'error-history'],
  'NONE': ['login'],
}

// Color mapping and gradients for user role icons
const roleConfig: Record<string, { 
  gradient: string
  shadow: string
  icon: React.ComponentType<any>
  badge?: React.ComponentType<any>
}> = {
  'NONE': {
    gradient: 'linear-gradient(135deg, #9E9E9E 0%, #616161 100%)',
    shadow: '0 0 20px rgba(158, 158, 158, 0.6)',
    icon: User,
  },
  'OPERATOR': {
    gradient: 'linear-gradient(135deg, #66BB6A 0%, #43A047 100%)',
    shadow: '0 0 20px rgba(76, 175, 80, 0.6)',
    icon: User,
  },
  'QUALITY': {
    gradient: 'linear-gradient(135deg, #42A5F5 0%, #1E88E5 100%)',
    shadow: '0 0 20px rgba(33, 150, 243, 0.6)',
    icon: Shield,
  },
  'MAINTENANCE': {
    gradient: 'linear-gradient(135deg, #FFB74D 0%, #FF9800 100%)',
    shadow: '0 0 20px rgba(255, 152, 0, 0.6)',
    icon: Wrench,
  },
  'ADMIN': {
    gradient: 'linear-gradient(135deg, #EF5350 0%, #E53935 100%)',
    shadow: '0 0 25px rgba(244, 67, 54, 0.8)',
    icon: User,
    badge: Crown,
  },
}

export default function Header() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const [accessibleTabs, setAccessibleTabs] = useState<string[]>(['login']) // Default to login only
  const [hoveredButton, setHoveredButton] = useState<string | null>(null)
  const [isTestRunning, setIsTestRunning] = useState(false)

  // Fetch role permissions to determine accessible tabs
  const fetchRolePermissions = useCallback(async () => {
    // Determine which role to check (NONE if no user, otherwise user's role)
    const roleToCheck = !user?.role ? 'NONE' : user.role

    try {
      // Fetch role permissions from database configuration
      try {
        const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined
        
        if (isElectron) {
          // In Electron, use IPC to get role tab access from database
          const roleAccess = await settingsApi.getRoleTabAccess()
          const roleAccessData = roleAccess[roleToCheck]
          
          if (roleAccessData && roleAccessData.tabs) {
            // Use configured tabs from database
            setAccessibleTabs(roleAccessData.tabs)
          } else {
            // Fallback to default tabs if not configured
            setAccessibleTabs(defaultRoleTabs[roleToCheck] || ['login'])
          }
        } else {
          // In browser, use REST API
          const response = await apiClient.get<RolesResponse>('/api/auth/roles')
          
          if (response && response.roles) {
            // Find the role (NONE or user's role)
            const role = response.roles.find(r => r.name === roleToCheck)
            
            if (role && role.tabs) {
              setAccessibleTabs(role.tabs)
            } else {
              // Fallback to default tabs
              setAccessibleTabs(defaultRoleTabs[roleToCheck] || ['login'])
            }
          } else {
            // Fallback to default tabs
            setAccessibleTabs(defaultRoleTabs[roleToCheck] || ['login'])
          }
        }
      } catch (error) {
        console.warn('Failed to fetch role permissions from API, using defaults:', error)
        // Fallback to default tabs if API fails
        setAccessibleTabs(defaultRoleTabs[roleToCheck] || ['login'])
      }
    } catch (error) {
      console.error('Error fetching role permissions:', error)
      // Fallback to default tabs
      setAccessibleTabs(defaultRoleTabs[roleToCheck] || ['login'])
    }
  }, [user?.role])

  // Fetch permissions on mount and when user role changes
  useEffect(() => {
    fetchRolePermissions()
  }, [fetchRolePermissions])

  // Listen for permission updates from UserManagementSection
  useEffect(() => {
    const handlePermissionUpdate = () => {
      // Refresh permissions when they are updated
      fetchRolePermissions()
    }

    // Listen for custom event when permissions are updated
    window.addEventListener('rolePermissionsUpdated', handlePermissionUpdate)

    return () => {
      window.removeEventListener('rolePermissionsUpdated', handlePermissionUpdate)
    }
  }, [fetchRolePermissions])

  // Listen to test status to track if test is running
  useEffect(() => {
    const handleTestStatus = (message: any) => {
      const applyStateUpdate = (stateValue: string) => {
        const mappedState = mapStateToTestState(stateValue)
        // Test is running if state is not IDLE or ERROR
        const running = mappedState !== 'IDLE' && mappedState !== 'ERROR'
        setIsTestRunning(running)
      }

      // Handle test_state from TestManager (primary source)
      if (message.test_state) {
        applyStateUpdate(message.test_state)
      }
      // Also handle 'state' field as fallback
      if (message.state && !message.test_state) {
        applyStateUpdate(message.state)
      }
    }

    // Connect to IPC for event-driven updates
    ipcEvents.connect().catch(console.error)
    
    // Subscribe to IPC events
    ipcEvents.subscribe(['test_status'])
    ipcEvents.on('test_status', handleTestStatus)

    return () => {
      ipcEvents.off('test_status', handleTestStatus)
    }
  }, [])


  // Define all navigation items
  const allNavItems = [
    { path: '/', label: t('navigation.main'), icon: Home, tabName: 'main' },
    { path: '/references', label: t('navigation.reference'), icon: Book, tabName: 'reference' },
    { path: '/settings', label: t('navigation.settings'), icon: Settings, tabName: 'settings' },
    { path: '/calibration', label: t('navigation.calibration'), icon: Wrench, tabName: 'calibration' },
    { path: '/login', label: t('navigation.login'), icon: UserCircle, tabName: 'login' },
    { path: '/history', label: t('navigation.history'), icon: Clock, tabName: 'main' }, // History uses 'main' tab permission
    { path: '/error-history', label: t('navigation.errorHistory'), icon: AlertTriangle, tabName: 'error-history' }, // Error History has dedicated tab for access control
  ]

  // Filter navigation items based on accessible tabs
  const filteredNavItems = useMemo(() => {
    return allNavItems.filter(item => {
      // Always check accessibleTabs (which is fetched from database for the current role)
      // This respects the database configuration for both logged-in users and NONE role
      return accessibleTabs.includes(item.tabName)
    })
  }, [accessibleTabs])

  return (
    <header
      style={{
        height: '160px',
        backgroundColor: colors.primary,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '0 50px',
        position: 'relative',
        zIndex: 1000,
        touchAction: 'manipulation' as const,
        pointerEvents: 'auto' as const,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
        <img 
          src="/logo.png" 
          alt="Logo" 
          style={{ 
            height: '110px', 
            width: 'auto',
            objectFit: 'contain'
          }} 
        />
      </div>
      
      <div style={{ display: 'flex', gap: '16px', position: 'relative', zIndex: 1001, pointerEvents: 'auto' }}>
        {filteredNavItems.map((item) => {
          const Icon = item.icon
          const isActive = location.pathname === item.path
          const isHovered = hoveredButton === item.path
          const isDisabled = isTestRunning
          return (
            <button
              key={item.path}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                if (!isDisabled) {
                  navigate(item.path)
                }
              }}
              {...(() => {
                let touchStartTime = 0
                let touchStartPos = { x: 0, y: 0 }
                return {
                  onTouchStart: (e: React.TouchEvent) => {
                    touchStartTime = Date.now()
                    if (e.touches[0]) {
                      touchStartPos = {
                        x: e.touches[0].clientX,
                        y: e.touches[0].clientY,
                      }
                    }
                    e.stopPropagation()
                  },
                  onTouchEnd: (e: React.TouchEvent) => {
                    const touchDuration = Date.now() - touchStartTime
                    const touch = e.changedTouches[0]
                    if (touch) {
                      const deltaX = Math.abs(touch.clientX - touchStartPos.x)
                      const deltaY = Math.abs(touch.clientY - touchStartPos.y)
                      const totalMovement = Math.sqrt(deltaX * deltaX + deltaY * deltaY)
                      if (touchDuration < 300 && totalMovement < 10 && !isDisabled) {
                        e.stopPropagation()
                        navigate(item.path)
                      }
                    }
                  },
                  onTouchCancel: (e: React.TouchEvent) => {
                    e.stopPropagation()
                  },
                }
              })()}
              title={isDisabled ? 'Test is running - navigation disabled' : item.label}
              onMouseEnter={() => !isDisabled && setHoveredButton(item.path)}
              onMouseLeave={() => setHoveredButton(null)}
              disabled={isDisabled}
              style={{
                width: '100px',
                height: '100px',
                background: isDisabled 
                  ? '#666666' 
                  : isActive 
                    ? 'linear-gradient(135deg, #00B2E3 0%, #00D4FF 50%, #00B2E3 100%)' // Vibrant gradient for active
                    : isHovered 
                      ? colors.primaryDark // Medium for hover
                      : colors.primaryDarker, // Darker for default
                color: isDisabled ? '#999999' : 'white',
                border: isActive 
                  ? '4px solid rgba(255, 255, 255, 1)' // Thicker, fully opaque border for active
                  : '2px solid white',
                borderRadius: '12px',
                cursor: isDisabled ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                textDecoration: 'none',
                transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                transform: isDisabled 
                  ? 'scale(1)' 
                  : isActive 
                    ? 'scale(1.1)' // More prominent scale for active
                    : isHovered 
                      ? 'scale(1.06)' // Scale on hover
                      : 'scale(1)',
                padding: 0,
                margin: 0,
                willChange: 'transform, background, box-shadow, border',
                opacity: isDisabled ? 0.6 : 1,
                position: 'relative',
                zIndex: isActive ? 1002 : 1001, // Higher z-index for active
                pointerEvents: 'auto' as const,
                touchAction: 'manipulation' as const,
                WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
                userSelect: 'none' as const,
                boxShadow: isActive
                  ? '0 6px 24px rgba(0, 178, 227, 0.7), 0 0 30px rgba(255, 255, 255, 0.5), 0 0 40px rgba(0, 178, 227, 0.4), inset 0 2px 8px rgba(255, 255, 255, 0.3), inset 0 -2px 8px rgba(0, 0, 0, 0.1)' // Enhanced multi-layer glow for active
                  : isHovered
                    ? '0 4px 12px rgba(0, 178, 227, 0.4), 0 0 16px rgba(255, 255, 255, 0.2)' // Subtle glow on hover
                    : '0 2px 8px rgba(0, 0, 0, 0.2)', // Default shadow
                overflow: 'hidden' as const, // For shine effect
              }}
            >
              {/* Shine overlay effect for active page */}
              {isActive && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: '-100%',
                    width: '100%',
                    height: '100%',
                    background: 'linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.3), transparent)',
                    animation: 'shine 3s infinite',
                    pointerEvents: 'none' as const,
                  }}
                />
              )}
              <Icon 
                size={isActive ? 52 : 50} 
                strokeWidth={isActive ? 3.5 : 2.5}
                style={{
                  filter: isActive 
                    ? 'drop-shadow(0 3px 8px rgba(255, 255, 255, 0.8)) drop-shadow(0 0 12px rgba(0, 178, 227, 0.6))' 
                    : 'none',
                  transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                  position: 'relative' as const,
                  zIndex: 1,
                }}
              />
              {/* Enhanced bottom indicator for active page */}
              {isActive && (
                <div
                  style={{
                    position: 'absolute',
                    bottom: '-6px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: '70%',
                    height: '5px',
                    background: 'linear-gradient(90deg, transparent, white, transparent)',
                    borderRadius: '3px',
                    boxShadow: '0 3px 12px rgba(255, 255, 255, 0.9), 0 0 20px rgba(0, 178, 227, 1), 0 0 30px rgba(0, 178, 227, 0.6)',
                    transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                    zIndex: 1003,
                  }}
                />
              )}
              {/* Top indicator for active page */}
              {isActive && (
                <div
                  style={{
                    position: 'absolute',
                    top: '-6px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: '70%',
                    height: '5px',
                    background: 'linear-gradient(90deg, transparent, white, transparent)',
                    borderRadius: '3px',
                    boxShadow: '0 3px 12px rgba(255, 255, 255, 0.9), 0 0 20px rgba(0, 178, 227, 1), 0 0 30px rgba(0, 178, 227, 0.6)',
                    transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                    zIndex: 1003,
                  }}
                />
              )}
            </button>
          )
        })}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
        {user ? (
          <>
            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '14px',
            }}>
              <div 
                onMouseEnter={() => setHoveredButton('user-avatar')}
                onMouseLeave={() => setHoveredButton(null)}
                style={{
                  width: '70px',
                  height: '70px',
                  borderRadius: '50%',
                  background: roleConfig[user.role]?.gradient || roleConfig['NONE'].gradient,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '3px solid white',
                  boxShadow: `${roleConfig[user.role]?.shadow || roleConfig['NONE'].shadow}, inset 0 2px 8px rgba(255, 255, 255, 0.3), inset 0 -2px 8px rgba(0, 0, 0, 0.2)`,
                  transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                  position: 'relative',
                  cursor: 'pointer',
                  transform: hoveredButton === 'user-avatar' ? 'scale(1.15) rotate(5deg)' : 'scale(1) rotate(0deg)',
                  willChange: 'transform, box-shadow',
                }}
              >
                {(() => {
                  const config = roleConfig[user.role] || roleConfig['NONE']
                  const IconComponent = config.icon
                  return (
                    <>
                      <IconComponent 
                        size={38} 
                        strokeWidth={2.8}
                        color="white"
                        style={{
                          filter: 'drop-shadow(0 2px 6px rgba(0, 0, 0, 0.4))',
                          zIndex: 1,
                        }}
                      />
                      {config.badge && (
                        <div style={{
                          position: 'absolute',
                          top: '-4px',
                          right: '-4px',
                          width: '20px',
                          height: '20px',
                          borderRadius: '50%',
                          background: 'linear-gradient(135deg, #FFD700 0%, #FFA000 100%)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          border: '2px solid white',
                          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
                          zIndex: 2,
                        }}>
                          <Crown 
                            size={15} 
                            strokeWidth={2.5}
                            color="white"
                            style={{
                              filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.3))',
                            }}
                          />
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              }}>
                <span style={{ 
                  color: 'white', 
                  fontSize: '24px',
                  fontFamily: 'Arial, sans-serif',
                  fontWeight: '600',
                  textShadow: '0 2px 6px rgba(0, 0, 0, 0.4), 0 0 10px rgba(255, 255, 255, 0.1)',
                  letterSpacing: '0.3px',
                }}>
                  {user.username}
                </span>
                <span style={{ 
                  color: 'rgba(255, 255, 255, 0.85)', 
                  fontSize: '18px',
                  fontFamily: 'Arial, sans-serif',
                  fontWeight: '400',
                  textShadow: '0 1px 3px rgba(0, 0, 0, 0.3)',
                  fontStyle: 'italic',
                }}>
                  {user.id_number || 'N/A'}
                </span>
              </div>
            </div>
            <button
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                logout()
              }}
              {...(() => {
                let touchStartTime = 0
                let touchStartPos = { x: 0, y: 0 }
                return {
                  onTouchStart: (e: React.TouchEvent) => {
                    touchStartTime = Date.now()
                    if (e.touches[0]) {
                      touchStartPos = {
                        x: e.touches[0].clientX,
                        y: e.touches[0].clientY,
                      }
                    }
                    e.stopPropagation()
                  },
                  onTouchEnd: (e: React.TouchEvent) => {
                    const touchDuration = Date.now() - touchStartTime
                    const touch = e.changedTouches[0]
                    if (touch) {
                      const deltaX = Math.abs(touch.clientX - touchStartPos.x)
                      const deltaY = Math.abs(touch.clientY - touchStartPos.y)
                      const totalMovement = Math.sqrt(deltaX * deltaX + deltaY * deltaY)
                      if (touchDuration < 300 && totalMovement < 10) {
                        e.stopPropagation()
                        logout()
                      }
                    }
                  },
                  onTouchCancel: (e: React.TouchEvent) => {
                    e.stopPropagation()
                  },
                }
              })()}
              title="Logout"
              onMouseEnter={() => setHoveredButton('logout')}
              onMouseLeave={() => setHoveredButton(null)}
              style={{
                width: '100px',
                height: '100px',
                backgroundColor: hoveredButton === 'logout' ? colors.primaryDark : colors.primaryDarker,
                color: 'white',
                border: '2px solid white',
                borderRadius: '12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                transform: hoveredButton === 'logout' ? 'scale(1.05)' : 'scale(1)',
                willChange: 'transform, background-color',
                position: 'relative',
                zIndex: 1001,
                pointerEvents: 'auto' as const,
                touchAction: 'manipulation' as const,
                WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
                userSelect: 'none' as const,
              }}
            >
              <LogOut size={50} strokeWidth={2.5} />
            </button>
          </>
        ) : (
          <div style={{ 
            display: 'flex', 
            alignItems: 'center', 
            gap: '14px',
          }}>
            <div 
              onMouseEnter={() => setHoveredButton('none-avatar')}
              onMouseLeave={() => setHoveredButton(null)}
              style={{
                width: '70px',
                height: '70px',
                borderRadius: '50%',
                background: roleConfig['NONE'].gradient,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '3px solid white',
                boxShadow: `${roleConfig['NONE'].shadow}, inset 0 2px 8px rgba(255, 255, 255, 0.3), inset 0 -2px 8px rgba(0, 0, 0, 0.2)`,
                transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                position: 'relative',
                cursor: 'pointer',
                transform: hoveredButton === 'none-avatar' ? 'scale(1.15) rotate(5deg)' : 'scale(1) rotate(0deg)',
                willChange: 'transform, box-shadow',
              }}
            >
              {(() => {
                const config = roleConfig['NONE']
                const IconComponent = config.icon
                return (
                  <IconComponent 
                    size={38} 
                    strokeWidth={2.8}
                    color="white"
                    style={{
                      filter: 'drop-shadow(0 2px 6px rgba(0, 0, 0, 0.4))',
                      zIndex: 1,
                    }}
                  />
                )
              })()}
            </div>
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}>
              <span style={{ 
                color: 'white', 
                fontSize: '24px',
                fontFamily: 'Arial, sans-serif',
                fontWeight: '600',
                textShadow: '0 2px 6px rgba(0, 0, 0, 0.4), 0 0 10px rgba(255, 255, 255, 0.1)',
                letterSpacing: '0.3px',
              }}>
                Not logged in
              </span>
              <span style={{ 
                color: 'rgba(255, 255, 255, 0.85)', 
                fontSize: '18px',
                fontFamily: 'Arial, sans-serif',
                fontWeight: '400',
                textShadow: '0 1px 3px rgba(0, 0, 0, 0.3)',
                fontStyle: 'italic',
              }}>
                NONE
              </span>
            </div>
          </div>
        )}
      </div>
    </header>
  )
}
