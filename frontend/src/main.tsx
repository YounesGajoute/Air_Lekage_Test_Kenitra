import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './styles/index.css'
// Initialize i18n early
import './i18n/config'

// Add error handlers - filter out DevTools internal errors
window.addEventListener('error', (event) => {
  // Ignore DevTools internal errors (harmless)
  if (event.filename && (
    event.filename.includes('devtools://') ||
    event.filename.includes('chrome-extension://') ||
    event.filename.includes('chrome://')
  )) {
    // Silently ignore DevTools errors
    return
  }
  
  // Only log actual application errors
  console.error('❌ Uncaught error:', event.error, event.filename, event.lineno)
  if (event.error?.stack) {
    console.error('Stack:', event.error.stack)
  }
})

window.addEventListener('unhandledrejection', (event) => {
  // Ignore DevTools-related promise rejections
  const errorMessage = event.reason?.message || String(event.reason || '')
  const errorStack = event.reason?.stack || ''
  const errorString = String(event.reason || '')
  
  // Check if this is a DevTools error
  // DevTools errors often come from devtools:// URLs or have specific patterns
  const isDevToolsError = 
    errorStack.includes('devtools://') ||
    errorStack.includes('chrome-extension://') ||
    errorStack.includes('chrome://') ||
    errorStack.includes('elements.js') ||
    errorStack.includes('panels/elements') ||
    (errorMessage === 'Failed to fetch' && (
      errorStack.includes('devtools') ||
      errorStack.includes('elements.js') ||
      errorStack.includes('panels/')
    )) ||
    (errorString.includes('Failed to fetch') && errorStack.includes('devtools'))
  
  if (isDevToolsError) {
    // Silently ignore DevTools errors - they're harmless and clutter the console
    event.preventDefault() // Prevent default console error
    return
  }
  
  // Only log actual application promise rejections
  console.error('❌ Unhandled promise rejection:', event.reason)
  if (event.reason?.stack) {
    console.error('Stack:', event.reason.stack)
  }
})

// Show loading indicator immediately
document.body.style.margin = '0'
document.body.style.padding = '0'
document.body.style.fontFamily = 'monospace'

// Ensure root element exists before rendering
const rootElement = document.getElementById('root')
if (!rootElement) {
  console.error('❌ CRITICAL: Root element not found!')
  document.body.innerHTML = '<div style="padding: 20px; color: red; font-family: monospace; background: white; height: 100vh; display: flex; align-items: center; justify-content: center; flex-direction: column;"><h1>❌ Error: Root element not found</h1><p>The #root element is missing from the HTML.</p></div>'
} else {
  try {
    if (import.meta.env.DEV) {
      console.log('✅ Root element found, initializing React...')
      console.log('   Root element:', rootElement)
      console.log('   Document ready state:', document.readyState)
    }
    
    // Create React root - DO NOT manipulate innerHTML before this
    // This prevents React error #321 (hydration/rendering mismatch)
    const root = ReactDOM.createRoot(rootElement)
    
    // Render the app directly - React will handle loading states via Suspense
    // Note: StrictMode disabled in production to avoid React error #321
    // StrictMode causes double renders which can trigger rendering issues in production builds
    const appElement = import.meta.env.DEV ? (
      <React.StrictMode>
        <App />
      </React.StrictMode>
    ) : (
      <App />
    )
    
    root.render(appElement)
    
    if (import.meta.env.DEV) {
      console.log('✅ React render called successfully')
    }
    
    // Verify React mounted after a delay
    setTimeout(() => {
      const mounted = rootElement.querySelector('*')
      if (!mounted) {
        console.error('❌ React app may not have mounted - root element is empty')
        console.error('Root element:', rootElement)
        console.error('Root innerHTML length:', rootElement.innerHTML.length)
        
        // Use React to render error instead of innerHTML
        const errorElement = import.meta.env.DEV ? (
          <React.StrictMode>
            <div style={{
              padding: '20px',
              color: 'red',
              fontFamily: 'monospace',
              background: 'white',
              height: '100vh',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'column'
            }}>
              <h1>❌ React Failed to Mount</h1>
              <p>Check the console for errors.</p>
              <p>Root element exists but React did not render.</p>
            </div>
          </React.StrictMode>
        ) : (
          <div style={{
            padding: '20px',
            color: 'red',
            fontFamily: 'monospace',
            background: 'white',
            height: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'column'
          }}>
            <h1>❌ React Failed to Mount</h1>
            <p>Check the console for errors.</p>
            <p>Root element exists but React did not render.</p>
          </div>
        )
        root.render(errorElement)
      } else if (import.meta.env.DEV) {
        console.log('✅ React app mounted successfully')
      }
    }, 2000)
  } catch (error) {
    console.error('❌ Error initializing React app:', error)
    if (error instanceof Error) {
      console.error('Error message:', error.message)
      console.error('Error stack:', error.stack)
    }
    
    // Only use innerHTML as last resort if React root creation failed
    if (rootElement) {
      rootElement.innerHTML = `
        <div style="padding: 20px; color: red; font-family: monospace; background: white; height: 100vh; display: flex; align-items: center; justify-content: center; flex-direction: column;">
          <h1>❌ Error Initializing App</h1>
          <p>${error instanceof Error ? error.message : String(error)}</p>
          ${error instanceof Error && error.stack ? `<pre style="max-width: 800px; overflow: auto;">${error.stack}</pre>` : ''}
        </div>
      `
    }
  }
}

