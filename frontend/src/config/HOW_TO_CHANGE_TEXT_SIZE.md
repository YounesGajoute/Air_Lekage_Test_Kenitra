# How to Change Text Size

Quick guide for changing text sizes in your components.

## 🎯 Quick Reference

### Method 1: Tailwind Classes (Easiest - Recommended)

Simply add a Tailwind class to your element:

```tsx
// Headings
<h1 className="text-h1">Large Title (32px)</h1>
<h2 className="text-h2">Section Heading (24px)</h2>
<h3 className="text-h3">Subsection (20px)</h3>
<h4 className="text-h4">Minor Heading (18px)</h4>

// Body Text
<p className="text-body">Standard text (16px)</p>
<p className="text-bodyLarge">Large text (18px)</p>
<p className="text-bodySmall">Small text (14px)</p>

// Buttons
<button className="text-button">Button (16px)</button>
<button className="text-buttonLarge">Large Button (18px)</button>
<button className="text-buttonXLarge">XL Button (20px)</button>
<button className="text-buttonSmall">Small Button (14px)</button>

// Tables
<td className="text-table">Table cell (14px)</td>
<th className="text-tableHeader">Table header (14px)</th>
<td className="text-tableSmall">Small cell (12px)</td>

// Special
<div className="text-status">Status (14px)</div>
<div className="text-statusTitle">Status Title (20px)</div>
<div className="text-keypad">Keypad (24px)</div>
```

### Method 2: Inline Styles with Config

Import the config and use it in inline styles:

```tsx
import { fontSize } from '../config/fontSizes'

// Using pixel values
<div style={{ fontSize: fontSize.body.px }}>
  Text with 16px
</div>

// Using rem values (better for responsive)
<div style={{ fontSize: fontSize.body.rem }}>
  Responsive text
</div>

// With helper function (includes line height & font weight)
import { getFontSizeWithLineHeight } from '../config/fontSizes'

<div style={getFontSizeWithLineHeight('body')}>
  Text with full styling
</div>
```

### Method 3: Change Globally in Config File

To change a font size for the entire application:

1. Open `frontend/src/config/fontSizes.ts`
2. Find the size you want to change (e.g., `bodySmall`)
3. Update the `px` value:

```typescript
bodySmall: {
  px: '15px',  // Changed from 14px
  rem: pxToRem(15),  // Automatically calculated
  lineHeight: '1.5',
  fontWeight: '400',
},
```

4. All components using `text-bodySmall` or `fontSize.bodySmall` will update automatically!

## 📋 Available Font Sizes

| Token | Size | Tailwind Class | Use Case |
|-------|------|----------------|----------|
| `h1` | 32px | `text-h1` | Page titles |
| `h2` | 24px | `text-h2` | Section headings |
| `h3` | 20px | `text-h3` | Subsection headings |
| `h4` | 18px | `text-h4` | Minor headings |
| `body` | 16px | `text-body` | Standard body text |
| `bodyLarge` | 18px | `text-bodyLarge` | Large body text |
| `bodySmall` | 14px | `text-bodySmall` | Small text, labels |
| `button` | 16px | `text-button` | Standard buttons |
| `buttonLarge` | 18px | `text-buttonLarge` | Large buttons |
| `buttonXLarge` | 20px | `text-buttonXLarge` | Extra large buttons |
| `buttonSmall` | 14px | `text-buttonSmall` | Small buttons |
| `table` | 14px | `text-table` | Table cells |
| `tableHeader` | 14px | `text-tableHeader` | Table headers |
| `tableSmall` | 12px | `text-tableSmall` | Small table text |
| `status` | 14px | `text-status` | Status messages |
| `statusTitle` | 20px | `text-statusTitle` | Status titles |
| `keypad` | 24px | `text-keypad` | Numeric keypad |
| `xs` / `minimum` | 12px | `text-xs` / `text-minimum` | Minimum readable |

## 🔄 Migration Examples

### Before (Hardcoded):
```tsx
<div style={{ fontSize: '14px' }}>Label</div>
<div style={{ fontSize: '16px', fontWeight: 'bold' }}>Title</div>
```

### After (Using Config):
```tsx
// Option 1: Tailwind class
<div className="text-bodySmall">Label</div>
<div className="text-h3 font-bold">Title</div>

// Option 2: Inline style with config
<div style={{ fontSize: fontSize.bodySmall.px }}>Label</div>
<div style={{ fontSize: fontSize.h3.px, fontWeight: 'bold' }}>Title</div>
```

## 💡 Common Use Cases

### Making Text Larger
```tsx
// Change from small to standard
<div className="text-bodySmall">  // 14px
// becomes
<div className="text-body">       // 16px

// Change from standard to large
<div className="text-body">       // 16px
// becomes
<div className="text-bodyLarge">  // 18px
```

### Making Text Smaller
```tsx
// Change from standard to small
<div className="text-body">       // 16px
// becomes
<div className="text-bodySmall">  // 14px
```

### Button Text Sizes
```tsx
// Small button
<button className="text-buttonSmall">Small</button>

// Standard button
<button className="text-button">Standard</button>

// Large button
<button className="text-buttonLarge">Large</button>

// Extra large button
<button className="text-buttonXLarge">XL</button>
```

### Headings
```tsx
// Main page title
<h1 className="text-h1">Main Title</h1>

// Section heading
<h2 className="text-h2">Section</h2>

// Subsection
<h3 className="text-h3">Subsection</h3>
```

## 🎨 Real-World Examples

### Example 1: Status Display
```tsx
// Before
<div style={{ fontSize: '20px', fontWeight: 'bold' }}>
  Status Title
</div>
<div style={{ fontSize: '14px' }}>
  Status message
</div>

// After
<div className="text-statusTitle font-bold">
  Status Title
</div>
<div className="text-status">
  Status message
</div>
```

### Example 2: Table Cell
```tsx
// Before
<td style={{ fontSize: '14px' }}>Data</td>

// After
<td className="text-table">Data</td>
```

### Example 3: Button
```tsx
// Before
<button style={{ fontSize: '20px', fontWeight: 'bold' }}>
  START
</button>

// After
<button className="text-buttonXLarge font-bold">
  START
</button>
```

## ⚙️ Advanced: Custom Sizes

If you need a size not in the config, you can:

1. **Add it to the config** (recommended for consistency):
   ```typescript
   // In fontSizes.ts
   customSize: {
     px: '22px',
     rem: pxToRem(22),
     lineHeight: '1.4',
     fontWeight: '500',
   },
   ```

2. **Use inline style** (temporary):
   ```tsx
   <div style={{ fontSize: '22px' }}>Custom size</div>
   ```

## 📝 Notes

- ✅ **Always prefer Tailwind classes** when possible
- ✅ **Use rem values** for better responsive design
- ✅ **Check the config file** to see all available sizes
- ❌ **Don't hardcode** font sizes - use the config
- ❌ **Don't use sizes smaller than 12px** (accessibility)

## 🔍 Finding What Size to Use

1. Check existing similar components
2. Look at the config file for semantic names
3. Use the size guide above
4. When in doubt, use `text-body` (16px) for body text

---

**Config File Location:** `frontend/src/config/fontSizes.ts`
**Full Documentation:** `frontend/src/config/FONT_SIZES_README.md`

