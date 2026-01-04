import { useState, useRef, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, User, Lock, LogIn, AlertCircle } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import VirtualKeyboard from './VirtualKeyboard'
import Header from '../ui/Header'
import { colors } from '../../lib/colors'

// Constants
const MAX_USERNAME_LENGTH = 100
const MAX_PASSWORD_LENGTH = 255
const MIN_PASSWORD_LENGTH = 1

// Validation helpers - will be moved inside component to use translations

export default function LoginView() {
  const { t } = useTranslation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [activeField, setActiveField] = useState<'username' | 'password' | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  
  const usernameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const blurTimeoutRef = useRef<number | null>(null)
  const submitAttemptRef = useRef<number>(0)

  const { login } = useAuth()
  const navigate = useNavigate()

  // Validation helpers with translations
  const validateUsername = useCallback((username: string): string | null => {
    const trimmed = username.trim()
    if (!trimmed) {
      return t('login.usernameRequired')
    }
    if (trimmed.length > MAX_USERNAME_LENGTH) {
      return t('login.usernameTooLong')
    }
    return null
  }, [t])

  const validatePassword = useCallback((password: string): string | null => {
    const trimmed = password.trim()
    if (!trimmed) {
      return t('login.passwordRequired')
    }
    if (trimmed.length < MIN_PASSWORD_LENGTH) {
      return t('login.passwordEmpty')
    }
    if (trimmed.length > MAX_PASSWORD_LENGTH) {
      return t('login.passwordTooLong')
    }
    return null
  }, [t])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (blurTimeoutRef.current !== null) {
        clearTimeout(blurTimeoutRef.current)
      }
    }
  }, [])

  // Prevent double submission
  const submitLogin = useCallback(async () => {
    // Prevent multiple simultaneous submissions
    if (isSubmitting || isLoading) {
      return
    }

    setError(null)
    setIsLoading(true)
    setIsSubmitting(true)
    submitAttemptRef.current += 1
    const currentAttempt = submitAttemptRef.current

    try {
      // Trim whitespace from inputs
      const trimmedUsername = username.trim()
      const trimmedPassword = password.trim()
      
      // Validate username
      const usernameError = validateUsername(trimmedUsername)
      if (usernameError) {
        setError(usernameError)
        setIsLoading(false)
        setIsSubmitting(false)
        setActiveField('username')
        // Use setTimeout to ensure focus happens after state update
        setTimeout(() => {
          usernameRef.current?.focus()
        }, 0)
        return
      }
      
      // Validate password
      const passwordError = validatePassword(trimmedPassword)
      if (passwordError) {
        setError(passwordError)
        setIsLoading(false)
        setIsSubmitting(false)
        setActiveField('password')
        setTimeout(() => {
          passwordRef.current?.focus()
        }, 0)
        return
      }
      
      // Attempt login
      await login({ username: trimmedUsername, password: trimmedPassword })
      
      // Check if this is still the current attempt (prevent race conditions)
      if (currentAttempt !== submitAttemptRef.current) {
        return
      }
      
      // Clear fields on successful login
      setUsername('')
      setPassword('')
      setError(null)
      
      // Navigate to home page
      navigate('/', { replace: true })
    } catch (err) {
      // Check if this is still the current attempt
      if (currentAttempt !== submitAttemptRef.current) {
        return
      }

      // Extract error message
      let errorMessage = t('login.invalidCredentials')
      if (err instanceof Error) {
        errorMessage = err.message || errorMessage
      } else if (typeof err === 'string') {
        errorMessage = err
      }

      setError(errorMessage)
      
      // Clear password for security, but keep username for better UX
      setPassword('')
      setActiveField('username')
      
      // Focus username field after error
      setTimeout(() => {
        usernameRef.current?.focus()
        usernameRef.current?.select() // Select username for easy retry
      }, 0)
    } finally {
      // Only reset loading state if this is still the current attempt
      if (currentAttempt === submitAttemptRef.current) {
        setIsLoading(false)
        setIsSubmitting(false)
      }
    }
  }, [username, password, login, navigate, isSubmitting, isLoading, validateUsername, validatePassword, t])

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    await submitLogin()
  }, [submitLogin])

  const handleKeyPress = useCallback((key: string) => {
    // Prevent input during loading
    if (isLoading) {
      return
    }

    if (activeField === 'username') {
      // Enforce max length
      setUsername(prev => {
        const newValue = prev + key
        return newValue.length <= MAX_USERNAME_LENGTH ? newValue : prev
      })
    } else if (activeField === 'password') {
      // Enforce max length
      setPassword(prev => {
        const newValue = prev + key
        return newValue.length <= MAX_PASSWORD_LENGTH ? newValue : prev
      })
    }
  }, [activeField, isLoading])

  const handleBackspace = useCallback(() => {
    if (isLoading) {
      return
    }

    if (activeField === 'username') {
      setUsername(prev => prev.slice(0, -1))
    } else if (activeField === 'password') {
      setPassword(prev => prev.slice(0, -1))
    }
  }, [activeField, isLoading])

  const handleClear = useCallback(() => {
    if (isLoading) {
      return
    }

    if (activeField === 'username') {
      setUsername('')
      setError(null)
    } else if (activeField === 'password') {
      setPassword('')
      setError(null)
    }
  }, [activeField, isLoading])

  const handleFieldFocus = useCallback((field: 'username' | 'password') => {
    setActiveField(field)
    setError(null) // Clear error when field receives focus
  }, [])

  const handleFieldBlur = useCallback((e: React.FocusEvent<HTMLInputElement>) => {
    // Clear any existing timeout
    if (blurTimeoutRef.current !== null) {
      clearTimeout(blurTimeoutRef.current)
    }

    // Don't clear active field if focus is moving to another input field or toggle button
    const relatedTarget = e.relatedTarget as HTMLElement
    if (relatedTarget && (
      relatedTarget.id === 'username' || 
      relatedTarget.id === 'password' ||
      relatedTarget.id === 'password-toggle' ||
      relatedTarget.closest('.keyboard-container')
    )) {
      return
    }
    
    // Delay to allow keyboard button clicks to register
    blurTimeoutRef.current = window.setTimeout(() => {
      // Check if either input is still focused
      if (document.activeElement?.id !== 'username' && document.activeElement?.id !== 'password') {
        setActiveField(null)
      }
    }, 300)
  }, [])

  const handleKeyboardEnter = useCallback(async () => {
    if (isLoading) {
      return
    }

    // Move to next field or submit
    if (activeField === 'username') {
      // Move cursor to password field
      passwordRef.current?.focus()
      setActiveField('password')
    } else if (activeField === 'password') {
      // Submit the form
      await submitLogin()
    } else {
      // If no field is active, focus username
      usernameRef.current?.focus()
      setActiveField('username')
    }
  }, [activeField, isLoading, submitLogin])

  const handleUsernameKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      // Move to password field
      passwordRef.current?.focus()
      setActiveField('password')
    } else if (e.key === 'Escape') {
      // Clear field on Escape
      setUsername('')
      setError(null)
    }
  }, [])

  const handlePasswordKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      // Submit the form
      if (!isLoading && !isSubmitting) {
        submitLogin()
      }
    } else if (e.key === 'Escape') {
      // Clear field on Escape
      setPassword('')
      setError(null)
    }
  }, [isLoading, isSubmitting, submitLogin])

  const togglePasswordVisibility = useCallback(() => {
    if (isLoading) {
      return
    }
    setShowPassword(prev => !prev)
  }, [isLoading])

  // Handle username input change with validation
  const handleUsernameChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    // Enforce max length
    if (value.length <= MAX_USERNAME_LENGTH) {
      setUsername(value)
      // Clear error when user starts typing
      if (error && error.includes('username')) {
        setError(null)
      }
    }
  }, [error])

  // Handle password input change with validation
  const handlePasswordChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    // Enforce max length
    if (value.length <= MAX_PASSWORD_LENGTH) {
      setPassword(value)
      // Clear error when user starts typing
      if (error && error.includes('password')) {
        setError(null)
      }
    }
  }, [error])

  return (
    <div style={{ minHeight: '100vh', height: '100vh', backgroundColor: colors.background, overflow: 'hidden', touchAction: 'pan-x pan-y' }}>
      <Header />
      <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '30px', height: 'calc(100vh - 160px)', overflow: 'hidden', backgroundColor: colors.background, touchAction: 'pan-x pan-y' }}>
        {/* Login Card Section */}
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-start', flex: '0 0 auto' }}>
          <div
            style={{
              width: '500px',
              backgroundColor: colors.white,
              borderRadius: '12px',
              padding: '24px',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
              border: `2px solid ${colors.border}`,
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Header Section - Centered */}
            <div style={{ textAlign: 'center', marginBottom: '28px' }}>
              {/* Login Icon */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '60px',
                  height: '60px',
                  borderRadius: '50%',
                  background: `linear-gradient(135deg, ${colors.primary} 0%, ${colors.primaryDark} 100%)`,
                  boxShadow: '0 4px 12px rgba(0, 178, 227, 0.3)',
                  marginBottom: '12px',
                }}
              >
                <Lock style={{ width: '30px', height: '30px', color: colors.white }} aria-hidden="true" />
              </div>
              {/* Title Section */}
              <h1 style={{ fontSize: '24px', fontWeight: 'bold', color: colors.text, margin: 0 }}>{t('login.title')}</h1>
            </div>
            
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} noValidate>
              {/* Username Field */}
              <div>
                <label htmlFor="username" style={{ display: 'block', marginBottom: '8px', fontSize: '13px', fontWeight: '600', color: colors.text }}>
                  {t('login.username')}
                </label>
                <div style={{ position: 'relative' }}>
                  <div
                    style={{
                      position: 'absolute',
                      left: '16px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: activeField === 'username' ? colors.primary : `${colors.primary}80`,
                      transition: 'color 0.2s',
                      pointerEvents: 'none',
                    }}
                  >
                    <User style={{ width: '20px', height: '20px' }} aria-hidden="true" />
                  </div>
                  <input
                    ref={usernameRef}
                    id="username"
                    type="text"
                    value={username}
                    onChange={handleUsernameChange}
                    onFocus={() => handleFieldFocus('username')}
                    onBlur={handleFieldBlur}
                    onKeyDown={handleUsernameKeyDown}
                    style={{
                      width: '100%',
                      paddingLeft: '48px',
                      paddingRight: '16px',
                      paddingTop: '10px',
                      paddingBottom: '10px',
                      fontSize: '18px',
                      borderRadius: '8px',
                      border: `2px solid ${error && error.includes('username') ? colors.error : activeField === 'username' ? colors.primary : colors.primary}40`,
                      backgroundColor: colors.white,
                      color: colors.text,
                      transition: 'all 0.2s',
                      boxShadow: activeField === 'username' ? `0 0 0 3px ${colors.primary}20` : 'none',
                      outline: 'none',
                      minHeight: '42px',
                      touchAction: 'manipulation',
                    }}
                    required
                    autoFocus
                    autoComplete="username"
                    inputMode="none"
                    placeholder={t('login.username')}
                    disabled={isLoading}
                    aria-label={t('login.username')}
                    aria-required="true"
                    aria-invalid={error && error.includes('username') ? 'true' : 'false'}
                    aria-describedby={error && error.includes('username') ? 'username-error' : undefined}
                    maxLength={MAX_USERNAME_LENGTH}
                  />
                </div>
              </div>

              {/* Password Field */}
              <div>
                <label htmlFor="password" style={{ display: 'block', marginBottom: '8px', fontSize: '13px', fontWeight: '600', color: colors.text }}>
                  {t('login.password')}
                </label>
                <div style={{ position: 'relative' }}>
                  <div
                    style={{
                      position: 'absolute',
                      left: '16px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: activeField === 'password' ? colors.primary : `${colors.primary}80`,
                      transition: 'color 0.2s',
                      pointerEvents: 'none',
                    }}
                  >
                    <Lock style={{ width: '20px', height: '20px' }} aria-hidden="true" />
                  </div>
                  <input
                    ref={passwordRef}
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={handlePasswordChange}
                    onFocus={() => handleFieldFocus('password')}
                    onBlur={handleFieldBlur}
                    onKeyDown={handlePasswordKeyDown}
                    style={{
                      width: '100%',
                      paddingLeft: '48px',
                      paddingRight: '56px',
                      paddingTop: '10px',
                      paddingBottom: '10px',
                      fontSize: '18px',
                      borderRadius: '8px',
                      border: `2px solid ${error && error.includes('password') ? colors.error : activeField === 'password' ? colors.primary : colors.primary}40`,
                      backgroundColor: colors.white,
                      color: colors.text,
                      transition: 'all 0.2s',
                      boxShadow: activeField === 'password' ? `0 0 0 3px ${colors.primary}20` : 'none',
                      outline: 'none',
                      minHeight: '42px',
                      touchAction: 'manipulation',
                    }}
                    required
                    autoComplete="current-password"
                    inputMode="none"
                    placeholder={t('login.password')}
                    disabled={isLoading}
                    aria-label={t('login.password')}
                    aria-required="true"
                    aria-invalid={error && error.includes('password') ? 'true' : 'false'}
                    aria-describedby={error && error.includes('password') ? 'password-error' : undefined}
                    maxLength={MAX_PASSWORD_LENGTH}
                  />
                  <button
                    id="password-toggle"
                    type="button"
                    onClick={togglePasswordVisibility}
                    onTouchEnd={(e) => {
                      e.preventDefault()
                      if (!isLoading) {
                        togglePasswordVisibility()
                      }
                    }}
                    style={{
                      position: 'absolute',
                      right: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      padding: '8px',
                      backgroundColor: 'transparent',
                      border: 'none',
                      borderRadius: '8px',
                      cursor: isLoading ? 'not-allowed' : 'pointer',
                      touchAction: 'manipulation',
                      WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
                      userSelect: 'none',
                      opacity: isLoading ? 0.5 : 1,
                      transition: 'all 0.2s',
                    }}
                    aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                    disabled={isLoading}
                  >
                    {showPassword ? (
                      <EyeOff style={{ width: '20px', height: '20px', color: colors.textSecondary }} aria-hidden="true" />
                    ) : (
                      <Eye style={{ width: '20px', height: '20px', color: colors.textSecondary }} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {/* Error Message */}
              {error && (
                <div
                  id="login-error"
                  role="alert"
                  aria-live="polite"
                  style={{
                    backgroundColor: colors.errorBg,
                    border: `2px solid ${colors.error}40`,
                    color: colors.error,
                    padding: '12px 16px',
                    borderRadius: '8px',
                    boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <AlertCircle style={{ width: '20px', height: '20px', flexShrink: 0 }} aria-hidden="true" />
                  <span style={{ fontWeight: '500', fontSize: '14px' }}>{error}</span>
                </div>
              )}

              {/* Login Button */}
              <button
                type="submit"
                disabled={isLoading || isSubmitting}
                onTouchEnd={(e) => {
                  if (!isLoading && !isSubmitting) {
                    e.preventDefault()
                    submitLogin()
                  }
                }}
                  style={{
                    width: '100%',
                    padding: '12px 20px',
                    fontSize: '18px',
                    fontWeight: '600',
                    color: colors.white,
                    background: `linear-gradient(135deg, ${colors.primary} 0%, ${colors.primaryDark} 100%)`,
                    border: 'none',
                    borderRadius: '8px',
                    cursor: isLoading || isSubmitting ? 'not-allowed' : 'pointer',
                    boxShadow: '0 4px 12px rgba(0, 178, 227, 0.3)',
                    transition: 'all 0.2s',
                    opacity: isLoading || isSubmitting ? 0.5 : 1,
                    touchAction: 'manipulation',
                    WebkitTapHighlightColor: 'rgba(0, 0, 0, 0.1)',
                    userSelect: 'none',
                    minHeight: '42px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px',
                  }}
                aria-label={isLoading ? t('login.loggingIn') : t('login.loginButton')}
                aria-busy={isLoading}
              >
                {isLoading ? (
                  <>
                    <svg
                      style={{
                        width: '20px',
                        height: '20px',
                        animation: 'spin 1s linear infinite',
                      }}
                      xmlns="http://www.w3.org/2000/svg"
                      fill="none"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <circle
                        style={{ opacity: 0.25 }}
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      ></circle>
                      <path
                        style={{ opacity: 0.75 }}
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                      ></path>
                    </svg>
                    <span>{t('login.loggingIn')}</span>
                  </>
                ) : (
                  <>
                    <LogIn style={{ width: '20px', height: '20px' }} aria-hidden="true" />
                    <span>{t('login.loginButton')}</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Virtual Keyboard - Integrated into page */}
        <div style={{ flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' as any }}>
          <VirtualKeyboard
            onKeyPress={handleKeyPress}
            onBackspace={handleBackspace}
            onClear={handleClear}
            onEnter={handleKeyboardEnter}
          />
        </div>
      </div>
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  )
}
