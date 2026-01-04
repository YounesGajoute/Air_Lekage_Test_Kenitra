import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { settingsApi } from '../../../services/settingsApi'
import type { User, CreateUserRequest, UpdateUserRequest } from '../../../types/settings.types'
import { colors } from '../../../lib/colors'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../../ui/dialog'
import { useAuth } from '../../../hooks/useAuth'
import { User as UserIcon, Users, Lock, Shield, Search, Filter, ToggleLeft, ToggleRight, Edit2, Trash2, Plus, X, Save, RotateCcw, Home, Settings, Book, Wrench, UserCircle, Clock, Gauge, Activity, History, Download, Printer, Check, X as XIcon, AlertTriangle } from 'lucide-react'
import DialogVirtualKeyboard from '../../auth/DialogVirtualKeyboard'
import { Switch } from '../../ui/Switch'
import { useScrollable } from '../../../hooks/useScrollable'

type TabType = 'user-info' | 'accounts' | 'permissions'
type SortField = 'username' | 'role' | 'status' | 'last_login' | 'created_at'
type SortOrder = 'asc' | 'desc'

const ACTIVE_TAB_STORAGE_KEY = 'user_management_active_tab'

// Constants moved outside component to prevent recreation on each render
const ROLE_ORDER: Record<string, number> = { ADMIN: 0, MAINTENANCE: 1, QUALITY: 2, OPERATOR: 3, NONE: 4 }
const TAB_ORDER: Record<string, number> = { 
  login: 0, 
  main: 1, 
  settings: 2, 
  calibration: 3, 
  reference: 4,
  history: 5,
  'error-history': 6,
  // Settings pages
  settings_general: 10,
  settings_chambers: 11,
  settings_users: 12,
  settings_my_account: 13,
  settings_diagnostics: 14,
  settings_history: 15,
  settings_export: 16,
  settings_labels: 17,
}
const ROLE_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  ADMIN: { bg: '#E3F2FD', border: '#1976D2', text: '#1565C0' },
  MAINTENANCE: { bg: '#FFF3E0', border: '#F57C00', text: '#E65100' },
  QUALITY: { bg: '#F3E5F5', border: '#7B1FA2', text: '#6A1B9A' },
  OPERATOR: { bg: '#E8F5E9', border: '#388E3C', text: '#2E7D32' },
}
const TAB_ICONS: Record<string, React.ComponentType<any>> = {
  login: UserCircle,
  main: Home,
  settings: Settings,
  calibration: Wrench,
  reference: Book,
  history: Clock,
  'error-history': AlertTriangle,
  // Settings pages
  settings_general: Settings,
  settings_chambers: Gauge,
  settings_users: Users,
  settings_my_account: UserIcon,
  settings_diagnostics: Activity,
  settings_history: History,
  settings_export: Download,
  settings_labels: Printer,
}
// TAB_DISPLAY_NAMES will be created inside component to use translations
// All Settings section tabs
const SETTINGS_SECTION_TABS = [
  'settings_general',
  'settings_chambers',
  'settings_users',
  'settings_my_account',
  'settings_diagnostics',
  'settings_history',
  'settings_export',
  'settings_labels',
]

const DEFAULT_AVAILABLE_TABS = [
  'login', 
  'main', 
  'settings', 
  'calibration', 
  'reference', 
  'history',
  'error-history',
  // Settings pages
  ...SETTINGS_SECTION_TABS,
]

export default function UserManagementSection() {
  const { t } = useTranslation()
  const { user: currentUser } = useAuth()
  
  // Tab display names with translations
  const TAB_DISPLAY_NAMES: Record<string, string> = {
    login: t('navigation.login'),
    main: t('navigation.main'),
    settings: t('navigation.settings'),
    calibration: t('navigation.calibration'),
    reference: t('navigation.reference'),
    history: t('navigation.history'),
    'error-history': t('navigation.errorHistory'),
    // Settings pages
    settings_general: t('settings.general'),
    settings_chambers: t('settings.chambers'),
    settings_users: t('settings.users'),
    settings_my_account: t('userManagement.myAccount'),
    settings_diagnostics: t('settings.diagnostics'),
    settings_history: t('settings.history'),
    settings_export: t('settings.export'),
    settings_labels: t('settings.labels'),
  }
  // Load active tab from localStorage or default to 'user-info' (or 'accounts' if not accessible)
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    const saved = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY)
    if (saved && ['user-info', 'accounts', 'permissions'].includes(saved)) {
      return saved as TabType
    }
    return 'user-info'
  })

  // Persist active tab to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab)
  }, [activeTab])
  
  // User Info & Password Change
  const [showPasswordDialog, setShowPasswordDialog] = useState(false)
  const [passwordData, setPasswordData] = useState({ current: '', new: '', confirm: '' })
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null)
  const [activePasswordField, setActivePasswordField] = useState<'current' | 'new' | 'confirm' | null>(null)
  const passwordCurrentInputRef = useRef<HTMLInputElement>(null)
  const passwordNewInputRef = useRef<HTMLInputElement>(null)
  const passwordConfirmInputRef = useRef<HTMLInputElement>(null)

  // User Account Management
  const [loading, setLoading] = useState(true)
  const [users, setUsers] = useState<User[]>([])
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [showEditDialog, setShowEditDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [selectedUser, setSelectedUser] = useState<User | null>(null)
  const [formData, setFormData] = useState({
    username: '',
    id_number: '',
    password: '',
    role: 'OPERATOR' as 'OPERATOR' | 'MAINTENANCE' | 'ADMIN' | 'QUALITY',
    is_active: true,
  })
  
  // Search and Filter
  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [sortField, setSortField] = useState<SortField>('username')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')
  const [togglingUsers, setTogglingUsers] = useState<Set<string>>(new Set())

  // Refs for Edit Dialog keyboard navigation
  const editDialogIdInputRef = useRef<HTMLInputElement>(null)
  const editDialogRoleSelectRef = useRef<HTMLSelectElement>(null)
  const editDialogActiveSwitchRef = useRef<HTMLButtonElement>(null)
  const editDialogPasswordInputRef = useRef<HTMLInputElement>(null)
  const editDialogSaveButtonRef = useRef<HTMLButtonElement>(null)
  const editDialogCancelButtonRef = useRef<HTMLButtonElement>(null)

  // Refs for Create Dialog virtual keyboard
  const createDialogUsernameInputRef = useRef<HTMLInputElement>(null)
  const createDialogIdNumberInputRef = useRef<HTMLInputElement>(null)
  const createDialogPasswordInputRef = useRef<HTMLInputElement>(null)
  const createDialogSaveButtonRef = useRef<HTMLButtonElement>(null)
  const createDialogCancelButtonRef = useRef<HTMLButtonElement>(null)
  const [activeInputField, setActiveInputField] = useState<'username' | 'id_number' | 'password' | null>(null)
  
  // For Edit Dialog virtual keyboard
  const [editActiveInputField, setEditActiveInputField] = useState<'id_number' | 'password' | null>(null)

  // Setup scrollable containers for dialogs
  const passwordDialogScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  const createDialogScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  const editDialogScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

  // Tab Access Control
  const [roleTabAccess, setRoleTabAccess] = useState<Record<string, { level: number; tabs: string[]; available_tabs: string[] }>>({})
  const [originalRoleTabAccess, setOriginalRoleTabAccess] = useState<Record<string, { level: number; tabs: string[]; available_tabs: string[] }>>({})
  const [loadingPermissions, setLoadingPermissions] = useState(false)
  const [savingPermissions, setSavingPermissions] = useState(false)
  const [permissionsError, setPermissionsError] = useState<string | null>(null)
  const [permissionsSuccess, setPermissionsSuccess] = useState<string | null>(null)

  // Check if current user is ADMIN
  const isAdmin = useMemo(() => {
    return currentUser?.role === 'ADMIN'
  }, [currentUser?.role])

  // Check if current user has permission to see My Account tab (based on Tab Access permissions)
  const hasMyAccountPermission = useMemo(() => {
    if (!currentUser?.role) return false
    const role = currentUser.role
    // ADMIN always has all permissions
    if (role === 'ADMIN') return true
    // If roleTabAccess is not loaded yet, default to false (will be corrected once loaded)
    if (Object.keys(roleTabAccess).length === 0) return false
    // Check if role has settings_my_account in their tabs (Tab Access permission)
    const roleData = roleTabAccess[role]
    if (!roleData?.tabs) return false
    return roleData.tabs.includes('settings_my_account')
  }, [currentUser?.role, roleTabAccess])

  // Check if current user has permission to see User Accounts tab (based on Tab Access permissions)
  const hasUserAccountsPermission = useMemo(() => {
    if (!currentUser?.role) return false
    const role = currentUser.role
    // ADMIN always has all permissions
    if (role === 'ADMIN') return true
    // If roleTabAccess is not loaded yet, default to false (will be corrected once loaded)
    if (Object.keys(roleTabAccess).length === 0) return false
    // Check if role has settings_users in their tabs (Tab Access permission)
    const roleData = roleTabAccess[role]
    if (!roleData?.tabs) return false
    return roleData.tabs.includes('settings_users')
  }, [currentUser?.role, roleTabAccess])

  // Update activeTab if current tab is not accessible (based on Tab Access permissions)
  useEffect(() => {
    // Check if user is trying to access a tab they don't have permission for
    if (activeTab === 'user-info' && !hasMyAccountPermission) {
      // User doesn't have permission for My Account tab, switch to first available tab
      if (hasUserAccountsPermission) {
        setActiveTab('accounts')
        localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, 'accounts')
      } else if (isAdmin) {
        // Admin can always access permissions tab
        setActiveTab('permissions')
        localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, 'permissions')
      }
    } else if (activeTab === 'accounts' && !hasUserAccountsPermission && !isAdmin) {
      // User doesn't have permission for User Accounts tab, switch to first available tab
      if (hasMyAccountPermission) {
        setActiveTab('user-info')
        localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, 'user-info')
      } else if (isAdmin) {
        // Admin can always access permissions tab
        setActiveTab('permissions')
        localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, 'permissions')
      }
    } else if (activeTab === 'permissions' && !isAdmin) {
      // Only ADMIN can access permissions tab, switch to first available tab
      if (hasMyAccountPermission) {
        setActiveTab('user-info')
        localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, 'user-info')
      } else if (hasUserAccountsPermission) {
        setActiveTab('accounts')
        localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, 'accounts')
      }
    }
  }, [activeTab, hasMyAccountPermission, hasUserAccountsPermission, isAdmin])


  // Memoize load functions to prevent unnecessary re-renders
  const loadUsers = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const data = await settingsApi.getUsers()
      setUsers(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadRoleTabAccess = useCallback(async () => {
    try {
      setLoadingPermissions(true)
      setPermissionsError(null)
      const data = await settingsApi.getRoleTabAccess()
      setRoleTabAccess(data)
    } catch (err) {
      setPermissionsError(err instanceof Error ? err.message : 'Failed to load role permissions')
    } finally {
      setLoadingPermissions(false)
    }
  }, [])

  // Load role tab access on mount to check permissions
  useEffect(() => {
    loadRoleTabAccess()
  }, [loadRoleTabAccess])

  useEffect(() => {
    if (activeTab === 'accounts') {
      loadUsers()
    } else if (activeTab === 'permissions') {
      loadRoleTabAccess()
    }
  }, [activeTab, loadUsers, loadRoleTabAccess])

  // ==================== User Info & Password Change ====================

  const handleChangePassword = useCallback(async () => {
    if (!passwordData.current || !passwordData.new) {
      setPasswordError('Current password and new password are required')
      return
    }

    if (passwordData.new !== passwordData.confirm) {
      setPasswordError('New password and confirmation do not match')
      return
    }

    if (passwordData.new.length < 4) {
      setPasswordError('New password must be at least 4 characters long')
      return
    }

    try {
      setPasswordError(null)
      await settingsApi.changePassword(passwordData.current, passwordData.new)
      setPasswordSuccess('Password changed successfully')
      setPasswordData({ current: '', new: '', confirm: '' })
      setActivePasswordField(null)
      setShowPasswordDialog(false)
      setTimeout(() => setPasswordSuccess(null), 3000)
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Failed to change password')
    }
  }, [passwordData])

  // Virtual keyboard handlers for Password Change Dialog
  const handlePasswordVirtualKeyPress = useCallback((key: string) => {
    if (activePasswordField === 'current') {
      setPasswordData((prev) => ({ ...prev, current: prev.current + key }))
      passwordCurrentInputRef.current?.focus()
    } else if (activePasswordField === 'new') {
      setPasswordData((prev) => ({ ...prev, new: prev.new + key }))
      passwordNewInputRef.current?.focus()
    } else if (activePasswordField === 'confirm') {
      setPasswordData((prev) => ({ ...prev, confirm: prev.confirm + key }))
      passwordConfirmInputRef.current?.focus()
    }
  }, [activePasswordField])

  const handlePasswordVirtualBackspace = useCallback(() => {
    if (activePasswordField === 'current') {
      setPasswordData((prev) => ({ ...prev, current: prev.current.slice(0, -1) }))
      passwordCurrentInputRef.current?.focus()
    } else if (activePasswordField === 'new') {
      setPasswordData((prev) => ({ ...prev, new: prev.new.slice(0, -1) }))
      passwordNewInputRef.current?.focus()
    } else if (activePasswordField === 'confirm') {
      setPasswordData((prev) => ({ ...prev, confirm: prev.confirm.slice(0, -1) }))
      passwordConfirmInputRef.current?.focus()
    }
  }, [activePasswordField])

  const handlePasswordVirtualClear = useCallback(() => {
    if (activePasswordField === 'current') {
      setPasswordData((prev) => ({ ...prev, current: '' }))
      passwordCurrentInputRef.current?.focus()
    } else if (activePasswordField === 'new') {
      setPasswordData((prev) => ({ ...prev, new: '' }))
      passwordNewInputRef.current?.focus()
    } else if (activePasswordField === 'confirm') {
      setPasswordData((prev) => ({ ...prev, confirm: '' }))
      passwordConfirmInputRef.current?.focus()
    }
  }, [activePasswordField])

  const handlePasswordVirtualEnter = useCallback(() => {
    // If all fields are filled, try to change password
    if (activePasswordField === 'confirm' && passwordData.current && passwordData.new && passwordData.confirm) {
      handleChangePassword()
    } else if (activePasswordField === 'current' && passwordData.current) {
      // Move to new password field
      setActivePasswordField('new')
      setTimeout(() => passwordNewInputRef.current?.focus(), 100)
    } else if (activePasswordField === 'new' && passwordData.new) {
      // Move to confirm password field
      setActivePasswordField('confirm')
      setTimeout(() => passwordConfirmInputRef.current?.focus(), 100)
    }
  }, [activePasswordField, passwordData, handleChangePassword])

  // ==================== User Account Management ====================

  const handleCreateUser = async () => {
    // Validate ID number contains only digits
    if (formData.id_number && !/^\d+$/.test(formData.id_number)) {
      setError('ID Number must contain only digits (0-9)')
      return
    }

    // Validate password length
    if (!formData.password || formData.password.length < 4) {
      setError('Password must be at least 4 characters long')
      return
    }

    try {
      setError(null)
      const request: CreateUserRequest = {
        username: formData.username,
        id_number: formData.id_number,
        password: formData.password,
        role: formData.role,
      }
      await settingsApi.createUser(request)
      setSuccess('User created successfully')
      setShowCreateDialog(false)
      setActiveInputField(null)
      resetForm()
      await loadUsers()
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user')
    }
  }

  // Helper function to validate and sanitize ID number (digits only)
  const sanitizeIdNumber = (value: string): string => {
    // Remove all non-digit characters
    return value.replace(/\D/g, '')
  }

  // Virtual keyboard handlers for Create Dialog
  const handleVirtualKeyPress = useCallback((key: string) => {
    if (activeInputField === 'username') {
      setFormData((prev) => ({ ...prev, username: prev.username + key }))
      createDialogUsernameInputRef.current?.focus()
    } else if (activeInputField === 'id_number') {
      // DialogVirtualKeyboard with numericOnly already filters, but double-check for safety
      if (/^\d$/.test(key)) {
        setFormData((prev) => ({ ...prev, id_number: prev.id_number + key }))
        createDialogIdNumberInputRef.current?.focus()
      }
    } else if (activeInputField === 'password') {
      setFormData((prev) => ({ ...prev, password: prev.password + key }))
      createDialogPasswordInputRef.current?.focus()
    }
  }, [activeInputField])

  const handleVirtualBackspace = useCallback(() => {
    if (activeInputField === 'username') {
      setFormData((prev) => ({ ...prev, username: prev.username.slice(0, -1) }))
      createDialogUsernameInputRef.current?.focus()
    } else if (activeInputField === 'id_number') {
      setFormData((prev) => ({ ...prev, id_number: prev.id_number.slice(0, -1) }))
      createDialogIdNumberInputRef.current?.focus()
    } else if (activeInputField === 'password') {
      setFormData((prev) => ({ ...prev, password: prev.password.slice(0, -1) }))
      createDialogPasswordInputRef.current?.focus()
    }
  }, [activeInputField])

  const handleVirtualClear = useCallback(() => {
    if (activeInputField === 'username') {
      setFormData((prev) => ({ ...prev, username: '' }))
      createDialogUsernameInputRef.current?.focus()
    } else if (activeInputField === 'id_number') {
      setFormData((prev) => ({ ...prev, id_number: '' }))
      createDialogIdNumberInputRef.current?.focus()
    } else if (activeInputField === 'password') {
      setFormData((prev) => ({ ...prev, password: '' }))
      createDialogPasswordInputRef.current?.focus()
    }
  }, [activeInputField])

  const handleVirtualEnter = useCallback(() => {
    // If password field is active and we have all required fields, create user (check password length >= 4)
    if (activeInputField === 'password' && formData.username && formData.id_number && formData.password && formData.password.length >= 4) {
      handleCreateUser()
    } else if (activeInputField === 'id_number' && formData.username && formData.id_number && /^\d+$/.test(formData.id_number)) {
      // Move to password field
      setActiveInputField('password')
      setTimeout(() => createDialogPasswordInputRef.current?.focus(), 100)
    } else if (activeInputField === 'username' && formData.username) {
      // Move to ID number field
      setActiveInputField('id_number')
      setTimeout(() => createDialogIdNumberInputRef.current?.focus(), 100)
    }
  }, [activeInputField, formData, handleCreateUser])

  // Virtual keyboard handlers for Edit Dialog
  const handleEditVirtualKeyPress = useCallback((key: string) => {
    if (editActiveInputField === 'id_number') {
      // DialogVirtualKeyboard with numericOnly already filters, but double-check for safety
      if (/^\d$/.test(key)) {
        setFormData((prev) => ({ ...prev, id_number: prev.id_number + key }))
        editDialogIdInputRef.current?.focus()
      }
    } else if (editActiveInputField === 'password') {
      setFormData((prev) => ({ ...prev, password: prev.password + key }))
      editDialogPasswordInputRef.current?.focus()
    }
  }, [editActiveInputField])

  const handleEditVirtualBackspace = useCallback(() => {
    if (editActiveInputField === 'id_number') {
      setFormData((prev) => ({ ...prev, id_number: prev.id_number.slice(0, -1) }))
      editDialogIdInputRef.current?.focus()
    } else if (editActiveInputField === 'password') {
      setFormData((prev) => ({ ...prev, password: prev.password.slice(0, -1) }))
      editDialogPasswordInputRef.current?.focus()
    }
  }, [editActiveInputField])

  const handleEditVirtualClear = useCallback(() => {
    if (editActiveInputField === 'id_number') {
      setFormData((prev) => ({ ...prev, id_number: '' }))
      editDialogIdInputRef.current?.focus()
    } else if (editActiveInputField === 'password') {
      setFormData((prev) => ({ ...prev, password: '' }))
      editDialogPasswordInputRef.current?.focus()
    }
  }, [editActiveInputField])

  // Memoized close handlers for DialogVirtualKeyboard
  const handleClosePasswordKeyboard = useCallback(() => {
    setActivePasswordField(null)
  }, [])

  const handleCloseCreateKeyboard = useCallback(() => {
    setActiveInputField(null)
  }, [])

  const handleCloseEditKeyboard = useCallback(() => {
    setEditActiveInputField(null)
  }, [])

  // resetForm must be defined before handleEditUser to avoid initialization issues
  const resetForm = useCallback(() => {
    setFormData({
      username: '',
      id_number: '',
      password: '',
      role: 'OPERATOR',
      is_active: true,
    })
  }, [])

  // handleEditUser must be defined before handleEditVirtualEnter to avoid initialization issues
  const handleEditUser = useCallback(async () => {
    if (!selectedUser) return

    if (formData.is_active === false && selectedUser.id === currentUser?.id) {
      setError('Cannot deactivate your own account')
      return
    }

    try {
      setError(null)
      const updates: UpdateUserRequest = {}
      if (formData.id_number && formData.id_number !== selectedUser.id_number) {
        updates.id_number = formData.id_number
      }
      if (formData.role && formData.role !== selectedUser.role) {
        updates.role = formData.role
      }
      if (formData.is_active !== undefined && formData.is_active !== selectedUser.is_active) {
        updates.is_active = formData.is_active
      }
      if (formData.password) {
        if (formData.password.length < 4) {
          setError('Password must be at least 4 characters long')
          return
        }
        updates.password = formData.password
      }

      await settingsApi.updateUser(selectedUser.id, updates)
      setSuccess('User updated successfully')
      setShowEditDialog(false)
      setSelectedUser(null)
      resetForm()
      await loadUsers()
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user')
    }
  }, [selectedUser, formData, currentUser?.id, resetForm, loadUsers])

  const handleEditVirtualEnter = useCallback(() => {
    // Save changes if password field is active and password is valid
    if (editActiveInputField === 'password') {
      if (!formData.password || formData.password.length >= 4) {
        handleEditUser()
      }
    } else if (editActiveInputField === 'id_number' && formData.id_number) {
      // Move to password field
      setEditActiveInputField('password')
      setTimeout(() => editDialogPasswordInputRef.current?.focus(), 100)
    }
  }, [editActiveInputField, formData, handleEditUser])

  const handleToggleUserStatus = useCallback(async (user: User) => {
    if (user.id === currentUser?.id) {
      setError('Cannot deactivate your own account')
      setTimeout(() => setError(null), 3000)
      return
    }

    try {
      setTogglingUsers(prev => new Set(prev).add(user.id))
      setError(null)
      await settingsApi.updateUser(user.id, { is_active: !user.is_active })
      setSuccess(`User ${!user.is_active ? 'activated' : 'deactivated'} successfully`)
      await loadUsers()
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user status')
      setTimeout(() => setError(null), 3000)
    } finally {
      setTogglingUsers(prev => {
        const next = new Set(prev)
        next.delete(user.id)
        return next
      })
    }
  }, [currentUser?.id, loadUsers])

  // Filtered and sorted users
  const filteredAndSortedUsers = useMemo(() => {
    let filtered = [...users]

    // Apply search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      filtered = filtered.filter(
        user =>
          user.username.toLowerCase().includes(query) ||
          user.id_number.toLowerCase().includes(query) ||
          user.role.toLowerCase().includes(query)
      )
    }

    // Apply role filter
    if (roleFilter !== 'all') {
      filtered = filtered.filter(user => user.role === roleFilter)
    }

    // Apply status filter
    if (statusFilter !== 'all') {
      filtered = filtered.filter(user =>
        statusFilter === 'active' ? user.is_active : !user.is_active
      )
    }

    // Apply sorting
    filtered.sort((a, b) => {
      let aVal: any
      let bVal: any

      switch (sortField) {
        case 'username':
          aVal = a.username.toLowerCase()
          bVal = b.username.toLowerCase()
          break
        case 'role':
          aVal = a.role
          bVal = b.role
          break
        case 'status':
          aVal = a.is_active ? 1 : 0
          bVal = b.is_active ? 1 : 0
          break
        case 'last_login':
          aVal = a.last_login ? new Date(a.last_login).getTime() : 0
          bVal = b.last_login ? new Date(b.last_login).getTime() : 0
          break
        case 'created_at':
          aVal = new Date(a.created_at).getTime()
          bVal = new Date(b.created_at).getTime()
          break
        default:
          return 0
      }

      if (aVal < bVal) return sortOrder === 'asc' ? -1 : 1
      if (aVal > bVal) return sortOrder === 'asc' ? 1 : -1
      return 0
    })

    return filtered
  }, [users, searchQuery, roleFilter, statusFilter, sortField, sortOrder])

  // User statistics
  const userStats = useMemo(() => {
    const total = users.length
    const active = users.filter(u => u.is_active).length
    const inactive = total - active
    const byRole = users.reduce((acc, user) => {
      acc[user.role] = (acc[user.role] || 0) + 1
      return acc
    }, {} as Record<string, number>)

    return { total, active, inactive, byRole }
  }, [users])

  const handleSort = useCallback((field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }, [sortField, sortOrder])

  const handleDeleteUser = async () => {
    if (!selectedUser) return

    try {
      setError(null)
      await settingsApi.deleteUser(selectedUser.id)
      setSuccess('User deleted successfully')
      setShowDeleteDialog(false)
      setSelectedUser(null)
      await loadUsers()
      setTimeout(() => setSuccess(null), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user')
    }
  }

  const openEditDialog = useCallback((user: User) => {
    setSelectedUser(user)
    setFormData({
      username: user.username,
      id_number: user.id_number,
      password: '',
      role: user.role as 'OPERATOR' | 'MAINTENANCE' | 'ADMIN' | 'QUALITY',
      is_active: user.is_active,
    })
    setError(null)
    setActiveInputField(null)
    setEditActiveInputField(null)
    setShowEditDialog(true)
  }, [])

  // Auto-focus first input when edit dialog opens
  useEffect(() => {
    if (showEditDialog && editDialogIdInputRef.current) {
      // Small delay to ensure dialog is fully rendered
      setTimeout(() => {
        editDialogIdInputRef.current?.focus()
        editDialogIdInputRef.current?.select()
      }, 100)
    }
  }, [showEditDialog])

  // Auto-focus first input when create dialog opens
  useEffect(() => {
    if (showCreateDialog && createDialogUsernameInputRef.current) {
      // Small delay to ensure dialog is fully rendered
      setTimeout(() => {
        createDialogUsernameInputRef.current?.focus()
        createDialogUsernameInputRef.current?.select()
      }, 100)
    }
  }, [showCreateDialog])

  // Handle keyboard shortcuts in Edit Dialog
  useEffect(() => {
    if (!showEditDialog) return

    const handleKeyDown = (e: KeyboardEvent) => {
      // Escape key - close dialog
      if (e.key === 'Escape') {
        setShowEditDialog(false)
        setError(null)
        return
      }

      // Enter key - save changes (handled by individual input onKeyDown handlers)
      // Global Enter handler is for non-input elements only
      if (e.key === 'Enter' && !e.shiftKey) {
        const target = e.target as HTMLElement
        // For non-input elements, allow Enter to save
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && target.tagName !== 'SELECT') {
          e.preventDefault()
          // Call handleEditUser through the button click to ensure proper execution
          editDialogSaveButtonRef.current?.click()
          return
        }
      }

      // Tab navigation - ensure proper focus order
      if (e.key === 'Tab') {
        const focusableElements = Array.from(
          document.querySelectorAll('#edit-dialog input:not([disabled]), #edit-dialog select:not([disabled]), #edit-dialog button:not([disabled]), #edit-dialog button[role="switch"]:not([disabled])')
        ) as HTMLElement[]

        const currentIndex = focusableElements.indexOf(document.activeElement as HTMLElement)

        if (currentIndex === -1) return

        if (e.shiftKey) {
          // Shift + Tab - go backwards
          if (currentIndex === 0) {
            e.preventDefault()
            focusableElements[focusableElements.length - 1]?.focus()
          }
        } else {
          // Tab - go forwards
          if (currentIndex === focusableElements.length - 1) {
            e.preventDefault()
            focusableElements[0]?.focus()
          }
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [showEditDialog])

  // Handle keyboard shortcuts in Create Dialog
  useEffect(() => {
    if (!showCreateDialog) return

    const handleKeyDown = (e: KeyboardEvent) => {
      // Escape key - close dialog
      if (e.key === 'Escape') {
        setShowCreateDialog(false)
        setActiveInputField(null)
        setError(null)
        resetForm()
        return
      }

      // Enter key - create user (handled by individual input onKeyDown handlers)
      // Global Enter handler is for non-input elements only
      if (e.key === 'Enter' && !e.shiftKey) {
        const target = e.target as HTMLElement
        // For non-input elements, allow Enter to create user (if form is valid)
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && target.tagName !== 'SELECT') {
          e.preventDefault()
          // Only create if form is valid
          if (formData.username && formData.id_number && formData.password && formData.password.length >= 4 && /^\d+$/.test(formData.id_number)) {
            // Call handleCreateUser through the button click to ensure proper execution
            createDialogSaveButtonRef.current?.click()
          }
          return
        }
      }

      // Tab navigation - ensure proper focus order
      if (e.key === 'Tab') {
        const focusableElements = Array.from(
          document.querySelectorAll('#create-dialog input:not([disabled]), #create-dialog select:not([disabled]), #create-dialog button:not([disabled])')
        ) as HTMLElement[]

        const currentIndex = focusableElements.indexOf(document.activeElement as HTMLElement)

        if (currentIndex === -1) return

        if (e.shiftKey) {
          // Shift + Tab - go backwards
          if (currentIndex === 0) {
            e.preventDefault()
            focusableElements[focusableElements.length - 1]?.focus()
          }
        } else {
          // Tab - go forwards
          if (currentIndex === focusableElements.length - 1) {
            e.preventDefault()
            focusableElements[0]?.focus()
          }
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [showCreateDialog, formData, resetForm])

  const openDeleteDialog = useCallback((user: User) => {
    setSelectedUser(user)
    setShowDeleteDialog(true)
  }, [])

  // resetForm moved earlier (line 520) to avoid initialization issues with handleEditUser

  // ==================== Tab Access Control ====================

  // Check if there are unsaved changes
  const hasUnsavedChanges = useMemo(() => {
    const roles = Object.keys(roleTabAccess).filter(role => role !== 'ADMIN')
    for (const role of roles) {
      const current = roleTabAccess[role]?.tabs || []
      const original = originalRoleTabAccess[role]?.tabs || []
      
      if (current.length !== original.length) {
        return true
      }
      
      const currentSorted = [...current].sort()
      const originalSorted = [...original].sort()
      
      if (!currentSorted.every((tab, idx) => tab === originalSorted[idx])) {
        return true
      }
    }
    return false
  }, [roleTabAccess, originalRoleTabAccess])

  // Save all permission changes
  const handleSavePermissions = useCallback(async () => {
    try {
      setSavingPermissions(true)
      setPermissionsError(null)
      setPermissionsSuccess(null)
      
      // Save each role that has changes
      const roles = Object.keys(roleTabAccess).filter(role => role !== 'ADMIN')
      const savePromises = roles.map(async (role) => {
        const current = roleTabAccess[role]?.tabs || []
        const original = originalRoleTabAccess[role]?.tabs || []
        
        // Ensure required tabs (login and main) are always included for QUALITY, MAINTENANCE, OPERATOR, and NONE before saving
        const requiredRoles = ['QUALITY', 'MAINTENANCE', 'OPERATOR', 'NONE']
        const tabsToSave = [...current]
        if (requiredRoles.includes(role)) {
          if (!tabsToSave.includes('login')) {
            tabsToSave.push('login')
          }
          if (!tabsToSave.includes('main')) {
            tabsToSave.push('main')
          }
        }
        
        // Check if this role has changes
        const tabsToSaveSorted = [...tabsToSave].sort()
        const originalSorted = [...original].sort()
        const hasChanges = tabsToSave.length !== original.length || 
          !tabsToSaveSorted.every((tab, idx) => tab === originalSorted[idx])
        
        if (hasChanges) {
          await settingsApi.updateRoleTabAccess(role, tabsToSave)
        }
      })
      
      await Promise.all(savePromises)
      
      // Update original state to match current
      setOriginalRoleTabAccess(JSON.parse(JSON.stringify(roleTabAccess)))
      
      setPermissionsSuccess('Permissions saved successfully')
      setTimeout(() => setPermissionsSuccess(null), 5000)
      
      // Dispatch custom event to notify Header and ProtectedRoute components to refresh permissions
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('rolePermissionsUpdated'))
      }, 100)
    } catch (err) {
      setPermissionsError(err instanceof Error ? err.message : 'Failed to save permissions')
      // Reload to revert changes on error
      await loadRoleTabAccess()
    } finally {
      setSavingPermissions(false)
    }
  }, [roleTabAccess, originalRoleTabAccess, loadRoleTabAccess])

  // Reset all changes to original state
  const handleResetPermissions = useCallback(() => {
    setRoleTabAccess(JSON.parse(JSON.stringify(originalRoleTabAccess)))
    setPermissionsError(null)
    setPermissionsSuccess(null)
  }, [originalRoleTabAccess])

  const toggleTabAccess = useCallback((role: string, tab: string) => {
    // ADMIN role cannot be updated - it always has all permissions
    if (role === 'ADMIN') {
      return
    }
    
    const currentRoleData = roleTabAccess[role]
    if (!currentRoleData) return

    const currentTabs = [...(currentRoleData.tabs || [])]
    const tabIndex = currentTabs.indexOf(tab)
    const isSettingsSection = SETTINGS_SECTION_TABS.includes(tab)

    if (tabIndex > -1) {
      // Remove tab (but ensure login and main are always present for QUALITY, MAINTENANCE, OPERATOR, and NONE)
      const requiredRoles = ['QUALITY', 'MAINTENANCE', 'OPERATOR', 'NONE']
      if (requiredRoles.includes(role) && (tab === 'login' || tab === 'main')) {
        return // Cannot remove required tabs
      }
      currentTabs.splice(tabIndex, 1)
    } else {
      // Add tab
      currentTabs.push(tab)
      
      // If enabling settings_my_account, automatically enable settings_users (User Management)
      if (tab === 'settings_my_account' && !currentTabs.includes('settings_users')) {
        currentTabs.push('settings_users')
      }
    }

    // If toggling a Settings section tab, automatically manage the main "settings" tab
    if (isSettingsSection) {
      // Count how many Settings sections are enabled after the toggle
      const enabledSettingsSections = SETTINGS_SECTION_TABS.filter(t => currentTabs.includes(t))
      
      if (enabledSettingsSections.length === 0) {
        // If all Settings sections are disabled, also disable the main "settings" tab
        const settingsTabIndex = currentTabs.indexOf('settings')
        if (settingsTabIndex > -1) {
          currentTabs.splice(settingsTabIndex, 1)
        }
      } else {
        // If at least one Settings section is enabled, ensure the main "settings" tab is enabled
        if (!currentTabs.includes('settings')) {
          currentTabs.push('settings')
        }
      }
    }

    // Ensure required tabs (login and main) are always included for QUALITY, MAINTENANCE, OPERATOR, and NONE
    const requiredRoles = ['QUALITY', 'MAINTENANCE', 'OPERATOR', 'NONE']
    if (requiredRoles.includes(role)) {
      if (!currentTabs.includes('login')) {
        currentTabs.push('login')
      }
      if (!currentTabs.includes('main')) {
        currentTabs.push('main')
      }
    }

    // Sort tabs for consistency
    currentTabs.sort((a, b) => (TAB_ORDER[a] ?? 99) - (TAB_ORDER[b] ?? 99))

    // Update local state only (no autosave)
    setRoleTabAccess(prev => ({
      ...prev,
      [role]: {
        ...prev[role],
        tabs: currentTabs
      }
    }))
    
    // Clear any previous messages
    setPermissionsError(null)
    setPermissionsSuccess(null)
  }, [roleTabAccess])

  // ==================== Render ====================

  const tabs = useMemo(() => {
    const tabsList: Array<{ id: TabType; label: string; icon: React.ComponentType<any> }> = []
    
    // My Account tab - visible based on Tab Access permission (settings_my_account)
    // ADMIN always has all permissions, so always visible for admin
    if (hasMyAccountPermission) {
      tabsList.push({ id: 'user-info' as TabType, label: 'My Account', icon: UserIcon })
    }
    
    // User Accounts tab - visible based on Tab Access permission (settings_users)
    // ADMIN always has all permissions, so always visible for admin
    if (hasUserAccountsPermission || isAdmin) {
      tabsList.push({ id: 'accounts' as TabType, label: 'User Accounts', icon: Users })
    }
    
    // Tab Access tab - only visible to ADMIN (this is a special admin-only feature)
    if (isAdmin) {
      tabsList.push({ id: 'permissions' as TabType, label: 'Tab Access', icon: Shield })
    }
    
    return tabsList
  }, [hasMyAccountPermission, hasUserAccountsPermission, isAdmin])

  const handleTabChange = useCallback((tabId: TabType) => {
    setActiveTab(tabId)
  }, [])

  // Render tab content directly in JSX to avoid initialization issues
  const renderUserInfoTab = () => (
    <div>
      <h3 style={{ fontSize: '25px', fontWeight: 'bold', color: colors.text, marginBottom: '20px' }}>
        User Information
      </h3>

      {passwordSuccess && (
        <div
          style={{
            backgroundColor: '#DFF0D8',
            color: colors.success,
            padding: '12px',
            borderRadius: '6px',
            marginBottom: '20px',
            border: `1px solid ${colors.success}`,
          }}
        >
          {passwordSuccess}
        </div>
      )}

      <div
        style={{
          backgroundColor: colors.white,
          borderRadius: '8px',
          padding: '20px',
          border: `1px solid ${colors.border}`,
          marginBottom: '20px',
        }}
      >
        <div style={{ marginBottom: '15px' }}>
          <label style={{ display: 'block', marginBottom: '5px', color: colors.textSecondary, fontSize: '18px' }}>
            Username
          </label>
          <div style={{ color: colors.text, fontSize: '20px', fontWeight: '500' }}>
            {currentUser?.username || 'N/A'}
          </div>
        </div>
        <div style={{ marginBottom: '15px' }}>
          <label style={{ display: 'block', marginBottom: '5px', color: colors.textSecondary, fontSize: '18px' }}>
            ID Number
          </label>
          <div style={{ color: colors.text, fontSize: '20px', fontWeight: '500' }}>
            {currentUser?.id_number || 'N/A'}
          </div>
        </div>
        <div style={{ marginBottom: '15px' }}>
          <label style={{ display: 'block', marginBottom: '5px', color: colors.textSecondary, fontSize: '18px' }}>
            Role
          </label>
          <div style={{ color: colors.text, fontSize: '20px', fontWeight: '500' }}>
            {currentUser?.role || 'N/A'}
          </div>
        </div>
        <div style={{ marginTop: '20px', paddingTop: '20px', borderTop: `1px solid ${colors.border}` }}>
          <button
            onClick={() => {
              setPasswordData({ current: '', new: '', confirm: '' })
              setPasswordError(null)
              setShowPasswordDialog(true)
            }}
            style={{
              padding: '10px 20px',
              backgroundColor: colors.primary,
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              fontSize: '18px',
              fontWeight: 'bold',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Lock size={16} />
            Change Password
          </button>
        </div>
      </div>
    </div>
  )

  const renderAccountsTab = () => (
          <div>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ fontSize: '25px', fontWeight: 'bold', color: colors.text, margin: 0 }}>
                User Account Management
              </h3>
              <button
                onClick={() => {
                  resetForm()
                  setShowCreateDialog(true)
                }}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.primary,
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  transition: 'background-color 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = colors.primaryDark || colors.primary
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = colors.primary
                }}
              >
                <Plus size={16} />
                New User
              </button>
            </div>

            {/* Statistics Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '15px', marginBottom: '20px' }}>
              <div
                style={{
                  backgroundColor: colors.white,
                  borderRadius: '8px',
                  padding: '15px',
                  border: `1px solid ${colors.border}`,
                }}
              >
                <div style={{ color: colors.textSecondary, fontSize: '15px', marginBottom: '5px' }}>Total Users</div>
                <div style={{ color: colors.text, fontSize: '30px', fontWeight: 'bold' }}>{userStats.total}</div>
              </div>
              <div
                style={{
                  backgroundColor: colors.white,
                  borderRadius: '8px',
                  padding: '15px',
                  border: `1px solid ${colors.border}`,
                }}
              >
                <div style={{ color: colors.textSecondary, fontSize: '15px', marginBottom: '5px' }}>Active</div>
                <div style={{ color: colors.success, fontSize: '24px', fontWeight: 'bold' }}>{userStats.active}</div>
              </div>
              <div
                style={{
                  backgroundColor: colors.white,
                  borderRadius: '8px',
                  padding: '15px',
                  border: `1px solid ${colors.border}`,
                }}
              >
                <div style={{ color: colors.textSecondary, fontSize: '15px', marginBottom: '5px' }}>Inactive</div>
                <div style={{ color: colors.error, fontSize: '24px', fontWeight: 'bold' }}>{userStats.inactive}</div>
              </div>
            </div>

            {/* Messages */}
            {error && (
              <div
                style={{
                  backgroundColor: '#F2DEDE',
                  color: colors.error,
                  padding: '12px',
                  borderRadius: '6px',
                  marginBottom: '20px',
                  border: `1px solid ${colors.error}`,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span>{error}</span>
                <button
                  onClick={() => setError(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: colors.error,
                    cursor: 'pointer',
                    padding: '0',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {success && (
              <div
                style={{
                  backgroundColor: '#DFF0D8',
                  color: colors.success,
                  padding: '12px',
                  borderRadius: '6px',
                  marginBottom: '20px',
                  border: `1px solid ${colors.success}`,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span>{success}</span>
                <button
                  onClick={() => setSuccess(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: colors.success,
                    cursor: 'pointer',
                    padding: '0',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {/* Search and Filters */}
            <div
              style={{
                backgroundColor: colors.white,
                borderRadius: '8px',
                padding: '15px',
                border: `1px solid ${colors.border}`,
                marginBottom: '20px',
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '15px', alignItems: 'end' }}>
                {/* Search */}
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', color: colors.text, fontSize: '18px', fontWeight: '500' }}>
                    <Search size={14} style={{ display: 'inline', marginRight: '5px', verticalAlign: 'middle' }} />
                    Search
                  </label>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by username, ID, or role..."
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      border: `1px solid ${colors.border}`,
                      borderRadius: '6px',
                      fontSize: '18px',
                    }}
                  />
                </div>

                {/* Role Filter */}
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', color: colors.text, fontSize: '18px', fontWeight: '500' }}>
                    <Filter size={14} style={{ display: 'inline', marginRight: '5px', verticalAlign: 'middle' }} />
                    Role
                  </label>
                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      border: `1px solid ${colors.border}`,
                      borderRadius: '6px',
                      fontSize: '18px',
                    }}
                  >
                    <option value="all">All Roles</option>
                    <option value="ADMIN">Admin</option>
                    <option value="MAINTENANCE">Maintenance</option>
                    <option value="QUALITY">Quality</option>
                    <option value="OPERATOR">Operator</option>
                  </select>
                </div>

                {/* Status Filter */}
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', color: colors.text, fontSize: '18px', fontWeight: '500' }}>
                    Status
                  </label>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      border: `1px solid ${colors.border}`,
                      borderRadius: '6px',
                      fontSize: '18px',
                    }}
                  >
                    <option value="all">All Status</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              {/* Active Filters */}
              {(searchQuery || roleFilter !== 'all' || statusFilter !== 'all') && (
                <div style={{ marginTop: '15px', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ color: colors.textSecondary, fontSize: '12px' }}>Active filters:</span>
                  {searchQuery && (
                    <span
                      style={{
                        padding: '4px 8px',
                        backgroundColor: colors.primary,
                        color: 'white',
                        borderRadius: '4px',
                        fontSize: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      Search: {searchQuery}
                      <button
                        onClick={() => setSearchQuery('')}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'white',
                          cursor: 'pointer',
                          padding: '0',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )}
                  {roleFilter !== 'all' && (
                    <span
                      style={{
                        padding: '4px 8px',
                        backgroundColor: colors.primary,
                        color: 'white',
                        borderRadius: '4px',
                        fontSize: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      Role: {roleFilter}
                      <button
                        onClick={() => setRoleFilter('all')}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'white',
                          cursor: 'pointer',
                          padding: '0',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )}
                  {statusFilter !== 'all' && (
                    <span
                      style={{
                        padding: '4px 8px',
                        backgroundColor: colors.primary,
                        color: 'white',
                        borderRadius: '4px',
                        fontSize: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      Status: {statusFilter}
                      <button
                        onClick={() => setStatusFilter('all')}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'white',
                          cursor: 'pointer',
                          padding: '0',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )}
                </div>
              )}
            </div>

            {loading ? (
              <div style={{ textAlign: 'center', padding: '40px' }}>
                <p style={{ color: colors.textSecondary }}>Loading users...</p>
              </div>
            ) : (
              <div
                style={{
                  backgroundColor: colors.white,
                  borderRadius: '8px',
                  padding: '20px',
                  border: `1px solid ${colors.border}`,
                  overflowX: 'auto',
                }}
              >
                {filteredAndSortedUsers.length === 0 ? (
                  <p style={{ color: colors.textSecondary, textAlign: 'center', padding: '40px' }}>
                    {users.length === 0
                      ? 'No users found. Create your first user to get started.'
                      : 'No users match your filters.'}
                  </p>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ borderBottom: `2px solid ${colors.border}` }}>
                        <th
                          style={{
                            padding: '12px',
                            textAlign: 'left',
                            color: colors.text,
                            fontWeight: 'bold',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          onClick={() => handleSort('username')}
                        >
                          Username {sortField === 'username' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th style={{ padding: '12px', textAlign: 'left', color: colors.text, fontWeight: 'bold' }}>
                          ID Number
                        </th>
                        <th
                          style={{
                            padding: '12px',
                            textAlign: 'left',
                            color: colors.text,
                            fontWeight: 'bold',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          onClick={() => handleSort('role')}
                        >
                          Role {sortField === 'role' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          style={{
                            padding: '12px',
                            textAlign: 'left',
                            color: colors.text,
                            fontWeight: 'bold',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          onClick={() => handleSort('status')}
                        >
                          Status {sortField === 'status' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          style={{
                            padding: '12px',
                            textAlign: 'left',
                            color: colors.text,
                            fontWeight: 'bold',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                          onClick={() => handleSort('last_login')}
                        >
                          Last Login {sortField === 'last_login' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th style={{ padding: '12px', textAlign: 'right', color: colors.text, fontWeight: 'bold' }}>
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAndSortedUsers.map((user, index) => (
                        <tr
                          key={user.id}
                          style={{
                            borderBottom: `1px solid ${colors.border}`,
                            backgroundColor: index % 2 === 0 ? 'transparent' : 'rgba(0, 0, 0, 0.02)',
                            transition: 'background-color 0.2s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.05)'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = index % 2 === 0 ? 'transparent' : 'rgba(0, 0, 0, 0.02)'
                          }}
                        >
                          <td style={{ padding: '12px', color: colors.text, fontWeight: '500' }}>{user.username}</td>
                          <td style={{ padding: '12px', color: colors.text }}>{user.id_number}</td>
                          <td style={{ padding: '12px' }}>
                            <span
                              style={{
                                padding: '4px 10px',
                                borderRadius: '12px',
                                fontSize: '12px',
                                fontWeight: 'bold',
                                backgroundColor:
                                  user.role === 'ADMIN'
                                    ? '#E3F2FD'
                                    : user.role === 'MAINTENANCE'
                                    ? '#FFF3E0'
                                    : user.role === 'QUALITY'
                                    ? '#F3E5F5'
                                    : '#E8F5E9',
                                color:
                                  user.role === 'ADMIN'
                                    ? '#1976D2'
                                    : user.role === 'MAINTENANCE'
                                    ? '#F57C00'
                                    : user.role === 'QUALITY'
                                    ? '#7B1FA2'
                                    : '#388E3C',
                              }}
                            >
                              {user.role}
                            </span>
                          </td>
                          <td style={{ padding: '12px' }}>
                            <button
                              onClick={() => handleToggleUserStatus(user)}
                              disabled={togglingUsers.has(user.id) || user.id === currentUser?.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '6px 12px',
                                backgroundColor: 'transparent',
                                border: 'none',
                                cursor: user.id === currentUser?.id ? 'not-allowed' : 'pointer',
                                opacity: togglingUsers.has(user.id) || user.id === currentUser?.id ? 0.6 : 1,
                                transition: 'opacity 0.2s ease',
                              }}
                              title={user.id === currentUser?.id ? 'Cannot deactivate your own account' : user.is_active ? 'Deactivate user' : 'Activate user'}
                            >
                              {user.is_active ? (
                                <ToggleRight size={20} color={colors.success} />
                              ) : (
                                <ToggleLeft size={20} color={colors.textSecondary} />
                              )}
                              <span
                                style={{
                                  padding: '2px 8px',
                                  borderRadius: '4px',
                                  fontSize: '12px',
                                  fontWeight: 'bold',
                                  backgroundColor: user.is_active ? '#DFF0D8' : '#F2DEDE',
                                  color: user.is_active ? colors.success : colors.error,
                                }}
                              >
                                {togglingUsers.has(user.id) ? 'Updating...' : user.is_active ? 'Active' : 'Inactive'}
                              </span>
                            </button>
                          </td>
                          <td style={{ padding: '12px', color: colors.textSecondary, fontSize: '14px' }}>
                            {user.last_login ? new Date(user.last_login).toLocaleString() : (
                              <span style={{ fontStyle: 'italic', color: colors.textSecondary }}>Never</span>
                            )}
                          </td>
                          <td style={{ padding: '12px', textAlign: 'right' }}>
                            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                              <button
                                onClick={() => openEditDialog(user)}
                                style={{
                                  padding: '6px 12px',
                                  backgroundColor: colors.primary,
                                  color: 'white',
                                  border: 'none',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  fontSize: '12px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  transition: 'background-color 0.2s ease',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.backgroundColor = colors.primaryDark || colors.primary
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.backgroundColor = colors.primary
                                }}
                                title="Edit user"
                              >
                                <Edit2 size={14} />
                                Edit
                              </button>
                              <button
                                onClick={() => openDeleteDialog(user)}
                                disabled={user.id === currentUser?.id}
                                style={{
                                  padding: '6px 12px',
                                  backgroundColor: user.id === currentUser?.id ? colors.grey : colors.error,
                                  color: 'white',
                                  border: 'none',
                                  borderRadius: '4px',
                                  cursor: user.id === currentUser?.id ? 'not-allowed' : 'pointer',
                                  fontSize: '12px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  opacity: user.id === currentUser?.id ? 0.6 : 1,
                                  transition: 'background-color 0.2s ease',
                                }}
                                onMouseEnter={(e) => {
                                  if (user.id !== currentUser?.id) {
                                    e.currentTarget.style.backgroundColor = '#C82333'
                                  }
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.backgroundColor = user.id === currentUser?.id ? colors.grey : colors.error
                                }}
                                title={user.id === currentUser?.id ? 'Cannot delete your own account' : 'Delete user'}
                              >
                                <Trash2 size={14} />
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {filteredAndSortedUsers.length > 0 && (
                  <div style={{ marginTop: '15px', paddingTop: '15px', borderTop: `1px solid ${colors.border}`, color: colors.textSecondary, fontSize: '12px', textAlign: 'right' }}>
                    Showing {filteredAndSortedUsers.length} of {users.length} users
                  </div>
                )}
              </div>
            )}
          </div>
  )

  const renderPermissionsTab = () => (
    <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
              <div>
                <h3 style={{ fontSize: '24px', fontWeight: 'bold', color: colors.text, marginBottom: '8px' }}>
                  Tab Access Control
                </h3>
                {hasUnsavedChanges && (
                  <p style={{ fontSize: '14px', color: colors.warning || '#F59E0B', margin: 0, marginTop: '4px' }}>
                    You have unsaved changes
                  </p>
                )}
              </div>
              {hasUnsavedChanges && (
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <button
                    onClick={handleResetPermissions}
                    disabled={savingPermissions}
                    style={{
                      padding: '10px 20px',
                      backgroundColor: colors.grey,
                      color: colors.text,
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingPermissions ? 'not-allowed' : 'pointer',
                      fontSize: '16px',
                      fontWeight: '600',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      opacity: savingPermissions ? 0.6 : 1,
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      if (!savingPermissions) {
                        e.currentTarget.style.backgroundColor = '#CBD5E1'
                      }
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = colors.grey
                    }}
                  >
                    <RotateCcw size={18} />
                    Reset
                  </button>
                  <button
                    onClick={handleSavePermissions}
                    disabled={savingPermissions}
                    style={{
                      padding: '10px 20px',
                      backgroundColor: savingPermissions ? colors.grey : colors.primary,
                      color: 'white',
                      border: 'none',
                      borderRadius: '6px',
                      cursor: savingPermissions ? 'not-allowed' : 'pointer',
                      fontSize: '16px',
                      fontWeight: '600',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      opacity: savingPermissions ? 0.6 : 1,
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      if (!savingPermissions) {
                        e.currentTarget.style.backgroundColor = colors.primaryDark || '#1565C0'
                      }
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = savingPermissions ? colors.grey : colors.primary
                    }}
                  >
                    <Save size={18} />
                    {savingPermissions ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              )}
            </div>

            {/* Messages */}
            {permissionsError && (
              <div
                style={{
                  backgroundColor: '#FEE2E2',
                  color: colors.error,
                  padding: '16px 20px',
                  borderRadius: '8px',
                  marginBottom: '20px',
                  border: `2px solid ${colors.error}`,
                  fontSize: '16px',
                  fontWeight: '500',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <X size={20} />
                <span>{permissionsError}</span>
              </div>
            )}

            {permissionsSuccess && (
              <div
                style={{
                  backgroundColor: '#DFF0D8',
                  color: colors.success,
                  padding: '16px 20px',
                  borderRadius: '8px',
                  marginBottom: '20px',
                  border: `2px solid ${colors.success}`,
                  fontSize: '16px',
                  fontWeight: '500',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <span>{permissionsSuccess}</span>
              </div>
            )}


            {loadingPermissions ? (
              <div style={{ textAlign: 'center', padding: '60px' }}>
                <p style={{ color: colors.textSecondary, fontSize: '18px' }}>Loading permissions...</p>
              </div>
            ) : Object.keys(roleTabAccess).length === 0 ? (
              <div style={{ textAlign: 'center', padding: '60px' }}>
                <p style={{ color: colors.textSecondary, fontSize: '18px' }}>
                  No role permissions found. Please ensure roles are properly initialized.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                {Object.entries(roleTabAccess)
                  .filter(([role]) => role !== 'ADMIN') // Exclude ADMIN from permission controls
                  .sort(([a], [b]) => (ROLE_ORDER[a] ?? 99) - (ROLE_ORDER[b] ?? 99))
                  .map(([role, roleData]) => {
                    const availableTabs = (roleData.available_tabs || DEFAULT_AVAILABLE_TABS)
                      .sort((a, b) => (TAB_ORDER[a] ?? 99) - (TAB_ORDER[b] ?? 99))
                    const currentTabs = roleData.tabs || []
                    const tabCount = currentTabs.length
                    const totalTabs = availableTabs.length
                    
                    // Role color mapping
                    const roleColor = ROLE_COLORS[role] || { bg: '#F5F5F5', border: '#9E9E9E', text: '#616161' }
                    
                    return (
                      <div
                        key={role}
                        style={{
                          backgroundColor: colors.white,
                          borderRadius: '12px',
                          padding: '24px',
                          border: `2px solid ${roleColor.border}`,
                          boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                        }}
                      >
                        {/* Role Header */}
                        <div style={{ marginBottom: '20px', paddingBottom: '16px', borderBottom: `2px solid ${colors.border}` }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <h4 style={{ fontSize: '20px', fontWeight: 'bold', color: colors.text, margin: 0 }}>
                              {role}
                            </h4>
                            <div
                              style={{
                                padding: '6px 12px',
                                backgroundColor: roleColor.bg,
                                color: roleColor.text,
                                borderRadius: '20px',
                                fontSize: '18px',
                                fontWeight: '600',
                                border: `1px solid ${roleColor.border}`,
                              }}
                            >
                              Level {roleData.level}
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                            <p style={{ fontSize: '14px', color: colors.textSecondary, margin: 0 }}>
                              <strong>{tabCount}</strong> of <strong>{totalTabs}</strong> tabs enabled
                            </p>
                            {currentTabs.length > 0 && (
                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                {currentTabs.map((tab) => (
                                  <span
                                    key={tab}
                                    style={{
                                      padding: '4px 10px',
                                      backgroundColor: roleColor.bg,
                                      color: roleColor.text,
                                      borderRadius: '12px',
                                      fontSize: '12px',
                                      fontWeight: '500',
                                      border: `1px solid ${roleColor.border}`,
                                    }}
                                  >
                                    {TAB_DISPLAY_NAMES[tab] || tab.charAt(0).toUpperCase() + tab.slice(1).replace(/_/g, ' ')}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Tab Switches Grid */}
                        <div 
                          style={{ 
                            display: 'grid', 
                            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', 
                            gap: '12px',
                            padding: '4px',
                          }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {availableTabs.map((tab) => {
                            const hasAccess = currentTabs.includes(tab)
                            const requiredRoles = ['QUALITY', 'MAINTENANCE', 'OPERATOR', 'NONE']
                            const isRequired = requiredRoles.includes(role) && (tab === 'login' || tab === 'main')
                            
                            return (
                              <div
                                key={tab}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '16px 18px',
                                  backgroundColor: hasAccess 
                                    ? (colors.primary ? `${colors.primary}08` : '#E3F2FD') 
                                    : colors.white,
                                  borderRadius: '10px',
                                  border: `2px solid ${hasAccess 
                                    ? (colors.primary || '#1976D2') 
                                    : (isRequired ? '#FFE082' : colors.border)}`,
                                  transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                                  opacity: isRequired ? 0.9 : 1,
                                  cursor: isRequired ? 'not-allowed' : 'pointer',
                                  boxShadow: hasAccess 
                                    ? `0 2px 8px ${colors.primary ? `${colors.primary}20` : 'rgba(25, 118, 210, 0.2)'}` 
                                    : '0 1px 3px rgba(0,0,0,0.08)',
                                }}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (!isRequired) {
                                    toggleTabAccess(role, tab)
                                  }
                                }}
                                onMouseEnter={(e) => {
                                  if (!isRequired) {
                                    e.currentTarget.style.transform = 'translateY(-2px)'
                                    e.currentTarget.style.boxShadow = hasAccess 
                                      ? `0 4px 12px ${colors.primary ? `${colors.primary}30` : 'rgba(25, 118, 210, 0.3)'}` 
                                      : '0 4px 8px rgba(0,0,0,0.12)'
                                    e.currentTarget.style.borderColor = hasAccess 
                                      ? (colors.primary || '#1976D2') 
                                      : colors.primary || '#1976D2'
                                  }
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.transform = 'translateY(0)'
                                  e.currentTarget.style.boxShadow = hasAccess 
                                    ? `0 2px 8px ${colors.primary ? `${colors.primary}20` : 'rgba(25, 118, 210, 0.2)'}` 
                                    : '0 1px 3px rgba(0,0,0,0.08)'
                                  e.currentTarget.style.borderColor = hasAccess 
                                    ? (colors.primary || '#1976D2') 
                                    : (isRequired ? '#FFE082' : colors.border)
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                                  <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    width: '40px',
                                    height: '40px',
                                    borderRadius: '10px',
                                    backgroundColor: hasAccess 
                                      ? (colors.primary ? `${colors.primary}15` : '#E3F2FD') 
                                      : '#F5F5F5',
                                    flexShrink: 0,
                                    transition: 'all 0.25s ease',
                                  }}>
                                    {(() => {
                                      const IconComponent = TAB_ICONS[tab]
                                      return IconComponent ? (
                                        <IconComponent 
                                          size={22} 
                                          strokeWidth={2.5} 
                                          style={{ 
                                            color: hasAccess 
                                              ? (colors.primary || '#1976D2') 
                                              : colors.textSecondary 
                                          }} 
                                        />
                                      ) : (
                                        <span style={{ fontSize: '20px' }}>📄</span>
                                      )
                                    })()}
                                  </div>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ 
                                      fontSize: '15px', 
                                      fontWeight: '600', 
                                      color: colors.text,
                                      marginBottom: isRequired ? '2px' : '0',
                                      lineHeight: '1.3',
                                    }}>
                                      {TAB_DISPLAY_NAMES[tab] || tab.charAt(0).toUpperCase() + tab.slice(1).replace(/_/g, ' ')}
                                    </div>
                                    {isRequired && (
                                      <div style={{ 
                                        fontSize: '11px', 
                                        color: '#F57C00', 
                                        fontWeight: '600', 
                                        marginTop: '2px',
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.5px',
                                      }}>
                                        Required
                                      </div>
                                    )}
                                  </div>
                                </div>
                                
                                {/* Enhanced Toggle Switch */}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault()
                                    e.stopPropagation()
                                    if (!isRequired) {
                                      toggleTabAccess(role, tab)
                                    }
                                  }}
                                  disabled={isRequired}
                                  style={{
                                    position: 'relative',
                                    width: '52px',
                                    height: '28px',
                                    borderRadius: '14px',
                                    border: 'none',
                                    backgroundColor: hasAccess 
                                      ? (colors.primary || '#1976D2') 
                                      : '#D1D5DB',
                                    cursor: isRequired ? 'not-allowed' : 'pointer',
                                    padding: '0',
                                    transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                    outline: 'none',
                                    opacity: isRequired ? 0.5 : 1,
                                    flexShrink: 0,
                                    boxShadow: hasAccess 
                                      ? `0 2px 6px ${colors.primary ? `${colors.primary}40` : 'rgba(25, 118, 210, 0.4)'}` 
                                      : '0 1px 3px rgba(0,0,0,0.15)',
                                  }}
                                  onMouseEnter={(e) => {
                                    if (!isRequired) {
                                      e.currentTarget.style.transform = 'scale(1.08)'
                                      e.currentTarget.style.boxShadow = hasAccess 
                                        ? `0 3px 10px ${colors.primary ? `${colors.primary}50` : 'rgba(25, 118, 210, 0.5)'}` 
                                        : '0 2px 6px rgba(0,0,0,0.2)'
                                    }
                                  }}
                                  onMouseLeave={(e) => {
                                    e.currentTarget.style.transform = 'scale(1)'
                                    e.currentTarget.style.boxShadow = hasAccess 
                                      ? `0 2px 6px ${colors.primary ? `${colors.primary}40` : 'rgba(25, 118, 210, 0.4)'}` 
                                      : '0 1px 3px rgba(0,0,0,0.15)'
                                  }}
                                  title={isRequired ? 'This tab is required and cannot be disabled' : hasAccess ? 'Click to disable access' : 'Click to enable access'}
                                >
                                  {/* Toggle Switch Track */}
                                  <div
                                    style={{
                                      position: 'absolute',
                                      top: '50%',
                                      left: '50%',
                                      transform: 'translate(-50%, -50%)',
                                      width: '100%',
                                      height: '100%',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: hasAccess ? 'flex-end' : 'flex-start',
                                      padding: '2px',
                                    }}
                                  >
                                    {/* Toggle Switch Thumb */}
                                    <div
                                      style={{
                                        width: '24px',
                                        height: '24px',
                                        borderRadius: '50%',
                                        backgroundColor: 'white',
                                        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                        boxShadow: '0 2px 4px rgba(0,0,0,0.25)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                      }}
                                    >
                                      {hasAccess ? (
                                        <Check size={14} strokeWidth={3} style={{ color: colors.primary || '#1976D2' }} />
                                      ) : (
                                        <XIcon size={12} strokeWidth={3} style={{ color: '#9CA3AF' }} />
                                      )}
                                    </div>
                                  </div>
                                </button>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
              </div>
            )}
          </div>
  )

  return (
    <div>
      {/* Tabs */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', borderBottom: `2px solid ${colors.border}` }}>
        {tabs.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => handleTabChange(tab.id)}
              style={{
                padding: '12px 20px',
                backgroundColor: 'transparent',
                color: isActive ? colors.primary : colors.textSecondary,
                border: 'none',
                borderBottom: isActive ? `3px solid ${colors.primary}` : '3px solid transparent',
                cursor: 'pointer',
                fontSize: '20px',
                fontWeight: isActive ? 'bold' : 'normal',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.2s ease',
              }}
            >
              <Icon size={24} />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Tab Content - Direct conditional rendering to avoid initialization issues */}
      {activeTab === 'user-info' ? renderUserInfoTab() : 
       activeTab === 'accounts' ? renderAccountsTab() : 
       activeTab === 'permissions' ? renderPermissionsTab() : 
       null}

      {/* Password Change Dialog */}
      <Dialog open={showPasswordDialog} onOpenChange={setShowPasswordDialog}>
        <DialogContent style={{ 
          maxWidth: '800px', 
          minWidth: '700px',
          width: '90vw',
          maxHeight: '95vh',
          display: 'flex',
          flexDirection: 'column',
          padding: '32px',
          overflow: 'hidden',
        }}>
          <DialogHeader>
            <DialogTitle style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '8px', color: colors.text }}>
              Change Password
            </DialogTitle>
            <DialogDescription>
              Update your account password
            </DialogDescription>
          </DialogHeader>
          <div 
            ref={passwordDialogScrollRef}
            className="scrollable-vertical"
            style={{ 
            display: 'flex', 
            flexDirection: 'column', 
            gap: '20px', 
            flex: activePasswordField ? '0 1 auto' : '1', 
            overflowY: 'auto', 
              overflowX: 'hidden',
              paddingRight: '10px',
            minHeight: 0,
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch' as any,
          }}>
            {passwordError && (
              <div
                style={{
                  backgroundColor: '#F2DEDE',
                  color: colors.error,
                  padding: '12px',
                  borderRadius: '6px',
                  border: `1px solid ${colors.error}`,
                }}
              >
                {passwordError}
              </div>
            )}
            {activePasswordField && (
              <div
                style={{
                  backgroundColor: '#E0F7FA',
                  color: '#006064',
                  padding: '14px 18px',
                  borderRadius: '8px',
                  fontSize: '16px',
                  border: `2px solid ${colors.primary}`,
                  fontWeight: '500',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <div style={{ 
                  width: '12px', 
                  height: '12px', 
                  borderRadius: '50%', 
                  backgroundColor: colors.primary,
                  animation: 'pulse 2s infinite',
                }} />
                <span><strong>Virtual Keyboard Active:</strong> Entering text in <strong>
                  {activePasswordField === 'current' ? 'Current Password' : 
                   activePasswordField === 'new' ? 'New Password' : 'Confirm Password'}</strong> field</span>
              </div>
            )}

            <div>
              <label 
                htmlFor="password-current"
                style={{ display: 'block', marginBottom: '10px', color: colors.text, fontWeight: '600', fontSize: '16px' }}>
                Current Password <span style={{ color: colors.error }}>*</span>
              </label>
              <input
                id="password-current"
                ref={passwordCurrentInputRef}
                type="password"
                value={passwordData.current}
                onChange={(e) => {
                  setPasswordData({ ...passwordData, current: e.target.value })
                  setPasswordError(null)
                }}
                onFocus={() => {
                  setActivePasswordField('current')
                  setPasswordError(null)
                }}
                onBlur={(e) => {
                  const relatedTarget = e.relatedTarget as HTMLElement
                  if (relatedTarget && relatedTarget.closest('.keyboard-container')) {
                    return
                  }
                  setTimeout(() => {
                    if (document.activeElement?.id !== 'password-current' && 
                        document.activeElement?.id !== 'password-new' && 
                        document.activeElement?.id !== 'password-confirm') {
                      setActivePasswordField(null)
                    }
                  }, 200)
                }}
                style={{
                  width: '100%',
                  padding: '14px 16px',
                  minHeight: '56px',
                  border: `2px solid ${activePasswordField === 'current' ? colors.primary : colors.border}`,
                  borderRadius: '8px',
                  fontSize: '18px',
                  backgroundColor: activePasswordField === 'current' ? '#F0F9FF' : colors.white,
                  transition: 'all 0.2s ease',
                  boxShadow: activePasswordField === 'current' ? `0 0 0 3px ${colors.primary}20` : 'none',
                }}
                required
              />
            </div>
            <div>
              <label 
                htmlFor="password-new"
                style={{ display: 'block', marginBottom: '10px', color: colors.text, fontWeight: '600', fontSize: '16px' }}>
                New Password <span style={{ color: colors.error }}>*</span>
              </label>
              <input
                id="password-new"
                ref={passwordNewInputRef}
                type="password"
                value={passwordData.new}
                onChange={(e) => {
                  setPasswordData({ ...passwordData, new: e.target.value })
                  setPasswordError(null)
                }}
                onFocus={() => {
                  setActivePasswordField('new')
                  setPasswordError(null)
                }}
                onBlur={(e) => {
                  const relatedTarget = e.relatedTarget as HTMLElement
                  if (relatedTarget && relatedTarget.closest('.keyboard-container')) {
                    return
                  }
                  setTimeout(() => {
                    if (document.activeElement?.id !== 'password-current' && 
                        document.activeElement?.id !== 'password-new' && 
                        document.activeElement?.id !== 'password-confirm') {
                      setActivePasswordField(null)
                    }
                  }, 200)
                }}
                style={{
                  width: '100%',
                  padding: '14px 16px',
                  minHeight: '56px',
                  border: `2px solid ${activePasswordField === 'new' ? colors.primary : colors.border}`,
                  borderRadius: '8px',
                  fontSize: '18px',
                  backgroundColor: activePasswordField === 'new' ? '#F0F9FF' : colors.white,
                  transition: 'all 0.2s ease',
                  boxShadow: activePasswordField === 'new' ? `0 0 0 3px ${colors.primary}20` : 'none',
                }}
                required
              />
              {passwordData.new && passwordData.new.length > 0 && passwordData.new.length < 4 && (
                <p style={{ fontSize: '14px', color: colors.error, marginTop: '8px', fontWeight: '500' }}>
                  Password must be at least 4 characters long
                </p>
              )}
            </div>
            <div>
              <label 
                htmlFor="password-confirm"
                style={{ display: 'block', marginBottom: '10px', color: colors.text, fontWeight: '600', fontSize: '16px' }}>
                Confirm New Password <span style={{ color: colors.error }}>*</span>
              </label>
              <input
                id="password-confirm"
                ref={passwordConfirmInputRef}
                type="password"
                value={passwordData.confirm}
                onChange={(e) => {
                  setPasswordData({ ...passwordData, confirm: e.target.value })
                  setPasswordError(null)
                }}
                onFocus={() => {
                  setActivePasswordField('confirm')
                  setPasswordError(null)
                }}
                onBlur={(e) => {
                  const relatedTarget = e.relatedTarget as HTMLElement
                  if (relatedTarget && relatedTarget.closest('.keyboard-container')) {
                    return
                  }
                  setTimeout(() => {
                    if (document.activeElement?.id !== 'password-current' && 
                        document.activeElement?.id !== 'password-new' && 
                        document.activeElement?.id !== 'password-confirm') {
                      setActivePasswordField(null)
                    }
                  }, 200)
                }}
                style={{
                  width: '100%',
                  padding: '14px 16px',
                  minHeight: '56px',
                  border: `2px solid ${activePasswordField === 'confirm' ? colors.primary : colors.border}`,
                  borderRadius: '8px',
                  fontSize: '18px',
                  backgroundColor: activePasswordField === 'confirm' ? '#F0F9FF' : colors.white,
                  transition: 'all 0.2s ease',
                  boxShadow: activePasswordField === 'confirm' ? `0 0 0 3px ${colors.primary}20` : 'none',
                }}
                required
              />
              {passwordData.confirm && passwordData.new && passwordData.confirm !== passwordData.new && (
                <p style={{ fontSize: '14px', color: colors.error, marginTop: '8px', fontWeight: '500' }}>
                  Passwords do not match
                </p>
              )}
            </div>
            <div style={{ 
              display: 'flex', 
              gap: '16px', 
              justifyContent: 'flex-end', 
              marginTop: '24px',
              paddingTop: '20px',
              borderTop: `2px solid ${colors.border}`,
            }}>
              <button
                onClick={() => {
                  setShowPasswordDialog(false)
                  setPasswordData({ current: '', new: '', confirm: '' })
                  setPasswordError(null)
                  setActivePasswordField(null)
                }}
                style={{
                  padding: '14px 32px',
                  minHeight: '56px',
                  minWidth: '120px',
                  backgroundColor: colors.grey,
                  color: colors.text,
                  border: 'none',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '18px',
                  fontWeight: '600',
                  transition: 'all 0.2s ease',
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleChangePassword}
                disabled={!passwordData.current || !passwordData.new || !passwordData.confirm || passwordData.new.length < 4}
                style={{
                  padding: '14px 32px',
                  minHeight: '56px',
                  minWidth: '180px',
                  backgroundColor: (!passwordData.current || !passwordData.new || !passwordData.confirm || passwordData.new.length < 4) ? colors.grey : colors.primary,
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: (!passwordData.current || !passwordData.new || !passwordData.confirm || passwordData.new.length < 4) ? 'not-allowed' : 'pointer',
                  fontSize: '18px',
                  fontWeight: '600',
                  opacity: (!passwordData.current || !passwordData.new || !passwordData.confirm || passwordData.new.length < 4) ? 0.6 : 1,
                  transition: 'all 0.2s ease',
                }}
              >
                Change Password
              </button>
            </div>
          </div>

          {/* Virtual Keyboard - Always visible when active */}
          {activePasswordField && (
            <DialogVirtualKeyboard
              onKeyPress={handlePasswordVirtualKeyPress}
              onBackspace={handlePasswordVirtualBackspace}
              onClear={handlePasswordVirtualClear}
              onEnter={handlePasswordVirtualEnter}
              onClose={handleClosePasswordKeyboard}
              activeFieldLabel={
                activePasswordField === 'current' ? 'Current Password' : 
                activePasswordField === 'new' ? 'New Password' : 'Confirm Password'
              }
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Create User Dialog - Industrial Professional Design */}
      <Dialog open={showCreateDialog} onOpenChange={(open) => {
        setShowCreateDialog(open)
        if (!open) {
          setActiveInputField(null)
          resetForm()
        }
      }}>
        <DialogContent style={{ 
          maxWidth: '900px', 
          minWidth: '800px',
          width: '90vw',
          maxHeight: '95vh', 
          display: 'flex', 
          flexDirection: 'column',
          padding: '32px',
          borderRadius: '12px',
        }}>
          <DialogHeader>
            <DialogTitle style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '8px', color: colors.text }}>
              Create New User Account
            </DialogTitle>
            <DialogDescription>
              Add a new user account to the system
            </DialogDescription>
          </DialogHeader>
          
          <div 
            id="create-dialog"
            ref={createDialogScrollRef}
            className="scrollable-vertical"
            style={{ 
            display: 'flex', 
            flexDirection: 'column', 
            gap: '20px', 
            overflowY: 'auto', 
              overflowX: 'hidden',
            flex: activeInputField ? '0 1 auto' : '1', 
              paddingRight: '10px',
              minHeight: 0,
            maxHeight: activeInputField ? 'calc(95vh - 550px)' : 'none',
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch' as any,
          }}>
            {/* Status Messages */}
            {error && (
              <div
                style={{
                  backgroundColor: '#FEE2E2',
                  color: colors.error,
                  padding: '16px 20px',
                  borderRadius: '8px',
                  border: `2px solid ${colors.error}`,
                  fontSize: '16px',
                  fontWeight: '500',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <X size={20} />
                <span>{error}</span>
              </div>
            )}

            {activeInputField && (
              <div
                style={{
                  backgroundColor: '#E0F7FA',
                  color: '#006064',
                  padding: '14px 18px',
                  borderRadius: '8px',
                  fontSize: '16px',
                  border: `2px solid ${colors.primary}`,
                  fontWeight: '500',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <div style={{ 
                  width: '12px', 
                  height: '12px', 
                  borderRadius: '50%', 
                  backgroundColor: colors.primary,
                  animation: 'pulse 2s infinite',
                }} />
                <span><strong>Virtual Keyboard Active:</strong> Entering text in <strong>{activeInputField === 'username' ? 'Username' : activeInputField === 'id_number' ? 'ID Number' : 'Password'}</strong> field</span>
              </div>
            )}

            {/* Form Fields Section */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {/* Username Field */}
              <div>
                <label 
                  htmlFor="create-username" 
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600',
                    fontSize: '16px',
                  }}
                >
                  Username <span style={{ color: colors.error }}>*</span>
                </label>
                <input
                  id="create-username"
                  ref={createDialogUsernameInputRef}
                  type="text"
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  onFocus={() => {
                    setActiveInputField('username')
                    setError(null)
                  }}
                  onBlur={(e) => {
                    const relatedTarget = e.relatedTarget as HTMLElement
                    if (relatedTarget && (
                      relatedTarget.closest('.keyboard-container') ||
                      relatedTarget.closest('.dialog-keyboard-container')
                    )) {
                      return
                    }
                    setTimeout(() => {
                      if (document.activeElement?.id !== 'create-username' && 
                          document.activeElement?.id !== 'create-id-number' && 
                          document.activeElement?.id !== 'create-password') {
                        const focusedId = document.activeElement?.id
                        if (!focusedId || (!focusedId.includes('create-') && !focusedId.includes('keyboard'))) {
                          setActiveInputField(null)
                        }
                      }
                    }, 200)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      // Move to ID number field
                      setActiveInputField('id_number')
                      setTimeout(() => createDialogIdNumberInputRef.current?.focus(), 100)
                    } else if (e.key === 'Escape') {
                      // Clear field on Escape
                      setFormData((prev) => ({ ...prev, username: '' }))
                      setError(null)
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${activeInputField === 'username' ? colors.primary : colors.border}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: activeInputField === 'username' ? '#F0F9FF' : colors.white,
                    transition: 'all 0.2s ease',
                    boxShadow: activeInputField === 'username' ? `0 0 0 3px ${colors.primary}20` : 'none',
                  }}
                  placeholder="Enter username"
                  required
                />
              </div>

              {/* ID Number Field */}
              <div>
                <label 
                  htmlFor="create-id-number" 
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600',
                    fontSize: '16px',
                  }}
                >
                  ID Number <span style={{ color: colors.error }}>*</span>
                </label>
                <input
                  id="create-id-number"
                  ref={createDialogIdNumberInputRef}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={formData.id_number}
                  onChange={(e) => {
                    // Only allow digits
                    const sanitized = sanitizeIdNumber(e.target.value)
                    setFormData({ ...formData, id_number: sanitized })
                    setError(null)
                  }}
                  onFocus={() => {
                    setActiveInputField('id_number')
                    setError(null)
                  }}
                  onBlur={(e) => {
                    const relatedTarget = e.relatedTarget as HTMLElement
                    if (relatedTarget && (
                      relatedTarget.closest('.keyboard-container') ||
                      relatedTarget.closest('.dialog-keyboard-container')
                    )) {
                      return
                    }
                    setTimeout(() => {
                      if (document.activeElement?.id !== 'create-username' && 
                          document.activeElement?.id !== 'create-id-number' && 
                          document.activeElement?.id !== 'create-password') {
                        const focusedId = document.activeElement?.id
                        if (!focusedId || (!focusedId.includes('create-') && !focusedId.includes('keyboard'))) {
                          setActiveInputField(null)
                        }
                      }
                    }, 200)
                  }}
                  onKeyDown={(e) => {
                    // Handle Enter key - move to password field if ID number is valid
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      if (formData.id_number && /^\d+$/.test(formData.id_number)) {
                        setActiveInputField('password')
                        setTimeout(() => createDialogPasswordInputRef.current?.focus(), 100)
                      }
                      return
                    }
                    // Handle Escape key - clear field
                    if (e.key === 'Escape') {
                      setFormData((prev) => ({ ...prev, id_number: '' }))
                      setError(null)
                      return
                    }
                    // Prevent non-digit characters from being entered
                    if (e.key.length === 1 && !/^\d$/.test(e.key) && !['Backspace', 'Delete', 'Tab', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                      e.preventDefault()
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${activeInputField === 'id_number' ? colors.primary : colors.border}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: activeInputField === 'id_number' ? '#F0F9FF' : colors.white,
                    transition: 'all 0.2s ease',
                    boxShadow: activeInputField === 'id_number' ? `0 0 0 3px ${colors.primary}20` : 'none',
                  }}
                  placeholder="Enter ID number (digits only)"
                  required
                />
                {formData.id_number && !/^\d+$/.test(formData.id_number) && (
                  <p style={{ fontSize: '14px', color: colors.error, marginTop: '8px', fontWeight: '500', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <X size={16} />
                    ID Number must contain only digits (0-9)
                  </p>
                )}
                {formData.id_number && /^\d+$/.test(formData.id_number) && (
                  <p style={{ fontSize: '14px', color: colors.success, marginTop: '8px', fontWeight: '500' }}>
                    ✓ Valid ID Number format
                  </p>
                )}
              </div>

              {/* Password Field */}
              <div>
                <label 
                  htmlFor="create-password" 
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600',
                    fontSize: '16px',
                  }}
                >
                  Password <span style={{ color: colors.error }}>*</span>
                </label>
                <input
                  id="create-password"
                  ref={createDialogPasswordInputRef}
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  onFocus={() => {
                    setActiveInputField('password')
                    setError(null)
                  }}
                  onBlur={(e) => {
                    const relatedTarget = e.relatedTarget as HTMLElement
                    if (relatedTarget && (
                      relatedTarget.closest('.keyboard-container') ||
                      relatedTarget.closest('.dialog-keyboard-container')
                    )) {
                      return
                    }
                    setTimeout(() => {
                      if (document.activeElement?.id !== 'create-username' && 
                          document.activeElement?.id !== 'create-id-number' && 
                          document.activeElement?.id !== 'create-password') {
                        const focusedId = document.activeElement?.id
                        if (!focusedId || (!focusedId.includes('create-') && !focusedId.includes('keyboard'))) {
                          setActiveInputField(null)
                        }
                      }
                    }, 200)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      // Create user if form is valid
                      if (formData.username && formData.id_number && formData.password && formData.password.length >= 4 && /^\d+$/.test(formData.id_number)) {
                        handleCreateUser()
                      }
                    } else if (e.key === 'Escape') {
                      // Clear field on Escape
                      setFormData((prev) => ({ ...prev, password: '' }))
                      setError(null)
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${activeInputField === 'password' ? colors.primary : colors.border}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: activeInputField === 'password' ? '#F0F9FF' : colors.white,
                    transition: 'all 0.2s ease',
                    boxShadow: activeInputField === 'password' ? `0 0 0 3px ${colors.primary}20` : 'none',
                  }}
                  placeholder="Enter password (min 4 characters)"
                  required
                />
                {formData.password && formData.password.length > 0 && formData.password.length < 4 && (
                  <p style={{ fontSize: '14px', color: colors.error, marginTop: '8px', fontWeight: '500', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <X size={16} />
                    Password must be at least 4 characters long
                  </p>
                )}
                {formData.password && formData.password.length >= 4 && (
                  <p style={{ fontSize: '14px', color: colors.success, marginTop: '8px', fontWeight: '500' }}>
                    ✓ Password strength: Good
                  </p>
                )}
              </div>

              {/* Role Field */}
              <div>
                <label 
                  htmlFor="create-role" 
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600',
                    fontSize: '16px',
                  }}
                >
                  Role <span style={{ color: colors.error }}>*</span>
                </label>
                <select
                  id="create-role"
                  value={formData.role}
                  onChange={(e) => setFormData({ ...formData, role: e.target.value as any })}
                  onFocus={() => setActiveInputField(null)}
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${colors.border}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: colors.white,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                  }}
                >
                  <option value="OPERATOR">Operator</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="QUALITY">Quality</option>
                  <option value="ADMIN">Admin</option>
                </select>
                <p style={{ fontSize: '14px', color: colors.textSecondary, marginTop: '8px', fontWeight: '500' }}>
                  Select user role and permissions level
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ 
              display: 'flex', 
              gap: '16px', 
              justifyContent: 'flex-end', 
              marginTop: '24px',
              paddingTop: '20px',
              borderTop: `2px solid ${colors.border}`,
            }}>
              <button
                ref={createDialogCancelButtonRef}
                onClick={() => {
                  setShowCreateDialog(false)
                  setActiveInputField(null)
                  resetForm()
                }}
                style={{
                  padding: '14px 32px',
                  minHeight: '56px',
                  minWidth: '120px',
                  backgroundColor: colors.grey || '#E2E8F0',
                  color: colors.text,
                  border: 'none',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '18px',
                  fontWeight: '600',
                  transition: 'all 0.2s ease',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = '#CBD5E1'
                  e.currentTarget.style.transform = 'translateY(-2px)'
                  e.currentTarget.style.boxShadow = '0 4px 8px rgba(0,0,0,0.15)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = colors.grey || '#E2E8F0'
                  e.currentTarget.style.transform = 'translateY(0)'
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0,0,0,0.1)'
                }}
              >
                Cancel
              </button>
              <button
                ref={createDialogSaveButtonRef}
                onClick={handleCreateUser}
                disabled={!formData.username || !formData.password || !formData.id_number || !/^\d+$/.test(formData.id_number) || formData.password.length < 4}
                style={{
                  padding: '14px 32px',
                  minHeight: '56px',
                  minWidth: '160px',
                  backgroundColor: (!formData.username || !formData.password || !formData.id_number || !/^\d+$/.test(formData.id_number) || formData.password.length < 4) ? colors.grey : colors.primary,
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: (!formData.username || !formData.password || !formData.id_number || !/^\d+$/.test(formData.id_number) || formData.password.length < 4) ? 'not-allowed' : 'pointer',
                  fontSize: '18px',
                  fontWeight: '600',
                  opacity: (!formData.username || !formData.password || !formData.id_number || !/^\d+$/.test(formData.id_number) || formData.password.length < 4) ? 0.6 : 1,
                  transition: 'all 0.2s ease',
                  boxShadow: (!formData.username || !formData.password || !formData.id_number || !/^\d+$/.test(formData.id_number) || formData.password.length < 4) ? 'none' : '0 4px 8px rgba(0,178,227,0.3)',
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    if (!(!formData.username || !formData.password || !formData.id_number || !/^\d+$/.test(formData.id_number) || formData.password.length < 4)) {
                      handleCreateUser()
                    }
                  }
                }}
                onMouseEnter={(e) => {
                  if (!(!formData.username || !formData.password || !formData.id_number || !/^\d+$/.test(formData.id_number) || formData.password.length < 4)) {
                    e.currentTarget.style.transform = 'translateY(-2px)'
                    e.currentTarget.style.boxShadow = '0 6px 12px rgba(0,178,227,0.4)'
                  }
                }}
                onMouseLeave={(e) => {
                  if (!(!formData.username || !formData.password || !formData.id_number || !/^\d+$/.test(formData.id_number) || formData.password.length < 4)) {
                    e.currentTarget.style.transform = 'translateY(0)'
                    e.currentTarget.style.boxShadow = '0 4px 8px rgba(0,178,227,0.3)'
                  }
                }}
              >
                Create User
              </button>
            </div>
          </div>

          {/* Virtual Keyboard - Always visible when active */}
          {activeInputField && (
            <DialogVirtualKeyboard
              onKeyPress={handleVirtualKeyPress}
              onBackspace={handleVirtualBackspace}
              onClear={handleVirtualClear}
              onEnter={handleVirtualEnter}
              onClose={handleCloseCreateKeyboard}
              activeFieldLabel={
                activeInputField === 'username' ? 'Username' : 
                activeInputField === 'id_number' ? 'ID Number' : 'Password'
              }
              numericOnly={activeInputField === 'id_number'}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Edit User Dialog - Industrial Professional Design */}
      <Dialog open={showEditDialog} onOpenChange={(open) => {
        setShowEditDialog(open)
        if (!open) {
          setEditActiveInputField(null)
          setError(null)
        }
      }}>
        <DialogContent style={{ 
          maxWidth: '900px', 
          minWidth: '800px',
          width: '90vw',
          maxHeight: '95vh', 
          display: 'flex', 
          flexDirection: 'column',
          padding: '32px',
          borderRadius: '12px',
          overflow: 'hidden',
        }}>
          <DialogHeader>
            <DialogTitle style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '8px', color: colors.text }}>
              Edit User Account: {selectedUser?.username}
            </DialogTitle>
            <DialogDescription>
              Modify user account settings and permissions
            </DialogDescription>
          </DialogHeader>
          
          <div 
            id="edit-dialog"
            ref={editDialogScrollRef}
            className="scrollable-vertical"
            style={{ 
            display: 'flex', 
            flexDirection: 'column', 
            gap: '20px', 
            overflowY: 'auto', 
              overflowX: 'hidden',
            flex: editActiveInputField ? '0 1 auto' : '1', 
              paddingRight: '10px',
            minHeight: 0,
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch' as any,
          }}>
            {/* Status Messages */}
            {error && (
              <div
                style={{
                  backgroundColor: '#FEE2E2',
                  color: colors.error,
                  padding: '16px 20px',
                  borderRadius: '8px',
                  border: `2px solid ${colors.error}`,
                  fontSize: '16px',
                  fontWeight: '500',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <X size={20} />
                <span>{error}</span>
              </div>
            )}

            {editActiveInputField && (
              <div
                style={{
                  backgroundColor: '#E0F7FA',
                  color: '#006064',
                  padding: '14px 18px',
                  borderRadius: '8px',
                  fontSize: '16px',
                  border: `2px solid ${colors.primary}`,
                  fontWeight: '500',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <div style={{ 
                  width: '12px', 
                  height: '12px', 
                  borderRadius: '50%', 
                  backgroundColor: colors.primary,
                  animation: 'pulse 2s infinite',
                }} />
                <span><strong>Virtual Keyboard Active:</strong> Entering text in <strong>{editActiveInputField === 'id_number' ? 'ID Number' : 'Password'}</strong> field</span>
              </div>
            )}
            
            {/* Form Fields Section */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {/* Username Field - Read Only */}
              <div>
                <label 
                  htmlFor="edit-username" 
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600',
                    fontSize: '16px',
                  }}
                >
                  Username
                </label>
                <input
                  id="edit-username"
                  type="text"
                  value={selectedUser?.username || ''}
                  disabled
                  tabIndex={-1}
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${colors.border}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: colors.grey || '#F1F5F9',
                    color: colors.textSecondary,
                    cursor: 'not-allowed',
                    fontWeight: '500',
                  }}
                />
                <p style={{ fontSize: '14px', color: colors.textSecondary, marginTop: '8px', fontWeight: '500' }}>
                  Username cannot be changed
                </p>
              </div>

              {/* ID Number Field */}
              <div>
                <label 
                  htmlFor="edit-id-number" 
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600',
                    fontSize: '16px',
                  }}
                >
                  ID Number
                </label>
                <input
                  id="edit-id-number"
                  ref={editDialogIdInputRef}
                  type="text"
                  value={formData.id_number}
                  onChange={(e) => setFormData({ ...formData, id_number: e.target.value })}
                  onFocus={() => {
                    setEditActiveInputField('id_number')
                    setError(null)
                  }}
                  onBlur={(e) => {
                    const relatedTarget = e.relatedTarget as HTMLElement
                    if (relatedTarget && relatedTarget.closest('.keyboard-container')) {
                      return
                    }
                    setTimeout(() => {
                      if (document.activeElement?.id !== 'edit-id-number' && 
                          document.activeElement?.id !== 'edit-password') {
                        const focusedId = document.activeElement?.id
                        if (!focusedId || (!focusedId.includes('edit-') && !focusedId.includes('keyboard'))) {
                          setEditActiveInputField(null)
                        }
                      }
                    }, 200)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      editDialogRoleSelectRef.current?.focus()
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${editActiveInputField === 'id_number' ? colors.primary : colors.border}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: editActiveInputField === 'id_number' ? '#F0F9FF' : colors.white,
                    transition: 'all 0.2s ease',
                    boxShadow: editActiveInputField === 'id_number' ? `0 0 0 3px ${colors.primary}20` : 'none',
                  }}
                  placeholder="Enter ID number"
                  autoFocus
                />
              </div>

              {/* Role Field */}
              <div>
                <label 
                  htmlFor="edit-role" 
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600',
                    fontSize: '16px',
                  }}
                >
                  Role
                </label>
                <select
                  id="edit-role"
                  ref={editDialogRoleSelectRef}
                  value={formData.role}
                  onChange={(e) => setFormData({ ...formData, role: e.target.value as any })}
                  onFocus={() => setEditActiveInputField(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      editDialogActiveSwitchRef.current?.focus()
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${colors.border}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: colors.white,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                  }}
                >
                  <option value="OPERATOR">Operator</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="QUALITY">Quality</option>
                  <option value="ADMIN">Admin</option>
                </select>
                <p style={{ fontSize: '14px', color: colors.textSecondary, marginTop: '8px', fontWeight: '500' }}>
                  Use arrow keys to navigate options
                </p>
              </div>

              {/* Active Account Switch */}
              <div style={{
                padding: '16px',
                borderRadius: '8px',
                border: `2px solid ${colors.border}`,
                backgroundColor: selectedUser?.id === currentUser?.id ? '#FFF9E6' : colors.white,
              }}>
                <div style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: '12px', 
                  marginBottom: '0',
                }}>
                  <Switch
                    ref={editDialogActiveSwitchRef}
                    id="edit-active-switch"
                    checked={formData.is_active}
                    onChange={(checked: boolean) => {
                      if (selectedUser?.id === currentUser?.id && !checked) {
                        setError('Cannot deactivate your own account')
                        return
                      }
                      setFormData({ ...formData, is_active: checked })
                      setError(null)
                    }}
                    disabled={selectedUser?.id === currentUser?.id}
                    onKeyDown={(e: React.KeyboardEvent<HTMLButtonElement>) => {
                      if (e.key === 'Tab' && !e.shiftKey) {
                        e.preventDefault()
                        editDialogPasswordInputRef.current?.focus()
                      }
                    }}
                  />
                  <div style={{ flex: 1 }}>
                    <span style={{ color: colors.text, fontWeight: '600', fontSize: '16px' }}>
                      Active Account
                    </span>
                    {selectedUser?.id === currentUser?.id && (
                      <p style={{ fontSize: '14px', color: colors.warning || '#F59E0B', marginTop: '4px', fontWeight: '500' }}>
                        ⚠ You cannot deactivate your own account
                      </p>
                    )}
                    {selectedUser?.id !== currentUser?.id && (
                      <p style={{ fontSize: '14px', color: colors.textSecondary, marginTop: '4px', fontWeight: '500' }}>
                        Toggle account active status
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Password Field */}
              <div style={{ marginTop: '8px', paddingTop: '20px', borderTop: `2px solid ${colors.border}` }}>
                <label 
                  htmlFor="edit-password" 
                  style={{ 
                    display: 'block', 
                    marginBottom: '10px', 
                    color: colors.text, 
                    fontWeight: '600',
                    fontSize: '16px',
                  }}
                >
                  New Password
                </label>
                <input
                  id="edit-password"
                  ref={editDialogPasswordInputRef}
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  onFocus={() => {
                    setEditActiveInputField('password')
                    setError(null)
                  }}
                  onBlur={(e) => {
                    const relatedTarget = e.relatedTarget as HTMLElement
                    if (relatedTarget && relatedTarget.closest('.keyboard-container')) {
                      return
                    }
                    setTimeout(() => {
                      if (document.activeElement?.id !== 'edit-id-number' && 
                          document.activeElement?.id !== 'edit-password') {
                        const focusedId = document.activeElement?.id
                        if (!focusedId || (!focusedId.includes('edit-') && !focusedId.includes('keyboard'))) {
                          setEditActiveInputField(null)
                        }
                      }
                    }, 200)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleEditUser()
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    minHeight: '56px',
                    border: `2px solid ${editActiveInputField === 'password' ? colors.primary : colors.border}`,
                    borderRadius: '8px',
                    fontSize: '18px',
                    backgroundColor: editActiveInputField === 'password' ? '#F0F9FF' : colors.white,
                    transition: 'all 0.2s ease',
                    boxShadow: editActiveInputField === 'password' ? `0 0 0 3px ${colors.primary}20` : 'none',
                  }}
                  placeholder="Leave blank to keep current password"
                />
                {formData.password && formData.password.length > 0 && formData.password.length < 4 && (
                  <p style={{ fontSize: '14px', color: colors.error, marginTop: '8px', fontWeight: '500', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <X size={16} />
                    Password must be at least 4 characters long
                  </p>
                )}
                {formData.password && formData.password.length >= 4 && (
                  <p style={{ fontSize: '14px', color: colors.success, marginTop: '8px', fontWeight: '500' }}>
                    ✓ Password strength: Good
                  </p>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ 
              display: 'flex', 
              gap: '16px', 
              justifyContent: 'flex-end', 
              marginTop: '24px',
              paddingTop: '20px',
              borderTop: `2px solid ${colors.border}`,
            }}>
              <button
                ref={editDialogCancelButtonRef}
                onClick={() => {
                  setShowEditDialog(false)
                  setEditActiveInputField(null)
                  setError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setShowEditDialog(false)
                    setEditActiveInputField(null)
                    setError(null)
                  }
                }}
                style={{
                  padding: '14px 32px',
                  minHeight: '56px',
                  minWidth: '120px',
                  backgroundColor: colors.grey || '#E2E8F0',
                  color: colors.text,
                  border: 'none',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '18px',
                  fontWeight: '600',
                  transition: 'all 0.2s ease',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = '#CBD5E1'
                  e.currentTarget.style.transform = 'translateY(-2px)'
                  e.currentTarget.style.boxShadow = '0 4px 8px rgba(0,0,0,0.15)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = colors.grey || '#E2E8F0'
                  e.currentTarget.style.transform = 'translateY(0)'
                  e.currentTarget.style.boxShadow = '0 2px 4px rgba(0,0,0,0.1)'
                }}
              >
                Cancel
              </button>
              <button
                ref={editDialogSaveButtonRef}
                onClick={handleEditUser}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    handleEditUser()
                  }
                }}
                style={{
                  padding: '14px 32px',
                  minHeight: '56px',
                  minWidth: '160px',
                  backgroundColor: colors.primary,
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '18px',
                  fontWeight: '600',
                  transition: 'all 0.2s ease',
                  boxShadow: '0 4px 8px rgba(0,178,227,0.3)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'translateY(-2px)'
                  e.currentTarget.style.boxShadow = '0 6px 12px rgba(0,178,227,0.4)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)'
                  e.currentTarget.style.boxShadow = '0 4px 8px rgba(0,178,227,0.3)'
                }}
              >
                Save Changes
              </button>
            </div>
          </div>

          {/* Virtual Keyboard for Edit Dialog - Always visible when active */}
          {editActiveInputField && (
            <DialogVirtualKeyboard
              onKeyPress={handleEditVirtualKeyPress}
              onBackspace={handleEditVirtualBackspace}
              onClear={handleEditVirtualClear}
              onEnter={handleEditVirtualEnter}
              onClose={handleCloseEditKeyboard}
              activeFieldLabel={editActiveInputField === 'id_number' ? 'ID Number' : 'Password'}
              numericOnly={editActiveInputField === 'id_number'}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete User Dialog */}
      {showDeleteDialog && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2000,
          }}

        >
          <div
            style={{
              backgroundColor: colors.white,
              borderRadius: '8px',
              padding: '30px',
              minWidth: '500px',
              maxWidth: '90vw',
              border: `2px solid ${colors.error || '#DC3545'}`,
              position: 'relative',
              zIndex: 2001,
              pointerEvents: 'auto',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              style={{
                fontSize: '20px',
                fontWeight: 'bold',
                marginBottom: '20px',
                color: colors.error || '#DC3545',
              }}
            >
              ⚠️ Warning: Delete User
            </h3>

            <div style={{ marginBottom: '30px' }}>
              <p style={{ color: colors.text, marginBottom: '10px', fontSize: '16px', lineHeight: '1.6', fontWeight: '500' }}>
                Are you <strong>ABSOLUTELY SURE</strong> you want to delete user <strong>{selectedUser?.username}</strong>?
              </p>
              <p style={{ color: colors.textSecondary, fontSize: '14px', lineHeight: '1.5' }}>
                This action cannot be undone and will permanently remove this user and all associated data.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', position: 'relative', zIndex: 1 }}>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setShowDeleteDialog(false)
                }}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.grey,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  position: 'relative',
                  zIndex: 10,
                  touchAction: 'manipulation',
                }}
              >
                Cancel
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  handleDeleteUser()
                }}
                style={{
                  padding: '10px 20px',
                  backgroundColor: colors.error || '#DC3545',
                  color: 'white',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  position: 'relative',
                  zIndex: 10,
                  touchAction: 'manipulation',
                }}
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
