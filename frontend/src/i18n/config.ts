import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'

import enTranslations from './locales/en.json'
import frTranslations from './locales/fr.json'

const resources = {
  en: {
    translation: enTranslations,
  },
  fr: {
    translation: frTranslations,
  },
}

// Get saved language preference from localStorage
const getSavedLanguage = (): string => {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('i18nextLng')
    if (saved && (saved === 'en' || saved === 'fr')) {
      return saved
    }
  }
  return 'en' // Default to English
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: 'en',
    lng: getSavedLanguage(),
    supportedLngs: ['en', 'fr'],
    
    interpolation: {
      escapeValue: false, // React already escapes values
    },
    
    detection: {
      // Order of detection methods
      order: ['localStorage', 'navigator'],
      // Keys to look language up from
      lookupLocalStorage: 'i18nextLng',
      // Cache user language preference
      caches: ['localStorage'],
    },
    
    react: {
      useSuspense: false, // Disable suspense for better compatibility
    },
  })

export default i18n

