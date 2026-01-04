import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Globe } from 'lucide-react'
import { colors } from '../../lib/colors'

// UK Flag Icon Component
const UKFlagIcon = ({ size = 20 }: { size?: number }) => (
  <svg
    width={size}
    height={size * 0.6}
    viewBox="0 0 30 18"
    style={{ borderRadius: '2px', border: `1px solid ${colors.border}` }}
  >
    {/* Blue background */}
    <rect width="30" height="18" fill="#012169" />
    {/* White diagonal stripes */}
    <path d="M0 0 L30 18 M30 0 L0 18" stroke="#FFFFFF" strokeWidth="3" />
    {/* Red diagonal stripes */}
    <path d="M0 0 L30 18 M30 0 L0 18" stroke="#C8102E" strokeWidth="2" />
    {/* White horizontal stripe */}
    <rect x="0" y="7.5" width="30" height="3" fill="#FFFFFF" />
    {/* Red horizontal stripe */}
    <rect x="0" y="8.5" width="30" height="1" fill="#C8102E" />
    {/* White vertical stripe */}
    <rect x="13.5" y="0" width="3" height="18" fill="#FFFFFF" />
    {/* Red vertical stripe */}
    <rect x="14.5" y="0" width="1" height="18" fill="#C8102E" />
  </svg>
)

// French Flag Icon Component
const FrenchFlagIcon = ({ size = 20 }: { size?: number }) => (
  <svg
    width={size}
    height={size * 0.6}
    viewBox="0 0 30 18"
    style={{ borderRadius: '2px', border: `1px solid ${colors.border}` }}
  >
    {/* Blue stripe */}
    <rect x="0" y="0" width="10" height="18" fill="#002654" />
    {/* White stripe */}
    <rect x="10" y="0" width="10" height="18" fill="#FFFFFF" />
    {/* Red stripe */}
    <rect x="20" y="0" width="10" height="18" fill="#ED2939" />
  </svg>
)

interface Language {
  code: string
  name: string
  nativeName: string
  flagIcon: React.ReactNode
}

export default function LanguageSelector() {
  const { i18n, t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  const languages: Language[] = [
    { code: 'en', name: 'English', nativeName: 'English', flagIcon: <UKFlagIcon size={20} /> },
    { code: 'fr', name: 'French', nativeName: 'Français', flagIcon: <FrenchFlagIcon size={20} /> },
  ]

  const currentLanguage = languages.find(lang => lang.code === i18n.language) || languages[0]

  const changeLanguage = (langCode: string) => {
    i18n.changeLanguage(langCode)
    setIsOpen(false)
    // Save to localStorage (handled by i18next-browser-languagedetector)
    localStorage.setItem('i18nextLng', langCode)
  }

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  return (
    <div ref={dropdownRef} style={{ position: 'relative' }}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '8px 12px',
          backgroundColor: isOpen ? colors.primary : 'transparent',
          color: isOpen ? colors.white : colors.text,
          border: `1px solid ${isOpen ? colors.primary : colors.border}`,
          borderRadius: '6px',
          cursor: 'pointer',
          fontSize: '14px',
          transition: 'all 0.2s',
          fontFamily: 'inherit',
        }}
        onMouseEnter={(e) => {
          if (!isOpen) {
            e.currentTarget.style.backgroundColor = colors.grey
            e.currentTarget.style.borderColor = colors.primary
          }
        }}
        onMouseLeave={(e) => {
          if (!isOpen) {
            e.currentTarget.style.backgroundColor = 'transparent'
            e.currentTarget.style.borderColor = colors.border
          }
        }}
        aria-label={t('language.selectLanguage')}
        aria-expanded={isOpen}
        aria-haspopup="true"
      >
        <Globe size={16} />
        <span style={{ display: 'flex', alignItems: 'center', marginRight: '4px' }}>
          {currentLanguage.flagIcon}
        </span>
        <span>{currentLanguage.nativeName}</span>
      </button>

      {isOpen && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            marginTop: '4px',
            backgroundColor: colors.white,
            border: `1px solid ${colors.border}`,
            borderRadius: '6px',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
            zIndex: 1000,
            minWidth: '150px',
            overflow: 'hidden',
          }}
        >
          {languages.map((lang) => (
            <button
              key={lang.code}
              onClick={() => changeLanguage(lang.code)}
              style={{
                width: '100%',
                padding: '10px 16px',
                textAlign: 'left',
                backgroundColor: i18n.language === lang.code ? colors.primary : 'transparent',
                color: i18n.language === lang.code ? colors.white : colors.text,
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                transition: 'background-color 0.2s',
                fontFamily: 'inherit',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
              onMouseEnter={(e) => {
                if (i18n.language !== lang.code) {
                  e.currentTarget.style.backgroundColor = colors.grey
                }
              }}
              onMouseLeave={(e) => {
                if (i18n.language !== lang.code) {
                  e.currentTarget.style.backgroundColor = 'transparent'
                }
              }}
            >
              {i18n.language === lang.code && (
                <span style={{ fontSize: '12px' }}>✓</span>
              )}
              <span style={{ display: 'flex', alignItems: 'center', marginRight: '8px' }}>
                {lang.flagIcon}
              </span>
              <span>{lang.nativeName}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

