import { useState, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Settings, Gauge, Users, Activity, History, Download, Printer, AlertTriangle } from 'lucide-react'
import { colors } from '../../lib/colors'
import { useAuth } from '../../hooks/useAuth'
import { settingsApi } from '../../services/settingsApi'
import { useScrollable } from '../../hooks/useScrollable'
import GeneralSettingsSection from './sections/GeneralSettingsSection'
import ChamberSettingsSection from './sections/ChamberSettingsSection'
import UserManagementSection from './sections/UserManagementSection'
import DiagnosticsSection from './sections/DiagnosticsSection'
import HistorySection from './sections/HistorySection'
import ExportSection from './sections/ExportSection'
import LabelSettingsSection from './sections/LabelSettingsSection'
import SystemResetSection from './sections/system-reset/SystemResetSection'

type SettingsSection = 
  | 'general'
  | 'chambers'
  | 'users'
  | 'diagnostics'
  | 'history'
  | 'export'
  | 'labels'
  | 'bypass-system'

interface SectionConfig {
  id: SettingsSection
  title: string
  icon: typeof Settings
}

// Sections will be defined inside component to use translations

const ACTIVE_SECTION_STORAGE_KEY = 'settings_active_section'

// Map Settings section IDs to Tab Access permission names
// Note: 'bypass-system' is not in this map as it's only accessible to user ID = 1
const SECTION_TO_TAB_MAP: Record<Exclude<SettingsSection, 'bypass-system'>, string> = {
  'general': 'settings_general',
  'chambers': 'settings_chambers',
  'users': 'settings_users',
  'diagnostics': 'settings_diagnostics',
  'history': 'settings_history',
  'export': 'settings_export',
  'labels': 'settings_labels',
}

export default function SettingsView() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const [accessibleTabs, setAccessibleTabs] = useState<string[]>([])
  const [loadingPermissions, setLoadingPermissions] = useState(true)

  // Define sections with translations - memoized to prevent recreation on every render
  // Only include bypass-system if user ID = 1
  const allSections: SectionConfig[] = useMemo(() => [
    { id: 'general', title: t('settings.general'), icon: Settings },
    { id: 'chambers', title: t('settings.chambers'), icon: Gauge },
    { id: 'users', title: t('settings.users'), icon: Users },
    { id: 'diagnostics', title: t('settings.diagnostics'), icon: Activity },
    { id: 'history', title: t('settings.history'), icon: History },
    { id: 'export', title: t('settings.export'), icon: Download },
    { id: 'labels', title: t('settings.labels'), icon: Printer },
    { id: 'bypass-system', title: 'System', icon: AlertTriangle },
  ], [t])

  // Filter sections based on bypass admin (same logic as GeneralSettingsSection)
  const sections = useMemo(() => {
    const isAdminBypassed = (user?.username === 'admin' && (user?.is_bypassed === true || user?.is_bypassed === 1))
    if (isAdminBypassed) {
      return allSections
    }
    return allSections.filter(s => s.id !== 'bypass-system')
  }, [allSections, user?.username, user?.is_bypassed])

  // Load user's accessible tabs based on their role
  useEffect(() => {
    const loadPermissions = async () => {
      try {
        setLoadingPermissions(true)
        const roleToCheck = user?.role || 'NONE'
        
        // ADMIN always has all permissions
        if (roleToCheck === 'ADMIN') {
          const roleAccess = await settingsApi.getRoleTabAccess()
          const adminAccess = roleAccess['ADMIN']
          if (adminAccess?.available_tabs) {
            setAccessibleTabs(adminAccess.available_tabs)
          } else {
            // Fallback: include all settings tabs
            setAccessibleTabs([
              'settings_general',
              'settings_chambers',
              'settings_users',
              'settings_diagnostics',
              'settings_history',
              'settings_export',
              'settings_labels',
            ])
          }
        } else {
          const roleAccess = await settingsApi.getRoleTabAccess()
          const roleAccessData = roleAccess[roleToCheck]
          if (roleAccessData?.tabs) {
            setAccessibleTabs(roleAccessData.tabs)
          } else {
            setAccessibleTabs([])
          }
        }
      } catch (error) {
        console.error('Failed to load permissions:', error)
        setAccessibleTabs([])
      } finally {
        setLoadingPermissions(false)
      }
    }

    loadPermissions()

    // Listen for permission updates
    const handlePermissionUpdate = () => {
      loadPermissions()
    }
    window.addEventListener('rolePermissionsUpdated', handlePermissionUpdate)
    return () => {
      window.removeEventListener('rolePermissionsUpdated', handlePermissionUpdate)
    }
  }, [user?.role])

  // Filter sections based on permissions
  const availableSections = useMemo(() => {
    if (loadingPermissions) {
      return []
    }
    
    // ADMIN always sees all sections
    if (user?.role === 'ADMIN') {
      return sections
    }
    
    // Filter sections based on accessible tabs
    // Special case: bypass-system is only for bypass admin, skip tab check
    return sections.filter(section => {
      if (section.id === 'bypass-system') {
        // Only show if bypass admin (same logic as GeneralSettingsSection)
        const isAdminBypassed = (user?.username === 'admin' && (user?.is_bypassed === true || user?.is_bypassed === 1))
        return isAdminBypassed
      }
      const requiredTab = SECTION_TO_TAB_MAP[section.id as Exclude<SettingsSection, 'bypass-system'>]
      return accessibleTabs.includes(requiredTab)
    })
  }, [sections, accessibleTabs, loadingPermissions, user?.role, user?.username, user?.is_bypassed])

  // Load active section from localStorage or default to first available section
  const [activeSection, setActiveSection] = useState<SettingsSection>(() => {
    const saved = localStorage.getItem(ACTIVE_SECTION_STORAGE_KEY)
    if (saved && ['general', 'chambers', 'users', 'diagnostics', 'history', 'export', 'labels', 'bypass-system'].includes(saved)) {
      return saved as SettingsSection
    }
    return 'general'
  })

  // Update active section if current one is not accessible (only after permissions are loaded)
  useEffect(() => {
    if (!loadingPermissions && availableSections.length > 0) {
      // Check if current section is accessible
      let isCurrentSectionAvailable = false
      
      if (activeSection === 'bypass-system') {
        const isAdminBypassed = (user?.username === 'admin' && (user?.is_bypassed === true || user?.is_bypassed === 1))
        isCurrentSectionAvailable = isAdminBypassed
      } else if (user?.role === 'ADMIN') {
        isCurrentSectionAvailable = true
      } else {
        const requiredTab = SECTION_TO_TAB_MAP[activeSection as Exclude<SettingsSection, 'bypass-system'>]
        isCurrentSectionAvailable = accessibleTabs.includes(requiredTab)
      }
      
      if (!isCurrentSectionAvailable) {
        // Set to first available section
        const firstAvailable = availableSections[0]?.id
        if (firstAvailable && firstAvailable !== activeSection) {
          setActiveSection(firstAvailable)
        }
      }
    }
  }, [loadingPermissions, availableSections, activeSection, user?.role, user?.username, user?.is_bypassed, accessibleTabs])

  // Persist active section to localStorage whenever it changes
  useEffect(() => {
    if (activeSection) {
      localStorage.setItem(ACTIVE_SECTION_STORAGE_KEY, activeSection)
    }
  }, [activeSection])

  // Setup scrollable containers with gesture support
  const sidebarScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  const contentScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  // Compute which section component to render - memoized to avoid initialization issues
  const renderedSection = useMemo(() => {
    // Show loading state
    if (loadingPermissions) {
      return (
        <div style={{ padding: '40px', textAlign: 'center', color: colors.textSecondary }}>
          <p style={{ fontSize: '18px' }}>Loading...</p>
        </div>
      )
    }

    // Check access permission
    let hasAccess = false
    if (activeSection === 'bypass-system') {
      const isAdminBypassed = (user?.username === 'admin' && (user?.is_bypassed === true || user?.is_bypassed === 1))
      hasAccess = isAdminBypassed
    } else if (user?.role === 'ADMIN') {
      hasAccess = true
    } else {
      const requiredTab = SECTION_TO_TAB_MAP[activeSection as Exclude<SettingsSection, 'bypass-system'>]
      hasAccess = accessibleTabs.includes(requiredTab)
    }

    if (!hasAccess) {
      return (
        <div style={{ padding: '40px', textAlign: 'center', color: colors.textSecondary }}>
          <p style={{ fontSize: '18px' }}>You do not have permission to access this section.</p>
        </div>
      )
    }

    // Render section based on activeSection - using if statements to avoid initialization issues
    if (activeSection === 'general') {
      return <GeneralSettingsSection />
    }
    if (activeSection === 'chambers') {
      return <ChamberSettingsSection />
    }
    if (activeSection === 'users') {
      return <UserManagementSection />
    }
    if (activeSection === 'diagnostics') {
      return <DiagnosticsSection />
    }
    if (activeSection === 'history') {
      return <HistorySection />
    }
    if (activeSection === 'export') {
      return <ExportSection />
    }
    if (activeSection === 'labels') {
      return <LabelSettingsSection />
    }
    if (activeSection === 'bypass-system') {
      const isAdminBypassed = (user?.username === 'admin' && (user?.is_bypassed === true || user?.is_bypassed === 1))
      if (isAdminBypassed) {
        return <SystemResetSection />
      }
      return (
        <div style={{ padding: '40px', textAlign: 'center', color: colors.textSecondary }}>
          <p style={{ fontSize: '18px' }}>You do not have permission to access this section.</p>
        </div>
      )
    }

    // Default fallback
    return <GeneralSettingsSection />
  }, [loadingPermissions, activeSection, user?.role, user?.username, user?.is_bypassed, accessibleTabs])

  return (
    <div style={{ display: 'flex', height: 'calc(100vh - 160px)', backgroundColor: colors.background, padding: '20px', gap: '20px', overflow: 'hidden', touchAction: 'pan-x pan-y' }}>
      {/* Sidebar */}
      <div
        style={{
          width: '250px',
          backgroundColor: colors.white,
          display: 'flex',
          flexDirection: 'column',
          border: `2px solid ${colors.border}`,
          borderRadius: '10px',
          boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
          overflow: 'hidden',
        }}
      >
        {/* Sidebar Title */}
        <div
          style={{
            padding: '20px',
            borderBottom: `2px solid ${colors.border}`,
          }}
        >
          <h2
            style={{
              color: colors.text,
              fontSize: '28px',
              fontWeight: 'bold',
              margin: 0,
              fontFamily: 'Arial, sans-serif',
            }}
          >
            Settings
          </h2>
        </div>

        {/* Navigation Items */}
        <div 
          ref={sidebarScrollRef}
          className="scrollable-vertical" 
          style={{ flex: 1, padding: '10px 0', paddingRight: '25px', overflowY: 'auto', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' as any }}
        >
          {loadingPermissions ? (
            <div style={{ padding: '20px', textAlign: 'center', color: colors.textSecondary }}>
              Loading permissions...
            </div>
          ) : availableSections.length === 0 ? (
            <div style={{ padding: '20px', textAlign: 'center', color: colors.textSecondary }}>
              No accessible settings sections
            </div>
          ) : (
            availableSections.map((section) => {
              const Icon = section.icon
              const isActive = activeSection === section.id
              
              const handleSectionClick = () => {
                // Always allow clicking on available sections
                // Permission check is handled in renderedSection
                setActiveSection(section.id)
              }
              
              return (
                <button
                  key={section.id}
                  onClick={handleSectionClick}
                  style={{
                    width: '100%',
                    padding: '15px 20px',
                    backgroundColor: isActive ? colors.primary : 'transparent',
                    color: isActive ? 'white' : colors.text,
                    border: 'none',
                    borderLeft: isActive ? `4px solid ${colors.primaryDark}` : '4px solid transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    fontFamily: 'Arial, sans-serif',
                    fontSize: '20px',
                    fontWeight: isActive ? 'bold' : 'normal',
                    transition: 'all 0.2s ease',
                    textAlign: 'left',
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.backgroundColor = colors.grey
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.backgroundColor = 'transparent'
                    }
                  }}
                >
                  <Icon size={26} strokeWidth={2.5} />
                  <span>{section.title}</span>
                </button>
              )
            })
          )}
        </div>
      </div>

      {/* Content Area */}
      <div
        ref={contentScrollRef}
        className="settings-content-area scrollable-vertical"
        style={{
          flex: 1,
          overflowY: 'auto',
          overflowX: 'hidden',
          backgroundColor: colors.background,
          minHeight: 0,
          touchAction: 'pan-y',
          WebkitOverflowScrolling: 'touch' as any,
        }}
      >
        {renderedSection}
      </div>
    </div>
  )
}