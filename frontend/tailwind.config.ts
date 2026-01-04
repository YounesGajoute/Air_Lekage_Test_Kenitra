import type { Config } from 'tailwindcss'
import { tailwindFontSizes } from './src/config/fontSizes'

const config: Config = {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Primary
        primary: {
          DEFAULT: '#00B2E3',
          dark: '#0891b2',
          light: '#E0F7FA',
        },
        // Status
        success: {
          DEFAULT: '#10b981',
          dark: '#059669',
        },
        error: {
          DEFAULT: '#ef4444',
          dark: '#dc2626',
        },
        warning: {
          DEFAULT: '#f59e0b',
          dark: '#d97706',
        },
        info: '#3b82f6',
        // Background
        background: '#f8fafc',
        surface: '#ffffff',
        surfaceElevated: '#f1f5f9',
        // Text
        textPrimary: '#1e293b',
        textSecondary: '#64748b',
        textTertiary: '#94a3b8',
        // Border
        border: '#e2e8f0',
        borderDark: '#cbd5e1',
        // Status backgrounds
        statusBg: '#e0f2f7',
        statusBorder: '#00B2E3',
        statusText: '#1e293b',
        // Test states
        idle: '#e2e8f0',
        filling: '#00B2E3',
        regulating: '#00B2E3',
        stabilizing: '#00B2E3',
        testing: '#00B2E3',
        emptying: '#f59e0b',
        complete: '#10b981',
      },
      // Font sizes from centralized config
      // All font sizes are managed in src/config/fontSizes.ts
      fontSize: tailwindFontSizes,
      spacing: {
        'touch': '50px',      // Minimum touch target
        'touch-lg': '60px',    // Preferred touch target
      },
      minHeight: {
        'touch': '50px',
        'touch-lg': '60px',
      },
      minWidth: {
        'touch': '50px',
        'touch-lg': '60px',
      },
    },
  },
  plugins: [],
}

export default config

