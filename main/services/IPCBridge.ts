import { ipcMain, BrowserWindow } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import { TestManager, TestStatus } from './TestManager';
import { DatabaseManager } from '../database/DatabaseManager';
import { HardwareService } from './HardwareService';
import { USBService } from './USBService';
import { QualityOverrideSystem } from './QualityOverrideSystem';

export class IPCBridge {
  private testManager: TestManager;
  private database: DatabaseManager;
  private hardware: HardwareService;
  private usbService: USBService;
  private qualityOverrideSystem: QualityOverrideSystem;
  private mainWindow: BrowserWindow | null = null;

  private printerCheckInterval: NodeJS.Timeout | null = null;
  private lastPrinterStatus: { available: boolean; portPath: string | null } | null = null;
  private printerUnpluggedLogged: boolean = false; // Track if we've already logged unplugged message
  private failedPrinterPaths: Set<string> = new Set(); // Track device paths we've tried and failed to initialize
  
  // Session management - store session token and user data
  private sessionToken: string | null = null;
  private currentUser: { id: string; username: string; role: string; email?: string; role_level?: number; is_bypassed?: number } | null = null;
  
  // Session cleanup interval (clean up expired sessions every 5 minutes)
  private sessionCleanupInterval: NodeJS.Timeout | null = null;
  
  // Track pending timeouts for cleanup
  private pendingTimeouts: Set<NodeJS.Timeout> = new Set();
  
  // Lazy initialization flags
  private usbMonitoringInitialized: boolean = false;
  private printerMonitoringInitialized: boolean = false;
  private screenshotWatcher: NodeJS.Timeout | null = null;

  constructor(
    testManager: TestManager,
    database: DatabaseManager,
    hardware: HardwareService
  ) {
    this.testManager = testManager;
    this.database = database;
    this.hardware = hardware;
    this.usbService = new USBService();
    this.qualityOverrideSystem = new QualityOverrideSystem(database);
    this.setupHandlers();
    // Defer USB and printer monitoring until first use to reduce startup overhead
    // this.startPrinterMonitoring();
    // this.startUSBHotplugMonitoring();
    this.startSessionCleanup();
    this.startScreenshotWatcher();
  }

  /**
   * Lazy initialization of printer monitoring
   * Called on first printer-related IPC call to reduce startup overhead
   */
  private ensurePrinterMonitoringStarted(): void {
    if (this.printerMonitoringInitialized) {
      return;
    }
    this.startPrinterMonitoring();
    this.printerMonitoringInitialized = true;
  }

  /**
   * Start periodic monitoring for printer devices (hot-plug detection)
   * Checks every 10 seconds if a printer device appears
   */
  private startPrinterMonitoring(): void {
    // Check immediately
    this.checkPrinterDevices();

    // Then check every 10 seconds
    this.printerCheckInterval = setInterval(() => {
      this.checkPrinterDevices();
    }, 10000); // 10 seconds
  }

  /**
   * Check for printer devices and reinitialize if a new device is detected
   */
  private async checkPrinterDevices(): Promise<void> {
    try {
      // First, check if any printer devices exist (even if not currently initialized)
      // Only check paths that are actually printer devices (character devices)
      // Check all common USB printer paths: /dev/usb/lp*, /dev/usblp*, and /dev/lp*
      const printerPaths = [
        '/dev/usb/lp0', '/dev/usb/lp1', '/dev/usb/lp2', 
        '/dev/usblp0', '/dev/usblp1', '/dev/usblp2',
        '/dev/lp0', '/dev/lp1', '/dev/lp2'
      ];
      
      // Also try to dynamically find any lp devices
      try {
        const { execSync } = require('child_process');
        try {
          // Find all lp devices in /dev
          const output = execSync('find /dev -name "lp*" -type c 2>/dev/null | head -10', { encoding: 'utf8', timeout: 2000 });
          const foundPaths = output.trim().split('\n').filter((p: string) => p && p.includes('lp'));
          foundPaths.forEach((path: string) => {
            if (!printerPaths.includes(path)) {
              printerPaths.push(path);
            }
          });
        } catch {
          // Dynamic search failed, use static paths only
        }
      } catch {
        // execSync not available, use static paths only
      }
      
      let deviceExists = false;
      let foundDevicePath: string | null = null;

      for (const path of printerPaths) {
        try {
          // Check if file exists
          if (!fs.existsSync(path)) {
            continue;
          }
          
          // Verify it's a character device (printer devices are character devices)
          const stats = fs.statSync(path);
          if (!stats.isCharacterDevice()) {
            continue; // Not a printer device
          }
          
          // Check if accessible (try read first, then write)
          // Some systems may allow read but not write, or vice versa
          try {
            fs.accessSync(path, fs.constants.R_OK);
            // Try to check write access, but don't fail if not writable yet
            try {
              fs.accessSync(path, fs.constants.W_OK);
            } catch {
              // Device exists but may not be writable yet - still consider it as detected
              // The actual initialization will handle write access
            }
            deviceExists = true;
            foundDevicePath = path;
            break;
          } catch (accessError) {
            // Device not accessible - might be a permission issue or device in use
            // Log in debug mode only
            console.debug(`Printer device ${path} exists but not accessible:`, accessError);
            continue;
          }
        } catch (error) {
          // Device not accessible or not a character device, continue checking
          console.debug(`Error checking printer path ${path}:`, error);
          continue;
        }
      }

      // Get current printer status with error handling
      let currentStatus: { available: boolean; portPath: string | null };
      try {
        const status = await this.hardware.getPrinterStatus();
        currentStatus = {
          available: status.available || false,
          portPath: status.device_path || status.portPath || null,
        };
      } catch (error) {
        // Hardware service may fail, use last known status or default
        console.debug('Error getting printer status:', error);
        currentStatus = {
          available: false,
          portPath: null,
        };
      }

      // Only reinitialize if printer is actually not initialized or path changed
      // Don't reinitialize if printer is already working with the same path
      if (deviceExists && foundDevicePath) {
        // Get full status to check if printer is initialized
        let fullStatus: any;
        try {
          fullStatus = await this.hardware.getPrinterStatus();
        } catch {
          fullStatus = currentStatus;
        }
        
        // Only reinitialize if:
        // 1. Printer is not initialized OR not available
        // 2. AND port path changed (new device detected) OR printer is not initialized
        // 3. AND we haven't already tried and failed to initialize this specific device path
        const printerNotWorking = !fullStatus.initialized || !fullStatus.available;
        const pathChanged = this.lastPrinterStatus && this.lastPrinterStatus.portPath !== foundDevicePath;
        const shouldReinitialize = 
          !this.failedPrinterPaths.has(foundDevicePath) && // Haven't failed on this path before
          printerNotWorking && // Printer must actually not be working
          (pathChanged || !fullStatus.initialized); // Path changed or not initialized
        
        if (shouldReinitialize) {
          console.log(`Printer device detected at ${foundDevicePath}, reinitializing...`);
          try {
            // CRITICAL FIX: Longer stabilization delay for USB devices
            // USB printers need time for driver initialization and device enumeration
            console.log(`IPCBridge: Waiting 2000ms for USB device stabilization...`);
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            // Pass the detected device path to ensure it's initialized correctly
            await this.hardware.reinitializePrinter(foundDevicePath);
            
            // CRITICAL FIX: Wait longer for initialization to complete
            console.log(`IPCBridge: Waiting for printer initialization to complete...`);
            await new Promise(resolve => setTimeout(resolve, 1000));
            // Update status after reinitialization
            try {
              const newStatus = await this.hardware.getPrinterStatus();
              if (newStatus.available && (newStatus.connected || newStatus.initialized)) {
                console.log(`Printer successfully initialized at ${foundDevicePath}`);
                // Remove from failed paths since it's now working
                this.failedPrinterPaths.delete(foundDevicePath);
                this.lastPrinterStatus = {
                  available: newStatus.available || false,
                  portPath: newStatus.device_path || newStatus.portPath || null,
                };
                // Reset the logged flag since printer is now connected
                this.printerUnpluggedLogged = false;
              } else {
                // Device exists but printer initialization failed
                // Don't mark as failed immediately - might be a timing issue
                // Only mark as failed after multiple consecutive failures
                console.log(`Printer reinitialization: Printer not available or not initialized (tried path: ${foundDevicePath})`);
                // Don't add to failed paths yet - give it a few more attempts
                this.lastPrinterStatus = {
                  available: false,
                  portPath: foundDevicePath, // Keep the path so we know what we're trying
                };
              }
            } catch (error) {
              console.debug('Error getting printer status after reinitialization:', error);
              // Don't mark as failed immediately - might be a temporary issue
              this.lastPrinterStatus = {
                available: false,
                portPath: foundDevicePath,
              };
            }
          } catch (error) {
            console.debug('Error reinitializing printer:', error);
            // Don't mark as failed immediately - might be a temporary issue
            this.lastPrinterStatus = {
              available: false,
              portPath: foundDevicePath,
            };
          }
        } else {
          // Already tried to initialize this device, don't try again
          // Just silently update status - device file exists but it's not a printer
          this.lastPrinterStatus = {
            available: false,
            portPath: null,
          };
        }
        return;
      }

      // Check if device was removed (was available, now device doesn't exist)
      // Only log ONCE when transitioning from available to unavailable
      if (this.lastPrinterStatus && this.lastPrinterStatus.available && !deviceExists) {
        if (!this.printerUnpluggedLogged) {
          console.log('Printer device unplugged - clearing status');
          this.printerUnpluggedLogged = true;
        }
        this.lastPrinterStatus = {
          available: false,
          portPath: null,
        };
        // Don't return - continue to update hardware status
      } else if (this.lastPrinterStatus && !this.lastPrinterStatus.available && !deviceExists) {
        // Device was already unavailable, just update status silently - no logging needed
        this.lastPrinterStatus = {
          available: false,
          portPath: null,
        };
        // Reset the logged flag if device is still unavailable
        this.printerUnpluggedLogged = true;
      } else if (deviceExists && this.lastPrinterStatus?.available) {
        // Printer is connected and available - reset the logged flag
        this.printerUnpluggedLogged = false;
      }
      
      // Also check if current status shows printer is not connected, even if device file exists
      // This handles the case where device file exists but printer is not actually connected
      // If we've already determined this device isn't a printer (portPath is null), don't keep checking
      if (deviceExists && !currentStatus.available) {
        // If we've already tried and failed to initialize this device, don't keep trying
        if (this.lastPrinterStatus?.portPath === null && !this.lastPrinterStatus.available) {
          // We've already determined this device isn't a printer - don't keep checking
          return;
        }
        // If device file exists but printer is not available and we've already tried this path
        if (this.lastPrinterStatus?.portPath === foundDevicePath && !this.lastPrinterStatus.available) {
          // Device file exists but printer is not available - don't keep trying
          // This prevents repeated "Printer device unplugged" messages
          // Just silently maintain the unavailable status
          return;
        }
      }
      
      // If no device exists and printer was never available, don't log anything
      if (!deviceExists && (!this.lastPrinterStatus || !this.lastPrinterStatus.available)) {
        // No device, printer was never available - nothing to report
        this.lastPrinterStatus = {
          available: false,
          portPath: null,
        };
        return;
      }

      // Check if printer status changed (device plugged in or unplugged)
      // Only update if status actually changed and device exists or was available before
      if (
        !this.lastPrinterStatus ||
        this.lastPrinterStatus.available !== currentStatus.available ||
        this.lastPrinterStatus.portPath !== currentStatus.portPath
      ) {
        // Only reinitialize if printer is actually not initialized or not available
        // Don't reinitialize if printer is already working
        let fullStatus: any;
        try {
          fullStatus = await this.hardware.getPrinterStatus();
        } catch {
          fullStatus = currentStatus;
        }
        
        const printerNotWorking = !fullStatus.initialized || !fullStatus.available;
        const pathChanged = this.lastPrinterStatus && this.lastPrinterStatus.portPath !== currentStatus.portPath;
        
        if (
          printerNotWorking &&
          deviceExists &&
          currentStatus.portPath &&
          !this.failedPrinterPaths.has(currentStatus.portPath) &&
          (pathChanged || !fullStatus.initialized)
        ) {
          // Only log if this is a real status change, not just a false positive
          const devicePathToUse = foundDevicePath || currentStatus.portPath || undefined;
          console.log(`Printer device detected at ${devicePathToUse || 'auto-detect'}, reinitializing...`);
          try {
            // Pass the detected device path to ensure it's initialized correctly
            await this.hardware.reinitializePrinter(devicePathToUse);
            // Get updated status after reinitialization
            try {
              const updatedStatus = await this.hardware.getPrinterStatus();
              // Only update if printer is actually available and connected
              if (updatedStatus.available && updatedStatus.connected) {
                const workingPath = updatedStatus.device_path || updatedStatus.portPath || foundDevicePath;
                // Remove from failed paths since it's now working
                this.failedPrinterPaths.delete(workingPath);
                this.lastPrinterStatus = {
                  available: updatedStatus.available || false,
                  portPath: workingPath,
                };
                // Reset the logged flag since printer is now connected
                this.printerUnpluggedLogged = false;
              } else {
                // Printer not actually available - don't update status
                this.lastPrinterStatus = {
                  available: false,
                  portPath: null,
                };
              }
            } catch (error) {
              console.debug('Error getting printer status after reinitialization:', error);
              // Don't update status if we can't verify printer is working
              this.lastPrinterStatus = {
                available: false,
                portPath: null,
              };
            }
          } catch (error) {
            console.debug('Error reinitializing printer:', error);
            // Don't update status if reinitialization fails
            this.lastPrinterStatus = {
              available: false,
              portPath: null,
            };
          }
        } else if (
          this.lastPrinterStatus &&
          this.lastPrinterStatus.available &&
          !currentStatus.available &&
          currentStatus.portPath !== this.lastPrinterStatus.portPath
        ) {
          // Only log if port path actually changed (real disconnection)
          console.log('Printer device disconnected or became unavailable');
          this.lastPrinterStatus = currentStatus;
        } else if (
          this.lastPrinterStatus &&
          this.lastPrinterStatus.available &&
          !currentStatus.available &&
          !deviceExists
        ) {
          // Device was available but now device file doesn't exist - real disconnection
          console.log('Printer device disconnected');
          this.lastPrinterStatus = {
            available: false,
            portPath: null,
          };
        } else {
          // Status changed but no action needed - just update silently
          this.lastPrinterStatus = currentStatus;
        }
      }
    } catch (error) {
      // Silently handle errors - printer may not be available
      console.debug('Printer monitoring check failed:', error);
    }
  }

  setMainWindow(window: BrowserWindow) {
    this.mainWindow = window;
  }

  private setupHandlers() {
    this.setupServiceHandlers()
    // Test control
    ipcMain.handle('test:start', async (event, params) => {
      try {
        return await this.testManager.startTest(params);
      } catch (error: any) {
        console.error('Error starting test:', error);
        throw error;
      }
    });

    ipcMain.handle('test:stop', async (event) => {
      try {
        return await this.testManager.stopTest();
      } catch (error: any) {
        console.error('Error stopping test:', error);
        throw error;
      }
    });

    ipcMain.handle('test:status', async (event) => {
      return await this.testManager.getStatus();
    });

    ipcMain.handle('test:clear-error-state', async (event) => {
      try {
        this.testManager.clearErrorState();
        return { success: true };
      } catch (error: any) {
        console.error('Error clearing error state:', error);
        throw error;
      }
    });

    // Settings
    ipcMain.handle('settings:get-system', async (event) => {
      return await this.database.getSystemSettings();
    });

    ipcMain.handle('settings:get-chambers', async (event) => {
      return await this.database.getChamberSettings();
    });

    // Error configuration
    ipcMain.handle('settings:get-error-config', async (event) => {
      const { loadErrorConfig } = await import('../config/ErrorConfig');
      return loadErrorConfig();
    });

    ipcMain.handle('settings:update-system', async (event, settings) => {
      await this.database.updateSystemSettings(settings);
      
      // Sync test mode when settings are updated
      if (settings && settings.test_mode !== undefined) {
        try {
          const mode = String(settings.test_mode).toLowerCase();
          if (mode === 'reference' || mode === 'sequential') {
            this.testManager.setTestMode(mode as 'reference' | 'sequential');
          } else {
            this.testManager.setTestMode('manual');
          }
        } catch (error) {
          console.error('Error syncing test mode after settings update:', error);
        }
      }
      
      // Reinitialize hardware ONLY if hardware-related settings changed (not test_mode)
      // CRITICAL: Don't reinitialize if only test_mode changed - this prevents EtherCAT from dropping OP state
      const hardwareRelatedSettings = settings && (
        settings.hardware_mode !== undefined ||
        settings.use_ethercat !== undefined ||
        settings.use_arduino_uart !== undefined ||
        settings.use_gpio !== undefined ||
        settings.ethercat_interface !== undefined ||
        settings.ethercat_device_name !== undefined ||
        settings.ethercat_xml_path !== undefined ||
        settings.arduino_uart_baud !== undefined ||
        settings.chamber_count !== undefined
      );
      
      if (hardwareRelatedSettings) {
        try {
          await this.hardware.reinitialize();
          // Hardware reinitialized
        } catch (error) {
          console.error('Error reinitializing hardware after settings update:', error);
        }
      }
      
      // Notify TestManager to reload test phase configuration from settings
      // This ensures TestManager reacts to changes in test phase timeouts and thresholds
      if (settings && (
        settings.filling_timeout !== undefined ||
        settings.regulation_timeout !== undefined ||
        settings.stabilization_duration !== undefined ||
        settings.emptying_timeout !== undefined ||
        settings.stability_variation_threshold !== undefined ||
        settings.regulation_tolerance !== undefined ||
        settings.test_duration !== undefined
      )) {
        try {
          await this.testManager.reloadTestPhaseConfiguration();
        } catch (error) {
          console.error('Error reloading test phase configuration after settings update:', error);
        }
      }
      
      // Broadcast settings update to frontend
      this.broadcastSettingsUpdate(settings);
      return;
    });

    ipcMain.handle('settings:update-chambers', async (event, chambers) => {
      return await this.database.updateChamberSettings(chambers);
    });

    ipcMain.handle('settings:get-labels', async (event) => {
      return await this.database.getLabelSettings();
    });

    ipcMain.handle('settings:update-labels', async (event, settings) => {
      await this.database.updateLabelSettings(settings);
      // Also update ZPL files when settings are saved
      await this.updateZPLFilesFromSettings(settings);
      return;
    });

    ipcMain.handle('settings:restore-label-zpl-files', async (event) => {
      return await this.restoreZPLFilesFromBackup();
    });

    // References
    ipcMain.handle('references:get', async (event, id: string) => {
      return await this.database.getReference(id);
    });

    ipcMain.handle('references:get-all', async (event) => {
      return await this.database.getAllReferences();
    });

    ipcMain.handle('references:create', async (event, reference) => {
      try {
        return await this.database.createReference(reference);
      } catch (error: any) {
        console.error('Error creating reference:', error);
        throw error; // Re-throw to let Electron handle it, or return { success: false, error: error.message }
      }
    });

    ipcMain.handle('references:update', async (event, id: string, reference) => {
      try {
        return await this.database.updateReference(id, reference);
      } catch (error: any) {
        console.error('Error updating reference:', error);
        throw error;
      }
    });

    ipcMain.handle('references:delete', async (event, id: string) => {
      return await this.database.deleteReference(id);
    });

    // Counter
    ipcMain.handle('counter:status', async (event) => {
      return await this.database.getCounterStatus();
    });

    ipcMain.handle('counter:reset', async (event, reason?: string) => {
      try {
        console.log('IPC: Resetting counter, reason:', reason);
        await this.database.resetCounter();
        // Log the reset action for audit purposes
        if (reason) {
          console.log(`Counter reset by user. Reason: ${reason}`);
        }
        console.log('IPC: Counter reset successful');
        return { status: 'success', message: 'Counter reset successfully' };
      } catch (error: any) {
        console.error('IPC: Error resetting counter:', error);
        // Return error object instead of throwing to ensure frontend receives it
        return { 
          status: 'error', 
          message: error?.message || 'Failed to reset counter',
          error: error?.message || String(error)
        };
      }
    });

    ipcMain.handle('counter:check-permission', async (event, idNumber: string) => {
      try {
        console.log('IPC: Checking quality permission for user id_number:', idNumber);
        // Look up database id from id_number
        const userId = this.database.getUserIdFromIdNumber(idNumber);
        if (!userId) {
          console.warn('IPC: User not found with id_number:', idNumber);
          return { success: false, hasPermission: false, error: 'User not found' };
        }
        const hasPermission = await this.qualityOverrideSystem.checkQualityPermission(userId);
        console.log('IPC: Permission check result:', { id_number: idNumber, database_id: userId, hasPermission });
        return { success: true, hasPermission };
      } catch (error: any) {
        console.error('IPC: Error checking quality permission:', error);
        return { 
          success: false, 
          hasPermission: false,
          error: error?.message || 'Failed to check permission'
        };
      }
    });

    ipcMain.handle('counter:override', async (event, request: any) => {
      try {
        // Validate required fields
        if (!request.quality_username || !request.quality_password) {
          return {
            status: 'error',
            valid: false,
            override_applied: false,
            success: false,
            barcode: request.barcode,
            error_message: 'Quality username and password are required',
            error: 'Quality username and password are required'
          };
        }

        // operator_user_id is now id_number (string), not database ID (integer)
        // Keep it as string for storage in counter_overrides table
        const requireLogin = request.require_login === true;
        let operatorIdNumber: string | undefined = undefined;
        
        if (requireLogin) {
          // When login is required, operator_user_id (id_number) must be provided
          if (!request.operator_user_id || request.operator_user_id.trim() === '') {
            return {
              status: 'error',
              valid: false,
              override_applied: false,
              success: false,
              barcode: request.barcode,
              error_message: 'Operator user ID is required when login is enabled',
              error: 'Operator user ID is required when login is enabled'
            };
          }
          
          operatorIdNumber = request.operator_user_id.trim();
        } else {
          // When login is not required, operator_user_id (id_number) is optional
          // If provided, use it; otherwise quality user ID will be used
          if (request.operator_user_id && request.operator_user_id.trim() !== '') {
            operatorIdNumber = request.operator_user_id.trim();
          }
        }

        // Log override request details (only relevant fields based on require_login)
        if (requireLogin) {
          console.log('IPC: Processing override request (login required):', {
            barcode: request.barcode,
            require_login: requireLogin,
            operator_user_id: request.operator_user_id,
            operator_id_number: operatorIdNumber,
            quality_username: request.quality_username,
            has_password: !!request.quality_password,
          });
        } else {
          console.log('IPC: Processing override request (login not required):', {
            barcode: request.barcode,
            require_login: requireLogin,
            operator_user_id: request.operator_user_id || (request.operator_user_id === '' ? '(not provided)' : 'N/A'),
            quality_username: request.quality_username,
            has_password: !!request.quality_password,
          });
        }

        // Map request to QualityOverrideSystem format
        // operatorIdNumber is id_number (string), not database ID
        // If not provided, quality user's id_number will be used after authentication
        const overrideRequest = {
          barcode: request.barcode,
          operatorIdNumber: operatorIdNumber, // id_number as string (undefined if not provided)
          username: request.quality_username.trim(),
          password: request.quality_password,
          reason: request.reason,
          comment: request.comment || null,
          originalError: request.original_error || request.error_message || 'Validation failed',
          errorCode: request.error_code, // Include error code (e.g., 'DUPLICATE', 'INVALID_SEQUENCE', 'BACKWARD')
          expectedCounter: request.expected_counter || null,
          scannedCounter: request.scanned_counter || null,
          testResultId: request.test_result_id || null,
        };

        const result = await this.qualityOverrideSystem.applyOverride(overrideRequest);
        
        console.log('IPC: Override result:')
        console.log('  Success:', result.success)
        console.log('  Error:', result.error || 'none')
        console.log('  Error code:', result.errorCode || 'N/A')

        // Standardize response format for frontend
        if (result.success) {
          // Broadcast counter status update after successful override
          try {
            const counterStatus = await this.database.getCounterStatus();
            this.broadcastCounterUpdate(counterStatus);
          } catch (error) {
            console.error('Error broadcasting counter update after override:', error);
          }

          // Extract reference_id from barcode if not provided
          let referenceId = request.reference_id
          if (!referenceId && request.barcode) {
            // Get configurable reference ID length from settings
            try {
              const settings = await this.database.getSystemSettings();
              const refIdLength = settings.sequential_barcode_reference_id_length || 5;
              if (request.barcode.length >= refIdLength) {
                referenceId = request.barcode.substring(0, refIdLength);
              }
            } catch (error) {
              // Fallback to default 4 if settings read fails
              if (request.barcode.length >= 4) {
                referenceId = request.barcode.substring(0, 4);
              }
            }
          }

          return {
            status: 'success',
            valid: true,
            override_applied: true,
            success: true,
            barcode: request.barcode,
            reference_id: referenceId,
            counter_value: request.scanned_counter,
            error_code: result.errorCode || request.error_code, // Include error code in response
            override_record: result.overrideId ? {
              id: result.overrideId,
              timestamp: (await require('../utils/TimeUtils').getCurrentTimeISO()),
              quality_user: request.quality_username || request.operator_username,
            } : undefined,
          };
        } else {
          return {
            status: 'error',
            valid: false,
            override_applied: false,
            success: false,
            barcode: request.barcode,
            error_message: result.error || 'Override failed',
            error: result.error || 'Override failed',
          };
        }
      } catch (error: any) {
        console.error('IPC: Error applying override:', error);
        return {
          status: 'error',
          valid: false,
          override_applied: false,
          success: false,
          barcode: request?.barcode || '',
          error_message: error?.message || 'Failed to apply override',
          error: error?.message || String(error)
        };
      }
    });

    // Hardware
    ipcMain.handle('hardware:status', async (event) => {
      return await this.hardware.getStatus();
    });

    ipcMain.handle('hardware:control', async (event, action: string, params: any) => {
      return await this.hardware.control(action, params);
    });
    
    // Pressure sensor error handling
    ipcMain.handle('hardware:pressure-sensor:error-state', async (event) => {
      return await this.hardware.getPressureSensorErrorState();
    });
    
    ipcMain.handle('hardware:pressure-sensor:clear-error', async (event, errorCode: string) => {
      try {
        console.log(`[IPCBridge] Clearing pressure sensor error: ${errorCode}`);
        await this.hardware.clearPressureSensorError(errorCode);
        console.log(`[IPCBridge] ✅ Pressure sensor error ${errorCode} cleared successfully`);
        return { success: true };
      } catch (error: any) {
        console.error('[IPCBridge] ❌ Error clearing pressure sensor error:', error);
        throw error;
      }
    });
    
    ipcMain.handle('hardware:pressure-sensor:reinitialize', async (event) => {
      try {
        const success = await this.hardware.reinitializePressureSensor();
        return { success };
      } catch (error: any) {
        console.error('Error re-initializing pressure sensor:', error);
        throw error;
      }
    });

    // GPIO/LEDs/Buttons error handling
    ipcMain.handle('hardware:gpio:error-state', async (event) => {
      return await this.hardware.getGPIOErrorState();
    });
    
    ipcMain.handle('hardware:gpio:clear-error', async (event, errorCode: string) => {
      try {
        await this.hardware.clearGPIOError(errorCode);
        return { success: true };
      } catch (error: any) {
        console.error('Error clearing GPIO error:', error);
        throw error;
      }
    });
    
    ipcMain.handle('hardware:gpio:reinitialize', async (event) => {
      try {
        const success = await this.hardware.reinitializeGPIO();
        return { success };
      } catch (error: any) {
        console.error('Error re-initializing GPIO:', error);
        throw error;
      }
    });

    // Diagnostic hardware (always uses real hardware, ignores mock settings)
    ipcMain.handle('hardware:diagnostic:status', async (event) => {
      return await this.hardware.getDiagnosticStatus();
    });

    ipcMain.handle('hardware:diagnostic:pressure', async (event, chamber: number) => {
      return await this.hardware.getDiagnosticChamberPressure(chamber);
    });

    ipcMain.handle('hardware:diagnostic:valve-status', async (event) => {
      return await this.hardware.getDiagnosticValveStatus();
    });

    ipcMain.handle('hardware:diagnostic:control-valve', async (event, chamber: number, valveType: string, state: boolean) => {
      return await this.hardware.controlDiagnosticValve(chamber, valveType, state);
    });

    ipcMain.handle('hardware:diagnostic:read-gpio', async (event, pin: number) => {
      return await this.hardware.readDiagnosticGPIOPin(pin);
    });

    ipcMain.handle('hardware:diagnostic:set-gpio', async (event, pin: number, value: boolean) => {
      return await this.hardware.setDiagnosticGPIOPin(pin, value);
    });

    ipcMain.handle('hardware:diagnostic:gpio-status', async (event) => {
      return await this.hardware.getDiagnosticGPIOStatus();
    });

    // Calibration
    ipcMain.handle('calibration:get', async (event) => {
      return await this.database.getCalibration();
    });

    ipcMain.handle('calibration:update', async (event, calibration) => {
      return await this.database.updateCalibration(calibration);
    });

    // History
    ipcMain.handle('history:get', async (event, params) => {
      try {
        console.log('[IPC] history:get called with params:', params);
        const result = await this.database.getTestHistory(params);
        console.log('[IPC] history:get returning', result.results?.length || 0, 'results, total:', result.total);
        return result;
      } catch (error: any) {
        console.error('[IPC] history:get error:', error);
        console.error('[IPC] history:get error stack:', error.stack);
        // Return empty result structure to prevent frontend crash
        return { results: [], total: 0 };
      }
    });

    ipcMain.handle('history:clearAll', async (event) => {
      try {
        console.log('[IPC] history:clearAll called');
        const result = await this.database.clearAllTestHistory();
        console.log('[IPC] history:clearAll completed:', result);
        return result;
      } catch (error: any) {
        console.error('[IPC] history:clearAll error:', error);
        throw error;
      }
    });

    // Auth
    ipcMain.handle('auth:login', async (event, username: string, password: string) => {
      try {
        const result = await this.database.authenticateUser(username, password);
        if (result.success && result.user) {
          // Get sender info for session tracking
          const sender = event.sender;
          const webContents = sender;
          const userAgent = webContents?.getUserAgent?.() || 'Electron';
          
          // Delete any existing sessions for this user
          this.database.deleteAllUserSessions(result.user.id);
          
          // Create new session in database
          const sessionToken = await this.database.createSession(
            result.user.id,
            undefined, // IP address not available in Electron IPC
            userAgent
          );
          
          // Store session token and user data
          this.sessionToken = sessionToken;
          // Ensure is_bypassed is explicitly set (handle both number and boolean)
          const isBypassed = result.user.is_bypassed === 1 || result.user.is_bypassed === true;
          
          // Debug logging for bypassed user (only in production)
          const isDevMode = process.env.NODE_ENV === 'development';
          if (!isDevMode) {
            console.log('[IPCBridge] Login - User:', result.user.username, 'is_bypassed from DB:', result.user.is_bypassed, 'type:', typeof result.user.is_bypassed, 'computed isBypassed:', isBypassed);
          }
          
          this.currentUser = {
            id: String(result.user.id),
            username: result.user.username,
            role: result.user.role || 'OPERATOR',
            role_level: result.user.role_level || 0,
            is_bypassed: isBypassed ? 1 : 0,
          };
          
          // Update TestManager with current user info so GPIO button tests use correct operator
          this.testManager.setCurrentUser(
            result.user.id_number || String(result.user.id),
            result.user.username
          );
          
          return {
            success: true,
            user_id: result.user.id,
            username: result.user.username,
            role: result.user.role || 'OPERATOR',
            id: result.user.id,
            id_number: result.user.id_number,
            is_bypassed: isBypassed ? 1 : 0, // Return as number for consistency
            created_at: result.user.created_at || (await require('../utils/TimeUtils').getCurrentTimeISO()),
            session_token: sessionToken, // Return session token for client storage if needed
          };
        }
        return { success: false, error: result.error || 'Invalid credentials' };
      } catch (error: any) {
        console.error('Error during authentication:', error);
        return { success: false, error: error.message || 'Authentication failed' };
      }
    });

    ipcMain.handle('auth:logout', async (event) => {
      try {
        // Delete session from database
        if (this.sessionToken) {
          this.database.deleteSession(this.sessionToken);
        }
        
        // Clear session token and user data
        this.sessionToken = null;
        this.currentUser = null;
        
        // Clear current user in TestManager
        this.testManager.setCurrentUser(null, null);
        
        return { success: true };
      } catch (error: any) {
        console.error('Error during logout:', error);
        // Clear local state even if database deletion fails
        this.sessionToken = null;
        this.currentUser = null;
        // Clear current user in TestManager
        this.testManager.setCurrentUser(null, null);
        return { success: true };
      }
    });

    ipcMain.handle('auth:current-user', async (event) => {
      try {
        // If we have a session token, validate it
        if (this.sessionToken) {
          const user = this.database.validateSession(this.sessionToken);
          if (user) {
            // Ensure is_bypassed is explicitly set (handle both number and boolean)
            const isBypassed = user.is_bypassed === 1 || user.is_bypassed === true;
            // Update current user from validated session
            this.currentUser = {
              id: String(user.id),
              username: user.username,
              role: user.role || 'OPERATOR',
              role_level: user.role_level || 0,
              is_bypassed: isBypassed ? 1 : 0,
            };
            
            // Update TestManager with current user info
            this.testManager.setCurrentUser(
              user.id_number || String(user.id),
              user.username
            );
            
            return {
              success: true,
              user_id: user.id,
              username: user.username,
              role: user.role,
              id: user.id,
              id_number: user.id_number,
              is_bypassed: isBypassed ? 1 : 0, // Return as number for consistency
            };
          } else {
            // Session invalid, clear local state
            this.sessionToken = null;
            this.currentUser = null;
          }
        }
        
        // If we have cached user but no session token, return cached user
        // (for backwards compatibility during transition)
        if (this.currentUser) {
          return {
            success: true,
            user_id: this.currentUser.id,
            username: this.currentUser.username,
            role: this.currentUser.role,
            id: this.currentUser.id,
          };
        }
        
        return { success: false, user: null };
      } catch (error: any) {
        console.error('Error getting current user:', error);
        return { success: false, user: null };
      }
    });

    // Users management
    ipcMain.handle('users:get-all', async (event) => {
      return await this.database.getAllUsers();
    });

    ipcMain.handle('users:create', async (event, userData) => {
      return await this.database.createUser(userData);
    });

    ipcMain.handle('users:update', async (event, userId, updates) => {
      return await this.database.updateUser(userId, updates);
    });

    ipcMain.handle('users:delete', async (event, userId) => {
      return await this.database.deleteUser(userId);
    });

    ipcMain.handle('users:change-password', async (event, currentPassword, newPassword, userId) => {
      // If userId is not provided, use the current logged-in user
      const targetUserId = userId || (this.currentUser?.id);
      if (!targetUserId) {
        throw new Error('User ID is required. Please log in first.');
      }
      return await this.database.changePassword(targetUserId, currentPassword, newPassword);
    });

    // Roles
    ipcMain.handle('roles:get-all', async (event) => {
      return await this.database.getAllRoles();
    });

    ipcMain.handle('roles:get-tab-access', async (event) => {
      return await this.database.getRoleTabAccess();
    });

    ipcMain.handle('roles:update-tab-access', async (event, role, tabs) => {
      return await this.database.updateRoleTabAccess(role, tabs);
    });

    // Diagnostics
    ipcMain.handle('settings:diagnostics', async (event) => {
      return await this.database.getDiagnostics();
    });

    // System time
    ipcMain.handle('settings:get-system-time', async (event) => {
      return await this.database.getSystemTime();
    });

    ipcMain.handle('settings:set-system-time', async (event, datetime) => {
      return await this.database.setSystemTime(datetime);
    });

    ipcMain.handle('settings:backup-database', async (event) => {
      return await this.database.backupDatabase();
    });

    ipcMain.handle('settings:restore-database', async (event, backupPath: string) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return {
            success: false,
            error: 'Unauthorized: Database restore is only available to bypass admin'
          };
        }
        return await this.database.restoreDatabase(backupPath);
      } catch (error: any) {
        return {
          success: false,
          error: error.message || 'Failed to restore database'
        };
      }
    });

    ipcMain.handle('settings:get-serial-number', async (event) => {
      try {
        const serialNumber = await this.database.getSerialNumber();
        return { success: true, serial_number: serialNumber };
      } catch (error: any) {
        return {
          success: false,
          serial_number: '',
          error: error.message
        };
      }
    });

    ipcMain.handle('settings:list-database-backups', async (event) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return {
            success: false,
            error: 'Unauthorized: Database backup listing is only available to bypass admin',
            backups: []
          };
        }

        const dataDir = path.join(this.database['dbPath'], '..');
        const files = await fs.promises.readdir(dataDir);
        const backupFiles = files
          .filter(file => file.startsWith('techmac_unified.db.backup.') || file.endsWith('.db'))
          .map(file => {
            const filePath = path.join(dataDir, file);
            const stats = fs.statSync(filePath);
            return {
              name: file,
              path: filePath,
              size: stats.size,
              modified: stats.mtime.toISOString()
            };
          })
          .sort((a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime());

        return {
          success: true,
          backups: backupFiles,
          data_directory: dataDir
        };
      } catch (error: any) {
        return {
          success: false,
          error: error.message || 'Failed to list database backups',
          backups: []
        };
      }
    });

    // System Reset (Bypass Admin Only - same logic as GeneralSettingsSection)
    ipcMain.handle('system:reset', async (event, options: any) => {
      try {
        // Strict check: Only bypass admin can access this (username: 'admin' with is_bypassed = 1)
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          console.error('System reset attempted by unauthorized user:', this.currentUser?.username, 'is_bypassed:', this.currentUser?.is_bypassed);
          return {
            success: false,
            error: 'Unauthorized: System reset is only available to bypass admin (username: \'admin\' with bypass enabled)',
            output: ''
          };
        }

        console.log('System reset requested by bypass admin (User ID = 1)');
        console.log('Options:', JSON.stringify(options, null, 2));

        // Get project root directory
        const projectRoot = __dirname.includes('/dist/') 
          ? path.resolve(__dirname, '../../../') 
          : process.cwd();
        
        const scriptPath = path.join(projectRoot, 'scripts', 'pre_delivery_cleanup.py');
        
        // Check if script exists
        if (!fs.existsSync(scriptPath)) {
          return {
            success: false,
            error: `Cleanup script not found at: ${scriptPath}`,
            output: ''
          };
        }

        // Build command arguments
        const args: string[] = [];
        
        // Category options
        if (options.all) {
          args.push('--all');
        } else {
          if (options.testData) args.push('--test-data');
          if (options.calibration) args.push('--calibration');
          if (options.state) args.push('--state');
          if (options.config) args.push('--config');
        }

        // Safety options
        if (options.dryRun) args.push('--dry-run');
        if (options.noBackup) args.push('--no-backup');

        // Database path
        if (options.dbPath) {
          args.push('--db-path', options.dbPath);
        }

        // User management
        if (options.keepUsers) {
          args.push('--keep-users', options.keepUsers);
        }
        if (options.removeUsers) {
          args.push('--remove-users', options.removeUsers);
        }

        // System settings
        if (options.disableMock) args.push('--disable-mock');
        if (options.enableLogin) args.push('--enable-login');

        // Skip confirmation prompt (user already confirmed in UI)
        args.push('--yes');

        // Execute Python script
        return new Promise((resolve) => {
          const pythonProcess = spawn('python3', [scriptPath, ...args], {
            cwd: projectRoot,
            env: { ...process.env }
          });

          let stdout = '';
          let stderr = '';

          pythonProcess.stdout.on('data', (data) => {
            const output = data.toString();
            stdout += output;
            console.log('[System Reset]', output.trim());
          });

          pythonProcess.stderr.on('data', (data) => {
            const output = data.toString();
            stderr += output;
            console.error('[System Reset Error]', output.trim());
          });

          pythonProcess.on('close', (code) => {
            let cleanOutput = stdout + (stderr ? '\n--- STDERR ---\n' + stderr : '');
            
            const lines = cleanOutput.split('\n');
            const filteredLines = lines.filter(line => {
              const trimmed = line.trim();
              if (trimmed.startsWith('=') && trimmed.length > 20) return false;
              if (trimmed.includes('[System Reset]') && trimmed.includes('===')) return false;
              if (trimmed.toLowerCase().includes('clearing:') && trimmed.includes('===')) return false;
              if (trimmed.toLowerCase().includes('resetting:') && trimmed.includes('===')) return false;
              if (trimmed.toLowerCase().includes('cleaning:') && trimmed.includes('===')) return false;
              return true;
            });
            
            cleanOutput = filteredLines.join('\n').trim();
            
            if (code === 0) {
              resolve({
                success: true,
                error: null,
                output: cleanOutput || 'System reset completed successfully.',
                exitCode: code
              });
            } else {
              resolve({
                success: false,
                error: `Script exited with code ${code}`,
                output: cleanOutput,
                exitCode: code
              });
            }
          });

          pythonProcess.on('error', (error) => {
            resolve({
              success: false,
              error: `Failed to execute script: ${error.message}`,
              output: stderr || stdout,
              exitCode: -1
            });
          });
        });
      } catch (error: any) {
        console.error('Error executing system reset:', error);
        return {
          success: false,
          error: error.message || 'Unknown error during system reset',
          output: ''
        };
      }
    });

    // Archive Creation (Bypass Admin Only - User ID = 1)
    ipcMain.handle('system:create-archive', async (event) => {
      try {
        // Strict check: Only bypass admin can access this (username: 'admin' with is_bypassed = 1)
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          console.error('Archive creation attempted by unauthorized user:', this.currentUser?.username, 'is_bypassed:', this.currentUser?.is_bypassed);
          return {
            success: false,
            error: 'Unauthorized: Archive creation is only available to bypass admin (username: \'admin\' with bypass enabled)',
            archivePath: null
          };
        }

        console.log('Archive creation requested by bypass admin (User ID = 1)');

        // Get project root directory
        const projectRoot = __dirname.includes('/dist/') 
          ? path.resolve(__dirname, '../../../') 
          : process.cwd();
        
        const archiveName = 'Air_Leakage_Test.tar.gz';
        const archivePath = path.join(projectRoot, '..', archiveName);
        const sourceDir = projectRoot;
        const sourceDirName = path.basename(projectRoot);

        console.log(`Creating archive: ${archivePath}`);
        console.log(`Source directory: ${sourceDir}`);

        // Create archive using tar command
        return new Promise((resolve) => {
          // Change to parent directory and archive the project folder
          const parentDir = path.dirname(sourceDir);
          const tarProcess = spawn('tar', [
            '-czf',
            archivePath,
            '-C',
            parentDir,
            sourceDirName
          ], {
            cwd: parentDir,
            env: { ...process.env }
          });

          let stderr = '';
          let stdout = '';
          let fileCount = 0;
          let totalSize = 0;

          // Track progress by parsing tar output
          tarProcess.stdout.on('data', (data) => {
            const output = data.toString();
            stdout += output;
            // Parse file count from verbose output if available
            const lines = output.split('\n').filter((line: string) => line.trim());
            fileCount += lines.length;
          });

          tarProcess.stderr.on('data', (data) => {
            const output = data.toString();
            stderr += output;
            // Send progress updates to frontend
            if (this.mainWindow && !this.mainWindow.isDestroyed()) {
              // Try to extract progress info from stderr
              const progressMatch = output.match(/(\d+)\s+blocks/);
              if (progressMatch) {
                const blocks = parseInt(progressMatch[1], 10);
                // Estimate progress (rough approximation)
                this.mainWindow.webContents.send('archive:progress', {
                  progress: Math.min(95, Math.floor(blocks / 100)), // Rough estimate
                  message: `Archiving... (${blocks} blocks)`,
                  fileCount: fileCount
                });
              } else {
                // Send generic progress update
                this.mainWindow.webContents.send('archive:progress', {
                  progress: 50,
                  message: 'Archiving files...',
                  fileCount: fileCount
                });
              }
            }
          });

          tarProcess.on('close', (code) => {
            if (code === 0) {
              // Check if archive was created
              if (fs.existsSync(archivePath)) {
                const stats = fs.statSync(archivePath);
                totalSize = stats.size;
                
                // Send completion
                if (this.mainWindow && !this.mainWindow.isDestroyed()) {
                  this.mainWindow.webContents.send('archive:progress', {
                    progress: 100,
                    message: 'Archive created successfully!',
                    fileCount: fileCount,
                    archivePath: archivePath,
                    archiveSize: totalSize
                  });
                }

                console.log(`Archive created successfully: ${archivePath} (${(totalSize / 1024 / 1024).toFixed(2)} MB)`);
                resolve({
                  success: true,
                  error: null,
                  archivePath: archivePath,
                  archiveSize: totalSize,
                  fileCount: fileCount
                });
              } else {
                const errorMsg = 'Archive file was not created';
                console.error(errorMsg);
                resolve({
                  success: false,
                  error: errorMsg,
                  archivePath: null
                });
              }
            } else {
              const errorMsg = `tar command exited with code ${code}. ${stderr || stdout}`;
              console.error(errorMsg);
              resolve({
                success: false,
                error: errorMsg,
                archivePath: null
              });
            }
          });

          tarProcess.on('error', (error) => {
            const errorMsg = `Failed to execute tar command: ${error.message}`;
            console.error(errorMsg);
            resolve({
              success: false,
              error: errorMsg,
              archivePath: null
            });
          });
        });
      } catch (error: any) {
        console.error('Error creating archive:', error);
        return {
          success: false,
          error: error.message || 'Unknown error during archive creation',
          archivePath: null
        };
      }
    });

    // Create Archive and Export to USB (Bypass Admin Only - User ID = 1)
    ipcMain.handle('system:create-and-export-archive-to-usb', async (event, usbPath: string) => {
      try {
        // Strict check: Only bypass admin can access this (username: 'admin' with is_bypassed = 1)
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          console.error('Archive create and export attempted by unauthorized user:', this.currentUser?.username, 'is_bypassed:', this.currentUser?.is_bypassed);
          return {
            success: false,
            error: 'Unauthorized: Archive creation and export is only available to bypass admin (username: \'admin\' with bypass enabled)',
            file_path: null
          };
        }

        console.log('Archive creation and export to USB requested by bypass admin (User ID = 1)');

        const serialNumber = await this.database.getSerialNumber();
        const projectRoot = '/home/bot/Air_Leakage_Test';
        const archiveName = serialNumber 
          ? `Air_Leakage_Test_${serialNumber}.tar.gz`
          : 'Air_Leakage_Test.tar.gz';
        const archivePath = '/tmp/' + archiveName;

        // Send initial progress
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send('archive:progress', {
            progress: 0,
            message: 'Starting archive creation...'
          });
        }

        // Step 1: Create archive using tar -czvf with -C to avoid absolute paths in archive
        // This ensures the archive contains 'Air_Leakage_Test/' not '/home/bot/Air_Leakage_Test/'
        console.log(`Creating archive: ${archivePath}`);
        console.log(`Source directory: ${projectRoot}`);

        await new Promise<void>((resolve, reject) => {
          const parentDir = path.dirname(projectRoot);
          const sourceDirName = path.basename(projectRoot);
          const tarProcess = spawn('tar', [
            '-czvf',
            archivePath,
            '-C',
            parentDir,
            sourceDirName
          ], {
            cwd: parentDir,
            env: { ...process.env }
          });

          let stderr = '';
          let stdout = '';
          let fileCount = 0;

          tarProcess.stdout.on('data', (data) => {
            const output = data.toString();
            stdout += output;
            const lines = output.split('\n').filter((line: string) => line.trim());
            fileCount += lines.length;
          });

          tarProcess.stderr.on('data', (data) => {
            const output = data.toString();
            stderr += output;
            // Send progress updates to frontend
            if (this.mainWindow && !this.mainWindow.isDestroyed()) {
              const progressMatch = output.match(/(\d+)\s+blocks/);
              if (progressMatch) {
                const blocks = parseInt(progressMatch[1], 10);
                this.mainWindow.webContents.send('archive:progress', {
                  progress: Math.min(70, Math.floor(blocks / 150)), // Reserve 70% for archive, 30% for export
                  message: `Creating archive... (${blocks} blocks)`,
                  fileCount: fileCount
                });
              } else {
                this.mainWindow.webContents.send('archive:progress', {
                  progress: 40,
                  message: 'Archiving files...',
                  fileCount: fileCount
                });
              }
            }
          });

          tarProcess.on('close', (code) => {
            if (code === 0) {
              if (fs.existsSync(archivePath)) {
                const stats = fs.statSync(archivePath);
                console.log(`Archive created successfully: ${archivePath} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);
                
                if (this.mainWindow && !this.mainWindow.isDestroyed()) {
                  this.mainWindow.webContents.send('archive:progress', {
                    progress: 70,
                    message: 'Archive created. Copying to USB...',
                    fileCount: fileCount,
                    archiveSize: stats.size
                  });
                }
                resolve();
              } else {
                reject(new Error('Archive file was not created'));
              }
            } else {
              reject(new Error(`tar command exited with code ${code}. ${stderr || stdout}`));
            }
          });

          tarProcess.on('error', (error) => {
            reject(new Error(`Failed to execute tar command: ${error.message}`));
          });
        });

        // Step 2: Export to USB
        console.log(`Exporting archive to USB: ${usbPath}`);
        
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send('archive:progress', {
            progress: 75,
            message: 'Copying archive to USB device...'
          });
        }

        const archiveBuffer = await fs.promises.readFile(archivePath);
        const exportResult = await this.usbService.exportToUSB(usbPath, archiveBuffer, archiveName);
        
        if (!exportResult.success) {
          // Clean up temp archive
          try {
            await fs.promises.unlink(archivePath);
          } catch (cleanupError) {
            console.warn('Failed to clean up temp archive file:', cleanupError);
          }
          
          return {
            success: false,
            error: exportResult.message || 'Failed to export archive to USB',
            file_path: null
          };
        }

        // Step 3: Clean up temp archive
        try {
          await fs.promises.unlink(archivePath);
        } catch (cleanupError) {
          console.warn('Failed to clean up temp archive file:', cleanupError);
        }

        // Send completion
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send('archive:progress', {
            progress: 100,
            message: 'Archive created and exported successfully!',
            file_path: exportResult.file_path
          });
        }

        console.log(`Archive exported successfully to: ${exportResult.file_path}`);
        return {
          success: true,
          error: null,
          file_path: exportResult.file_path,
          message: 'Archive created and exported successfully to USB'
        };
      } catch (error: any) {
        console.error('Error creating and exporting archive to USB:', error);
        
        // Try to clean up temp archive on error
        const tempArchivePath = '/tmp/Air_Leakage_Test.tar.gz';
        try {
          if (fs.existsSync(tempArchivePath)) {
            await fs.promises.unlink(tempArchivePath);
          }
        } catch (cleanupError) {
          console.warn('Failed to clean up temp archive file on error:', cleanupError);
        }
        
        return {
          success: false,
          error: error.message || 'Unknown error during archive creation and export',
          file_path: null
        };
      }
    });

    // Archive Export to USB (Bypass Admin Only - User ID = 1)
    ipcMain.handle('system:export-archive-to-usb', async (event, usbPath: string) => {
      try {
        // Strict check: Only bypass admin can access this (username: 'admin' with is_bypassed = 1)
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          console.error('Archive export attempted by unauthorized user:', this.currentUser?.username, 'is_bypassed:', this.currentUser?.is_bypassed);
          return {
            success: false,
            error: 'Unauthorized: Archive export is only available to bypass admin (username: \'admin\' with bypass enabled)',
            file_path: null
          };
        }

        console.log('Archive export to USB requested by bypass admin (User ID = 1)');

        // Get project root directory
        const projectRoot = __dirname.includes('/dist/') 
          ? path.resolve(__dirname, '../../../') 
          : process.cwd();
        
        const archiveName = 'Air_Leakage_Test.tar.gz';
        const archivePath = path.join(projectRoot, '..', archiveName);

        // Check if archive exists
        if (!fs.existsSync(archivePath)) {
          return {
            success: false,
            error: `Archive file not found: ${archivePath}. Please create the archive first.`,
            file_path: null
          };
        }

        // Use USBService to export the file
        try {
          const archiveBuffer = await fs.promises.readFile(archivePath);
          const result = await this.usbService.exportToUSB(usbPath, archiveBuffer, archiveName);
          
          if (result.success) {
            console.log(`Archive exported successfully to: ${result.file_path}`);
            return {
              success: true,
              error: null,
              file_path: result.file_path,
              message: result.message
            };
          } else {
            return {
              success: false,
              error: result.message || 'Failed to export archive to USB',
              file_path: null
            };
          }
        } catch (usbError: any) {
          console.error('Error exporting archive to USB:', usbError);
          return {
            success: false,
            error: usbError.message || 'Failed to export archive to USB',
            file_path: null
          };
        }
      } catch (error: any) {
        console.error('Error exporting archive to USB:', error);
        return {
          success: false,
          error: error.message || 'Unknown error during archive export',
          file_path: null
        };
      }
    });

    // System Update from USB Archive
    ipcMain.handle('system:update-from-usb', async (event, usbPath: string, filePath: string, postUpdateAction: 'reboot' | 'build' | 'build-reboot' = 'reboot') => {
      try {
        console.log('System update from USB archive requested');
        console.log(`USB Path: ${usbPath}, File Path: ${filePath}, Post-Update Action: ${postUpdateAction}`);

        // Validate file is .tar.gz
        if (!filePath.toLowerCase().endsWith('.tar.gz')) {
          return {
            success: false,
            error: 'Selected file must be a .tar.gz archive'
          };
        }

        // Validate file exists
        if (!fs.existsSync(filePath)) {
          return {
            success: false,
            error: `Archive file not found: ${filePath}`
          };
        }

        const projectRoot = '/home/bot/Air_Leakage_Test';
        const backupBasePath = '/home/bot/Air_Leakage_Test_Backup';
        const tempArchivePath = '/tmp/system_update_archive.tar.gz';

        // Step 1: Copy archive to temp location
        console.log('Copying archive to temp location...');
        await fs.promises.copyFile(filePath, tempArchivePath);

        // Step 2: Manage backup directories (keep max 3 backups with date stamps)
        console.log('Managing backup directories...');
        const parentDir = path.dirname(projectRoot);
        
        // Helper function to get all existing backup directories
        const getExistingBackups = async (): Promise<Array<{ name: string; path: string; mtime: number }>> => {
          const backups: Array<{ name: string; path: string; mtime: number }> = [];
          try {
            const entries = await fs.promises.readdir(parentDir);
            for (const entry of entries) {
              if (entry.startsWith('Air_Leakage_Test_Backup')) {
                const backupPath = path.join(parentDir, entry);
                const stats = await fs.promises.stat(backupPath);
                if (stats.isDirectory()) {
                  backups.push({
                    name: entry,
                    path: backupPath,
                    mtime: stats.mtimeMs
                  });
                }
              }
            }
          } catch (error) {
            console.warn('Error reading backup directories:', error);
          }
          return backups.sort((a, b) => b.mtime - a.mtime); // Sort by modification time, newest first
        };

        // If backup base path exists, rename it with date stamp
        if (fs.existsSync(backupBasePath)) {
          const now = new Date();
          const year = now.getFullYear();
          const month = String(now.getMonth() + 1).padStart(2, '0');
          const day = String(now.getDate()).padStart(2, '0');
          const dateStr = `${year}-${month}-${day}`; // Format: YYYY-MM-DD
          const datedBackupPath = `${backupBasePath}_${dateStr}`;
          console.log(`Renaming existing backup to: ${datedBackupPath}`);
          await fs.promises.rename(backupBasePath, datedBackupPath);
        }

        // Get all backups and keep only the 3 most recent
        const allBackups = await getExistingBackups();
        if (allBackups.length > 3) {
          // Delete oldest backups (keep 3 most recent)
          const backupsToDelete = allBackups.slice(3);
          for (const backup of backupsToDelete) {
            console.log(`Removing old backup: ${backup.name}`);
            await new Promise<void>((resolve, reject) => {
              const rmProcess = spawn('rm', ['-rf', backup.path], { stdio: 'inherit' });
              rmProcess.on('close', (code) => {
                if (code === 0) {
                  resolve();
                } else {
                  console.warn(`Failed to remove old backup ${backup.name}, continuing...`);
                  resolve(); // Don't fail the whole process if cleanup fails
                }
              });
              rmProcess.on('error', (error) => {
                console.warn(`Error removing old backup ${backup.name}:`, error);
                resolve(); // Don't fail the whole process if cleanup fails
              });
            });
          }
        }

        // Step 3: Stop session cleanup interval before renaming (database will be moved)
        // This prevents SQLITE_READONLY_DBMOVED errors during the update process
        if (this.sessionCleanupInterval) {
          clearInterval(this.sessionCleanupInterval);
          this.sessionCleanupInterval = null;
          console.log('Session cleanup interval stopped (database will be moved)');
        }

        // Step 4: Rename current directory to backup
        console.log(`Renaming ${projectRoot} to ${backupBasePath}...`);
        await fs.promises.rename(projectRoot, backupBasePath);
        console.log('Directory renamed to backup');

        // Step 5: Create parent directory if it doesn't exist
        if (!fs.existsSync(parentDir)) {
          await fs.promises.mkdir(parentDir, { recursive: true });
        }

        // Step 6: Extract archive to project root
        // First, check archive structure to handle both old (absolute paths) and new (relative paths) formats
        console.log(`Checking archive structure...`);
        let needsStripComponents = false;
        let stripCount = 0;
        try {
          const listProcess = spawn('tar', ['-tzf', tempArchivePath], { stdio: 'pipe' });
          let archiveList = '';
          listProcess.stdout.on('data', (data) => {
            archiveList += data.toString();
          });
          await new Promise<void>((resolve, reject) => {
            listProcess.on('close', (code) => {
              if (code === 0) {
                // Check archive structure
                // Priority: Check for correct format first (Air_Leakage_Test/) - this is what our creation functions produce
                const firstLine = archiveList.split('\n').find(line => line.trim());
                if (firstLine) {
                  if (firstLine.startsWith('Air_Leakage_Test/')) {
                    // Correct format: Air_Leakage_Test/ (produced by our creation functions)
                    // This is the expected format from system:create-archive and system:create-and-export-archive-to-usb
                    needsStripComponents = false;
                    console.log(`Archive structure: correct format detected (Air_Leakage_Test/) - matches archive creation format`);
                  } else if (firstLine.startsWith('/home/bot/Air_Leakage_Test/')) {
                    // Legacy absolute path with leading slash: /home/bot/Air_Leakage_Test/
                    needsStripComponents = true;
                    stripCount = 3; // /home/bot/Air_Leakage_Test
                    console.log(`Archive structure: legacy absolute paths detected (leading slash), will strip ${stripCount} components`);
                  } else if (firstLine.startsWith('home/bot/Air_Leakage_Test/')) {
                    // Legacy path without leading slash: home/bot/Air_Leakage_Test/
                    needsStripComponents = true;
                    stripCount = 2; // home/bot
                    console.log(`Archive structure: legacy nested paths detected, will strip ${stripCount} components`);
                  } else {
                    // Unknown structure, try without stripping (assume correct format)
                    needsStripComponents = false;
                    console.log(`Archive structure: unknown format, assuming correct format and attempting normal extraction`);
                  }
                }
                resolve();
              } else {
                reject(new Error(`Failed to list archive contents: tar exited with code ${code}`));
              }
            });
            listProcess.on('error', reject);
          });
        } catch (error) {
          console.warn('Could not check archive structure, assuming relative paths:', error);
          needsStripComponents = false;
        }

        console.log(`Extracting archive to ${projectRoot}...`);
        await new Promise<void>((resolve, reject) => {
          const tarArgs = ['-xzf', tempArchivePath];
          
          if (needsStripComponents) {
            // Use --strip-components to remove leading path components
            tarArgs.push(`--strip-components=${stripCount}`, '-C', parentDir);
            console.log(`Using --strip-components=${stripCount} to handle nested paths`);
          } else {
            // Archive has relative paths like Air_Leakage_Test/
            // Extract normally to parent directory
            tarArgs.push('-C', parentDir);
          }
          
          const extractProcess = spawn('tar', tarArgs, { stdio: 'inherit' });

          extractProcess.on('close', (code) => {
            if (code === 0) {
              console.log('Archive extracted successfully');
              resolve();
            } else {
              reject(new Error(`Failed to extract archive: tar exited with code ${code}`));
            }
          });
          extractProcess.on('error', reject);
        });

        // Step 7: Restart session cleanup interval after extraction (database is now at new location)
        // Note: If app will reboot, this won't matter, but if build-only option is used, we need it
        if (postUpdateAction === 'build') {
          this.startSessionCleanup();
          console.log('Session cleanup interval restarted');
        }

        // Step 8: Clean up temp archive file
        try {
          await fs.promises.unlink(tempArchivePath);
        } catch (cleanupError) {
          console.warn('Failed to clean up temp archive file:', cleanupError);
        }

        // Step 9: Post-update action (reboot, build, or build-reboot)
        if (postUpdateAction === 'build' || postUpdateAction === 'build-reboot') {
          console.log('Building application...');
          
          // Change to project directory and run npm run build
          await new Promise<void>((resolve, reject) => {
            const buildProcess = spawn('npm', ['run', 'build'], {
              cwd: projectRoot,
              stdio: 'inherit',
              env: { ...process.env }
            });

            buildProcess.on('close', (code) => {
              if (code === 0) {
                console.log('Build completed successfully');
                resolve();
              } else {
                reject(new Error(`Build failed with exit code ${code}`));
              }
            });

            buildProcess.on('error', (error) => {
              reject(new Error(`Failed to start build process: ${error.message}`));
            });
          });
        }

        if (postUpdateAction === 'reboot' || postUpdateAction === 'build-reboot') {
          console.log('Rebooting system...');
          
          const rebootProcess = spawn('sudo', ['reboot'], {
            detached: true,
            stdio: 'ignore'
          });
          rebootProcess.unref();

          // Give the reboot command a moment to execute
          await new Promise(resolve => setTimeout(resolve, 2000));
        }

        const finalMessage = postUpdateAction === 'reboot'
          ? 'System update completed. System will reboot shortly.'
          : postUpdateAction === 'build'
          ? 'System update and build completed successfully.'
          : 'System update and build completed. System will reboot shortly.';

        return {
          success: true,
          message: finalMessage,
          action: postUpdateAction
        };
      } catch (error: any) {
        console.error('Error during system update:', error);
        return {
          success: false,
          error: error.message || 'Unknown error during system update'
        };
      }
    });

    // Barcode
    ipcMain.handle('barcode:validate', async (event, barcode, testMode, userId, username) => {
      const result = await this.database.validateBarcode(barcode, testMode, userId, username);
      
      // If validation was successful and in sequential mode, broadcast updated counter status
      if (testMode === 'sequential' && result.status === 'success' && result.valid) {
        try {
          const counterStatus = await this.database.getCounterStatus();
          this.broadcastCounterUpdate(counterStatus);
        } catch (error) {
          console.error('Error broadcasting counter update after barcode validation:', error);
        }
      }
      
      return result;
    });

    ipcMain.handle('barcode:scan', async (event, barcode, testMode, userId, username) => {
      return await this.database.scanBarcode(barcode, testMode, userId, username);
    });

    // Hardware - Valves
    ipcMain.handle('hardware:valves:status', async (event) => {
      return await this.hardware.getValveStatus();
    });

    ipcMain.handle('hardware:valves:chamber-status', async (event, chamber) => {
      return await this.hardware.getChamberValveStatus(chamber);
    });

    ipcMain.handle('hardware:valves:control', async (event, chamber, valveType, state) => {
      return await this.hardware.controlValve(chamber, valveType, state);
    });

    ipcMain.handle('hardware:valves:close-chamber', async (event, chamber) => {
      return await this.hardware.closeChamberValves(chamber);
    });

    ipcMain.handle('hardware:valves:close-all', async (event) => {
      return await this.hardware.closeAllValves();
    });

    // Hardware - Pressure
    ipcMain.handle('hardware:pressure:chamber', async (event, chamber) => {
      return await this.hardware.getChamberPressure(chamber);
    });

    ipcMain.handle('hardware:pressure:all-channels', async (event) => {
      return await this.hardware.getAllPressureChannels();
    });

    // Hardware - GPIO
    ipcMain.handle('hardware:gpio:read', async (event, pin) => {
      return await this.hardware.readGPIOPin(pin);
    });

    ipcMain.handle('hardware:gpio:set', async (event, pin, value) => {
      return await this.hardware.setGPIOPin(pin, value);
    });

    ipcMain.handle('hardware:gpio:status', async (event) => {
      return await this.hardware.getGPIOStatus();
    });

    ipcMain.handle('hardware:gpio:config', async (event) => {
      return await this.hardware.getGPIOConfig();
    });

    // Hardware - Printer
    ipcMain.handle('hardware:printer:status', async (event) => {
      this.ensurePrinterMonitoringStarted();
      return await this.hardware.getPrinterStatus();
    });

    ipcMain.handle('hardware:printer:test', async (event) => {
      this.ensurePrinterMonitoringStarted();
      return await this.hardware.printTestPage();
    });

    ipcMain.handle('hardware:printer:print-custom-zpl', async (event, zpl: string) => {
      this.ensurePrinterMonitoringStarted();
      return await this.hardware.printCustomZPL(zpl);
    });

    ipcMain.handle('hardware:printer:device', async (event) => {
      this.ensurePrinterMonitoringStarted();
      return await this.hardware.getPrinterDevice();
    });

    ipcMain.handle('hardware:printer:reinitialize', async (event, devicePath?: string) => {
      this.ensurePrinterMonitoringStarted();
      try {
        await this.hardware.reinitializePrinter(devicePath);
        const status = await this.hardware.getPrinterStatus();
        if (status.available && status.connected) {
          return {
            status: 'success',
            message: `Printer reinitialized successfully at ${status.device_path || 'unknown'}`,
            device_path: status.device_path,
          };
        } else {
          return {
            status: 'error',
            message: 'Printer reinitialized but not available or connected',
          };
        }
      } catch (error: any) {
        return {
          status: 'error',
          message: error?.message || 'Failed to reinitialize printer',
        };
      }
    });

    // Calibration
    ipcMain.handle('calibration:get-chambers', async (event) => {
      return await this.database.getCalibrationChambers();
    });

    ipcMain.handle('calibration:set-chamber-offset', async (event, chamberId, offset, knownPressure) => {
      await this.database.setChamberOffset(chamberId, offset, knownPressure);
      // Apply the offset to the pressure sensor immediately
      await this.hardware.applyCalibrationOffset(chamberId, offset);
      return { success: true };
    });

    ipcMain.handle('calibration:get-history', async (event, limit, chamber) => {
      return await this.database.getCalibrationHistory(limit, chamber);
    });

    // History
    ipcMain.handle('history:get-details', async (event, testId) => {
      return await this.database.getTestRunWithChambers(testId);
    });

    ipcMain.handle('history:diagnose-visibility', async (event, testId: number, filters?: any) => {
      return await this.database.diagnoseTestHistoryVisibility(testId, filters);
    });

    ipcMain.handle('history:link-overrides', async (event, testId?: number) => {
      return await this.database.linkUnlinkedOverrides(testId);
    });

    ipcMain.handle('history:export-csv', async (event, filters) => {
      return await this.database.exportHistoryToCSV(filters);
    });

    ipcMain.handle('history:export-excel', async (event, filters) => {
      const buffer = await this.database.exportHistoryToExcel(filters);
      // Convert Buffer to base64 for IPC transfer
      return buffer.toString('base64');
    });

    ipcMain.handle('history:export-pdf', async (event, testId) => {
      return await this.database.exportTestToPDF(testId);
    });

    // USB Operations
    ipcMain.handle('usb:status', async (event) => {
      this.ensureUSBMonitoringStarted();
      return await this.usbService.getStatus();
    });

    ipcMain.handle('usb:export', async (event, usbPath: string, data: string, filename: string) => {
      this.ensureUSBMonitoringStarted();
      return await this.usbService.exportToUSB(usbPath, data, filename);
    });

    ipcMain.handle('usb:export-history', async (event, usbPath: string, filters: any) => {
      this.ensureUSBMonitoringStarted();
      const csvData = await this.database.exportHistoryToCSV(filters);
      const { getCurrentTimeISO } = require('../utils/TimeUtils');
      const timestamp = (await getCurrentTimeISO()).replace(/[:.]/g, '-').slice(0, -5);
      const serialNumber = await this.database.getSerialNumber();
      const filename = serialNumber 
        ? `Test_History_${serialNumber}_${timestamp}.csv`
        : `Test_History_${timestamp}.csv`;
      return await this.usbService.exportToUSB(usbPath, csvData, filename);
    });

    ipcMain.handle('usb:export-history-excel', async (event, usbPath: string, filters: any) => {
      this.ensureUSBMonitoringStarted();
      const excelBuffer = await this.database.exportHistoryToExcel(filters);
      const { getCurrentTimeISO } = require('../utils/TimeUtils');
      const timestamp = (await getCurrentTimeISO()).replace(/[:.]/g, '-').slice(0, -5);
      const serialNumber = await this.database.getSerialNumber();
      const filename = serialNumber 
        ? `Test_History_${serialNumber}_${timestamp}.xlsx`
        : `Test_History_${timestamp}.xlsx`;
      return await this.usbService.exportToUSB(usbPath, excelBuffer, filename);
    });

    ipcMain.handle('usb:list-files', async (event, usbPath: string, fileExtension?: string) => {
      this.ensureUSBMonitoringStarted();
      return await this.usbService.listFiles(usbPath, fileExtension);
    });

    ipcMain.handle('usb:read-file', async (event, usbPath: string, filePath: string) => {
      this.ensureUSBMonitoringStarted();
      return await this.usbService.readFile(usbPath, filePath);
    });

    ipcMain.handle('file:list-local', async (event, directoryPath: string, fileExtension?: string) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return {
            success: false,
            message: 'Unauthorized: File listing is only available to bypass admin',
            files: []
          };
        }

        const stats = await fs.promises.stat(directoryPath);
        if (!stats.isDirectory()) {
          return {
            success: false,
            message: `Path is not a directory: ${directoryPath}`,
            files: []
          };
        }

        const entries = await fs.promises.readdir(directoryPath, { withFileTypes: true });
        const files: Array<{ name: string; path: string; size: number; modified: string; isDirectory: boolean }> = [];

        for (const entry of entries) {
          const fullPath = path.join(directoryPath, entry.name);
          
          try {
            const entryStats = await fs.promises.stat(fullPath);
            const isDirectory = entryStats.isDirectory();
            
            if (entry.name.startsWith('.')) continue;
            
            if (fileExtension && !isDirectory && !entry.name.toLowerCase().endsWith(fileExtension.toLowerCase())) {
              continue;
            }

            files.push({
              name: entry.name,
              path: fullPath,
              size: isDirectory ? 0 : entryStats.size,
              modified: entryStats.mtime.toISOString(),
              isDirectory
            });
          } catch (err) {
            continue;
          }
        }

        files.sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) {
            return a.isDirectory ? -1 : 1;
          }
          return a.name.localeCompare(b.name);
        });

        return {
          success: true,
          files
        };
      } catch (error: any) {
        return {
          success: false,
          message: error.message || 'Failed to list files',
          files: []
        };
      }
    });

    // App-level handlers
    ipcMain.handle('app:set-current-page', async (event, page: 'main' | 'other') => {
      try {
        // Notify TestManager about current page
        this.testManager.setCurrentPage(page === 'main');
        return { success: true };
      } catch (error: any) {
        console.error('Error setting current page:', error);
        return { success: false, error: error.message };
      }
    });

    ipcMain.handle('app:set-start-button-disabled', async (event, disabled: boolean) => {
      try {
        // Notify TestManager about UI start button disabled state
        this.testManager.setUIStartButtonDisabled(disabled);
        return { success: true };
      } catch (error: any) {
        console.error('Error setting start button disabled state:', error);
        return { success: false, error: error.message };
      }
    });

    ipcMain.handle('app:set-loaded-reference', async (event, referenceId: string | null, barcode: string | null = null, counter: number | null = null) => {
      try {
        // Notify TestManager about loaded reference state (for hardware button validation)
        this.testManager.setLoadedReference(referenceId, barcode, counter);
        return { success: true };
      } catch (error: any) {
        console.error('Error setting loaded reference state:', error);
        return { success: false, error: error.message };
      }
    });

    ipcMain.handle('app:clear-loaded-reference', async (event) => {
      try {
        // Notify TestManager to clear loaded reference state
        this.testManager.clearLoadedReference();
        return { success: true };
      } catch (error: any) {
        console.error('Error clearing loaded reference state:', error);
        return { success: false, error: error.message };
      }
    });

    ipcMain.handle('app:set-test-mode', async (event, mode: 'manual' | 'reference' | 'sequential') => {
      try {
        // Notify TestManager about current test mode (for hardware button validation)
        this.testManager.setTestMode(mode);
        return { success: true };
      } catch (error: any) {
        console.error('Error setting test mode:', error);
        return { success: false, error: error.message };
      }
    });

    // Error History handlers
    ipcMain.handle('error-history:get', async (event, filters: any) => {
      try {
        // Normalize filters - ensure proper types and values
        const normalizedFilters: any = {}
        
        if (filters) {
          // Validate and normalize limit
          if (filters.limit !== undefined) {
            const limit = Number(filters.limit)
            if (!isNaN(limit) && limit > 0) {
              normalizedFilters.limit = Math.min(limit, 1000) // Cap at 1000
            }
          }
          
          // Validate and normalize offset
          if (filters.offset !== undefined) {
            const offset = Number(filters.offset)
            if (!isNaN(offset) && offset >= 0) {
              normalizedFilters.offset = offset
            }
          }
          
          // Validate and normalize severity
          if (filters.severity && typeof filters.severity === 'string') {
            const validSeverities = ['low', 'medium', 'high', 'critical']
            if (validSeverities.includes(filters.severity.toLowerCase())) {
              normalizedFilters.severity = filters.severity.toLowerCase()
            }
          }
          
          // Validate and normalize phase
          if (filters.phase && typeof filters.phase === 'string') {
            const validPhases = ['FILLING', 'REGULATING', 'STABILIZING', 'TESTING', 'EMPTYING', 'IDLE']
            if (validPhases.includes(filters.phase.toUpperCase())) {
              normalizedFilters.phase = filters.phase.toUpperCase()
            }
          }
          
          // Validate and normalize chamber_number
          if (filters.chamber_number !== undefined && filters.chamber_number !== null) {
            const chamberNum = Number(filters.chamber_number)
            if (!isNaN(chamberNum) && chamberNum > 0) {
              normalizedFilters.chamber_number = chamberNum
            }
          }
          
          // Validate and normalize dates
          if (filters.start_date) {
            try {
              const startDate = typeof filters.start_date === 'string' 
                ? new Date(filters.start_date) 
                : filters.start_date
              if (!isNaN(startDate.getTime())) {
                normalizedFilters.start_date = startDate
              }
            } catch (dateError) {
              console.warn('[IPCBridge] Invalid start_date filter:', filters.start_date)
            }
          }
          
          if (filters.end_date) {
            try {
              const endDate = typeof filters.end_date === 'string' 
                ? new Date(filters.end_date) 
                : filters.end_date
              if (!isNaN(endDate.getTime())) {
                normalizedFilters.end_date = endDate
              }
            } catch (dateError) {
              console.warn('[IPCBridge] Invalid end_date filter:', filters.end_date)
            }
          }
        }
        
        // Get error history and count
        const errors = this.database.getErrorHistory(normalizedFilters)
        const total = this.database.getErrorHistoryCount(normalizedFilters)
        
        // Ensure response structure matches frontend expectations
        const response = {
          errors: Array.isArray(errors) ? errors : [],
          total: typeof total === 'number' ? total : 0,
          limit: normalizedFilters.limit || 200,
          offset: normalizedFilters.offset || 0,
        }
        
        return response
      } catch (error: any) {
        console.error('[IPCBridge] Error getting error history:', error?.message || error)
        console.error('[IPCBridge] Filters:', JSON.stringify(filters, null, 2))
        if (error?.stack) {
          console.error('[IPCBridge] Stack trace:', error.stack)
        }
        // Return empty response instead of throwing to prevent frontend crashes
        return {
          errors: [],
          total: 0,
          limit: filters?.limit || 200,
          offset: filters?.offset || 0,
        }
      }
    });

    ipcMain.handle('error-history:count', async (event, filters: any) => {
      try {
        // Normalize filters (same as get handler, but without limit/offset)
        const normalizedFilters: any = {}
        
        if (filters) {
          // Validate and normalize severity
          if (filters.severity && typeof filters.severity === 'string') {
            const validSeverities = ['low', 'medium', 'high', 'critical']
            if (validSeverities.includes(filters.severity.toLowerCase())) {
              normalizedFilters.severity = filters.severity.toLowerCase()
            }
          }
          
          // Validate and normalize phase
          if (filters.phase && typeof filters.phase === 'string') {
            const validPhases = ['FILLING', 'REGULATING', 'STABILIZING', 'TESTING', 'EMPTYING', 'IDLE']
            if (validPhases.includes(filters.phase.toUpperCase())) {
              normalizedFilters.phase = filters.phase.toUpperCase()
            }
          }
          
          // Validate and normalize chamber_number
          if (filters.chamber_number !== undefined && filters.chamber_number !== null) {
            const chamberNum = Number(filters.chamber_number)
            if (!isNaN(chamberNum) && chamberNum > 0) {
              normalizedFilters.chamber_number = chamberNum
            }
          }
          
          // Validate and normalize dates
          if (filters.start_date) {
            try {
              const startDate = typeof filters.start_date === 'string' 
                ? new Date(filters.start_date) 
                : filters.start_date
              if (!isNaN(startDate.getTime())) {
                normalizedFilters.start_date = startDate
              }
            } catch (dateError) {
              console.warn('[IPCBridge] Invalid start_date filter:', filters.start_date)
            }
          }
          
          if (filters.end_date) {
            try {
              const endDate = typeof filters.end_date === 'string' 
                ? new Date(filters.end_date) 
                : filters.end_date
              if (!isNaN(endDate.getTime())) {
                normalizedFilters.end_date = endDate
              }
            } catch (dateError) {
              console.warn('[IPCBridge] Invalid end_date filter:', filters.end_date)
            }
          }
        }
        
        const count = this.database.getErrorHistoryCount(normalizedFilters)
        return typeof count === 'number' ? count : 0
      } catch (error: any) {
        console.error('[IPCBridge] Error getting error history count:', error?.message || error)
        console.error('[IPCBridge] Filters:', JSON.stringify(filters, null, 2))
        if (error?.stack) {
          console.error('[IPCBridge] Stack trace:', error.stack)
        }
        // Return 0 instead of throwing to prevent frontend crashes
        return 0
      }
    });

    // Save error to error history (for errors outside of tests, e.g., hardware initialization failures)
    ipcMain.handle('error-history:save', async (event, errorData: {
      error_message: string
      error_type?: string
      error_code?: string
      severity?: 'low' | 'medium' | 'high' | 'critical'
      test_id?: number
      test_timestamp?: Date | string
      chamber_number?: number
      phase?: string
      status_message?: string
      failure_reason?: string
      operator_id?: string
      operator_username?: string
      test_mode?: string
      reference_id?: string
      barcode?: string
      details?: string
    }) => {
      try {
        const errorId = await this.database.saveError(errorData)
        return { success: true, errorId }
      } catch (error: any) {
        console.error('[IPCBridge] Error saving error to history:', error?.message || error)
        throw error
      }
    });
  }

  // Push updates to renderer (replaces WebSocket)
  broadcastTestStatus(status: Partial<TestStatus>): void {
    try {
      if (this.mainWindow && !this.mainWindow.isDestroyed() && !this.mainWindow.webContents.isDestroyed()) {
        this.mainWindow.webContents.send('test:status-update', status);
      }
    } catch (error) {
      console.debug('Error broadcasting test status:', error);
    }
  }

  async broadcastPressureUpdate(chamber: number, pressure: number): Promise<void> {
    try {
      if (this.mainWindow && !this.mainWindow.isDestroyed() && !this.mainWindow.webContents.isDestroyed()) {
        const { getCurrentTimeISO } = require('../utils/TimeUtils');
        const rtcTimestamp = await getCurrentTimeISO();
        this.mainWindow.webContents.send('pressure:update', {
          chamber,
          pressure,
          timestamp: rtcTimestamp,
        });
      }
    } catch (error) {
      console.debug('Error broadcasting pressure update:', error);
    }
  }

  broadcastCounterUpdate(data: {
    current_counter?: number;
    expected_counter?: number;
    last_scan?: string | null;
    status?: 'sync' | 'out_of_sync' | 'error';
    [key: string]: unknown;
  }): void {
    try {
      if (this.mainWindow && !this.mainWindow.isDestroyed() && !this.mainWindow.webContents.isDestroyed()) {
        this.mainWindow.webContents.send('counter:update', data);
      }
    } catch (error) {
      console.debug('Error broadcasting counter update:', error);
    }
  }

  broadcastSettingsUpdate(settings: Record<string, unknown>): void {
    try {
      if (this.mainWindow && !this.mainWindow.isDestroyed() && !this.mainWindow.webContents.isDestroyed()) {
        this.mainWindow.webContents.send('settings:update', settings);
      }
    } catch (error) {
      console.debug('Error broadcasting settings update:', error);
    }
  }

  /**
   * Start periodic cleanup of expired sessions
   */
  private startSessionCleanup(): void {
    // Clean up expired sessions immediately
    try {
      this.database.cleanupExpiredSessions();
    } catch (error) {
      console.debug('Error during initial session cleanup:', error);
    }
    
    // Clean up expired sessions every 5 minutes
    this.sessionCleanupInterval = setInterval(() => {
      try {
        this.database.cleanupExpiredSessions();
        // If current session is invalid, clear it
        if (this.sessionToken) {
          try {
            if (!this.database.validateSession(this.sessionToken)) {
              this.sessionToken = null;
              this.currentUser = null;
            }
          } catch (error: any) {
            // Handle SQLITE_READONLY_DBMOVED gracefully (occurs during system updates)
            if (error?.code === 'SQLITE_READONLY_DBMOVED') {
              console.debug('Database was moved during system update, clearing session');
              this.sessionToken = null;
              this.currentUser = null;
            } else {
              console.debug('Error validating session during cleanup:', error);
            }
          }
        }
      } catch (error: any) {
        // Handle SQLITE_READONLY_DBMOVED gracefully
        if (error?.code === 'SQLITE_READONLY_DBMOVED') {
          console.debug('Database was moved during system update, skipping session cleanup');
        } else {
          console.debug('Error during session cleanup:', error);
        }
      }
    }, 5 * 60 * 1000); // 5 minutes
  }

  /**
   * Lazy initialization of USB monitoring
   * Called on first USB-related IPC call to reduce startup overhead
   */
  private ensureUSBMonitoringStarted(): void {
    if (this.usbMonitoringInitialized) {
      return;
    }
    this.startUSBHotplugMonitoring();
    this.usbMonitoringInitialized = true;
  }

  /**
   * Start USB monitoring for real-time device detection
   * Uses event-driven architecture: hardware events (usb-detection) + mount events (udevadm + systemd)
   * Starts monitoring asynchronously to prevent blocking renderer process
   */
  private startUSBHotplugMonitoring(): void {
    try {
      // Defer USB monitoring startup to prevent blocking during initialization
      // Use setTimeout to start monitoring asynchronously after app is fully loaded
      // This prevents renderer process from becoming unresponsive
      setTimeout(() => {
        try {
          // Register callback for hardware hotplug events (early detection)
          // These events provide early warning when USB hardware is plugged/unplugged
          this.usbService.startMonitoring((event, device) => {
            try {
              console.log(`[IPCBridge] 🔌 USB hardware device ${event}:`, device);
              // Hardware events trigger mount checks, but we wait for mount events for actual status updates
              // This provides early detection while mount events provide authoritative status
            } catch (error) {
              console.error('[IPCBridge] Error in USB hardware callback:', error);
            }
          });
      
          // Register callback for mount/unmount events (authoritative source)
          // These events indicate when USB devices are actually mounted/unmounted and accessible
          this.usbService.onMountChange((event, mountPoint) => {
            try {
              console.log(`[IPCBridge] 📁 USB device ${event}: ${mountPoint}`);
              
              // When a USB device is mounted or unmounted, trigger a USB status check
              // This will update the frontend with the latest USB device list
              if (this.mainWindow && !this.mainWindow.isDestroyed()) {
                // Small delay to allow the system to complete mount/unmount operations
                const timeoutId = setTimeout(async () => {
                  try {
                    this.pendingTimeouts.delete(timeoutId);
                    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
                      const status = await this.usbService.getStatus();
                      this.mainWindow.webContents.send('usb:status', status);
                      console.log(`[IPCBridge] ✅ USB status updated after ${event}: ${mountPoint}`);
                    }
                  } catch (error) {
                    console.error('[IPCBridge] Error getting USB status after mount event:', error);
                  }
                }, 500); // Small delay to ensure mount/unmount is complete
                this.pendingTimeouts.add(timeoutId);
              }
            } catch (error) {
              console.error('[IPCBridge] Error in USB mount callback:', error);
            }
          });
          
          console.log('[IPCBridge] ✅ USB monitoring started (hardware + mount events)');
        } catch (error) {
          console.error('[IPCBridge] Error starting USB monitoring:', error);
          // Continue without monitoring - polling will still work
        }
      }, 2000); // Delay by 2 seconds to allow app to fully initialize and prevent renderer blocking
    } catch (error) {
      console.error('[IPCBridge] Error scheduling USB monitoring:', error);
      // Continue without monitoring - polling will still work
    }
  }

  private startScreenshotWatcher() {
    const projectRoot = path.resolve(__dirname, '../../../');
    const requestFile = path.join(projectRoot, '.screenshot-request.json');
    
    // Check for screenshot requests every 500ms
    this.screenshotWatcher = setInterval(async () => {
      try {
        if (fs.existsSync(requestFile)) {
          const requestData = JSON.parse(fs.readFileSync(requestFile, 'utf8'));
          const { filename } = requestData;
          
          // Delete the request file immediately to prevent duplicate processing
          fs.unlinkSync(requestFile);
          
          // Process the screenshot request
          if (this.mainWindow && !this.mainWindow.isDestroyed() && filename) {
            try {
              const screenshotsDir = path.join(projectRoot, 'screenshots');
              if (!fs.existsSync(screenshotsDir)) {
                fs.mkdirSync(screenshotsDir, { recursive: true });
              }
              
              const outputPath = path.join(screenshotsDir, `${filename}.png`);
              
              // Wait a moment for page to be ready
              await new Promise(resolve => setTimeout(resolve, 1000));
              
              // Capture screenshot using Electron's API
              const image = await this.mainWindow.webContents.capturePage();
              fs.writeFileSync(outputPath, image.toPNG());
              
              // Write success response
              const responseFile = path.join(projectRoot, '.screenshot-response.json');
              fs.writeFileSync(responseFile, JSON.stringify({
                success: true,
                path: outputPath,
                filename: `${filename}.png`
              }));
              
              console.log(`📸 Screenshot captured: ${filename}.png`);
            } catch (error: any) {
              console.error('Error capturing screenshot:', error);
              const responseFile = path.join(projectRoot, '.screenshot-response.json');
              fs.writeFileSync(responseFile, JSON.stringify({
                success: false,
                error: error.message || 'Failed to capture screenshot'
              }));
            }
          }
        }
      } catch (error) {
        // Ignore errors (file might not exist, etc.)
      }
    }, 500);
  }

  cleanup() {
    // Cleanup screenshot watcher
    if (this.screenshotWatcher) {
      clearInterval(this.screenshotWatcher);
      this.screenshotWatcher = null;
    }

    // Cleanup printer monitoring
    if (this.printerCheckInterval) {
      clearInterval(this.printerCheckInterval);
      this.printerCheckInterval = null;
    }

    // Cleanup session cleanup interval
    if (this.sessionCleanupInterval) {
      clearInterval(this.sessionCleanupInterval);
      this.sessionCleanupInterval = null;
    }

    // Clear all pending timeouts
    this.pendingTimeouts.forEach(timeoutId => {
      clearTimeout(timeoutId);
    });
    this.pendingTimeouts.clear();

    // Stop USB hotplug monitoring
    try {
      this.usbService.stopMonitoring();
    } catch (error) {
      console.error('Error stopping USB monitoring:', error);
    }
    
    // Clean up expired sessions on shutdown
    try {
      this.database.cleanupExpiredSessions();
    } catch (error) {
      console.debug('Error cleaning up sessions on shutdown:', error);
    }

    // Remove all IPC handlers - complete list
    const handlers = [
      // Test handlers
      'test:start',
      'test:stop',
      'test:status',
      
      // Settings handlers
      'settings:get-system',
      'settings:get-chambers',
      'settings:update-system',
      'settings:update-chambers',
      'settings:diagnostics',
      'settings:get-system-time',
      'settings:set-system-time',
      'settings:backup-database',
      'system:reset',
      'system:create-archive',
      'system:export-archive-to-usb',
      
      // References handlers
      'references:get',
      'references:get-all',
      'references:create',
      'references:update',
      'references:delete',
      
      // Counter handlers
      'counter:status',
      'counter:reset',
      
      // Hardware handlers
      'hardware:status',
      'hardware:control',
      'hardware:pressure-sensor:error-state',
      'hardware:pressure-sensor:clear-error',
      'hardware:pressure-sensor:reinitialize',
      'hardware:gpio:error-state',
      'hardware:gpio:clear-error',
      'hardware:gpio:reinitialize',
      'hardware:valves:status',
      'hardware:valves:chamber-status',
      'hardware:valves:control',
      'hardware:valves:close-chamber',
      'hardware:valves:close-all',
      'hardware:pressure:chamber',
      'hardware:pressure:all-channels',
      'hardware:gpio:read',
      'hardware:gpio:set',
      'hardware:gpio:status',
      'hardware:printer:status',
      'hardware:printer:test',
      'hardware:printer:device',
      'hardware:printer:reinitialize',
      
      // Hardware diagnostic handlers
      'hardware:diagnostic:status',
      'hardware:diagnostic:pressure',
      'hardware:diagnostic:valve-status',
      'hardware:diagnostic:control-valve',
      'hardware:diagnostic:read-gpio',
      'hardware:diagnostic:set-gpio',
      'hardware:diagnostic:gpio-status',
      
      // Calibration handlers
      'calibration:get',
      'calibration:update',
      'calibration:get-chambers',
      'calibration:set-chamber-offset',
      'calibration:get-history',
      
      // History handlers
      'history:get',
      'history:get-details',
      'history:export-csv',
      'history:export-excel',
      'history:export-pdf',
      
      // Auth handlers
      'auth:login',
      'auth:logout',
      'auth:current-user',
      
      // User management handlers
      'users:get-all',
      'users:create',
      'users:update',
      'users:delete',
      'users:change-password',
      
      // Role handlers
      'roles:get-all',
      'roles:get-tab-access',
      'roles:update-tab-access',
      
      // Barcode handlers
      'barcode:validate',
      'barcode:scan',
      
      // USB handlers
      'usb:status',
      'usb:export',
      'usb:export-history',
      'usb:export-history-excel',
      'usb:list-files',
      'usb:read-file',
    ];

    handlers.forEach(handler => {
      try {
        ipcMain.removeHandler(handler);
      } catch (error) {
        // Handler may not exist, ignore error
        console.debug(`Handler ${handler} not found or already removed`);
      }
    });

    // Clear window reference
    this.mainWindow = null;
    
    // Clear session
    if (this.sessionToken) {
      try {
        this.database.deleteSession(this.sessionToken);
      } catch (error) {
        console.debug('Error deleting session on cleanup:', error);
      }
    }
    this.sessionToken = null;
    this.currentUser = null;
  }

  /**
   * Generate ZPL from label settings and write to files
   */
  private async updateZPLFilesFromSettings(settings: any): Promise<void> {
    try {
      // Get project root: from dist/main/services/ go up to project root, or use cwd if in dev
      const projectRoot = __dirname.includes('/dist/') 
        ? path.resolve(__dirname, '../../../') 
        : process.cwd();
      const hardwareDir = path.resolve(projectRoot, 'main/hardware');

      // Ensure hardware directory exists
      if (!fs.existsSync(hardwareDir)) {
        console.warn(`Hardware directory not found: ${hardwareDir}`);
        return;
      }

      // Generate and write ZPL for each mode
      const modes = [
        { mode: 'manual', filename: 'Label_Manual_Mode.zpl' },
        { mode: 'reference', filename: 'Label_Referance_Mode.zpl' },
        { mode: 'sequential', filename: 'Label_Sequential_Mode.zpl' },
      ];

      for (const { mode, filename } of modes) {
        if (!settings[mode]) {
          console.warn(`Settings for ${mode} mode not found, skipping ${filename}`);
          continue;
        }

        const modeSettings = settings[mode];
        const zpl = this.generateZPLFromSettings(modeSettings);
        const filePath = path.resolve(hardwareDir, filename);

        // Write ZPL file
        fs.writeFileSync(filePath, zpl, 'utf8');
        console.log(`Updated ZPL file: ${filename}`);
      }
    } catch (error) {
      console.error('Error updating ZPL files from settings:', error);
      // Don't throw - settings are still saved, just ZPL files couldn't be updated
    }
  }

  /**
   * Generate ZPL string from label mode settings
   */
  private generateZPLFromSettings(modeSettings: any): string {
    const enabledElements = (modeSettings.elements || []).filter((el: any) => el.enabled !== false);
    
    // Separate text/variable elements from barcodes to maintain ZPL file order
    const textElements = enabledElements.filter((el: any) => el.type === 'text' || el.type === 'variable');
    const barcodeElements = enabledElements.filter((el: any) => el.type === 'barcode');
    
    let zpl = '^XA\n';
    zpl += `^PW${modeSettings.labelWidth || 799}^LH${modeSettings.labelHomeX || 94},${modeSettings.labelHomeY || 10}\n`;
    
    // Generate text/variable elements first (in order they appear in array)
    textElements.forEach((el: any) => {
      const fontSize = el.fontSize || 25;
      const fontWidth = el.fontWidth || 25;
      zpl += `^A0N,${fontSize},${fontWidth}^FO${el.x},${el.y}^FD${el.content}^FS\n`;
    });
    
    // Generate barcodes last (matching ZPL template file order)
    barcodeElements.forEach((el: any) => {
      const barcodeType = el.barcodeType || 'BCR';
      const height = el.barcodeHeight || 60;
      const moduleWidth = el.barcodeModuleWidth || 2;
      // Use ^FT for barcode positioning (field origin) - on separate line like in ZPL files
      // Format: ^BY{moduleWidth}^{barcodeType} - BCR means Code 128 Rotated (barcodeType already includes B prefix)
      zpl += `^FT${el.x},${el.y}\n`;
      zpl += `^BY${moduleWidth}^${barcodeType},${height},Y,N,N^FD${el.content}^FS\n`;
    });
    
    zpl += '^XZ\n';
    return zpl;
  }

  /**
   * Restore ZPL files from backup directory
   */
  private async restoreZPLFilesFromBackup(): Promise<{ success: boolean; message?: string }> {
    try {
      // Get project root: from dist/main/services/ go up to project root, or use cwd if in dev
      const projectRoot = __dirname.includes('/dist/') 
        ? path.resolve(__dirname, '../../../') 
        : process.cwd();
      const hardwareDir = path.resolve(projectRoot, 'main/hardware');
      const backupDir = path.resolve(hardwareDir, 'backups');

      // Ensure directories exist
      if (!fs.existsSync(backupDir)) {
        return {
          success: false,
          message: `Backup directory not found: ${backupDir}`,
        };
      }

      if (!fs.existsSync(hardwareDir)) {
        return {
          success: false,
          message: `Hardware directory not found: ${hardwareDir}`,
        };
      }

      // Restore ZPL files from backups
      const filesToRestore = [
        { backup: 'Label_Manual_Mode.zpl.backup', target: 'Label_Manual_Mode.zpl' },
        { backup: 'Label_Sequential_Mode.zpl.backup', target: 'Label_Sequential_Mode.zpl' },
        { backup: 'Label_Referance_Mode.zpl.backup', target: 'Label_Referance_Mode.zpl' },
      ];

      const restored: string[] = [];
      const errors: string[] = [];

      for (const { backup, target } of filesToRestore) {
        const backupPath = path.resolve(backupDir, backup);
        const targetPath = path.resolve(hardwareDir, target);

        try {
          // Check if backup file exists
          if (!fs.existsSync(backupPath)) {
            errors.push(`${backup} not found`);
            continue;
          }

          // Copy backup to target (remove .backup extension)
          fs.copyFileSync(backupPath, targetPath);
          restored.push(target);
          console.log(`Restored ZPL file from backup: ${target}`);
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : 'Unknown error';
          errors.push(`Failed to restore ${target}: ${errorMsg}`);
          console.error(`Error restoring ${target}:`, error);
        }
      }

      if (errors.length > 0 && restored.length === 0) {
        return {
          success: false,
          message: `Failed to restore ZPL files: ${errors.join('; ')}`,
        };
      }

      return {
        success: true,
        message: restored.length > 0 
          ? `Restored ${restored.length} ZPL file(s): ${restored.join(', ')}${errors.length > 0 ? `; Errors: ${errors.join('; ')}` : ''}`
          : 'No files were restored',
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      console.error('Error restoring ZPL files from backup:', error);
      return {
        success: false,
        message: `Failed to restore ZPL files: ${errorMsg}`,
      };
    }
  }

  private async executeCommand(command: string, args: string[] = [], options: { cwd?: string; timeout?: number } = {}): Promise<{ success: boolean; output: string; error?: string }> {
    return new Promise((resolve) => {
      const timeout = options.timeout || 30000
      const child = spawn(command, args, {
        cwd: options.cwd || process.cwd(),
        stdio: ['ignore', 'pipe', 'pipe'],
      })

      let stdout = ''
      let stderr = ''

      child.stdout?.on('data', (data) => {
        stdout += data.toString()
      })

      child.stderr?.on('data', (data) => {
        stderr += data.toString()
      })

      const timer = setTimeout(() => {
        child.kill('SIGTERM')
        resolve({
          success: false,
          output: stdout,
          error: `Command timed out after ${timeout}ms`
        })
      }, timeout)

      child.on('close', (code) => {
        clearTimeout(timer)
        if (code === 0) {
          resolve({ success: true, output: stdout })
        } else {
          resolve({
            success: false,
            output: stdout,
            error: stderr || `Command failed with exit code ${code}`
          })
        }
      })

      child.on('error', (error) => {
        clearTimeout(timer)
        resolve({
          success: false,
          output: stdout,
          error: error.message
        })
      })
    })
  }

  private setupServiceHandlers() {
    // List all services
    ipcMain.handle('system:list-services', async (event) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can list services' };
        }

        const servicesDir = path.resolve(__dirname, '../../../services')
        const files = fs.readdirSync(servicesDir)
        const serviceFiles = files.filter(f => f.endsWith('.service'))
        const ruleFiles = files.filter(f => f.endsWith('.rules'))

        // Get status for each service
        const services: Array<{
          name: string;
          displayName: string;
          systemctlName: string;
          active: boolean;
          enabled: boolean;
          status: string;
          installed: boolean;
          isTemplate: boolean;
          activeInstances: string[];
          filePath: string;
        }> = []
        for (const serviceFile of serviceFiles) {
          const isTemplate = serviceFile.includes('@.service')
          const serviceNameForSystemctl = isTemplate 
            ? serviceFile.replace('@.service', '@') // For templates, use @ without .service
            : serviceFile.replace('.service', '') // For regular services, remove .service extension
          
          // Check if service is installed in systemd by checking if file exists in systemd directory
          const systemdPath = `/etc/systemd/system/${serviceFile}`
          const isInstalled = fs.existsSync(systemdPath)
          
          let active = false
          let enabled = false
          let status = ''
          let isTemplateService = false
          let activeInstances: string[] = []

          if (isTemplate) {
            // Template service - check if template is installed and list active instances
            isTemplateService = true
            // Check if template is enabled (templates can be enabled/disabled)
            if (isInstalled) {
              const enabledResult = await this.executeCommand('systemctl', ['is-enabled', serviceNameForSystemctl], { timeout: 5000 }).catch(() => ({ success: false, output: 'disabled' }))
              enabled = enabledResult.output.trim() === 'enabled' || enabledResult.output.trim() === 'static'
            }
            
            // List active instances of template service
            const instancesResult = await this.executeCommand('systemctl', ['list-units', '--type=service', `--state=active`, '--no-pager'], { timeout: 5000 }).catch(() => ({ success: false, output: '' }))
            if (instancesResult.success) {
              const templateBase = serviceFile.replace('@.service', '@')
              const lines = instancesResult.output.split('\n')
              activeInstances = lines
                .filter(line => line.includes(templateBase) && line.includes('.service'))
                .map(line => {
                  const match = line.match(/(\S+\.service)/)
                  return match ? match[1] : ''
                })
                .filter(name => name)
              active = activeInstances.length > 0
            }
            
            // Get status of template (shows template info)
            const statusResult = await this.executeCommand('systemctl', ['status', serviceFile, '--no-pager'], { timeout: 5000 }).catch(() => ({ success: false, output: 'Template service - check instances for status' }))
            status = statusResult.output || 'Template service - check instances for status'
          } else {
            // Regular service - check status normally
            if (isInstalled) {
              const result = await this.executeCommand('systemctl', ['is-active', serviceNameForSystemctl], { timeout: 5000 }).catch(() => ({ success: false, output: 'inactive' }))
              const enabledResult = await this.executeCommand('systemctl', ['is-enabled', serviceNameForSystemctl], { timeout: 5000 }).catch(() => ({ success: false, output: 'disabled' }))
              const statusResult = await this.executeCommand('systemctl', ['status', serviceNameForSystemctl, '--no-pager'], { timeout: 5000 }).catch(() => ({ success: false, output: '', error: 'Failed to get status' }))
              
              active = result.output.trim() === 'active'
              enabled = enabledResult.output.trim() === 'enabled'
              status = statusResult.output || ''
            } else {
              // Service file exists but not installed
              active = false
              enabled = false
              status = 'Service file exists but not installed in systemd'
            }
          }

          services.push({
            name: serviceFile, // Keep full filename for display
            displayName: serviceFile, // Display name
            systemctlName: serviceNameForSystemctl, // Name for systemctl commands
            active,
            enabled,
            status,
            installed: isInstalled, // Check if actually installed in systemd
            isTemplate: isTemplateService,
            activeInstances: activeInstances,
            filePath: path.join(servicesDir, serviceFile)
          })
        }

        return {
          success: true,
          services,
          rules: ruleFiles.map(f => ({
            name: f,
            filePath: path.join(servicesDir, f)
          }))
        }
      } catch (error: any) {
        console.error('Error listing services:', error)
        return { success: false, error: error.message || 'Failed to list services' }
      }
    })

    // Get detailed service status
    ipcMain.handle('system:get-service-status', async (event, serviceName: string) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can get service status' };
        }

        // Convert service name to systemctl format (remove .service extension, handle templates)
        const isTemplate = serviceName.includes('@.service')
        const serviceNameForSystemctl = isTemplate 
          ? serviceName.replace('@.service', '@')
          : serviceName.replace('.service', '')

        const statusResult = await this.executeCommand('systemctl', ['status', serviceNameForSystemctl, '--no-pager', '-l'], { timeout: 10000 }).catch(() => ({ success: false, output: 'Service not found or not installed' }))
        const isActiveResult = await this.executeCommand('systemctl', ['is-active', serviceNameForSystemctl], { timeout: 5000 }).catch(() => ({ success: false, output: 'inactive' }))
        const isEnabledResult = await this.executeCommand('systemctl', ['is-enabled', serviceNameForSystemctl], { timeout: 5000 }).catch(() => ({ success: false, output: 'disabled' }))
        
        // For template services, also list active instances
        let activeInstances: string[] = []
        if (isTemplate) {
          const instancesResult = await this.executeCommand('systemctl', ['list-units', '--type=service', '--state=active', '--no-pager'], { timeout: 5000 }).catch(() => ({ success: false, output: '' }))
          if (instancesResult.success) {
            const templateBase = serviceName.replace('@.service', '@')
            const lines = instancesResult.output.split('\n')
            activeInstances = lines
              .filter(line => line.includes(templateBase) && line.includes('.service'))
              .map(line => {
                const match = line.match(/(\S+\.service)/)
                return match ? match[1] : ''
              })
              .filter(name => name)
          }
        }
        
        const journalResult = await this.executeCommand('journalctl', ['-u', serviceNameForSystemctl, '-n', '50', '--no-pager'], { timeout: 10000 }).catch(() => ({ success: false, output: '' }))

        return {
          success: true,
          active: isActiveResult.output.trim() === 'active',
          enabled: isEnabledResult.output.trim() === 'enabled',
          status: statusResult.output || 'Service status unavailable',
          logs: journalResult.output,
          isTemplate,
          activeInstances
        }
      } catch (error: any) {
        console.error('Error getting service status:', error)
        return { success: false, error: error.message || 'Failed to get service status' }
      }
    })

    // Control service
    ipcMain.handle('system:control-service', async (event, serviceName: string, action: 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'reload') => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can control services' };
        }

        // Convert service name to systemctl format (remove .service extension, handle templates)
        const isTemplate = serviceName.includes('@.service')
        const serviceNameForSystemctl = isTemplate 
          ? serviceName.replace('@.service', '@')
          : serviceName.replace('.service', '')

        // For template services, enable/disable works on the template, but start/stop/restart need instances
        if (isTemplate && (action === 'start' || action === 'stop' || action === 'restart')) {
          return {
            success: false,
            error: `Template services cannot be ${action}ed directly. Use specific instances (e.g., ${serviceNameForSystemctl}sda1) or enable/disable the template.`
          }
        }

        const result = await this.executeCommand('sudo', ['systemctl', action, serviceNameForSystemctl], { timeout: 15000 })
        
        return {
          success: result.success,
          output: result.output,
          error: result.error
        }
      } catch (error: any) {
        console.error('Error controlling service:', error)
        return { success: false, error: error.message || 'Failed to control service' }
      }
    })

    // Execute shell script
    ipcMain.handle('system:execute-shell-script', async (event, scriptPath: string, args: string[] = []) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can execute shell scripts' };
        }

        if (!fs.existsSync(scriptPath)) {
          return { success: false, error: `Script not found: ${scriptPath}` }
        }

        // Make script executable if needed
        const stats = fs.statSync(scriptPath)
        if (!(stats.mode & fs.constants.S_IXUSR)) {
          fs.chmodSync(scriptPath, stats.mode | fs.constants.S_IXUSR)
        }

        const result = await this.executeCommand('bash', [scriptPath, ...args], { timeout: 60000 })
        
        return {
          success: result.success,
          output: result.output,
          error: result.error,
          exitCode: result.success ? 0 : 1
        }
      } catch (error: any) {
        console.error('Error executing shell script:', error)
        return { success: false, error: error.message || 'Failed to execute shell script' }
      }
    })

    // Read config file
    ipcMain.handle('system:read-config-file', async (event, filePath: string) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can read config files' };
        }

        const fullPath = path.isAbsolute(filePath) ? filePath : path.resolve(__dirname, '../../../config', filePath)
        
        if (!fs.existsSync(fullPath)) {
          return { success: false, error: `Config file not found: ${fullPath}` }
        }

        const content = fs.readFileSync(fullPath, 'utf8')
        const parsed = JSON.parse(content)

        return {
          success: true,
          content,
          parsed
        }
      } catch (error: any) {
        console.error('Error reading config file:', error)
        return { success: false, error: error.message || 'Failed to read config file' }
      }
    })

    // Write config file
    ipcMain.handle('system:write-config-file', async (event, filePath: string, content: string) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can write config files' };
        }

        // Validate JSON
        JSON.parse(content)

        const fullPath = path.isAbsolute(filePath) ? filePath : path.resolve(__dirname, '../../../config', filePath)
        
        // Create backup before writing
        if (fs.existsSync(fullPath)) {
          const backupPath = `${fullPath}.backup.${Date.now()}`
          fs.copyFileSync(fullPath, backupPath)
        }

        fs.writeFileSync(fullPath, content, 'utf8')

        return {
          success: true,
          message: 'Config file saved successfully'
        }
      } catch (error: any) {
        console.error('Error writing config file:', error)
        return { success: false, error: error.message || 'Failed to write config file' }
      }
    })

    // Install service to systemctl
    ipcMain.handle('system:install-service', async (event, serviceFilePath: string) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can install services' };
        }

        if (!fs.existsSync(serviceFilePath)) {
          return { success: false, error: `Service file not found: ${serviceFilePath}` }
        }

        const serviceName = path.basename(serviceFilePath)
        const systemdPath = `/etc/systemd/system/${serviceName}`

        // Copy service file to systemd directory
        const copyResult = await this.executeCommand('sudo', ['cp', serviceFilePath, systemdPath], { timeout: 10000 })
        if (!copyResult.success) {
          return { success: false, error: `Failed to copy service file: ${copyResult.error}` }
        }

        // Reload systemd daemon
        const reloadResult = await this.executeCommand('sudo', ['systemctl', 'daemon-reload'], { timeout: 10000 })
        if (!reloadResult.success) {
          return { success: false, error: `Failed to reload systemd: ${reloadResult.error}` }
        }

        return {
          success: true,
          message: `Service ${serviceName} installed successfully`
        }
      } catch (error: any) {
        console.error('Error installing service:', error)
        return { success: false, error: error.message || 'Failed to install service' }
      }
    })

    // Reload systemd daemon
    ipcMain.handle('system:reload-systemd', async (event) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can reload systemd' };
        }

        const result = await this.executeCommand('sudo', ['systemctl', 'daemon-reload'], { timeout: 10000 })
        
        return {
          success: result.success,
          output: result.output,
          error: result.error
        }
      } catch (error: any) {
        console.error('Error reloading systemd:', error)
        return { success: false, error: error.message || 'Failed to reload systemd' }
      }
    })

    // Install udev rules
    ipcMain.handle('system:install-udev-rules', async (event, rulesFilePath: string) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can install udev rules' };
        }

        if (!fs.existsSync(rulesFilePath)) {
          return { success: false, error: `Rules file not found: ${rulesFilePath}` }
        }

        const rulesFileName = path.basename(rulesFilePath)
        const udevRulesPath = `/etc/udev/rules.d/${rulesFileName}`

        // Copy rules file to udev rules directory
        const copyResult = await this.executeCommand('sudo', ['cp', rulesFilePath, udevRulesPath], { timeout: 10000 })
        if (!copyResult.success) {
          return { success: false, error: `Failed to copy rules file: ${copyResult.error}` }
        }

        // Reload udev rules
        const reloadResult = await this.executeCommand('sudo', ['udevadm', 'control', '--reload-rules'], { timeout: 10000 })
        if (!reloadResult.success) {
          return { success: false, error: `Failed to reload udev rules: ${reloadResult.error}` }
        }

        // Trigger udev to apply new rules
        const triggerResult = await this.executeCommand('sudo', ['udevadm', 'trigger'], { timeout: 10000 })
        if (!triggerResult.success) {
          return { success: false, error: `Failed to trigger udev: ${triggerResult.error}` }
        }

        return {
          success: true,
          message: `Udev rules ${rulesFileName} installed successfully`
        }
      } catch (error: any) {
        console.error('Error installing udev rules:', error)
        return { success: false, error: error.message || 'Failed to install udev rules' }
      }
    })

    // Build and start application
    ipcMain.handle('system:build-and-start', async (event) => {
      try {
        const isAdminBypassed = this.currentUser?.username === 'admin' && this.currentUser?.is_bypassed === 1;
        if (!this.currentUser || !isAdminBypassed) {
          return { success: false, error: 'Unauthorized: Only bypass admin can build and start application' };
        }

        const projectRoot = path.resolve(__dirname, '../../../')

        // Run npm run build
        const buildResult = await this.executeCommand('npm', ['run', 'build'], { 
          cwd: projectRoot,
          timeout: 300000 // 5 minutes for build
        })
        
        if (!buildResult.success) {
          return {
            success: false,
            error: `Build failed: ${buildResult.error || buildResult.output}`,
            buildOutput: buildResult.output
          }
        }

        // Run npm run start:prod in the background (detached process)
        // This is a long-running process, so we start it detached
        const startProcess = spawn('npm', ['run', 'start:prod'], {
          cwd: projectRoot,
          detached: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, DISPLAY: process.env.DISPLAY || ':0' }
        })

        // Unref to allow the parent process to exit independently
        startProcess.unref()

        // Give it a moment to start, then check if process is still running
        await new Promise(resolve => setTimeout(resolve, 2000))

        // Check if process is still running (not crashed immediately)
        const isRunning = startProcess.killed === false

        return {
          success: true,
          message: 'Application built successfully. Starting application in background...',
          buildOutput: buildResult.output,
          startPid: startProcess.pid,
          isRunning
        }
      } catch (error: any) {
        console.error('Error building and starting application:', error)
        return { success: false, error: error.message || 'Failed to build and start application' }
      }
    })

    // Screenshot capture handler - uses Electron's built-in capturePage API
    ipcMain.handle('screenshot:capture', async (event, filename: string) => {
      try {
        if (!this.mainWindow || this.mainWindow.isDestroyed()) {
          return { success: false, error: 'Main window not available' }
        }

        const projectRoot = path.resolve(__dirname, '../../../')
        const screenshotsDir = path.join(projectRoot, 'screenshots')
        
        // Ensure screenshots directory exists
        if (!fs.existsSync(screenshotsDir)) {
          fs.mkdirSync(screenshotsDir, { recursive: true })
        }

        const outputPath = path.join(screenshotsDir, `${filename}.png`)

        // Use Electron's capturePage API - this captures the actual window content
        const image = await this.mainWindow.webContents.capturePage()
        
        // Save to file
        fs.writeFileSync(outputPath, image.toPNG())

        return {
          success: true,
          path: outputPath,
          filename: `${filename}.png`
        }
      } catch (error: any) {
        console.error('Error capturing screenshot:', error)
        return { success: false, error: error.message || 'Failed to capture screenshot' }
      }
    })
  }
}

