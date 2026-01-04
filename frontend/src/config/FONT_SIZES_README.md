# Font Size Configuration Guide

## Overview

All font sizes for the UI are centrally managed in `fontSizes.ts`. This ensures consistency across the entire application and makes it easy to update font sizes globally.

## Location

**Config File:** `frontend/src/config/fontSizes.ts`

## Usage

### 1. Using Tailwind Classes (Recommended)

The font sizes are available as Tailwind utility classes:

```tsx
// Headings
<h1 className="text-h1">Page Title</h1>
<h2 className="text-h2">Section Heading</h2>
<h3 className="text-h3">Subsection Heading</h3>
<h4 className="text-h4">Minor Heading</h4>

// Body text
<p className="text-body">Standard body text</p>
<p className="text-bodyLarge">Large body text</p>
<p className="text-bodySmall">Small body text</p>

// Buttons
<button className="text-button">Button</button>
<button className="text-buttonLarge">Large Button</button>
<button className="text-buttonXLarge">Extra Large Button</button>
<button className="text-buttonSmall">Small Button</button>

// Tables
<td className="text-table">Table cell</td>
<th className="text-tableHeader">Table header</th>
<td className="text-tableSmall">Small table cell</td>

// Special cases
<div className="text-keypad">Keypad button</div>
<div className="text-status">Status message</div>
<div className="text-statusTitle">Status title</div>
```

### 2. Using Inline Styles (When Needed)

For cases where you need inline styles, import and use the config:

```tsx
import { fontSize, getFontSize, getFontSizeWithLineHeight } from '../config/fontSizes'

// Option 1: Direct access
<div style={{ fontSize: fontSize.body.px }}>
  Body text
</div>

// Option 2: Using helper function
<div style={{ fontSize: getFontSize('body').px }}>
  Body text
</div>

// Option 3: With line height and font weight
<div style={getFontSizeWithLineHeight('body')}>
  Body text with line height
</div>

// Using rem values (better for responsive design)
<div style={{ fontSize: fontSize.body.rem }}>
  Body text (rem)
</div>
```

### 3. Using Rem Values (Recommended for Responsive)

Rem values scale better with user preferences:

```tsx
import { fontSize } from '../config/fontSizes'

<div style={{ fontSize: fontSize.body.rem }}>
  This scales with browser font size settings
</div>
```

## Available Font Sizes

### Headings
- `h1` - 32px - Page titles
- `h2` - 24px - Section headings
- `h3` - 20px - Subsection headings
- `h4` - 18px - Minor headings

### Body Text
- `body` - 16px - Standard body text (default)
- `bodyLarge` - 18px - Large body text
- `bodySmall` - 14px - Small body text (most common)

### Small Text
- `xs` / `minimum` - 12px - Minimum readable size (use sparingly)

### Display
- `display` - 28px - Large display text
- `displayLarge` - 32px - Extra large display

### Buttons
- `button` - 16px - Standard button
- `buttonLarge` - 18px - Large button
- `buttonXLarge` - 20px - Extra large button
- `buttonSmall` - 14px - Small button

### Special Use Cases
- `keypad` - 24px - Numeric keypad buttons
- `iconLarge` - 44px - Large icons (error alerts)
- `gaugeLabel` - 12px - Gauge labels (minimum accessible)
- `gaugeChip` - 12px - Gauge chip labels
- `table` - 14px - Table cell text
- `tableHeader` - 14px - Table header text
- `tableSmall` - 12px - Small table text
- `status` - 14px - Status messages
- `statusTitle` - 20px - Status titles
- `errorTitle` - 20px - Error alert titles
- `errorMessage` - 16px - Error alert messages
- `errorAction` - 12px - Error alert action buttons

## Migration Guide

### Before (Hardcoded)
```tsx
<div style={{ fontSize: '14px' }}>
  Label text
</div>
```

### After (Using Config)
```tsx
// Option 1: Tailwind class (preferred)
<div className="text-bodySmall">
  Label text
</div>

// Option 2: Inline style with config
<div style={{ fontSize: fontSize.bodySmall.px }}>
  Label text
</div>
```

## Best Practices

1. **Prefer Tailwind Classes**: Use `text-*` classes when possible for better performance and consistency
2. **Use Rem for Responsive**: When using inline styles, prefer `.rem` values over `.px`
3. **Follow Semantic Naming**: Use `text-bodySmall` for labels, not `text-xs`
4. **Accessibility**: Never use sizes smaller than 12px (minimum token)
5. **Consistency**: Always reference the config, never hardcode font sizes

## Updating Font Sizes

To change a font size globally:

1. Open `frontend/src/config/fontSizes.ts`
2. Update the pixel value in the relevant token
3. The rem value is automatically calculated
4. All components using that token will update automatically

Example:
```typescript
bodySmall: {
  px: '15px',  // Changed from 14px
  rem: pxToRem(15),  // Automatically calculated
  // ...
}
```

## TypeScript Support

The config is fully typed:

```typescript
import type { FontSizeKey } from '../config/fontSizes'

function getTextSize(key: FontSizeKey) {
  return fontSize[key]
}
```

## Categories

Font sizes are also organized by category for easier browsing:

```typescript
import { fontSizeCategories } from '../config/fontSizes'

// Access by category
fontSizeCategories.headings.h1
fontSizeCategories.body.bodySmall
fontSizeCategories.buttons.button
```

## Integration with Tailwind

The font sizes are automatically available in Tailwind via `tailwind.config.ts`. The config imports `tailwindFontSizes` which provides all sizes in Tailwind's expected format.

## Accessibility Notes

- **Minimum Size**: 12px is the minimum recommended size (WCAG 2.1 Level AA)
- **Preferred Size**: 14px+ for body text provides better readability
- **Touch Targets**: Font sizes in buttons should be at least 14px for touch interfaces
- **Line Height**: All tokens include appropriate line heights for readability

