/**
 * USB Service - Event-Driven Architecture
 * 
 * Detects and manages USB devices using:
 * 1. Hardware events via usb-detection (early detection)
 * 2. Mount events via udevadm monitor + systemd (authoritative mount/unmount)
 * 3. State tracking to detect actual changes and prevent redundant operations
 */

import * as fs from 'fs';
import * as path from 'path';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';

// Try to import usb-detection, but handle gracefully if native module fails to load
let usbDetection: any = null;
try {
  usbDetection = require('usb-detection');
} catch (error) {
  // Native module failed to load - this is expected in some environments
  // Mount monitoring will still work via udevadm/systemd
  if (process.env.NODE_ENV === 'development' || process.env.DEBUG?.includes('USBService')) {
    console.debug('[USBService] usb-detection native module not available:', error);
  }
}

import type { Device as USBDetectionDevice } from 'usb-detection';

const execAsync = promisify(exec);

export interface USBDevice {
  path: string;
  label?: string;
  filesystem?: string;
  available: boolean;
  writable: boolean;
}

export interface USBStatusResponse {
  status: string;
  usb_connected: boolean;
  devices: USBDevice[];
  message?: string;
}

interface DeviceState {
  device: USBDevice;
  lastChecked: number;
  mountPoint: string;
  devicePath: string;
  hardwareDetected: boolean; // Track if hardware was detected
  mountDetected: boolean; // Track if mount was detected
}

export class USBService {
  private readonly MEDIA_DIRS = ['/media', '/mnt'];
  // Cache for accessibility and writability checks to avoid repeated timeouts
  private readonly accessCache = new Map<string, { result: boolean; timestamp: number }>();
  private readonly writableCache = new Map<string, { result: boolean; timestamp: number }>();
  private readonly CACHE_TTL = 30000; // Cache for 30 seconds
  private readonly EXCLUDE_PATHS = ['/media/cdrom', '/media/cdrom0'];
  
  // State tracking
  private isHardwareMonitoring: boolean = false;
  private isMountMonitoring: boolean = false;
  private hardwareCallbacks: Array<(event: 'attach' | 'detach', device: USBDetectionDevice) => void> = [];
  private mountCallbacks: Array<(event: 'mount' | 'unmount', mountPoint: string) => void> = [];
  private knownDevices = new Map<string, DeviceState>(); // Track known devices by mount point
  private udevMonitorProcess: ReturnType<typeof spawn> | null = null;
  private systemdMonitorProcess: ReturnType<typeof spawn> | null = null;
  private lastMountCheck: number = 0;
  private mountCheckInterval: NodeJS.Timeout | null = null;
  private readonly MOUNT_CHECK_INTERVAL = 30000; // Check mounts every 30 seconds as fallback (reduced frequency since we have event monitoring)
  private readonly DEBOUNCE_DELAY = 1500; // Debounce mount events by 1.5 seconds
  private pendingMountChecks = new Map<string, NodeJS.Timeout>();
  
  // Performance optimization: batch operations
  private pendingDetection: Promise<USBDevice[]> | null = null;
  private lastDetectionTime: number = 0;
  private readonly DETECTION_DEBOUNCE = 1000; // Debounce detection calls by 1 second (increased from 500ms)
  
  // Cache for mount points to avoid redundant filesystem operations
  private lastMountPointsHash: string | null = null;
  private lastMountCheckResult: USBDevice[] | null = null;
  private lastMountCheckTime: number = 0;
  private readonly MOUNT_CHECK_CACHE_TTL = 3000; // Cache mount check results for 3 seconds

  /**
   * Start monitoring USB devices using event-driven architecture
   * Combines hardware events (usb-detection) and mount events (udevadm + systemd)
   * @param hardwareCallback - Optional callback for hardware plug/unplug events
   */
  startMonitoring(hardwareCallback?: (event: 'attach' | 'detach', device: USBDetectionDevice) => void): void {
    // Register hardware callback if provided
    if (hardwareCallback) {
      this.hardwareCallbacks.push(hardwareCallback);
    }

    // Start hardware-level monitoring (usb-detection)
    this.startHardwareMonitoring();
    
    // Start mount-level monitoring (udevadm + systemd)
    this.startMountMonitoring();
  }

  /**
   * Start hardware-level monitoring using usb-detection library
   * This provides early detection when USB hardware is plugged/unplugged
   */
  private startHardwareMonitoring(): void {
    if (this.isHardwareMonitoring) {
      return;
    }

    try {
      // Check if usbDetection is available
      if (!usbDetection) {
        // Only log warning in development or if explicitly debugging
        const shouldLog = process.env.NODE_ENV === 'development' || process.env.DEBUG?.includes('USBService');
        if (shouldLog) {
          console.warn('[USBService] ⚠️  USB hardware event listeners not available');
          console.warn('[USBService]    Mount monitoring will still work via udevadm/systemd');
        }
        return;
      }

      // Check if usbDetection has the required methods
      if (typeof usbDetection.startMonitoring !== 'function') {
        const shouldLog = process.env.NODE_ENV === 'development' || process.env.DEBUG?.includes('USBService');
        if (shouldLog) {
          console.warn('[USBService] ⚠️  USB hardware monitoring not available - usb-detection library may not be installed');
          console.warn('[USBService]    Mount monitoring will still work via udevadm/systemd');
        }
        return;
      }

      // Check if the 'on' method exists (EventEmitter2 should have this)
      if (typeof usbDetection.on !== 'function') {
        const shouldLog = process.env.NODE_ENV === 'development' || process.env.DEBUG?.includes('USBService');
        if (shouldLog) {
          console.warn('[USBService] ⚠️  USB hardware event listeners not available');
          console.warn('[USBService]    Mount monitoring will still work via udevadm/systemd');
        }
        return;
      }

      // Start monitoring USB hardware events
      usbDetection.startMonitoring();
      this.isHardwareMonitoring = true;

      // Listen for hardware attach events
      usbDetection.on('add', (device: USBDetectionDevice) => {
        console.log('[USBService] 🔌 USB hardware device attached:', device);
        this.notifyHardwareCallbacks('attach', device);
        // Schedule mount check after delay to allow system to mount
        this.scheduleMountCheck('hardware-attach');
      });

      // Listen for hardware detach events
      usbDetection.on('remove', (device: USBDetectionDevice) => {
        console.log('[USBService] 🔌 USB hardware device detached:', device);
        this.notifyHardwareCallbacks('detach', device);
        // Schedule mount check immediately for detach
        this.scheduleMountCheck('hardware-detach');
      });

      console.log('[USBService] ✅ USB hardware monitoring started (usb-detection)');
    } catch (error) {
      console.warn('[USBService] ⚠️  Failed to start USB hardware monitoring:', error);
      console.warn('[USBService]    Mount monitoring will still work via udevadm/systemd');
    }
  }

  /**
   * Start mount-level monitoring using udevadm monitor and systemd
   * This provides authoritative detection when USB devices are actually mounted/unmounted
   */
  private startMountMonitoring(): void {
    if (this.isMountMonitoring) {
      return;
    }

    try {
      // Defer starting child processes to prevent blocking during initialization
      // Use setTimeout to start monitoring asynchronously after a short delay
      // This prevents blocking the main thread during app startup
      setTimeout(() => {
        try {
          // Start udevadm monitor for block device events
          this.startUdevMonitor();
          
          // Start systemd mount monitoring (if available)
          this.startSystemdMonitor();
        } catch (error) {
          console.warn('[USBService] ⚠️  Failed to start mount monitoring processes:', error);
          // Continue with periodic checking only
        }
      }, 1000); // Delay by 1 second to allow app to fully initialize
      
      // Also use periodic mount checking as fallback (reduced frequency to avoid spam)
      // Only check periodically since we have event monitoring (udevadm + systemd)
      // The checkMountChanges() method now uses quick hash comparison to avoid expensive operations
      this.mountCheckInterval = setInterval(() => {
        this.checkMountChanges();
      }, this.MOUNT_CHECK_INTERVAL);
      
      this.isMountMonitoring = true;
      console.log('[USBService] ✅ Mount point monitoring started (udevadm + systemd)');
      
      // Skip initial mount check to reduce startup overhead
      // Rely on event-driven detection (udevadm/systemd events) for mount/unmount
      // Initial check will happen on first explicit request via detectUSBDevices() or getStatus()
    } catch (error) {
      console.warn('[USBService] ⚠️  Failed to start mount monitoring:', error);
      // Fallback to periodic checking only
      this.mountCheckInterval = setInterval(() => {
        this.checkMountChanges();
      }, this.MOUNT_CHECK_INTERVAL);
      this.isMountMonitoring = true;
    }
  }

  /**
   * Start udevadm monitor for real-time block device mount events
   */
  private startUdevMonitor(): void {
    try {
      // Monitor udev events for block devices (USB storage)
      // Use detached spawn to prevent blocking the main process
      this.udevMonitorProcess = spawn('udevadm', [
        'monitor',
        '--udev',
        '--subsystem-match=block',
        '--property',
        '--tag-match=systemd'
      ], {
        detached: false, // Keep attached but handle errors gracefully
        stdio: ['ignore', 'pipe', 'pipe'] // Explicitly set stdio to prevent blocking
      });
      
      let buffer = '';
      this.udevMonitorProcess.stdout?.on('data', (data: Buffer) => {
        buffer += data.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep incomplete line in buffer
        
        for (const line of lines) {
          // Look for mount/unmount events
          if (line.includes('ACTION=add') || line.includes('ACTION=remove') || line.includes('ACTION=change')) {
            // Check if it's a USB device
            if (line.includes('ID_BUS=usb') || line.includes('ID_USB_')) {
              const action = line.includes('ACTION=add') ? 'mount' : 
                           line.includes('ACTION=remove') ? 'unmount' : 'change';
              console.log(`[USBService] 📁 udevadm detected ${action} event for USB block device`);
              // Schedule mount check
              this.scheduleMountCheck('udev');
            }
          }
        }
      });
      
      this.udevMonitorProcess.stderr?.on('data', (data: Buffer) => {
        // Ignore stderr, but log in debug mode
        const shouldLog = process.env.NODE_ENV === 'development' || process.env.DEBUG?.includes('USBService');
        if (shouldLog) {
          console.debug('[USBService] udevadm monitor stderr:', data.toString());
        }
      });
      
      this.udevMonitorProcess.on('error', (error) => {
        console.warn('[USBService] udevadm monitor error:', error);
        // Clean up process reference
        this.udevMonitorProcess = null;
        // Fallback to periodic checking
      });
      
      this.udevMonitorProcess.on('exit', (code, signal) => {
        // Clean up process reference
        this.udevMonitorProcess = null;
        if (code !== 0 && code !== null) {
          console.warn(`[USBService] udevadm monitor exited with code ${code}${signal ? `, signal ${signal}` : ''}, using periodic checking`);
        }
      });
      
      // Verify process started successfully after a short delay
      // This is a safety check to ensure the process didn't immediately fail
      setTimeout(() => {
        if (this.udevMonitorProcess) {
          // Check if process exited immediately (startup failure)
          if (this.udevMonitorProcess.killed || this.udevMonitorProcess.exitCode !== null) {
            console.warn('[USBService] udevadm monitor failed to start properly, using periodic checking only');
            this.udevMonitorProcess = null;
          }
          // If process is still running, it's working correctly - no action needed
        }
      }, 2000); // Check after 2 seconds if process is still running
      
      console.log('[USBService] ✅ udevadm monitor started');
    } catch (error) {
      console.warn('[USBService] Failed to start udevadm monitor:', error);
    }
  }

  /**
   * Start systemd mount monitoring using systemctl show
   * Monitors systemd mount units for USB devices
   */
  private startSystemdMonitor(): void {
    try {
      // Use systemd's journal to monitor mount events
      // This is more reliable for actual mount/unmount operations
      // Use detached spawn to prevent blocking the main process
      this.systemdMonitorProcess = spawn('journalctl', [
        '--follow',
        '--no-pager',
        '--identifier=systemd',
        '--grep=mount'
      ], {
        detached: false, // Keep attached but handle errors gracefully
        stdio: ['ignore', 'pipe', 'pipe'] // Explicitly set stdio to prevent blocking
      });
      
      let buffer = '';
      this.systemdMonitorProcess.stdout?.on('data', (data: Buffer) => {
        buffer += data.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        
        for (const line of lines) {
          // Look for mount/unmount messages
          if (line.includes('mounted') || line.includes('unmounted') || line.includes('mounting')) {
            // Check if it's in a media directory (likely USB)
            if (line.includes('/media/') || line.includes('/mnt/')) {
              const isMount = line.includes('mounted') || line.includes('mounting');
              const event = isMount ? 'mount' : 'unmount';
              console.log(`[USBService] 📁 systemd detected ${event} event`);
              // Schedule mount check
              this.scheduleMountCheck('systemd');
            }
          }
        }
      });
      
      this.systemdMonitorProcess.stderr?.on('data', (data: Buffer) => {
        // Ignore stderr
      });
      
      this.systemdMonitorProcess.on('error', (error) => {
        // systemd monitoring is optional, so we don't warn
        console.debug('[USBService] systemd monitor not available:', error);
        // Clean up process reference
        this.systemdMonitorProcess = null;
      });
      
      this.systemdMonitorProcess.on('exit', (code, signal) => {
        // systemd monitoring is optional
        // Clean up process reference
        this.systemdMonitorProcess = null;
        if (code !== 0 && code !== null) {
          console.debug(`[USBService] systemd monitor exited with code ${code}${signal ? `, signal ${signal}` : ''}`);
        }
      });
      
      // Verify process started successfully after a short delay
      // This is a safety check to ensure the process didn't immediately fail
      setTimeout(() => {
        if (this.systemdMonitorProcess) {
          // Check if process exited immediately (startup failure)
          if (this.systemdMonitorProcess.killed || this.systemdMonitorProcess.exitCode !== null) {
            console.debug('[USBService] systemd monitor failed to start properly, using periodic checking only');
            this.systemdMonitorProcess = null;
          }
          // If process is still running, it's working correctly - no action needed
        }
      }, 2000); // Check after 2 seconds if process is still running
      
      console.log('[USBService] ✅ systemd mount monitor started');
    } catch (error) {
      // systemd monitoring is optional, so we don't warn
      console.debug('[USBService] systemd monitor not available:', error);
    }
  }

  /**
   * Schedule a mount check with debouncing
   */
  private scheduleMountCheck(source: string): void {
    const key = `mount-check-${source}`;
    
    // Clear existing timeout for this source
    const existing = this.pendingMountChecks.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    
    // Schedule new check with debounce
    const timeout = setTimeout(() => {
      this.pendingMountChecks.delete(key);
      this.checkMountChanges();
    }, this.DEBOUNCE_DELAY);
    
    this.pendingMountChecks.set(key, timeout);
  }

  /**
   * Quick check if mount points have changed by comparing /proc/mounts hash
   * This avoids expensive detection operations when nothing has changed
   */
  private async hasMountPointsChanged(): Promise<boolean> {
    try {
      const mountsContent = await fs.promises.readFile('/proc/mounts', 'utf8');
      const mediaDirs = this.getMediaDirectories();
      
      // Extract only USB-related mount points (in media directories)
      const usbMountLines = mountsContent
        .split('\n')
        .filter(line => {
          const parts = line.split(/\s+/);
          if (parts.length < 3) return false;
          const mountPoint = parts[1];
          return mediaDirs.some(dir => mountPoint.startsWith(dir + '/') || mountPoint === dir);
        })
        .map(line => {
          const parts = line.split(/\s+/);
          return `${parts[0]}:${parts[1]}`; // device:mountpoint
        })
        .sort()
        .join('|');
      
      // Create a simple hash of the mount points
      const currentHash = usbMountLines;
      
      if (this.lastMountPointsHash === currentHash) {
        // Mount points haven't changed, skip detection
        return false;
      }
      
      // Mount points changed, update hash
      this.lastMountPointsHash = currentHash;
      return true;
    } catch (error) {
      // If we can't read /proc/mounts, assume changed to be safe
      return true;
    }
  }

  /**
   * Check for mount point changes and notify callbacks
   * Uses state tracking to detect actual changes
   */
  private async checkMountChanges(): Promise<void> {
    const now = Date.now();
    
    // Prevent too frequent checks
    if (now - this.lastMountCheck < 1000) {
      return;
    }
    this.lastMountCheck = now;
    
    try {
      // Quick check: have mount points changed?
      const mountPointsChanged = await this.hasMountPointsChanged();
      
      // If mount points haven't changed and we have cached results, skip expensive detection
      if (!mountPointsChanged && this.lastMountCheckResult && 
          (now - this.lastMountCheckTime) < this.MOUNT_CHECK_CACHE_TTL) {
        // No changes detected, just update timestamps for known devices
        for (const [path, state] of this.knownDevices.entries()) {
          state.lastChecked = now;
        }
        return; // Skip detection entirely
      }
      
      // Mount points changed or cache expired, run full detection
      // Always use silent mode for periodic checks to reduce log spam
      const currentDevices = await this.detectUSBDevicesInternal(true);
      
      // Cache the result
      this.lastMountCheckResult = currentDevices;
      this.lastMountCheckTime = now;
      
      const currentPaths = new Set(currentDevices.map(d => d.path));
      const previousPaths = new Set(this.knownDevices.keys());
      
      // Find newly mounted devices
      for (const device of currentDevices) {
        const existingState = this.knownDevices.get(device.path);
        
        if (!existingState) {
          // New device mounted
          console.log(`[USBService] 🔌 USB device mounted: ${device.path}`);
          this.notifyMountCallbacks('mount', device.path);
          // Solution 2.4: Clear writable cache for newly mounted device to force fresh check
          this.writableCache.delete(device.path);
          this.accessCache.delete(device.path);
          // Update known devices
          this.knownDevices.set(device.path, {
            device,
            lastChecked: now,
            mountPoint: device.path,
            devicePath: '', // Will be filled during detection
            hardwareDetected: false,
            mountDetected: true,
          });
        } else {
          // Existing device - check if properties changed
          const deviceChanged = 
            existingState.device.available !== device.available ||
            existingState.device.writable !== device.writable ||
            existingState.device.label !== device.label;
          
          if (deviceChanged) {
            console.log(`[USBService] 🔄 USB device updated: ${device.path}`);
            // Solution 2.4: Clear writable cache when device properties change
            if (existingState.device.writable !== device.writable) {
              this.writableCache.delete(device.path);
            }
            // Update device info
            existingState.device = device;
            existingState.lastChecked = now;
            existingState.mountDetected = true;
          } else {
            // Just update timestamp
            existingState.lastChecked = now;
          }
        }
      }
      
      // Find unmounted devices
      for (const path of previousPaths) {
        if (!currentPaths.has(path)) {
          // Device unmounted
          console.log(`[USBService] 🔌 USB device unmounted: ${path}`);
          this.notifyMountCallbacks('unmount', path);
          this.knownDevices.delete(path);
          // Solution 2.4: Clear caches for unmounted device
          this.accessCache.delete(path);
          this.writableCache.delete(path);
          // Clear mount points hash to force re-check
          this.lastMountPointsHash = null;
        }
      }
    } catch (error) {
      console.warn('[USBService] Error checking mount changes:', error);
      // Clear cache on error to force re-check next time
      this.lastMountPointsHash = null;
      this.lastMountCheckResult = null;
    }
  }

  /**
   * Register callback for mount/unmount events
   */
  onMountChange(callback: (event: 'mount' | 'unmount', mountPoint: string) => void): void {
    this.mountCallbacks.push(callback);
  }

  /**
   * Notify mount callbacks
   */
  private notifyMountCallbacks(event: 'mount' | 'unmount', mountPoint: string): void {
    this.mountCallbacks.forEach(callback => {
      try {
        callback(event, mountPoint);
      } catch (error) {
        console.error('[USBService] Error in mount callback:', error);
      }
    });
  }

  /**
   * Notify hardware callbacks
   */
  private notifyHardwareCallbacks(event: 'attach' | 'detach', device: USBDetectionDevice): void {
    this.hardwareCallbacks.forEach(callback => {
      try {
        callback(event, device);
      } catch (error) {
        console.error('[USBService] Error in hardware callback:', error);
      }
    });
  }

  /**
   * Stop monitoring USB devices
   */
  stopMonitoring(): void {
    // Stop hardware monitoring
    if (this.isHardwareMonitoring) {
      try {
        if (usbDetection && typeof (usbDetection as any).removeAllListeners === 'function') {
          try {
            (usbDetection as any).removeAllListeners('add');
            (usbDetection as any).removeAllListeners('remove');
          } catch (error) {
            console.debug('[USBService] Could not remove USB event listeners:', error);
          }
        }
        
        if (usbDetection && typeof usbDetection.stopMonitoring === 'function') {
          usbDetection.stopMonitoring();
        }
        this.isHardwareMonitoring = false;
        this.hardwareCallbacks = [];
        console.log('[USBService] USB hardware monitoring stopped');
      } catch (error) {
        console.warn('[USBService] Failed to stop USB hardware monitoring:', error);
        this.isHardwareMonitoring = false;
        this.hardwareCallbacks = [];
      }
    }
    
    // Stop mount monitoring
    if (this.mountCheckInterval) {
      clearInterval(this.mountCheckInterval);
      this.mountCheckInterval = null;
    }
    
    // Stop udev monitor
    if (this.udevMonitorProcess) {
      this.udevMonitorProcess.kill();
      this.udevMonitorProcess = null;
    }
    
    // Stop systemd monitor
    if (this.systemdMonitorProcess) {
      this.systemdMonitorProcess.kill();
      this.systemdMonitorProcess = null;
    }
    
    // Clear pending checks
    this.pendingMountChecks.forEach(timeout => clearTimeout(timeout));
    this.pendingMountChecks.clear();
    
    this.isMountMonitoring = false;
    this.mountCallbacks = [];
    console.log('[USBService] Mount point monitoring stopped');
  }

  /**
   * Get list of currently connected USB devices (by vendor/product IDs)
   */
  async getConnectedUSBDevices(): Promise<USBDetectionDevice[]> {
    try {
      if (!usbDetection || typeof usbDetection.find !== 'function') {
        return [];
      }
      return await usbDetection.find();
    } catch (error) {
      console.warn('[USBService] Failed to get connected USB devices:', error);
      return [];
    }
  }

  /**
   * Find USB devices by vendor and product IDs
   */
  async findDevices(vendorId?: number, productId?: number): Promise<USBDetectionDevice[]> {
    try {
      if (!usbDetection || typeof usbDetection.find !== 'function') {
        return [];
      }
      if (vendorId !== undefined && productId !== undefined) {
        return await usbDetection.find(vendorId, productId);
      } else if (vendorId !== undefined) {
        return await usbDetection.find(vendorId);
      } else {
        return await usbDetection.find();
      }
    } catch (error) {
      console.warn('[USBService] Failed to find USB devices:', error);
      return [];
    }
  }

  /**
   * Get all possible media directories including user-specific ones
   */
  private getMediaDirectories(): string[] {
    const dirs = [...this.MEDIA_DIRS];
    // Add user-specific media directories
    if (process.env.HOME) {
      dirs.push(`${process.env.HOME}/media`);
    }
    // Add common user media directories
    dirs.push('/media/root', '/media/bot');
    return dirs;
  }

  /**
   * Check if a directory is writable (with improved timeout handling and retry logic)
   * Solution 2.3: Implements retry logic with exponential backoff
   */
  private async isWritable(dirPath: string, forceRefresh: boolean = false, retryCount: number = 0): Promise<boolean> {
    // Solution 2.4: Skip cache if forceRefresh is true (used at export time)
    if (!forceRefresh) {
      const cached = this.writableCache.get(dirPath);
      if (cached && Date.now() - cached.timestamp < this.CACHE_TTL) {
        return cached.result;
      }
    }

    const MAX_RETRIES = 2; // Solution 2.3: Retry up to 2 times
    const RETRY_DELAY = 500; // Initial retry delay in ms

    try {
      // Try to write a test file with a timeout
      const testFile = path.join(dirPath, '.usb_test_write_' + Date.now());
      
      // Use a single timeout wrapper
      const writeCheck = new Promise<boolean>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('Timeout'));
        }, 4000); // Solution 2.1: Increased timeout from 1500ms to 4000ms for slow filesystems (FAT32, exFAT)

        (async () => {
          try {
            // Write the test file
            await fs.promises.writeFile(testFile, 'test', { flag: 'w' });
            
            // Clean up: try to unlink
            try {
              await fs.promises.unlink(testFile);
            } catch (unlinkError: any) {
              // Ignore unlink errors - write succeeded
              if (unlinkError?.code !== 'ENOENT') {
                // Try one more time
                try {
                  await fs.promises.unlink(testFile).catch(() => {});
                } catch {}
              }
            }
            
            clearTimeout(timeout);
            resolve(true);
          } catch (error) {
            clearTimeout(timeout);
            reject(error);
          }
        })();
      });
      
      await writeCheck;
      
      // Cache the result
      this.writableCache.set(dirPath, { result: true, timestamp: Date.now() });
      return true;
    } catch (error) {
      // Solution 2.3: Retry logic with exponential backoff
      if (retryCount < MAX_RETRIES) {
        const delay = RETRY_DELAY * Math.pow(2, retryCount); // Exponential backoff
        await new Promise(resolve => setTimeout(resolve, delay));
        return this.isWritable(dirPath, forceRefresh, retryCount + 1);
      }
      
      // Cache the result (including timeout as false) only after all retries fail
      this.writableCache.set(dirPath, { result: false, timestamp: Date.now() });
      return false;
    }
  }

  /**
   * Check if a directory exists and is accessible (with improved timeout handling)
   */
  private async isAccessible(dirPath: string): Promise<boolean> {
    // Check cache first
    const cached = this.accessCache.get(dirPath);
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL) {
      return cached.result;
    }

    try {
      // Use a single timeout wrapper
      const accessCheck = new Promise<boolean>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('Timeout'));
        }, 4000); // Solution 2.1: Increased timeout from 1500ms to 4000ms for slow filesystems (FAT32, exFAT)

        (async () => {
          try {
            // Check if path exists
            await fs.promises.access(dirPath, fs.constants.F_OK);
            
            // Check if it's a directory
            const stats = await fs.promises.stat(dirPath);
            const isDir = stats.isDirectory();
            
            clearTimeout(timeout);
            resolve(isDir);
          } catch (error) {
            clearTimeout(timeout);
            reject(error);
          }
        })();
      });
      
      const result = await accessCheck;
      
      // Cache the result
      this.accessCache.set(dirPath, { result, timestamp: Date.now() });
      return result;
    } catch (error) {
      // Cache the result (including timeout as false)
      this.accessCache.set(dirPath, { result: false, timestamp: Date.now() });
      return false;
    }
  }

  /**
   * Check if a device is a USB device using udevadm
   */
  private async isUSBDevice(devicePath: string): Promise<boolean> {
    try {
      // Extract device name from path (e.g., /dev/sda1 -> sda1)
      const deviceName = path.basename(devicePath);
      
      // First try udevadm on the partition (most reliable)
      try {
        const { stdout } = await execAsync(`udevadm info /dev/${deviceName} 2>/dev/null || echo ""`, { timeout: 1500 });
        if (stdout.includes('ID_BUS=usb') || stdout.includes('ID_USB_')) {
          return true;
        }
        // If ID_BUS is present but not USB, it's not a USB device
        if (stdout.includes('ID_BUS=') && !stdout.includes('ID_BUS=usb')) {
          return false;
        }
      } catch {
        // udevadm failed, try parent disk
      }
      
      // Try checking parent disk device
      try {
        const parentDisk = deviceName.replace(/[0-9]+$/, ''); // Remove partition number
        const { stdout } = await execAsync(`udevadm info /dev/${parentDisk} 2>/dev/null || echo ""`, { timeout: 1500 });
        if (stdout.includes('ID_BUS=usb') || stdout.includes('ID_USB_')) {
          return true;
        }
      } catch {
        // Parent check failed, continue to fallback
      }

      // Fallback: check if it's a removable device using lsblk
      try {
        const parentDisk = deviceName.replace(/[0-9]+$/, ''); // Remove partition number
        const { stdout } = await execAsync(`lsblk -d -o RM,NAME /dev/${parentDisk} -n 2>/dev/null | head -1 || echo "0"`, { timeout: 1500 });
        const parts = stdout.trim().split(/\s+/);
        if (parts.length >= 1 && parts[0] === '1') {
          // It's removable, check if parent disk is USB
          try {
            const { stdout: parentInfo } = await execAsync(`udevadm info /dev/${parentDisk} 2>/dev/null | grep ID_BUS= || echo ""`, { timeout: 1500 });
            if (parentInfo.includes('ID_BUS=usb')) {
              return true;
            }
          } catch {
            // If we can't check parent, assume it's USB if removable and mounted in media dir
            return true;
          }
        }
      } catch {
        // lsblk failed
      }

      return false;
    } catch {
      return false;
    }
  }

  /**
   * Get filesystem type from mount info
   */
  private async getFilesystemType(mountPoint: string): Promise<string | undefined> {
    try {
      const { stdout } = await execAsync(`findmnt -n -o FSTYPE ${mountPoint} 2>/dev/null || echo ""`, { timeout: 1000 });
      return stdout.trim() || undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Check if a path is actually a mount point
   * CRITICAL: This must verify the mount is actually active, not just that the directory exists
   */
  private async isMountPoint(dirPath: string): Promise<boolean> {
    try {
      // Use findmnt to check if it's a mount point (fastest and most reliable method)
      // findmnt only returns results for ACTUALLY mounted filesystems
      const { stdout } = await execAsync(`findmnt -n ${dirPath} 2>/dev/null || echo ""`, { timeout: 1000 });
      if (stdout.trim().length > 0) {
        return true; // findmnt found it - it's actually mounted
      }
    } catch {
      // findmnt failed, try fallback
    }

    // Fallback: check if parent directory's device is different
    // This is less reliable but works if findmnt is not available
    try {
      const stats = await fs.promises.stat(dirPath);
      const parentPath = path.dirname(dirPath);
      // Don't check parent if we're at root
      if (parentPath === dirPath || parentPath === '/') {
        return false; // Changed: Don't assume it's a mount point if we can't verify
      }
      const parentStats = await fs.promises.stat(parentPath);
      const isDifferentDevice = stats.dev !== parentStats.dev;
      
      // Additional check: verify the device actually exists
      if (isDifferentDevice) {
        // Try to verify the mount is active by checking /proc/mounts
        try {
          const mountsContent = await fs.promises.readFile('/proc/mounts', 'utf8');
          const isInMounts = mountsContent.split('\n').some(line => {
            const parts = line.split(/\s+/);
            return parts.length >= 2 && parts[1] === dirPath;
          });
          return isInMounts; // Only return true if it's actually in /proc/mounts
        } catch {
          return false; // If we can't verify, assume it's not mounted
        }
      }
      return false;
    } catch {
      // If we can't stat, assume it's not a mount point
      return false;
    }
  }

  /**
   * Get filesystem label from mount point
   */
  private getLabel(mountPoint: string): string {
    const basename = path.basename(mountPoint);
    // Remove common prefixes
    return basename.replace(/^usb-/, '').replace(/^USB-/, '');
  }

  /**
   * Internal detection method (without debouncing)
   * @param silent - If true, suppresses most logging (used for periodic checks)
   */
  private async detectUSBDevicesInternal(silent: boolean = false): Promise<USBDevice[]> {
    const devices: USBDevice[] = [];
    const deviceMap = new Map<string, USBDevice>();
    
    // Define logging flag once for the entire function
    // Only log if not silent and in debug mode
    const shouldLog = !silent && (process.env.NODE_ENV === 'development' || process.env.DEBUG?.includes('USBService'));

    try {
      // Read /proc/mounts to get actual mount points
      const mountsContent = await fs.promises.readFile('/proc/mounts', 'utf8');
      const mountLines = mountsContent.split('\n').filter(line => line.trim());
      
      if (shouldLog) {
        console.log('[USBService] Reading /proc/mounts, found', mountLines.length, 'mount entries');
      }

      // First pass: collect potential USB mount points
      const potentialMounts: Array<{ devicePath: string; mountPoint: string; filesystem: string }> = [];
      const mediaDirs = this.getMediaDirectories();

      for (const line of mountLines) {
        const parts = line.split(/\s+/);
        if (parts.length < 3) continue;

        const devicePath = parts[0]; // e.g., /dev/sda1
        const mountPoint = parts[1]; // e.g., /media/bot/4866-9123
        const filesystem = parts[2]; // e.g., vfat

        // Check if mount point is in any media directory
        const isInMediaDir = mediaDirs.some(dir => mountPoint.startsWith(dir + '/') || mountPoint === dir);
        if (!isInMediaDir) {
          continue;
        }
        
        // Skip excluded paths
        if (this.EXCLUDE_PATHS.some(excluded => mountPoint.startsWith(excluded))) {
          continue;
        }

        // Skip root filesystem and system mounts
        if (mountPoint === '/' || mountPoint.startsWith('/boot') || mountPoint.startsWith('/sys') || mountPoint.startsWith('/proc')) {
          continue;
        }

        // Skip if device path doesn't look like a block device
        if (!devicePath.startsWith('/dev/') || 
            (!/^\/dev\/sd[a-z][0-9]+$/.test(devicePath) && 
             !/^\/dev\/mmcblk[0-9]+p[0-9]+$/.test(devicePath))) {
          continue;
        }

        potentialMounts.push({ devicePath, mountPoint, filesystem });
      }

      // Only log potential mounts in debug mode
      if (shouldLog && potentialMounts.length > 0) {
        console.log('[USBService] Found', potentialMounts.length, 'potential USB mount points');
      }
      
      // Second pass: verify each potential mount point (in parallel for better performance)
      const verificationPromises = potentialMounts.map(async ({ devicePath, mountPoint, filesystem }) => {
        try {
          // CRITICAL FIX: First verify the device actually exists and is accessible before checking if it's USB
          // This prevents detecting stale mounts where device was unmounted but entry remains in /proc/mounts
          try {
            // Check if device file exists
            await fs.promises.access(devicePath, fs.constants.F_OK);
            
            // Additional check: verify it's actually a block device (not just a file)
            // Use lsblk to verify the device is actually present in the system
            try {
              const deviceName = path.basename(devicePath); // e.g., sda1
              const { stdout } = await execAsync(`lsblk -n -o NAME /dev/${deviceName} 2>/dev/null || echo ""`, { timeout: 1000 });
              if (!stdout.trim()) {
                // Device not found in lsblk - it's a stale mount
                if (shouldLog) {
                  console.log(`[USBService] Skipping stale mount: ${devicePath} -> ${mountPoint} (device not in lsblk)`);
                }
                return null;
              }
            } catch {
              // lsblk check failed, but device exists - continue with caution
              // This is acceptable as lsblk might not be available in all environments
            }
          } catch {
            // Device path doesn't exist - this is a stale mount, skip it
            if (shouldLog) {
              console.log(`[USBService] Skipping stale mount: ${devicePath} -> ${mountPoint} (device doesn't exist)`);
            }
            return null;
          }
          
          // Verify it's actually a mount point (quick check) - do this BEFORE USB check
          // This ensures we only check USB status for actual mounts, not stale directories
          const isMount = await Promise.race([
            this.isMountPoint(mountPoint),
            new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)) // Default to false on timeout
          ]);

          if (!isMount) {
            // Not actually mounted - skip it (stale directory)
            if (shouldLog) {
              console.log(`[USBService] Skipping non-mount: ${mountPoint} (not actually mounted)`);
            }
            return null;
          }
          
          // Check if it's a USB device (with timeout) - only after verifying it's actually mounted
          const isInMediaMount = mountPoint.startsWith('/media/') || mountPoint.startsWith('/mnt/');
          let isUSB = isInMediaMount; // Assume USB if in media directory
          
          if (!isUSB) {
            // Only check udevadm if not in media directory
            isUSB = await Promise.race([
              this.isUSBDevice(devicePath),
              new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000))
            ]);
          } else {
            // Still try to verify with udevadm, but don't fail if it doesn't confirm
            try {
              const verified = await Promise.race([
                this.isUSBDevice(devicePath),
                new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500))
              ]);
              // If udevadm confirms it's NOT USB, trust that only if not in /media/
              if (verified === false && !mountPoint.startsWith('/media/')) {
                isUSB = false;
              }
            } catch {
              // If check fails, trust the media directory location
            }
          }

          if (!isUSB) {
            return null;
          }

          // Check if mount point is accessible (use cached result if available)
          let available = false;
          try {
            available = await Promise.race([
              this.isAccessible(mountPoint),
              new Promise<boolean>((resolve) => setTimeout(() => {
                // Assume accessible on timeout since the device is mounted
                resolve(true);
              }, 4000)) // Increased to match isAccessible timeout
            ]);
          } catch (error) {
            // Assume accessible if check fails (device is mounted, so it's likely accessible)
            available = true;
          }

          // Check if writable (Solution 2.1: Increased timeout to match isWritable timeout)
          let writable = false;
          try {
            writable = await Promise.race([
              this.isWritable(mountPoint, false),
              new Promise<boolean>((resolve) => setTimeout(() => {
                resolve(false); // Default to not writable on timeout
              }, 5000)) // Increased to 5s to match isWritable timeout + retry overhead
            ]);
          } catch (error) {
            // Default to not writable on error
            writable = false;
          }

          // Get label
          let label = this.getLabel(mountPoint);
          if (!label || label === path.basename(mountPoint)) {
            try {
              const { stdout } = await execAsync(`lsblk -o LABEL ${devicePath} -n 2>/dev/null || echo ""`, { timeout: 1500 });
              const deviceLabel = stdout.trim();
              if (deviceLabel && deviceLabel !== '') {
                label = deviceLabel;
              }
            } catch {
              // Use mount point basename as fallback
              label = label || path.basename(mountPoint);
            }
          }

          return {
            path: mountPoint,
            label: label || path.basename(mountPoint),
            filesystem: filesystem || undefined,
            available,
            writable,
          };
        } catch (error) {
          // Skip this mount point if there's an error
          return null;
        }
      });
      
      // Wait for all verifications to complete
      const results = await Promise.all(verificationPromises);
      
      // Filter out null results and add to map
      for (const device of results) {
        if (device && !deviceMap.has(device.path)) {
          deviceMap.set(device.path, device);
          // Only log new devices in debug mode (not during periodic checks)
          if (shouldLog) {
            console.log('[USBService] ✅ Added USB device:', device);
          }
        }
      }
      
      // Only log completion in debug mode
      if (shouldLog && deviceMap.size > 0) {
        console.log('[USBService] Detection complete. Found', deviceMap.size, 'USB device(s)');
      }
    } catch (error) {
      // If /proc/mounts fails, fall back to directory scanning
      console.error('[USBService] Failed to read /proc/mounts, falling back to directory scan:', error);
      return await this.detectUSBDevicesFallback();
    }

    // Convert map to array
    const result = Array.from(deviceMap.values());
    
    // Clear cache for devices that are no longer present
    const currentPaths = new Set(result.map(d => d.path));
    for (const [path] of this.accessCache) {
      if (!currentPaths.has(path)) {
        this.accessCache.delete(path);
      }
    }
    for (const [path] of this.writableCache) {
      if (!currentPaths.has(path)) {
        this.writableCache.delete(path);
      }
    }
    
    return result;
  }

  /**
   * Detect USB devices by reading /proc/mounts and checking actual mount points
   * Public method with debouncing and caching to prevent excessive calls
   */
  async detectUSBDevices(): Promise<USBDevice[]> {
    const now = Date.now();
    
    // If there's a pending detection, return it
    if (this.pendingDetection) {
      return this.pendingDetection;
    }
    
    // If called too soon after last detection, return cached result from known devices
    if (now - this.lastDetectionTime < this.DETECTION_DEBOUNCE && this.knownDevices.size > 0) {
      return Array.from(this.knownDevices.values()).map(state => state.device);
    }
    
    // Quick check: have mount points changed?
    const mountPointsChanged = await this.hasMountPointsChanged();
    
    // If mount points haven't changed and we have cached results, return cached
    if (!mountPointsChanged && this.lastMountCheckResult && 
        (now - this.lastMountCheckTime) < this.MOUNT_CHECK_CACHE_TTL) {
      // Update last detection time but return cached result
      this.lastDetectionTime = now;
      return this.lastMountCheckResult;
    }
    
    // Mount points changed or cache expired, run full detection
    // Use silent mode to reduce logging during periodic checks
    this.lastDetectionTime = now;
    this.pendingDetection = this.detectUSBDevicesInternal(true).finally(() => {
      this.pendingDetection = null;
    });
    
    // Cache the result
    this.pendingDetection.then(result => {
      this.lastMountCheckResult = result;
      this.lastMountCheckTime = now;
    }).catch(() => {
      // Clear cache on error
      this.lastMountCheckResult = null;
    });
    
    return this.pendingDetection;
  }

  /**
   * Fallback method: detect USB devices by scanning directories
   * This is used when /proc/mounts is not accessible
   */
  private async detectUSBDevicesFallback(): Promise<USBDevice[]> {
    const devices: USBDevice[] = [];

    for (const mediaDir of this.getMediaDirectories()) {
      try {
        // Check if media directory exists
        if (!(await this.isAccessible(mediaDir))) {
          continue;
        }

        // Recursively find all subdirectories that might be mount points
        const findMountPoints = async (dir: string, depth: number = 0): Promise<string[]> => {
          if (depth > 3) return []; // Limit depth to avoid scanning too deep

          const mountPoints: string[] = [];
          try {
            const entries = await fs.promises.readdir(dir, { withFileTypes: true });

            for (const entry of entries) {
              if (!entry.isDirectory()) {
                continue;
              }

              const fullPath = path.join(dir, entry.name);

              // Skip excluded paths
              if (this.EXCLUDE_PATHS.includes(fullPath)) {
                continue;
              }

              // Check if it's a mount point
              const isMount = await this.isMountPoint(fullPath);
              if (isMount) {
                mountPoints.push(fullPath);
              } else {
                // Recursively check subdirectories
                const subMounts = await findMountPoints(fullPath, depth + 1);
                mountPoints.push(...subMounts);
              }
            }
          } catch {
            // Skip if we can't read directory
          }

          return mountPoints;
        };

        const mountPoints = await findMountPoints(mediaDir);

        for (const mountPoint of mountPoints) {
          try {
            // Check if accessible
            const available = await this.isAccessible(mountPoint);
            if (!available) {
              continue;
            }

            // Check if writable
            const writable = await this.isWritable(mountPoint);

            // Get filesystem type
            const filesystem = await this.getFilesystemType(mountPoint);

            // Get label
            const label = this.getLabel(mountPoint);

            devices.push({
              path: mountPoint,
              label: label || path.basename(mountPoint),
              filesystem,
              available,
              writable,
            });
          } catch (error) {
            // Skip this entry if we can't access it
            continue;
          }
        }
      } catch (error) {
        // Media directory doesn't exist or can't be read - continue to next
        continue;
      }
    }

    return devices;
  }

  /**
   * Get USB status
   * Solution 1.4: Option to bypass cache for fresh detection
   */
  async getStatus(forceRefresh: boolean = false): Promise<USBStatusResponse> {
    try {
      // Solution 1.4: Clear cache if forceRefresh is requested
      if (forceRefresh) {
        this.lastMountCheckResult = null;
        this.lastMountPointsHash = null;
        this.lastDetectionTime = 0; // Force fresh detection
      }
      
      const devices = await this.detectUSBDevices();
      const usbConnected = devices.length > 0;

      return {
        status: 'success',
        usb_connected: usbConnected,
        devices,
        message: usbConnected 
          ? `Found ${devices.length} USB device(s)` 
          : 'No USB devices detected',
      };
    } catch (error) {
      return {
        status: 'error',
        usb_connected: false,
        devices: [],
        message: error instanceof Error ? error.message : 'Failed to detect USB devices',
      };
    }
  }

  /**
   * Export data to USB device
   * Solution 2.2: Re-checks writable status at export time to avoid stale cache
   */
  async exportToUSB(
    usbPath: string,
    data: string | Buffer,
    filename: string
  ): Promise<{ success: boolean; file_path?: string; message?: string }> {
    try {
      // Validate USB path - force fresh detection
      const devices = await this.detectUSBDevices();
      const device = devices.find(d => d.path === usbPath);

      if (!device) {
        return {
          success: false,
          message: `USB device not found at path: ${usbPath}. Please ensure the device is properly mounted.`,
        };
      }

      if (!device.available) {
        return {
          success: false,
          message: `USB device is not accessible: ${usbPath}. The device may be busy or unmounted.`,
        };
      }

      // Solution 2.2: Re-check writable status at export time (force refresh, with retry)
      // This ensures we don't use stale cached status that may be incorrect
      const isWritableNow = await this.isWritable(usbPath, true, 0);
      
      if (!isWritableNow) {
        // Solution 2.7: Better error message with filesystem info
        const filesystem = device.filesystem || 'unknown';
        const label = device.label || 'unnamed';
        return {
          success: false,
          message: `USB device is not writable: ${usbPath} (Filesystem: ${filesystem}, Label: ${label}). The device may be read-only, busy, or have insufficient permissions. Please check the device and try again.`,
        };
      }

      // Write file to USB
      const filePath = path.join(usbPath, filename);
      // Write data - handle both string and Buffer
      if (Buffer.isBuffer(data)) {
        await fs.promises.writeFile(filePath, data);
      } else {
        await fs.promises.writeFile(filePath, data, 'utf8');
      }

      return {
        success: true,
        file_path: filePath,
        message: `Data exported successfully to ${filePath}`,
      };
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to export to USB device',
      };
    }
  }

  /**
   * List files in a USB directory
   */
  async listFiles(usbPath: string, fileExtension?: string): Promise<{ success: boolean; files?: Array<{ name: string; path: string; size: number; modified: string; isDirectory: boolean }>; message?: string }> {
    try {
      // Validate USB path - check if it's within a valid USB device
      const devices = await this.detectUSBDevices();
      const device = devices.find(d => usbPath.startsWith(d.path));

      if (!device) {
        return {
          success: false,
          message: `USB device not found or path is not within a valid USB device: ${usbPath}`,
        };
      }

      if (!device.available) {
        return {
          success: false,
          message: `USB device is not accessible: ${device.path}`,
        };
      }

      // Verify the directory exists and is accessible
      try {
        const stats = await fs.promises.stat(usbPath);
        if (!stats.isDirectory()) {
          return {
            success: false,
            message: `Path is not a directory: ${usbPath}`,
          };
        }
      } catch (error) {
        return {
          success: false,
          message: `Directory is not accessible: ${usbPath}`,
        };
      }

      // Read directory
      const entries = await fs.promises.readdir(usbPath, { withFileTypes: true });
      const files: Array<{ name: string; path: string; size: number; modified: string; isDirectory: boolean }> = [];

      // System files and directories to exclude
      const SYSTEM_FILE_PATTERNS = [
        /^\./, // Files/directories starting with dot (hidden files)
        /^System Volume Information$/i,
        /^\$RECYCLE\.BIN$/i,
        /^Thumbs\.db$/i,
        /^\.DS_Store$/i,
        /^\._.*$/,
        /^\.Spotlight-V100$/i,
        /^\.Trashes$/i,
        /^\.fseventsd$/i,
        /^\.VolumeIcon\.icns$/i,
        /^\.TemporaryItems$/i,
        /^desktop\.ini$/i,
      ];

      const SYSTEM_DIR_PATTERNS = [
        /^System Volume Information$/i,
        /^\$RECYCLE\.BIN$/i,
        /^\.Trashes$/i,
        /^\.Spotlight-V100$/i,
        /^\.fseventsd$/i,
        /^\.TemporaryItems$/i,
      ];

      const isSystemFile = (name: string): boolean => {
        return SYSTEM_FILE_PATTERNS.some(pattern => pattern.test(name));
      };

      const isSystemDirectory = (name: string): boolean => {
        return SYSTEM_DIR_PATTERNS.some(pattern => pattern.test(name));
      };

      for (const entry of entries) {
        const entryPath = path.join(usbPath, entry.name);
        
        try {
          const stats = await fs.promises.stat(entryPath);
          
          if (entry.isDirectory()) {
            // Skip system directories
            if (isSystemDirectory(entry.name) || isSystemFile(entry.name)) {
              continue;
            }
            files.push({
              name: entry.name,
              path: entryPath,
              size: 0,
              modified: stats.mtime.toISOString(),
              isDirectory: true,
            });
          } else if (entry.isFile()) {
            // Skip system files and hidden files
            if (isSystemFile(entry.name)) {
              continue;
            }
            // Filter files by extension if provided
            if (fileExtension && !entry.name.toLowerCase().endsWith(fileExtension.toLowerCase())) {
              continue;
            }
            
            files.push({
              name: entry.name,
              path: entryPath,
              size: stats.size,
              modified: stats.mtime.toISOString(),
              isDirectory: false,
            });
          }
        } catch (error) {
          // Skip entries we can't stat
          continue;
        }
      }

      // Sort: directories first, then files, both sorted by name
      files.sort((a, b) => {
        if (a.isDirectory && !b.isDirectory) return -1;
        if (!a.isDirectory && b.isDirectory) return 1;
        return a.name.localeCompare(b.name);
      });

      return {
        success: true,
        files,
      };
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to list files in USB device',
      };
    }
  }

  /**
   * Read file from USB device
   */
  async readFile(usbPath: string, filePath: string): Promise<{ success: boolean; content?: string; message?: string }> {
    try {
      // Validate USB path - check if file path is within a valid USB device
      const devices = await this.detectUSBDevices();
      const device = devices.find(d => filePath.startsWith(d.path));

      if (!device) {
        return {
          success: false,
          message: `File path is not within a valid USB device: ${filePath}`,
        };
      }

      if (!device.available) {
        return {
          success: false,
          message: `USB device is not accessible: ${device.path}`,
        };
      }

      // Read file
      const content = await fs.promises.readFile(filePath, 'utf8');

      return {
        success: true,
        content,
      };
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to read file from USB device',
      };
    }
  }
}
