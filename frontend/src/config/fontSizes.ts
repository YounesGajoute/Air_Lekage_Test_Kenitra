/**
 * Font Size Configuration
 * 
 * Centralized font size management for the entire UI.
 * All font sizes should reference these values to ensure consistency.
 * 
 * Usage:
 * - In Tailwind classes: Use the token names (e.g., text-h1, text-body)
 * - In inline styles: Import and use fontSize.* (e.g., fontSize.body)
 * - For rem values: Use fontSize.*Rem (e.g., fontSize.bodyRem)
 */

// Base font size for rem calculations (typically 16px)
const BASE_FONT_SIZE = 16

/**
 * Convert pixel value to rem
 */
const pxToRem = (px: number): string => {
  return `${px / BASE_FONT_SIZE}rem`
}

/**
 * Font Size Tokens
 * Organized by semantic meaning and usage
 */
export const fontSize = {
  // ============================================
  // HEADINGS
  // ============================================
  
  /** Page title / Main heading - 40px (increased from 32px) */
  h1: {
    px: '40px',
    rem: pxToRem(40),
    lineHeight: '1.2',
    fontWeight: '700',
  },
  
  /** Section heading - 30px (increased from 24px) */
  h2: {
    px: '30px',
    rem: pxToRem(30),
    lineHeight: '1.3',
    fontWeight: '600',
  },
  
  /** Subsection heading - 25px (increased from 20px) */
  h3: {
    px: '25px',
    rem: pxToRem(25),
    lineHeight: '1.4',
    fontWeight: '600',
  },
  
  /** Minor heading - 23px (increased from 18px) */
  h4: {
    px: '23px',
    rem: pxToRem(23),
    lineHeight: '1.4',
    fontWeight: '600',
  },
  
  // ============================================
  // BODY TEXT
  // ============================================
  
  /** Standard body text - 20px (increased from 16px) */
  body: {
    px: '20px',
    rem: pxToRem(20),
    lineHeight: '1.5',
    fontWeight: '400',
  },
  
  /** Large body text - 23px (increased from 18px) */
  bodyLarge: {
    px: '23px',
    rem: pxToRem(23),
    lineHeight: '1.5',
    fontWeight: '400',
  },
  
  /** Small body text - 18px (increased from 14px) */
  bodySmall: {
    px: '18px',
    rem: pxToRem(18),
    lineHeight: '1.5',
    fontWeight: '400',
  },
  
  // ============================================
  // SMALL TEXT / LABELS
  // ============================================
  
  /** Extra small text / Labels - 15px (increased from 12px) */
  xs: {
    px: '15px',
    rem: pxToRem(15),
    lineHeight: '1.4',
    fontWeight: '400',
  },
  
  /** Minimum readable size - 15px (increased from 12px) */
  minimum: {
    px: '15px',
    rem: pxToRem(15),
    lineHeight: '1.4',
    fontWeight: '400',
  },
  
  // ============================================
  // DISPLAY / LARGE TEXT
  // ============================================
  
  /** Large display text - 35px (increased from 28px) */
  display: {
    px: '35px',
    rem: pxToRem(35),
    lineHeight: '1.2',
    fontWeight: '700',
  },
  
  /** Extra large display - 40px (increased from 32px) */
  displayLarge: {
    px: '40px',
    rem: pxToRem(40),
    lineHeight: '1.2',
    fontWeight: '700',
  },
  
  // ============================================
  // BUTTONS / INTERACTIVE ELEMENTS
  // ============================================
  
  /** Button text - 20px (increased from 16px) */
  button: {
    px: '20px',
    rem: pxToRem(20),
    lineHeight: '1.5',
    fontWeight: '600',
  },
  
  /** Large button text - 23px (increased from 18px) */
  buttonLarge: {
    px: '23px',
    rem: pxToRem(23),
    lineHeight: '1.5',
    fontWeight: '600',
  },
  
  /** Extra large button text - 25px (increased from 20px) */
  buttonXLarge: {
    px: '25px',
    rem: pxToRem(25),
    lineHeight: '1.5',
    fontWeight: '700',
  },
  
  /** Small button text - 18px (increased from 14px) */
  buttonSmall: {
    px: '18px',
    rem: pxToRem(18),
    lineHeight: '1.5',
    fontWeight: '600',
  },
  
  // ============================================
  // SPECIAL USE CASES
  // ============================================
  
  /** Numeric keypad buttons - 30px (increased from 24px) */
  keypad: {
    px: '30px',
    rem: pxToRem(30),
    lineHeight: '1.2',
    fontWeight: '700',
  },
  
  /** Error/Alert icon size - 55px (increased from 44px) */
  iconLarge: {
    px: '55px',
    rem: pxToRem(55),
    lineHeight: '1',
    fontWeight: '700',
  },
  
  /** Gauge labels - 15px (increased from 12px) */
  gaugeLabel: {
    px: '15px',
    rem: pxToRem(15),
    lineHeight: '1.2',
    fontWeight: '600',
  },
  
  /** Gauge chip labels - 15px (increased from 12px) */
  gaugeChip: {
    px: '15px',
    rem: pxToRem(15),
    lineHeight: '1.2',
    fontWeight: '500',
  },
  
  /** Table cell text - 18px (increased from 14px) */
  table: {
    px: '18px',
    rem: pxToRem(18),
    lineHeight: '1.4',
    fontWeight: '400',
  },
  
  /** Table header text - 18px (increased from 14px) */
  tableHeader: {
    px: '18px',
    rem: pxToRem(18),
    lineHeight: '1.4',
    fontWeight: '600',
  },
  
  /** Table small text - 15px (increased from 12px) */
  tableSmall: {
    px: '15px',
    rem: pxToRem(15),
    lineHeight: '1.4',
    fontWeight: '400',
  },
  
  /** Status message text - 18px (increased from 14px) */
  status: {
    px: '18px',
    rem: pxToRem(18),
    lineHeight: '1.5',
    fontWeight: '500',
  },
  
  /** Status title text - 25px (increased from 20px) */
  statusTitle: {
    px: '25px',
    rem: pxToRem(25),
    lineHeight: '1.3',
    fontWeight: '700',
  },
  
  /** Error highlight title - 25px (increased from 20px) */
  errorTitle: {
    px: '25px',
    rem: pxToRem(25),
    lineHeight: '1.3',
    fontWeight: '800',
  },
  
  /** Error highlight message - 20px (increased from 16px) */
  errorMessage: {
    px: '20px',
    rem: pxToRem(20),
    lineHeight: '1.4',
    fontWeight: '500',
  },
  
  /** Error highlight action - 15px (increased from 12px) */
  errorAction: {
    px: '15px',
    rem: pxToRem(15),
    lineHeight: '1.4',
    fontWeight: '600',
  },
} as const

/**
 * Font Size Categories
 * Grouped by usage context for easier reference
 */
export const fontSizeCategories = {
  headings: {
    h1: fontSize.h1,
    h2: fontSize.h2,
    h3: fontSize.h3,
    h4: fontSize.h4,
  },
  body: {
    body: fontSize.body,
    bodyLarge: fontSize.bodyLarge,
    bodySmall: fontSize.bodySmall,
  },
  buttons: {
    button: fontSize.button,
    buttonLarge: fontSize.buttonLarge,
    buttonXLarge: fontSize.buttonXLarge,
    buttonSmall: fontSize.buttonSmall,
  },
  display: {
    display: fontSize.display,
    displayLarge: fontSize.displayLarge,
  },
  tables: {
    table: fontSize.table,
    tableHeader: fontSize.tableHeader,
    tableSmall: fontSize.tableSmall,
  },
  special: {
    keypad: fontSize.keypad,
    iconLarge: fontSize.iconLarge,
    gaugeLabel: fontSize.gaugeLabel,
    gaugeChip: fontSize.gaugeChip,
    status: fontSize.status,
    statusTitle: fontSize.statusTitle,
    errorTitle: fontSize.errorTitle,
    errorMessage: fontSize.errorMessage,
    errorAction: fontSize.errorAction,
  },
} as const

/**
 * Helper function to get font size as inline style object
 * Usage: style={{ fontSize: getFontSize('body').px }}
 */
export const getFontSize = (key: keyof typeof fontSize) => {
  return fontSize[key]
}

/**
 * Helper function to get font size with line height
 * Usage: style={getFontSizeWithLineHeight('body')}
 */
export const getFontSizeWithLineHeight = (key: keyof typeof fontSize) => {
  const size = fontSize[key]
  return {
    fontSize: size.px,
    lineHeight: size.lineHeight,
    fontWeight: size.fontWeight,
  }
}

/**
 * Type exports for TypeScript
 */
export type FontSizeKey = keyof typeof fontSize
export type FontSizeValue = typeof fontSize[FontSizeKey]

/**
 * Helper function to create Tailwind font size tuple
 * Ensures proper tuple typing for Tailwind config
 */
const createTailwindFontSize = (
  px: string,
  lineHeight: string,
  fontWeight: string
): [string, { lineHeight: string; fontWeight: string }] => {
  return [px, { lineHeight, fontWeight }]
}

/**
 * Tailwind-compatible font size configuration
 * This format is used in tailwind.config.ts
 * Uses tuple types to match Tailwind's expected format
 */
export const tailwindFontSizes = {
  // Headings
  h1: createTailwindFontSize(fontSize.h1.px, fontSize.h1.lineHeight, fontSize.h1.fontWeight),
  h2: createTailwindFontSize(fontSize.h2.px, fontSize.h2.lineHeight, fontSize.h2.fontWeight),
  h3: createTailwindFontSize(fontSize.h3.px, fontSize.h3.lineHeight, fontSize.h3.fontWeight),
  h4: createTailwindFontSize(fontSize.h4.px, fontSize.h4.lineHeight, fontSize.h4.fontWeight),
  
  // Body
  body: createTailwindFontSize(fontSize.body.px, fontSize.body.lineHeight, fontSize.body.fontWeight),
  bodyLarge: createTailwindFontSize(fontSize.bodyLarge.px, fontSize.bodyLarge.lineHeight, fontSize.bodyLarge.fontWeight),
  bodySmall: createTailwindFontSize(fontSize.bodySmall.px, fontSize.bodySmall.lineHeight, fontSize.bodySmall.fontWeight),
  
  // Small text
  xs: createTailwindFontSize(fontSize.xs.px, fontSize.xs.lineHeight, fontSize.xs.fontWeight),
  minimum: createTailwindFontSize(fontSize.minimum.px, fontSize.minimum.lineHeight, fontSize.minimum.fontWeight),
  
  // Display
  display: createTailwindFontSize(fontSize.display.px, fontSize.display.lineHeight, fontSize.display.fontWeight),
  displayLarge: createTailwindFontSize(fontSize.displayLarge.px, fontSize.displayLarge.lineHeight, fontSize.displayLarge.fontWeight),
  
  // Buttons
  button: createTailwindFontSize(fontSize.button.px, fontSize.button.lineHeight, fontSize.button.fontWeight),
  buttonLarge: createTailwindFontSize(fontSize.buttonLarge.px, fontSize.buttonLarge.lineHeight, fontSize.buttonLarge.fontWeight),
  buttonXLarge: createTailwindFontSize(fontSize.buttonXLarge.px, fontSize.buttonXLarge.lineHeight, fontSize.buttonXLarge.fontWeight),
  buttonSmall: createTailwindFontSize(fontSize.buttonSmall.px, fontSize.buttonSmall.lineHeight, fontSize.buttonSmall.fontWeight),
  
  // Special
  keypad: createTailwindFontSize(fontSize.keypad.px, fontSize.keypad.lineHeight, fontSize.keypad.fontWeight),
  iconLarge: createTailwindFontSize(fontSize.iconLarge.px, fontSize.iconLarge.lineHeight, fontSize.iconLarge.fontWeight),
  gaugeLabel: createTailwindFontSize(fontSize.gaugeLabel.px, fontSize.gaugeLabel.lineHeight, fontSize.gaugeLabel.fontWeight),
  gaugeChip: createTailwindFontSize(fontSize.gaugeChip.px, fontSize.gaugeChip.lineHeight, fontSize.gaugeChip.fontWeight),
  table: createTailwindFontSize(fontSize.table.px, fontSize.table.lineHeight, fontSize.table.fontWeight),
  tableHeader: createTailwindFontSize(fontSize.tableHeader.px, fontSize.tableHeader.lineHeight, fontSize.tableHeader.fontWeight),
  tableSmall: createTailwindFontSize(fontSize.tableSmall.px, fontSize.tableSmall.lineHeight, fontSize.tableSmall.fontWeight),
  status: createTailwindFontSize(fontSize.status.px, fontSize.status.lineHeight, fontSize.status.fontWeight),
  statusTitle: createTailwindFontSize(fontSize.statusTitle.px, fontSize.statusTitle.lineHeight, fontSize.statusTitle.fontWeight),
  errorTitle: createTailwindFontSize(fontSize.errorTitle.px, fontSize.errorTitle.lineHeight, fontSize.errorTitle.fontWeight),
  errorMessage: createTailwindFontSize(fontSize.errorMessage.px, fontSize.errorMessage.lineHeight, fontSize.errorMessage.fontWeight),
  errorAction: createTailwindFontSize(fontSize.errorAction.px, fontSize.errorAction.lineHeight, fontSize.errorAction.fontWeight),
} as const

