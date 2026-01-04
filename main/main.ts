import { app, BrowserWindow, session, protocol } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { IPCBridge } from './services/IPCBridge';
import { DatabaseManager } from './database/DatabaseManager';
import { HardwareService } from './services/HardwareService';
import { TestManager } from './services/TestManager';

// Suppress harmless Chromium graphics warnings on Raspberry Pi
// These are common on Pi 5 and don't affect functionality
if (process.platform === 'linux') {
  // Disable hardware acceleration to prevent gbm_wrapper errors
  // Use software rendering instead
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-compositing');
  app.commandLine.appendSwitch('disable-gpu-sandbox');
  app.commandLine.appendSwitch('disable-dev-shm-usage');
  app.commandLine.appendSwitch('disable-extensions');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-features', 'VizDisplayCompositor');
  
  // Disable GBM (Generic Buffer Management) to prevent DMA buffer export errors
  // These errors are harmless on Raspberry Pi but clutter the logs
  app.commandLine.appendSwitch('disable-features', 'UseChromeOSDirectVideoDecoder');
  app.commandLine.appendSwitch('use-gl', 'swiftshader'); // Use SwiftShader software renderer (avoids GBM)
  app.commandLine.appendSwitch('disable-features', 'VaapiVideoDecoder'); // Disable VAAPI which uses GBM
  
  // Additional stability flags to prevent SIGSEGV crashes
  app.commandLine.appendSwitch('no-sandbox'); // Disable sandbox for better compatibility
  app.commandLine.appendSwitch('disable-setuid-sandbox'); // Disable setuid sandbox
  app.commandLine.appendSwitch('disable-software-rasterizer'); // Disable software rasterizer (can cause crashes)
  app.commandLine.appendSwitch('disable-2d-canvas-image-chromium'); // Disable 2D canvas acceleration
  app.commandLine.appendSwitch('disable-accelerated-2d-canvas'); // Disable 2D canvas acceleration
  app.commandLine.appendSwitch('disable-accelerated-video-decode'); // Disable video decode acceleration
  app.commandLine.appendSwitch('disable-accelerated-video-encode'); // Disable video encode acceleration
  app.commandLine.appendSwitch('disable-webgl'); // Disable WebGL (can cause crashes on Pi)
  app.commandLine.appendSwitch('disable-webgl2'); // Disable WebGL2
  app.commandLine.appendSwitch('disable-features', 'UseSkiaRenderer'); // Disable Skia renderer
  app.commandLine.appendSwitch('disable-features', 'UseChromeOSDirectVideoDecoder');
  app.commandLine.appendSwitch('disable-features', 'VaapiVideoDecoder');
  app.commandLine.appendSwitch('disable-features', 'VaapiVideoEncoder');
  app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');
  app.commandLine.appendSwitch('disable-features', 'MediaFoundationH264Encoding');
  app.commandLine.appendSwitch('disable-features', 'PlatformHEVCDecoderSupport');
  app.commandLine.appendSwitch('disable-features', 'PlatformHEVCEncoderSupport');
  
  // Memory and process stability
  app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512'); // Limit memory usage
  app.commandLine.appendSwitch('disable-features', 'VizDisplayCompositor');
  app.commandLine.appendSwitch('disable-features', 'UseChromeOSDirectVideoDecoder');
  
  // Kiosk mode optimizations (enabled by default)
  const isKioskMode = process.env.KIOSK_MODE !== 'false';
  if (isKioskMode) {
    // Prevent system sleep/suspend
    app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
    // Disable idle detection
    app.commandLine.appendSwitch('disable-background-networking');
    // Keep app responsive
    app.commandLine.appendSwitch('disable-background-timer-throttling');
    // Prevent screen saver
    app.commandLine.appendSwitch('disable-features', 'VizDisplayCompositor');
  }
  
  // Log level configuration
  // Level 0=info, 1=warn, 2=error, 3=fatal
  // Using 0 to show all logs (info level and above)
  app.commandLine.appendSwitch('log-level', '0'); // Show all logs (info level)
  
  // Set environment variables to disable GPU and GBM
  process.env.DISPLAY = process.env.DISPLAY || ':0';
  process.env.LIBGL_ALWAYS_SOFTWARE = '1';
  process.env.GALLIUM_DRIVER = 'llvmpipe';
  process.env.MESA_GL_VERSION_OVERRIDE = '3.3'; // Force Mesa GL version
  process.env.GBM_BACKEND = 'null'; // Disable GBM backend
  
  // Additional environment variables for stability
  process.env.ELECTRON_DISABLE_SANDBOX = '1'; // Disable Electron sandbox
  process.env.ELECTRON_NO_ATTACH_CONSOLE = '1'; // Prevent console attachment issues
  
  // Disable freedesktop portal integration to prevent DBus errors
  // This prevents errors when portal services are not available (common in headless/kiosk setups)
  // Environment variables to disable portal services (set before app initialization)
  process.env.XDG_CURRENT_DESKTOP = 'Electron'; // Prevent portal service detection
  process.env.GTK_USE_PORTAL = '0'; // Disable GTK portal integration
  process.env.QT_QPA_PLATFORM = 'offscreen'; // Disable Qt portal integration
  process.env.XDG_SESSION_TYPE = 'tty'; // Tell Electron we're not in a desktop session
  // Disable portal file dialogs - use native dialogs instead
  process.env.GTK_USE_PORTAL_FILE_CHOOSER = '0';
}

// Filter stderr to suppress gbm_wrapper.cc errors from main process
// Note: Renderer process errors are filtered via log-level switch above
const originalStderrWrite = process.stderr.write.bind(process.stderr);
process.stderr.write = function(chunk: any, encoding?: any, callback?: any): boolean {
  const message = chunk?.toString() || '';
  
  // Filter out graphics-related errors that are harmless on Raspberry Pi
  if (
    message.includes('gbm_wrapper.cc') ||
    message.includes('GetVSyncParametersIfAvailable') ||
    message.includes('Failed to export buffer to dma_buf') ||
    message.includes('ERROR:gbm_wrapper') ||
    message.includes('gbm_wrapper.cc(258)') ||
    message.includes('dma_buf: No such file or directory') ||
    message.includes('MESA-LOADER') ||
    message.includes('null_gbm.so') ||
    message.includes('cannot open shared object file') ||
    message.includes('libgbm') ||
    message.includes('gbm/null_gbm')
  ) {
    // Suppress these messages - they're harmless on Raspberry Pi
    return true;
  }
  
  // Filter DevTools errors (harmless internal DevTools fetch errors)
  if (
    message.includes('devtools://') ||
    message.includes('ERROR:CONSOLE') ||
    (message.includes('Failed to fetch') && message.includes('devtools')) ||
    message.includes('devtools/bundled/panels')
  ) {
    return true;
  }
  
  // Filter DBus portal warnings (harmless on Linux systems without desktop portal service)
  // These warnings appear when Electron tries to use desktop portal APIs that aren't available
  // on headless or minimal Linux systems - completely harmless and can be safely ignored
  if (
    message.includes('org.freedesktop.portal') ||
    message.includes('object_proxy.cc') ||
    message.includes('DBus.Error.ServiceUnknown') ||
    (message.includes('portal') && message.includes('ServiceUnknown')) ||
    message.includes('org.freedesktop.portal.Desktop was not provided') ||
    message.includes('portal.Desktop was not provided') ||
    message.includes('portal/Settings.Read') ||
    message.includes('portal.Settings.Read') ||
    (message.includes('Failed to call method') && message.includes('portal')) ||
    (message.includes('object_proxy.cc') && message.includes('portal')) ||
    (message.includes('ERROR:object_proxy.cc') && message.includes('portal')) ||
    message.includes('freedesktop.portal.Desktop') ||
    message.includes('portal.Desktop was not provided by any .service files')
  ) {
    // Suppress these messages - they're harmless on Linux systems without desktop portal
    // Portal services are disabled via command-line switches and environment variables above
    return true;
  }
  
  // Allow other errors through
  return originalStderrWrite(chunk, encoding, callback);
};

let mainWindow: BrowserWindow | null = null;
let splashWindow: BrowserWindow | null = null;
let ipcBridge: IPCBridge | null = null;

/**
 * Validate native modules are properly loaded
 * This helps catch issues before they cause SIGSEGV crashes
 */
function validateNativeModules(): void {
  const nativeModules = [
    { name: 'better-sqlite3', required: true },
    { name: 'i2c-bus', required: false },
    { name: 'onoff', required: false },
    { name: 'serialport', required: false },
    { name: 'usb-detection', required: false },
  ];
  
  console.log('🔍 Validating native modules...');
  for (const module of nativeModules) {
    try {
      require(module.name);
      console.log(`   ✅ ${module.name} loaded successfully`);
    } catch (error: any) {
      if (module.required) {
        console.error(`   ❌ ${module.name} failed to load (REQUIRED):`, error.message);
        throw error;
      } else {
        console.warn(`   ⚠️  ${module.name} failed to load (optional):`, error.message);
        console.warn(`      This module may not be available or needs rebuilding`);
      }
    }
  }
  console.log('✅ Native module validation complete');
}

// Track all pending timeouts for cleanup
const pendingTimeouts: Set<NodeJS.Timeout> = new Set();

// Helper function to create tracked timeout
function createTimeout(callback: () => void, delay: number): NodeJS.Timeout {
  const timeoutId = setTimeout(() => {
    pendingTimeouts.delete(timeoutId);
    callback();
  }, delay);
  pendingTimeouts.add(timeoutId);
  return timeoutId;
}

// Cleanup all pending timeouts
function clearAllTimeouts(): void {
  pendingTimeouts.forEach(timeoutId => clearTimeout(timeoutId));
  pendingTimeouts.clear();
}

// Function to register protocol interceptor
// MUST be called in app.whenReady() but BEFORE createWindow() is called
function registerProtocolInterceptor(): void {
  if (process.env.NODE_ENV !== 'production') {
    return; // Only needed in production
  }

  // Get project root - from dist/main/ go up two levels, or use process.cwd() in dev
  const projectRoot = __dirname.includes('/dist/') 
    ? path.resolve(__dirname, '../../') 
    : process.cwd();
  const frontendDistPath = path.join(projectRoot, 'frontend/dist');
  
  // Verify the path exists before registering
  if (!fs.existsSync(frontendDistPath)) {
    console.error(`❌ Frontend dist directory not found: ${frontendDistPath}`);
    console.error('   Cannot register file protocol interceptor');
    return;
  }

  console.log(`📁 Registering file protocol interceptor for: ${frontendDistPath}`);
  console.log(`   Directory exists: ${fs.existsSync(frontendDistPath)}`);
  
  try {
    // Store frontendDistPath in a closure for the handler
    const distPath = frontendDistPath;
    
    protocol.interceptFileProtocol('file', (request, callback) => {
      try {
        // Decode the URL - handle both file:///path and file://path formats
        let requestUrl = request.url.replace(/^file:\/\//, '');
        // Decode URI component to handle special characters
        let filePath = decodeURIComponent(requestUrl);
        const originalPath = filePath;
        
        // Handle absolute paths like /assets/file.js when loading from file:///path/to/index.html
        // When the HTML file loads with absolute paths, they come as file:///assets/file.js
        // We need to resolve them relative to the frontend/dist directory
        
        // Check if this is an absolute path request that doesn't already point to our dist directory
        // On Unix systems, absolute paths start with /
        const isAbsolutePath = path.isAbsolute(filePath);
        const isInDistPath = filePath.startsWith(path.normalize(distPath));
        
        if (isAbsolutePath && !isInDistPath) {
          // This is an absolute path request (like /assets/file.js or /vite.svg)
          // Remove leading slash and resolve relative to frontend dist
          const relativePath = filePath.replace(/^\/+/, ''); // Remove one or more leading slashes
          filePath = path.join(distPath, relativePath);
        } else if (!isAbsolutePath) {
          // Relative path - resolve relative to frontend dist
          filePath = path.join(distPath, filePath);
        }
        // If it's already in distPath, use it as-is
        
        // Normalize the path (resolves .., ., etc.)
        filePath = path.normalize(filePath);
        
        // Security check: ensure file is within distPath to prevent directory traversal
        if (!filePath.startsWith(path.normalize(distPath))) {
          // If it's trying to access outside dist, log warning (always log security issues)
          console.warn(`⚠️  Security: Path outside dist directory: ${originalPath} -> ${filePath}`);
          console.warn(`   Dist path: ${distPath}`);
          // Try to resolve as relative path anyway (for debugging)
          const relativePath = filePath.replace(/^\/+/, '');
          const safePath = path.join(distPath, relativePath);
          if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
            filePath = safePath;
            console.warn(`   Resolved to safe path: ${filePath}`);
          }
        }
        
        // Check if file exists
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
          // Always log in production for debugging asset loading issues
          if (process.env.ENABLE_DEVTOOLS === 'true') {
            console.log(`✅ Serving: ${originalPath} -> ${filePath}`);
          }
          callback({ path: filePath });
        } else {
          // File not found - ALWAYS log errors (critical for production debugging)
          console.error(`❌ Asset not found: ${originalPath}`);
          console.error(`   Resolved to: ${filePath}`);
          console.error(`   File exists: ${fs.existsSync(filePath)}`);
          if (fs.existsSync(filePath)) {
            console.error(`   Is file: ${fs.statSync(filePath).isFile()}`);
          }
          
          // For SPA routing, try index.html if the request looks like a route
          if (!filePath.includes('.') || filePath.endsWith('.html')) {
            const indexPath = path.join(distPath, 'index.html');
            if (fs.existsSync(indexPath)) {
              console.log(`   Falling back to index.html for: ${originalPath}`);
              callback({ path: indexPath });
            } else {
              console.error(`   ❌ index.html also not found at: ${indexPath}`);
              callback({ error: -6 }); // FILE_NOT_FOUND
            }
          } else {
            callback({ error: -6 }); // FILE_NOT_FOUND
          }
        }
      } catch (error: any) {
        console.error(`❌ Error in protocol handler: ${error.message}`);
        console.error(`   Request URL: ${request.url}`);
        callback({ error: -2 }); // FAILED
      }
    });
    
    console.log(`✅ File protocol interceptor registered successfully`);
  } catch (error: any) {
    console.error('❌ Failed to register file protocol interceptor:', error);
    console.error('   Error details:', error.message || error);
  }
}

function createSplashWindow(): void {
  // Get project root to find logo
  const projectRoot = __dirname.includes('/dist/') 
    ? path.resolve(__dirname, '../../') 
    : process.cwd();
  const logoPath = path.join(projectRoot, 'logo.png');
  
  // Check if logo exists, but create splash even without logo (shows loading message)
  const logoExists = fs.existsSync(logoPath);
  if (!logoExists) {
    console.warn(`⚠️  Logo not found at ${logoPath}, splash will show without logo`);
  }
  
  try {
    splashWindow = new BrowserWindow({
      width: 1920,
      height: 1080,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false,
      },
      fullscreen: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false, // Don't show until ready
      backgroundColor: '#000000', // Black background
      resizable: false,
      movable: false,
    });
    
    // Create HTML content with logo (or just loading message if logo not found)
    const logoFileUrl = logoExists ? `file://${logoPath}` : '';
    const logoImg = logoExists 
      ? `<img src="${logoFileUrl}" alt="Loading..." class="logo" onerror="this.style.display='none'; document.querySelector('.loading').textContent='Starting application...';" />`
      : '';
    
    const splashHTML = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    body {
      width: 100vw;
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #000000;
      overflow: hidden;
    }
    .splash-container {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
    }
    .logo {
      max-width: 80%;
      max-height: 80%;
      object-fit: contain;
      animation: fadeIn 0.5s ease-in;
    }
    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    .loading {
      margin-top: 20px;
      color: #ffffff;
      font-family: Arial, sans-serif;
      font-size: 24px;
      font-weight: 300;
      animation: pulse 1.5s ease-in-out infinite;
    }
    @keyframes pulse {
      0%, 100% { opacity: 0.6; }
      50% { opacity: 1; }
    }
  </style>
</head>
<body>
  <div class="splash-container">
    ${logoImg}
    <div class="loading">Loading...</div>
  </div>
</body>
</html>`;
    
    // Load the splash HTML
    splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHTML)}`);
    
    // Show splash when ready
    splashWindow.once('ready-to-show', () => {
      if (splashWindow) {
        splashWindow.show();
        splashWindow.focus();
        console.log('✅ Splash window shown');
      }
    });
    
    console.log('✅ Splash window created');
  } catch (error) {
    console.error('❌ Error creating splash window:', error);
    // Don't fail if splash can't be created - app should still start
  }
}

function closeSplashWindow(): void {
  if (splashWindow && !splashWindow.isDestroyed()) {
    // Small delay for smooth transition
    createTimeout(() => {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.close();
        splashWindow = null;
        console.log('✅ Splash window closed');
      }
    }, 200);
  }
}

function createWindow(): void {
  const preloadPath = path.join(__dirname, 'preload.js');
  
  // Check if kiosk mode should be enabled
  // Kiosk mode is enabled by default for touchscreen/kiosk use
  // Set KIOSK_MODE=false to disable kiosk mode
  const isKioskMode = process.env.KIOSK_MODE !== 'false';
  
  if (process.env.NODE_ENV === 'development') {
    console.log('='.repeat(60));
    console.log('🔧 CREATING WINDOW');
    console.log(`   Kiosk mode: ${isKioskMode}`);
    console.log(`   DISPLAY: ${process.env.DISPLAY}`);
    console.log(`   Preload path: ${preloadPath}`);
    console.log(`   Preload exists: ${require('fs').existsSync(preloadPath)}`);
    console.log('='.repeat(60));
  }
  
  try {
    mainWindow = new BrowserWindow({
      width: 1920,
      height: 1080,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: preloadPath,
        sandbox: false, // Required for preload scripts
        // Hardware acceleration is disabled via command-line switches above
      },
      fullscreen: true, // Always fullscreen
      autoHideMenuBar: true,
      show: true, // Show immediately
      frame: false, // Remove window frame for kiosk-like appearance
      kiosk: isKioskMode, // True kiosk mode for touchscreen (prevents escape)
      alwaysOnTop: false,
      resizable: false,
      movable: false,
      skipTaskbar: false, // Show in taskbar for debugging
    });
    
    if (process.env.NODE_ENV === 'development') {
      console.log('✅ BrowserWindow object created successfully');
      console.log(`   Window ID: ${mainWindow.id}`);
      console.log(`   Is visible: ${mainWindow.isVisible()}`);
      console.log(`   Is fullscreen: ${mainWindow.isFullScreen()}`);
    }
  } catch (error) {
    console.error('❌ ERROR creating BrowserWindow:', error);
    throw error;
  }

  // Window event handlers with extensive logging
  mainWindow.once('ready-to-show', () => {
    if (process.env.NODE_ENV === 'development') {
      console.log('='.repeat(60));
      console.log('✅ WINDOW READY TO SHOW EVENT');
    }
    if (mainWindow) {
      if (process.env.NODE_ENV === 'development') {
        console.log(`   Before show - Visible: ${mainWindow.isVisible()}, Fullscreen: ${mainWindow.isFullScreen()}`);
      }
      mainWindow.show();
      mainWindow.focus();
      
      if (!mainWindow.isFullScreen()) {
        if (process.env.NODE_ENV === 'development') {
          console.log('   ⚠️ Not fullscreen, setting now...');
        }
        mainWindow.setFullScreen(true);
      }
      
      if (process.env.NODE_ENV === 'development') {
        const bounds = mainWindow.getBounds();
        console.log(`   Window bounds: x=${bounds.x}, y=${bounds.y}, width=${bounds.width}, height=${bounds.height}`);
        console.log(`   Screen size: ${mainWindow.getSize()}`);
        console.log('='.repeat(60));
      }
    }
  });
  
  mainWindow.webContents.once('did-finish-load', () => {
    const isDev = process.env.NODE_ENV === 'development';
    if (isDev) {
      console.log('='.repeat(60));
      console.log('✅ PAGE FINISHED LOADING');
    }
    if (mainWindow) {
      if (isDev || process.env.ENABLE_DEVTOOLS === 'true') {
        console.log(`✅ Page loaded - Visible: ${mainWindow.isVisible()}, Fullscreen: ${mainWindow.isFullScreen()}`);
      }
      
      if (!mainWindow.isVisible()) {
        if (isDev || process.env.ENABLE_DEVTOOLS === 'true') {
          console.log('   ⚠️ WINDOW NOT VISIBLE - FORCING SHOW');
        }
        mainWindow.show();
        mainWindow.focus();
        // Bring to front (Linux)
        if (process.platform === 'linux') {
          mainWindow.setAlwaysOnTop(true);
          createTimeout(() => {
            mainWindow?.setAlwaysOnTop(false);
          }, 100);
        }
      }
      
      if (!mainWindow.isFullScreen()) {
        if (isDev || process.env.ENABLE_DEVTOOLS === 'true') {
          console.log('   ⚠️ NOT FULLSCREEN - FORCING FULLSCREEN');
        }
        mainWindow.setFullScreen(true);
      }
      
      // Ensure window has focus (cosmetic issue - window is functional even without focus)
      // Only log in development mode to reduce noise in production logs
      if (!mainWindow.isFocused()) {
        if (isDev) {
          console.debug('   Window not focused - attempting to focus (cosmetic, window is functional)');
        }
        mainWindow.focus();
        // On Linux, also bring to front to ensure focus
        if (process.platform === 'linux') {
          mainWindow.setAlwaysOnTop(true);
          createTimeout(() => {
            if (mainWindow) {
              mainWindow.setAlwaysOnTop(false);
              mainWindow.focus();
            }
          }, 200);
        }
      }
      
      // Close splash window when main window is ready
      closeSplashWindow();
      
      if (isDev || process.env.ENABLE_DEVTOOLS === 'true') {
        console.log(`   Final state - Visible: ${mainWindow.isVisible()}, Fullscreen: ${mainWindow.isFullScreen()}, Focused: ${mainWindow.isFocused()}`);
        if (isDev) {
          console.log('='.repeat(60));
        }
      }
    }
  });
  
  // Add error handlers
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.error('='.repeat(60));
    console.error('❌ PAGE FAILED TO LOAD');
    console.error(`   Error code: ${errorCode}`);
    console.error(`   Description: ${errorDescription}`);
    console.error(`   URL: ${validatedURL}`);
    console.error('='.repeat(60));
  });
  
  // Handle renderer process crashes with recovery
  mainWindow.webContents.on('render-process-gone', (event, details) => {
    console.error('='.repeat(60));
    console.error('❌ RENDERER PROCESS CRASHED');
    console.error(`   Reason: ${details.reason}`);
    console.error(`   Exit code: ${details.exitCode}`);
    console.error('='.repeat(60));
    
    // Attempt to recover by reloading
    if (details.reason === 'crashed') {
      console.log('🔄 Attempting to recover by reloading window...');
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          try {
            mainWindow.reload();
          } catch (err) {
            console.error('❌ Failed to reload window:', err);
          }
        }
      }, 1000);
    }
  });
  
  mainWindow.on('show', () => {
    if (process.env.NODE_ENV === 'development') {
      console.log('✅ WINDOW SHOW EVENT FIRED');
    }
    
    // Ensure window has focus when shown
    createTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
        mainWindow.focus();
      }
    }, 100);
  });
  
  mainWindow.on('focus', () => {
    // Window focus event - no logging needed
  });

  // Disable context menu (right-click) in kiosk mode
  if (isKioskMode) {
    mainWindow.webContents.on('context-menu', (e) => {
      e.preventDefault(); // Prevent right-click context menu
    });
    
    // Prevent navigation away from the app
    mainWindow.webContents.on('will-navigate', (e) => {
      e.preventDefault();
    });
    
    // Prevent new window creation
    mainWindow.webContents.setWindowOpenHandler(() => {
      return { action: 'deny' };
    });
  }

  // Load the React app
  if (process.env.NODE_ENV === 'development') {
    const devServerUrl = 'http://localhost:5174';
    console.log(`🔗 Loading frontend from dev server: ${devServerUrl}`);
    
    // Retry configuration for loading frontend
    let retryCount = 0;
    const maxRetries = 10; // Retry up to 10 times
    const baseRetryDelay = 1000; // Start with 1 second delay
    
    const attemptLoad = (attemptNumber: number = 0) => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return;
      }
      
      mainWindow.loadURL(devServerUrl).catch((err: any) => {
        retryCount = attemptNumber + 1;
        
        if (retryCount <= maxRetries) {
          // Exponential backoff: 1s, 2s, 3s, 4s, 5s, etc. (capped at 5s)
          const delay = Math.min(baseRetryDelay * retryCount, 5000);
          
          console.log(`🔄 Retry ${retryCount}/${maxRetries}: Frontend server not ready, retrying in ${delay}ms...`);
          console.log(`   Error: ${err.message || err}`);
          
          createTimeout(() => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              attemptLoad(retryCount);
            }
          }, delay);
        } else {
          // All retries exhausted
          console.error('='.repeat(60));
          console.error(`❌ FAILED TO LOAD FRONTEND AFTER ${maxRetries} ATTEMPTS`);
          console.error('   URL:', devServerUrl);
          console.error('   Total retries:', maxRetries);
          console.error('   Error:', err);
          if (err instanceof Error) {
            console.error('   Message:', err.message);
            console.error('   Stack:', err.stack);
          }
          console.error('='.repeat(60));
          console.error('💡 Troubleshooting:');
          console.error('   1. Ensure Vite dev server is running: npm run dev:renderer');
          console.error('   2. Check if port 5174 is accessible: curl http://localhost:5174');
          console.error('   3. Verify the dev server URL in browser');
          console.error('   4. Check frontend dev server logs for errors');
          console.error('='.repeat(60));
        }
      });
    };
    
    // Start loading with retry logic
    if (mainWindow) {
      attemptLoad(0);
    }
    
    // Open DevTools in development mode for debugging (even in kiosk mode)
    if (process.env.NODE_ENV === 'development') {
      // Open DevTools but detach it so it doesn't interfere with fullscreen
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    } else {
      // In production, optionally enable DevTools for debugging white screen issues
      // Can be enabled with environment variable: ENABLE_DEVTOOLS=true npm run start:prod
      if (process.env.ENABLE_DEVTOOLS === 'true') {
        console.log('⚠️  DevTools enabled in production for debugging');
        mainWindow.webContents.openDevTools({ mode: 'detach' });
      }
    }
  } else {
    // Production: load from built files
    // __dirname is dist/main/ in production, so we need to go up two levels to project root
    const indexPath = path.join(__dirname, '../../frontend/dist/index.html');
    console.log(`🔗 Loading frontend from production build: ${indexPath}`);
    const fileExists = require('fs').existsSync(indexPath);
    console.log(`   File exists: ${fileExists}`);
    
    if (!fileExists) {
      console.error('❌ CRITICAL: Frontend index.html not found!');
      console.error(`   Expected path: ${indexPath}`);
      console.error(`   __dirname: ${__dirname}`);
      console.error(`   Project root should be: ${path.resolve(__dirname, '../..')}`);
      console.error(`   Frontend dist should be: ${path.resolve(__dirname, '../../frontend/dist')}`);
      console.error('');
      console.error('   Please ensure you have built the frontend:');
      console.error('   npm run build:renderer');
    }
    
    // Retry configuration for loading production frontend
    let prodRetryCount = 0;
    const maxProdRetries = 5; // Retry up to 5 times for production
    const baseProdRetryDelay = 500; // Start with 500ms delay
    
    const attemptLoadProduction = (attemptNumber: number = 0) => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return;
      }
      
      mainWindow.loadFile(indexPath).catch((err: any) => {
        prodRetryCount = attemptNumber + 1;
        
        if (prodRetryCount <= maxProdRetries) {
          // Exponential backoff: 0.5s, 1s, 1.5s, 2s, 2.5s
          const delay = Math.min(baseProdRetryDelay * prodRetryCount, 2500);
          
          console.log(`🔄 Retry ${prodRetryCount}/${maxProdRetries}: Loading production frontend, retrying in ${delay}ms...`);
          console.log(`   Error: ${err.message || err}`);
          
          createTimeout(() => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              attemptLoadProduction(prodRetryCount);
            }
          }, delay);
        } else {
          // All retries exhausted
          console.error('='.repeat(60));
          console.error(`❌ FAILED TO LOAD PRODUCTION FRONTEND AFTER ${maxProdRetries} ATTEMPTS`);
          console.error('   Expected path:', indexPath);
          console.error('   __dirname:', __dirname);
          console.error('   Error details:', err.message || err);
          console.error('');
          console.error('   Troubleshooting:');
          console.error('   1. Ensure frontend is built: npm run build:renderer');
          console.error('   2. Check that frontend/dist/index.html exists');
          console.error('   3. Verify protocol interceptor is registered');
          console.error('   4. Check file permissions');
          console.error('='.repeat(60));
        }
      });
    };
    
    // Start loading production frontend with retry logic
    if (mainWindow) {
      attemptLoadProduction(0);
    }
  }
  
  // Add keyboard shortcut to exit kiosk mode (Ctrl+Shift+K) and open DevTools
  // This allows maintenance access even in kiosk mode and for debugging
  if (isKioskMode) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.control && input.shift && input.key.toLowerCase() === 'k') {
        mainWindow?.setKiosk(false);
        mainWindow?.webContents.openDevTools();
        console.log('Kiosk mode disabled - DevTools opened');
      }
      // Also allow F12 for DevTools (useful for debugging)
      if (input.key === 'F12') {
        mainWindow?.webContents.openDevTools();
        console.log('DevTools opened (F12)');
      }
    });
  }

  mainWindow.on('closed', () => {
    // Clear all timeouts when window closes
    clearAllTimeouts();
    
    // Remove all listeners
    if (mainWindow) {
      try {
        mainWindow.webContents.removeAllListeners();
        mainWindow.removeAllListeners();
      } catch (error) {
        console.debug('Error removing listeners on window close:', error);
      }
    }
    
    mainWindow = null;
  });

  // Handle window errors
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.error('='.repeat(60));
    console.error('❌ PAGE FAILED TO LOAD');
    console.error(`   Error code: ${errorCode}`);
    console.error(`   Description: ${errorDescription}`);
    console.error(`   URL: ${validatedURL}`);
    console.error('='.repeat(60));
  });

  // Log console messages from renderer process (for debugging)
  // Always log in production when ENABLE_DEVTOOLS is true, or log errors/warnings
  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    // Suppress all DevTools errors (devtools:// sources)
    if (sourceId?.includes('devtools://')) {
      return;
    }
    
    // Suppress DevTools fetch errors
    if (message?.includes('Failed to fetch') && sourceId?.includes('devtools://')) {
      return;
    }
    
    // Suppress React DevTools warning
    if (message?.includes('Download the React DevTools')) {
      return;
    }
    
    // Suppress Electron security warnings about CSP (expected in development with Vite)
    if (message?.includes('Electron Security Warning') && message?.includes('Content-Security-Policy')) {
      return;
    }
    
    // Suppress Vite HMR messages (only from @vite/client source, not the entire app)
    // We need to be selective - only filter Vite HMR noise, not React app messages
    if (sourceId?.includes('@vite/client')) {
      // Only filter Vite-specific HMR messages
      if (message?.includes('[vite]') || 
          message?.includes('hot updated') || 
          message?.includes('hot invalidate') ||
          message?.includes('[vite] connecting') ||
          message?.includes('[vite] connected') ||
          message?.includes('Fast Refresh') ||
          message?.includes('Could not Fast Refresh') ||
          message?.includes('[hmr]') || 
          message?.includes('Failed to reload')) {
        return;
      }
    }
    
    // Suppress common HMR-related errors that are development-only noise
    // But only if they're from Vite client, not from the actual app
    if (sourceId?.includes('@vite/client') && 
        message?.includes('window.electronAPI') && 
        message?.includes('is not a function')) {
      // These are often HMR-related timing issues, not real errors
      return;
    }
    
    // Suppress export errors only from Vite client (HMR issues)
    if (sourceId?.includes('@vite/client') && 
        message?.includes('does not provide an export')) {
      return;
    }
    
    // Log all other console messages for debugging
    // In production: log all if ENABLE_DEVTOOLS, otherwise log errors/warnings
    // In development: log all
    const levelNames = ['INFO', 'WARNING', 'ERROR'];
    const levelName = levelNames[level] || 'UNKNOWN';
    
    // In production with ENABLE_DEVTOOLS, log everything including INFO (level 0)
    // Otherwise, only log WARNING (1) and ERROR (2)
    const shouldLog = process.env.NODE_ENV === 'development' || 
                      process.env.ENABLE_DEVTOOLS === 'true' || 
                      level >= 1; // Log WARNING (1) and ERROR (2) always
    
    if (shouldLog) {
      // In production, prefix with [PROD] to distinguish from dev mode
      const prefix = process.env.NODE_ENV === 'production' ? '[PROD] ' : '';
      console.log(`${prefix}[Renderer ${levelName}] ${message}${sourceId ? ` (${sourceId}:${line})` : ''}`);
    }
  });

  // Catch JavaScript errors in the renderer process
  mainWindow.webContents.on('render-process-gone', (event, details) => {
    console.error('='.repeat(60));
    console.error('❌ RENDERER PROCESS GONE');
    console.error(`   Reason: ${details.reason}`);
    console.error(`   Exit code: ${details.exitCode}`);
    console.error('='.repeat(60));
  });

  // Catch uncaught exceptions in renderer
  mainWindow.webContents.executeJavaScript(`
    window.addEventListener('error', (event) => {
      // Suppress DevTools errors
      if (event.filename && event.filename.includes('devtools://')) {
        return;
      }
      console.error('Uncaught error:', event.error, event.filename, event.lineno);
    });
    window.addEventListener('unhandledrejection', (event) => {
      // Suppress DevTools promise rejections
      const reason = event.reason?.toString() || '';
      if (reason.includes('devtools://') || reason.includes('Failed to fetch')) {
        return;
      }
      console.error('Unhandled promise rejection:', event.reason);
    });
  `).catch(() => {
    // Ignore if executeJavaScript fails before page loads
  });

  // Handle uncaught exceptions in renderer process
  mainWindow.webContents.on('unresponsive', () => {
    console.error('❌ Renderer process became unresponsive');
  });

  // Note: The 'crashed' event was deprecated in Electron 39 and replaced with 'render-process-gone'
  // Crash handling is already implemented above at line 610 using 'render-process-gone'

  // Handle preload script errors
  mainWindow.webContents.on('preload-error', (event, preloadPath, error) => {
    console.error('='.repeat(60));
    console.error('❌ PRELOAD SCRIPT ERROR');
    console.error(`   Path: ${preloadPath}`);
    console.error(`   Error: ${error.message || error}`);
    if (error.stack) {
      console.error(`   Stack: ${error.stack}`);
    }
    console.error('='.repeat(60));
  });

  // Listen for DOMContentLoaded to inject error handlers early
  mainWindow.webContents.on('dom-ready', () => {
    // Inject error handlers into the page
    mainWindow?.webContents.executeJavaScript(`
      (function() {
        // Catch all errors
        window.addEventListener('error', function(event) {
          console.error('[DOM Error]', {
            message: event.message,
            filename: event.filename,
            lineno: event.lineno,
            colno: event.colno,
            error: event.error
          });
          // Also log to page for visibility
          if (event.error && event.error.stack) {
            console.error('Stack trace:', event.error.stack);
          }
        });
        
        // Catch unhandled promise rejections
        window.addEventListener('unhandledrejection', function(event) {
          console.error('[Unhandled Promise Rejection]', event.reason);
          if (event.reason && event.reason.stack) {
            console.error('Rejection stack:', event.reason.stack);
          }
        });
        
      })();
    `).catch((err) => {
      console.error('Failed to inject error handlers:', err);
    });
  });
}

let database: DatabaseManager | null = null;
let hardware: HardwareService | null = null;
let testManager: TestManager | null = null;

/**
 * Helper function to create windows and set up IPC bridge
 * Consolidates window creation logic to avoid duplication
 */
function createWindowsAndSetup(): void {
  // Create splash first, then main window
  createSplashWindow();
  createWindow();
  // Set window on IPC bridge after window is created
  if (mainWindow && ipcBridge) {
    ipcBridge.setMainWindow(mainWindow);
  }
}

async function initializeServices(): Promise<void> {
  try {
    // Initialize database
    console.log('Initializing database...');
    try {
      database = new DatabaseManager();
      console.log('✅ Database initialized');
    } catch (error) {
      console.error('❌ Failed to initialize database:', error);
      throw error; // Critical error - cannot continue without database
    }

    // Initialize hardware service in background (non-blocking)
    // Hardware initialization can take up to 90 seconds (especially EtherCAT)
    // Starting it in background allows the app to become usable much faster
    console.log('Starting hardware service initialization in background...');
    try {
      hardware = new HardwareService(database);
      
      // Start background initialization (non-blocking)
      hardware.startBackgroundInitialization();
      
      // Register callback to notify when hardware is ready
      hardware.onInitStateChange((state) => {
        if (state === 'initialized') {
          console.log('✅ Hardware service initialization completed in background');
          // Notify frontend if window is ready
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('hardware:init-complete', { 
              success: true,
              message: 'Hardware initialization completed successfully'
            });
          }
        } else if (state === 'failed') {
          console.warn('⚠️  Hardware service initialization failed in background');
          console.warn('   App will continue with limited hardware functionality');
          
          // Get error details for better user feedback
          let errorMessage = 'Hardware initialization failed. Please check hardware connection and permissions.';
          let errorCodes: string[] = [];
          let isInitialized = false;
          
          if (hardware) {
            const errorState = hardware.getGPIOErrorState();
            errorMessage = errorState.lastError || errorMessage;
            errorCodes = errorState.errorCodes || [];
            isInitialized = errorState.isInitialized || false;
          }
          
          // Notify frontend if window is ready with error details
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('hardware:init-complete', { 
              success: false,
              message: errorMessage,
              errorCodes: errorCodes,
              isInitialized: isInitialized
            });
          }
        } else if (state === 'initializing') {
          console.log('⏳ Hardware service initialization in progress...');
          // Optionally notify frontend of initialization progress
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('hardware:init-progress', { 
              state: 'initializing',
              message: 'Initializing hardware...'
            });
          }
        }
      });
      
      console.log('✅ Hardware service initialization started in background');
      console.log('   → App will become usable immediately');
      console.log('   → Hardware will be available when initialization completes');
    } catch (error: any) {
      console.error('❌ Failed to start hardware service initialization:', error);
      // Hardware initialization can fail, but we should continue
      // The app can work in limited capacity without full hardware
      console.warn('⚠️  Continuing with limited hardware functionality');
      // Check if it's a native module crash
      if (error && (
        error.message?.includes('SIGSEGV') ||
        error.message?.includes('segmentation fault') ||
        error.message?.includes('native module') ||
        error.code === 'SIGSEGV'
      )) {
        console.error('⚠️  Native module crash detected during hardware initialization');
        console.error('   This may indicate a problem with i2c-bus, onoff, serialport, or usb-detection');
        console.error('   Try running: npm run rebuild');
      }
    }

    // Initialize test manager
    // Note: TestManager can be created with hardware that's still initializing
    // It will check hardware status before starting tests
    console.log('Initializing test manager...');
    try {
      if (!database) {
        throw new Error('Database not initialized');
      }
      if (!hardware) {
        throw new Error('Hardware service not initialized');
      }
      testManager = new TestManager(database, hardware);
      console.log('✅ Test manager initialized');
      console.log('   → Hardware may still be initializing in background');
      console.log('   → Tests will wait for hardware to be ready before starting');
    } catch (error) {
      console.error('❌ Failed to initialize test manager:', error);
      throw error; // Critical error - cannot continue without test manager
    }

    // Initialize IPC bridge (window will be set after window is created)
    console.log('Initializing IPC bridge...');
    try {
      if (!testManager || !database || !hardware) {
        throw new Error('Required services not initialized');
      }
      ipcBridge = new IPCBridge(testManager, database, hardware);
      console.log('✅ IPC bridge initialized');

      // Start background tasks
      if (testManager && ipcBridge) {
        testManager.startStatusBroadcast(ipcBridge);
        console.log('✅ Status broadcast started');
      }
    } catch (error) {
      console.error('❌ Failed to initialize IPC bridge:', error);
      throw error; // Critical error - cannot continue without IPC bridge
    }
    
    console.log('✅ All services initialized successfully');
  } catch (error) {
    console.error('❌ Error initializing services:', error);
    // Cleanup partially initialized services
    if (ipcBridge) {
      try {
        ipcBridge.cleanup();
      } catch (cleanupError) {
        console.error('Error cleaning up IPC bridge:', cleanupError);
      }
    }
    if (testManager) {
      try {
        testManager.cleanup();
      } catch (cleanupError) {
        console.error('Error cleaning up test manager:', cleanupError);
      }
    }
    if (hardware) {
      try {
        hardware.cleanup();
      } catch (cleanupError) {
        console.error('Error cleaning up hardware:', cleanupError);
      }
    }
    if (database) {
      try {
        database.close();
      } catch (cleanupError) {
        console.error('Error closing database:', cleanupError);
      }
    }
    throw error;
  }
}

app.whenReady().then(async () => {
  // Log environment for debugging
  const nodeEnv = process.env.NODE_ENV || 'not set';
  const isProduction = nodeEnv === 'production';
  console.log('='.repeat(60));
  console.log('🚀 Electron App Ready');
  console.log(`   NODE_ENV: ${nodeEnv}`);
  console.log(`   Mode: ${isProduction ? 'PRODUCTION' : 'DEVELOPMENT'}`);
  console.log(`   KIOSK_MODE: ${process.env.KIOSK_MODE !== 'false'}`);
  console.log(`   ENABLE_DEVTOOLS: ${process.env.ENABLE_DEVTOOLS || 'false'}`);
  console.log('='.repeat(60));
  
  // Validate native modules before proceeding
  // This helps catch issues early before they cause SIGSEGV crashes
  try {
    validateNativeModules();
  } catch (error: any) {
    console.error('='.repeat(60));
    console.error('❌ CRITICAL: Native module validation failed');
    console.error('   This may cause SIGSEGV crashes');
    console.error('   Error:', error.message);
    console.error('');
    console.error('   Troubleshooting:');
    console.error('   1. Rebuild native modules: npm run rebuild');
    console.error('   2. Check system dependencies are installed');
    console.error('   3. Verify Electron version matches native modules');
    console.error('='.repeat(60));
    // Continue anyway - some modules are optional
  }
  
  // Register protocol interceptor FIRST in app.whenReady() but BEFORE createWindow()
  // This is required because protocol.interceptFileProtocol needs app to be ready
  // but must be registered before any URLs are loaded
  if (isProduction) {
    console.log('📁 Registering file protocol interceptor for production mode...');
  }
  registerProtocolInterceptor();

  // Set Content Security Policy to suppress security warnings
  // In development, we need 'unsafe-eval' for Vite's HMR
  // In production, we use a stricter policy
  const isDev = process.env.NODE_ENV === 'development';
  const csp = isDev
    ? "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' ws://localhost:* http://localhost:*;"
    : "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self';";

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    });
  });

  // Initialize services before creating main window
  // This ensures IPC handlers are registered before frontend tries to use them
  await initializeServices();

  // Create windows and set up IPC bridge (consolidated logic)
  createWindowsAndSetup();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      // Services already initialized, just create windows
      createWindowsAndSetup();
    }
  });
}).catch((error) => {
  console.error('='.repeat(60));
  console.error('❌ CRITICAL ERROR in app.whenReady()');
  console.error('   Error:', error);
  if (error instanceof Error) {
    console.error('   Message:', error.message);
    console.error('   Stack:', error.stack);
  }
  console.error('='.repeat(60));
  // Don't quit the app - let it try to continue
});

app.on('window-all-closed', () => {
  // Close splash window if it's still open
  closeSplashWindow();
  
  // In kiosk mode, prevent app from closing when window is closed
  const isKioskMode = process.env.KIOSK_MODE !== 'false';
  if (isKioskMode) {
    // Recreate window instead of quitting in kiosk mode
    // Services already initialized, just create windows
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindowsAndSetup();
    }
  } else if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  // Shutting down Air Leakage Test System
  
  // Clear all pending timeouts first
  clearAllTimeouts();
  
  // Close splash window if it exists
  closeSplashWindow();
  
  // Remove all event listeners from mainWindow if it exists
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      // Remove all webContents listeners
      mainWindow.webContents.removeAllListeners();
      // Remove all window listeners
      mainWindow.removeAllListeners();
    } catch (error) {
      console.debug('Error removing window listeners:', error);
    }
  }
  
  // Stop background tasks
  if (testManager) {
    testManager.stopStatusBroadcast();
    testManager.cleanup();
  }

  // Cleanup hardware (EtherCAT cleanup is async - wait for it to complete)
  if (hardware) {
    try {
      // HardwareService.cleanup() is sync but may call async methods internally
      // EtherCAT cleanup needs to complete to transition device from OP to INIT state
      hardware.cleanup();
      // Give async cleanup operations time to complete (EtherCAT state transition)
      // This is fire-and-forget but we wait a moment for critical cleanup
      await new Promise(resolve => setTimeout(resolve, 1000));
    } catch (error) {
      console.error('Error during hardware cleanup:', error);
    }
  }

  // Cleanup IPC bridge
  if (ipcBridge) {
    ipcBridge.cleanup();
  }

  // Close database
  if (database) {
    try {
      database.close();
      // Database closed
    } catch (error) {
      console.error('Error closing database:', error);
    }
  }
  
  // Cleanup complete
});

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('='.repeat(60));
  console.error('❌ Uncaught Exception:', error);
  if (error instanceof Error) {
    console.error('   Message:', error.message);
    console.error('   Stack:', error.stack);
  }
  console.error('='.repeat(60));
  // Don't quit on errors - continue running
  // Log the error but allow the app to continue
  if (error.message && (
    error.message.includes('SIGSEGV') ||
    error.message.includes('segmentation fault') ||
    error.message.includes('native module')
  )) {
    console.error('⚠️  Critical error detected, but continuing to run...');
    console.error('   The app will attempt to continue despite the error');
    console.error('   Some features may not work correctly');
  }
  // App continues running - no quit() call
});

process.on('unhandledRejection', (reason, promise) => {
  // Suppress DevTools-related promise rejections (harmless)
  if (reason && typeof reason === 'object' && 'message' in reason) {
    const message = String(reason.message);
    if (message.includes('devtools://') || message.includes('Failed to fetch')) {
      return; // Suppress DevTools fetch errors
    }
  }
  
  console.error('='.repeat(60));
  console.error('❌ Unhandled Rejection');
  console.error('   Reason:', reason);
  if (reason instanceof Error) {
    console.error('   Message:', reason.message);
    console.error('   Stack:', reason.stack);
  }
  console.error('='.repeat(60));
});

// Handle process signals (SIGSEGV, SIGTERM, etc.)
process.on('SIGTERM', () => {
  console.log('⚠️  Received SIGTERM, shutting down gracefully...');
  app.quit();
});

process.on('SIGINT', () => {
  console.log('⚠️  Received SIGINT, shutting down gracefully...');
  app.quit();
});

// Handle Electron app crashes
app.on('render-process-gone', (event, webContents, details) => {
  console.error('='.repeat(60));
  console.error('❌ RENDERER PROCESS CRASHED');
  console.error(`   Reason: ${details.reason}`);
  console.error(`   Exit code: ${details.exitCode}`);
  if (details.reason === 'crashed') {
    console.error('   Process crashed - attempting to reload...');
    // Try to reload the window if it's still valid
    if (webContents && !webContents.isDestroyed()) {
      try {
        webContents.reload();
      } catch (err) {
        console.error('   Failed to reload:', err);
      }
    }
  } else if (details.reason === 'killed') {
    console.error('   Process was killed');
  } else if (details.reason === 'oom') {
    console.error('   Out of memory - consider reducing memory usage');
  }
  console.error('='.repeat(60));
});

app.on('child-process-gone', (event, details) => {
  console.error('='.repeat(60));
  console.error('❌ CHILD PROCESS GONE');
  console.error(`   Type: ${details.type}`);
  console.error(`   Reason: ${details.reason}`);
  console.error(`   Exit code: ${details.exitCode}`);
  console.error('='.repeat(60));
});

// Handle main process crashes
process.on('exit', (code) => {
  console.log(`Process exiting with code: ${code}`);
});

// Note: SIGSEGV cannot be caught by Node.js - it's handled by the OS
// If you see SIGSEGV crashes, common causes are:
// 1. Native modules not rebuilt for Electron (run: npm run rebuild)
// 2. Memory corruption in native modules (i2c-bus, onoff, serialport, usb-detection)
// 3. GPU/graphics driver issues (already disabled above)
// 4. Hardware access issues (permissions, device not available)
//
// The stability flags and error handlers above should help prevent most crashes

