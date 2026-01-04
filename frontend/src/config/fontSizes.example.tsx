/**
 * Font Size Usage Examples
 * 
 * This file demonstrates how to use the font size configuration
 * in different scenarios. This is for reference only.
 */

import { fontSize, getFontSize, getFontSizeWithLineHeight } from './fontSizes'

// ============================================
// Example 1: Using Tailwind Classes (Preferred)
// ============================================

export function ExampleTailwind() {
  return (
    <div>
      <h1 className="text-h1">Page Title</h1>
      <h2 className="text-h2">Section Heading</h2>
      <p className="text-body">Standard body text</p>
      <p className="text-bodySmall">Small body text</p>
      <button className="text-button">Click Me</button>
    </div>
  )
}

// ============================================
// Example 2: Using Inline Styles with Config
// ============================================

export function ExampleInlineStyles() {
  return (
    <div>
      {/* Direct access */}
      <div style={{ fontSize: fontSize.body.px }}>
        Body text
      </div>
      
      {/* With helper function */}
      <div style={{ fontSize: getFontSize('body').px }}>
        Body text
      </div>
      
      {/* With line height and font weight */}
      <div style={getFontSizeWithLineHeight('body')}>
        Body text with full styling
      </div>
      
      {/* Using rem for responsive design */}
      <div style={{ fontSize: fontSize.body.rem }}>
        Responsive body text
      </div>
    </div>
  )
}

// ============================================
// Example 3: Dynamic Font Sizes
// ============================================

export function ExampleDynamic({ size }: { size: keyof typeof fontSize }) {
  const sizeConfig = fontSize[size]
  
  return (
    <div style={{
      fontSize: sizeConfig.px,
      lineHeight: sizeConfig.lineHeight,
      fontWeight: sizeConfig.fontWeight,
    }}>
      Dynamic text size
    </div>
  )
}

// ============================================
// Example 4: Button with Font Size
// ============================================

export function ExampleButton() {
  return (
    <button
      style={getFontSizeWithLineHeight('buttonXLarge')}
      className="bg-primary text-white px-6 py-3 rounded-lg"
    >
      Large Button
    </button>
  )
}

// ============================================
// Example 5: Table with Font Sizes
// ============================================

export function ExampleTable() {
  return (
    <table>
      <thead>
        <tr>
          <th style={getFontSizeWithLineHeight('tableHeader')}>
            Header
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style={getFontSizeWithLineHeight('table')}>
            Table cell
          </td>
        </tr>
        <tr>
          <td style={getFontSizeWithLineHeight('tableSmall')}>
            Small table cell
          </td>
        </tr>
      </tbody>
    </table>
  )
}

// ============================================
// Example 6: Status Message
// ============================================

export function ExampleStatus() {
  return (
    <div>
      <div style={getFontSizeWithLineHeight('statusTitle')}>
        Status Title
      </div>
      <div style={getFontSizeWithLineHeight('status')}>
        Status message text
      </div>
    </div>
  )
}

// ============================================
// Example 7: Responsive Design with Rem
// ============================================

export function ExampleResponsive() {
  return (
    <div>
      {/* This scales with browser font size settings */}
      <p style={{ fontSize: fontSize.body.rem }}>
        Responsive text that respects user preferences
      </p>
    </div>
  )
}

// ============================================
// Example 8: Error Highlight Component
// ============================================

export function ExampleErrorHighlight() {
  return (
    <div className="error-highlight">
      <div style={getFontSizeWithLineHeight('errorTitle')}>
        Error Title
      </div>
      <div style={getFontSizeWithLineHeight('errorMessage')}>
        Error message details
      </div>
      <button style={getFontSizeWithLineHeight('errorAction')}>
        Action
      </button>
    </div>
  )
}

// ============================================
// Example 9: Using Categories
// ============================================

import { fontSizeCategories } from './fontSizes'

export function ExampleCategories() {
  return (
    <div>
      <h1 style={{ fontSize: fontSizeCategories.headings.h1.px }}>
        Heading from category
      </h1>
      <p style={{ fontSize: fontSizeCategories.body.bodySmall.px }}>
        Body text from category
      </p>
      <button style={{ fontSize: fontSizeCategories.buttons.button.px }}>
        Button from category
      </button>
    </div>
  )
}

