import fs from 'fs';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

let SerialPort: any = null;
let SERIAL_AVAILABLE = false;

try {
  SerialPort = require('serialport');
  SERIAL_AVAILABLE = true;
} catch (error) {
  console.warn('serialport not available - serial port mode will not be available');
  SERIAL_AVAILABLE = false;
}

export class PrinterManager {
  private port: any = null;
  private isInitialized: boolean = false;
  private portPath: string = '';
  private deviceMode: 'serial' | 'direct' | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(portPath?: string) {
    // Constructor is now minimal - just store the port path
    // Actual initialization happens asynchronously via initialize() method
    this.portPath = portPath ?? '';
    console.log(`PrinterManager: Created with portPath: ${portPath || 'auto-detect'}`);
  }

  /**
   * Initialize the printer asynchronously (non-blocking)
   * This method should be called after construction to perform actual initialization
   */
  async initialize(): Promise<void> {
    // Prevent multiple simultaneous initializations
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this._doInitialize();
    return this.initPromise;
  }

  private async _doInitialize(): Promise<void> {
    console.log(`PrinterManager: Starting async initialization with portPath: ${this.portPath || 'auto-detect'}`);
    
    try {
      // Attempt to ensure usblp module is loaded and devices are available
      await this.ensureUSBPrinterModuleLoaded();
      
      // Trigger udev to ensure devices are created (helps when printer is just connected)
      await this.triggerUdevForPrinterDevices();
      
      // Small delay to allow udev to create device nodes
      await new Promise(resolve => setTimeout(resolve, 300));
      
      // Try to initialize direct printer mode
      const directInitSuccess = await this.tryInitDirectPrinter(this.portPath);
      if (directInitSuccess) {
        console.log(`PrinterManager: ✅ Initialized in direct mode (USB printer)`);
        return;
      }

      // Only fall back to serial mode if a serial port path is explicitly provided
      const isSerialPortPath = this.portPath && (
        this.portPath.includes('ttyUSB') || 
        this.portPath.includes('ttyACM') || 
        this.portPath.includes('ttyAMA') || 
        this.portPath.includes('ttyS')
      );
      
      if (isSerialPortPath && SERIAL_AVAILABLE && SerialPort) {
        console.log(`PrinterManager: Direct printer mode not available, trying serial port mode with provided path: ${this.portPath}`);
        this.portPath = this.portPath;
        await this.initPrinter();
      } else {
        // No printer found - fail initialization
        console.warn(`PrinterManager: ⚠️ Direct printer mode failed and no valid serial port path provided`);
        console.warn(`PrinterManager: ⚠️ USB printers should be detected automatically at /dev/usb/lp* or /dev/usblp*`);
        console.warn(`PrinterManager: ⚠️ If printer is connected, check: ls -la /dev/usb/lp* /dev/usblp*`);
        console.warn(`PrinterManager: ⚠️ Ensure usblp module is loaded: lsmod | grep usblp`);
        this.isInitialized = false;
        this.deviceMode = null;
      }
    } catch (error: any) {
      console.error(`PrinterManager: ❌ Error during initialization: ${error?.message || error}`);
      this.isInitialized = false;
      this.deviceMode = null;
      throw error;
    }
  }

  /**
   * Trigger udev to create printer device nodes (helps when printer is just connected)
   */
  private async triggerUdevForPrinterDevices(): Promise<void> {
    try {
      // Trigger udev to process usbmisc devices (where USB printers appear)
      // Redirect stderr to suppress permission denied messages (expected when not running as root)
      await execAsync('udevadm trigger --subsystem-match=usbmisc --action=add 2>/dev/null', { timeout: 2000 });
      console.log('PrinterManager: Triggered udev for printer device creation');
    } catch (error: any) {
      // Ignore errors silently - udev trigger may fail if not run as root, but that's okay
      // Devices will still be created automatically by udev when printer connects
      // Don't log this error as it's expected behavior
    }
  }

  /**
   * Run the printer device fix script to create missing device nodes
   * This is called when the printer is detected in sysfs but device nodes don't exist
   */
  private async runPrinterDeviceFix(): Promise<boolean> {
    try {
      // Check if fix script exists
      const fixScriptPath = '/home/bot/Air_Leakage_Test/scripts/fix-printer-device.sh';
      try {
        await fs.promises.access(fixScriptPath, fs.constants.X_OK);
      } catch {
        console.debug('PrinterManager: Fix script not found or not executable:', fixScriptPath);
        return false;
      }

      console.log('PrinterManager: Running printer device fix script...');
      
      // Run the fix script with sudo (may prompt for password or fail if no sudo access)
      // Try with sudo first, then without if that fails
      try {
        await execAsync(`sudo ${fixScriptPath}`, { timeout: 5000 });
        console.log('PrinterManager: ✅ Device fix script completed successfully (with sudo)');
        return true;
      } catch (sudoError: any) {
        console.debug(`PrinterManager: Fix script failed with sudo: ${sudoError?.message || sudoError}`);
        
        // Try without sudo (may work if user has proper permissions)
        try {
          await execAsync(fixScriptPath, { timeout: 5000 });
          console.log('PrinterManager: ✅ Device fix script completed successfully (without sudo)');
          return true;
        } catch (noSudoError: any) {
          console.debug(`PrinterManager: Fix script failed without sudo: ${noSudoError?.message || noSudoError}`);
          return false;
        }
      }
    } catch (error: any) {
      console.debug(`PrinterManager: Error running device fix script: ${error?.message || error}`);
      return false;
    }
  }

  /**
   * Wait for device to become ready with exponential backoff
   * USB printers need 1-5 seconds for proper enumeration
   * CRITICAL: This method will wait up to 15 seconds with aggressive retries to eliminate ENXIO errors
   */
  private async waitForDeviceReady(devicePath: string, maxWaitMs: number = 15000): Promise<boolean> {
    const startTime = Date.now();
    let lastError: any = null;
    let attemptCount = 0;
    
    console.log(`PrinterManager: Waiting up to ${maxWaitMs}ms for device ${devicePath} to become ready...`);
    
    while (Date.now() - startTime < maxWaitMs) {
      attemptCount++;
      try {
        // Try to open device in read-write mode
        const testFd = await fs.promises.open(devicePath, 'r+');
        await testFd.close();
        const elapsedMs = Date.now() - startTime;
        console.log(`PrinterManager: ✅ Device ${devicePath} is ready after ${elapsedMs}ms (${attemptCount} attempts)`);
        return true;
      } catch (error: any) {
        lastError = error;
        
        if (error?.code === 'ENXIO') {
          // Device not ready yet, use exponential backoff: 500ms, 1000ms, 1500ms, 2000ms
          const baseDelay = 500;
          const exponentialMultiplier = Math.min(Math.pow(1.5, attemptCount - 1), 4); // Exponential growth, cap at 4x
          const retryDelay = Math.min(Math.round(baseDelay * exponentialMultiplier), 2000); // Cap at 2 seconds per retry
          
          const elapsedMs = Date.now() - startTime;
          const remainingMs = maxWaitMs - elapsedMs;
          
          if (remainingMs > 0) {
            const actualDelay = Math.min(retryDelay, remainingMs);
            console.log(`PrinterManager: Device ${devicePath} not ready yet (ENXIO), attempt ${attemptCount}, waiting ${actualDelay}ms... (elapsed: ${elapsedMs}ms/${maxWaitMs}ms)`);
            await new Promise((resolve) => setTimeout(resolve, actualDelay));
            continue;
          }
        } else {
          // Different error (permissions, etc.), exit immediately
          throw error;
        }
      }
    }
    
    console.warn(`PrinterManager: ⚠️ Device ${devicePath} did not become ready within ${maxWaitMs}ms after ${attemptCount} attempts`);
    console.warn(`PrinterManager: Last error: ${lastError?.code || lastError?.message}`);
    return false;
  }

  /**
   * Ensure usblp kernel module is loaded to enable USB printer support (async, non-blocking)
   */
  private async ensureUSBPrinterModuleLoaded(): Promise<void> {
    try {
      try {
        // Check if usblp module is loaded (non-blocking)
        await execAsync('lsmod | grep -q "^usblp"', { timeout: 1000 });
        // If grep succeeds, module is loaded
        console.log('PrinterManager: usblp module is loaded');
      } catch {
        // Module not loaded or grep failed, try to load it
        try {
          console.log('PrinterManager: Attempting to load usblp kernel module...');
          await execAsync('modprobe usblp', { timeout: 2000 });
          console.log('PrinterManager: ✅ Successfully loaded usblp module');
          // Give udev a moment to create device nodes (async sleep)
          await new Promise(resolve => setTimeout(resolve, 500));
        } catch (modprobeError: any) {
          console.warn(`PrinterManager: Could not load usblp module: ${modprobeError?.message || modprobeError} (may need sudo)`);
        }
      }
    } catch (error) {
      // Error during module loading - continue anyway (printer might still work)
      console.debug('PrinterManager: Error checking/loading usblp module, continuing anyway');
    }
  }

  /**
   * Try to fix broken device nodes or symlinks (async, non-blocking)
   */
  private async tryFixPrinterDevice(candidate: string): Promise<boolean> {
    try {
      // Check if it's a symlink
      try {
        const stats = await fs.promises.lstat(candidate);
        if (stats.isSymbolicLink()) {
          // Try to resolve the symlink
          try {
            const resolved = await fs.promises.realpath(candidate);
            console.log(`PrinterManager: Resolved symlink ${candidate} -> ${resolved}`);
            // Check if resolved path is a valid character device
            try {
              const resolvedStats = await fs.promises.stat(resolved);
              if (resolvedStats.isCharacterDevice()) {
                // Symlink resolves to valid device, it's good
                console.log(`PrinterManager: Symlink resolves to valid character device`);
                return true;
              } else {
                // Symlink resolves but target is not a character device - can't fix this here
                console.log(`PrinterManager: Symlink ${candidate} resolves to ${resolved} but target is not a character device`);
                return false;
              }
            } catch {
              // Resolved path doesn't exist - symlink is broken
              console.log(`PrinterManager: Symlink ${candidate} resolves to ${resolved} but target doesn't exist - attempting to fix...`);
            }
          } catch (resolveError) {
            // Symlink resolution failed - symlink is broken
            console.log(`PrinterManager: Symlink ${candidate} is broken (cannot resolve), attempting to fix...`);
          }
          
          // Try to fix broken symlink by pointing it to a valid device
          // Extract device name from candidate path
          const deviceName = candidate.replace(/^.*\/(lp\d+)$/, '$1');
          const usblpDevice = `/dev/usblp${deviceName.replace('lp', '')}`;
          
          // Check if /dev/usblp* exists
          try {
            if (await fs.promises.access(usblpDevice).then(() => true).catch(() => false)) {
              const usblpStats = await fs.promises.stat(usblpDevice);
              if (usblpStats.isCharacterDevice()) {
                // Recreate symlink pointing to /dev/usblp*
                try {
                  await execAsync(`rm -f ${candidate} && ln -sf ${usblpDevice} ${candidate}`, { timeout: 1000 });
                  console.log(`PrinterManager: Fixed symlink ${candidate} -> ${usblpDevice}`);
                  return true;
                } catch {
                  // Failed to fix symlink
                }
              }
            }
          } catch {
            // usblp device doesn't exist or not accessible
          }
          
          // Check if /dev/lp* exists and is a character device
          const lpDevice = `/dev/${deviceName}`;
          try {
            if (await fs.promises.access(lpDevice).then(() => true).catch(() => false)) {
              const lpStats = await fs.promises.stat(lpDevice);
              if (lpStats.isCharacterDevice()) {
                // Recreate symlink pointing to /dev/lp*
                try {
                  await execAsync(`rm -f ${candidate} && ln -sf ${lpDevice} ${candidate}`, { timeout: 1000 });
                  console.log(`PrinterManager: Fixed symlink ${candidate} -> ${lpDevice}`);
                  return true;
                } catch {
                  // Failed to fix symlink
                }
              }
            }
          } catch {
            // lp device doesn't exist or not accessible
          }
          
          // Could not fix the symlink
          return false;
        }
      } catch {
        // Not a symlink or lstat failed
      }
      
      // Check if candidate is a regular file when it should be a character device
      try {
        const stats = await fs.promises.stat(candidate);
        if (stats.isFile() && candidate.includes('lp')) {
          // This is a regular file, not a character device - try to remove it and let udev recreate it
          console.log(`PrinterManager: ${candidate} is a regular file (should be character device), attempting to fix...`);
          try {
            // Try to remove the bad file (may require sudo)
            await execAsync(`rm -f ${candidate}`, { timeout: 1000 });
            console.log(`PrinterManager: Removed bad file ${candidate}, triggering udev to recreate...`);
            // Trigger udev to recreate device node
            try {
              // Redirect stderr to suppress permission denied messages (expected when not running as root)
              await execAsync('udevadm trigger --subsystem-match=usbmisc --action=add 2>/dev/null', { timeout: 2000 });
              // Wait a moment for udev to create the device (async sleep)
              await new Promise(resolve => setTimeout(resolve, 500));
            } catch {
              // udev trigger failed (may need sudo), continue anyway - silently ignore
            }
          } catch {
            // Failed to remove file (may need sudo), continue anyway
          }
        }
      } catch {
        // stat failed
      }
    } catch {
      // Error during fix attempt
    }
    
    return false;
  }

  /**
   * Find printer devices in /sys/class/usbmisc by reading device info directly from sysfs
   * This method reads major:minor numbers and constructs proper device paths
   * Priority: /dev/usb/lp* (udev symlink) > /dev/lp* (direct device node)
   * 
   * IMPORTANT: If device nodes don't exist, automatically runs fix script to create them
   */
  private async discoverPrinterDevicesFromSys(): Promise<string[]> {
    const discoveredDevices: string[] = [];
    
    try {
      // Read directory listing from /sys/class/usbmisc
      const usbmiscDir = '/sys/class/usbmisc';
      try {
        const entries = await fs.promises.readdir(usbmiscDir);
        const lpDevices = entries.filter(entry => entry.startsWith('lp'));
        
        if (lpDevices.length === 0) {
          console.log('PrinterManager: No printer devices found in /sys/class/usbmisc');
          return [];
        }
        
        console.log(`PrinterManager: Found ${lpDevices.length} printer device(s) in sysfs: ${lpDevices.join(', ')}`);
        
        // Check if any device nodes actually exist
        // CRITICAL FIX: Handle ENXIO gracefully - device exists but may not be ready yet
        let anyDeviceNodesExist = false;
        for (const deviceName of lpDevices) {
          const devNode = `/dev/${deviceName}`;
          const usbSymlink = `/dev/usb/${deviceName}`;
          
          // Check /dev/lp* device node
          try {
            await fs.promises.access(devNode);
            anyDeviceNodesExist = true;
            console.log(`PrinterManager: Found device node: ${devNode}`);
            break;
          } catch (accessError: any) {
            if (accessError?.code === 'ENXIO') {
              // Device exists but not ready - still count it as existing
              anyDeviceNodesExist = true;
              console.log(`PrinterManager: Device node ${devNode} exists but not ready (ENXIO) - will wait for it`);
              break;
            }
          }
          
          // Check /dev/usb/lp* symlink
          try {
            await fs.promises.access(usbSymlink);
            anyDeviceNodesExist = true;
            console.log(`PrinterManager: Found device symlink: ${usbSymlink}`);
            break;
          } catch (accessError: any) {
            if (accessError?.code === 'ENXIO') {
              // Device exists but not ready - still count it as existing
              anyDeviceNodesExist = true;
              console.log(`PrinterManager: Device symlink ${usbSymlink} exists but not ready (ENXIO) - will wait for it`);
              break;
            }
          }
        }
        
        // If printer is in sysfs but no device nodes exist, run fix script
        if (!anyDeviceNodesExist) {
          console.warn('PrinterManager: ⚠️ Printer detected in sysfs but device nodes missing!');
          console.warn('PrinterManager: ⚠️ This usually means udev failed to create device nodes');
          console.warn('PrinterManager: Attempting to fix by running device fix script...');
          
          const fixSuccess = await this.runPrinterDeviceFix();
          if (fixSuccess) {
            console.log('PrinterManager: ✅ Device fix completed, waiting for nodes to appear...');
            // CRITICAL FIX: Wait longer for device nodes to be created after fix script
            // USB devices may need 2-3 seconds to initialize after fix script runs
            await new Promise(resolve => setTimeout(resolve, 3000));
          } else {
            console.warn('PrinterManager: ⚠️ Device fix failed or script not available');
            console.warn('PrinterManager: Manual fix: sudo /home/bot/Air_Leakage_Test/scripts/fix-printer-device.sh');
            // Even if fix script fails, wait a bit - device nodes might appear anyway
            await new Promise(resolve => setTimeout(resolve, 2000));
          }
        }
        
        for (const deviceName of lpDevices) {
          try {
            // Read major:minor from /sys/class/usbmisc/lp0/dev
            const devFile = `${usbmiscDir}/${deviceName}/dev`;
            try {
              const devContent = await fs.promises.readFile(devFile, 'utf8');
              const [major, minor] = devContent.trim().split(':').map(n => parseInt(n, 10));
              
              if (isNaN(major) || isNaN(minor)) {
                continue; // Invalid device numbers
              }
              
              // Construct device paths in priority order
              // 1. /dev/usb/lp* (udev symlink - preferred)
              const usbLpDevice = `/dev/usb/${deviceName}`;
              // 2. /dev/lp* (direct device node - kernel creates this)
              const lpDevice = `/dev/${deviceName}`;
              // 3. /dev/usblp* (alternative naming if exists)
              const deviceNum = deviceName.replace('lp', '');
              const usblpDevice = `/dev/usblp${deviceNum}`;
              
              // First, ensure the base device node exists (/dev/lp*)
              // The kernel should create it, but sometimes it doesn't, so we create it if needed
              let baseDeviceExists = false;
              try {
                await fs.promises.access(lpDevice);
                const stats = await fs.promises.stat(lpDevice);
                if (stats.isCharacterDevice()) {
                  const deviceMajor = (stats.rdev >> 8) & 0xff;
                  const deviceMinor = stats.rdev & 0xff;
                  if (deviceMajor === major && deviceMinor === minor) {
                    baseDeviceExists = true;
                  }
                }
              } catch {
                // Base device doesn't exist - try to create it
                try {
                  console.log(`PrinterManager: Device node ${lpDevice} missing, creating from sysfs info (major:${major}, minor:${minor})`);
                  await execAsync(`mknod ${lpDevice} c ${major} ${minor}`, { timeout: 1000 });
                  await execAsync(`chmod 666 ${lpDevice}`, { timeout: 1000 });
                  await execAsync(`chown root:lp ${lpDevice}`, { timeout: 1000 });
                  baseDeviceExists = true;
                  console.log(`PrinterManager: ✅ Created device node ${lpDevice}`);
                } catch (createError: any) {
                  // Failed to create device (may need sudo) - continue anyway
                  console.debug(`PrinterManager: Could not create device node ${lpDevice} (may need sudo): ${createError?.message || createError}`);
                }
              }
              
              // Check devices in priority order and verify they match the major:minor
              const candidates = [
                { path: usbLpDevice, priority: 1, isSymlink: true },
                { path: lpDevice, priority: 2, isSymlink: false },
                { path: usblpDevice, priority: 3, isSymlink: false }
              ];
              
              for (const candidate of candidates) {
                try {
                  // CRITICAL FIX: Wait for device to be ready if it exists but returns ENXIO
                  // This prevents skipping devices that exist but aren't ready yet
                  let deviceAccessible = false;
                  try {
                    await fs.promises.access(candidate.path);
                    deviceAccessible = true;
                  } catch (accessError: any) {
                    if (accessError?.code === 'ENXIO') {
                      // Device exists but not ready yet - wait for it
                      console.log(`PrinterManager: Device ${candidate.path} exists but not ready (ENXIO), waiting...`);
                      const ready = await this.waitForDeviceReady(candidate.path, 5000);
                      if (ready) {
                        deviceAccessible = true;
                      } else {
                        console.log(`PrinterManager: Device ${candidate.path} not ready after waiting, skipping...`);
                        continue;
                      }
                    } else {
                      // Different error (doesn't exist, permissions, etc.) - skip
                      continue;
                    }
                  }
                  
                  if (!deviceAccessible) {
                    continue;
                  }
                  
                  // If it's a symlink, resolve it first
                  let actualPath = candidate.path;
                  let isSymlink = false;
                  try {
                    const linkStats = await fs.promises.lstat(candidate.path);
                    if (linkStats.isSymbolicLink()) {
                      isSymlink = true;
                      actualPath = await fs.promises.realpath(candidate.path);
                      // If symlink is broken (points to non-existent file), try to fix it
                      try {
                        await fs.promises.access(actualPath);
                      } catch {
                        // Symlink is broken - try to fix it
                        if (baseDeviceExists) {
                          console.log(`PrinterManager: Fixing broken symlink ${candidate.path} -> ${lpDevice}`);
                          await execAsync(`rm -f ${candidate.path} && ln -sf ${lpDevice} ${candidate.path}`, { timeout: 1000 });
                          actualPath = lpDevice;
                        } else {
                          continue; // Can't fix symlink if base device doesn't exist
                        }
                      }
                    }
                  } catch {
                    // Not a symlink or can't check
                  }
                  
                  // Verify it's a character device with correct major:minor
                  const stats = await fs.promises.stat(actualPath);
                  if (stats.isCharacterDevice()) {
                    // Check if major:minor matches (rdev contains both)
                    const deviceMajor = (stats.rdev >> 8) & 0xff;
                    const deviceMinor = stats.rdev & 0xff;
                    
                    if (deviceMajor === major && deviceMinor === minor) {
                      // Found a valid device - add it and break (prefer higher priority)
                      discoveredDevices.push(candidate.path);
                      console.log(`PrinterManager: Discovered printer device from /sys: ${candidate.path} (major:${major}, minor:${minor})${isSymlink ? ` -> ${actualPath}` : ''}`);
                      break; // Found valid device, don't check lower priority candidates
                    }
                  }
                } catch (error: any) {
                  // Device doesn't exist or not accessible - try next candidate
                  console.debug(`PrinterManager: Error checking candidate ${candidate.path}: ${error?.code || error?.message || error}`);
                  continue;
                }
              }
              
              // If we found device in sysfs but no /dev node was accessible, try creating the symlink
              if (baseDeviceExists && discoveredDevices.length === 0) {
                try {
                  // Try to create the udev symlink if it doesn't exist
                  await fs.promises.access(usbLpDevice);
                } catch {
                  // Symlink doesn't exist - try to create it
                  try {
                    console.log(`PrinterManager: Creating missing symlink ${usbLpDevice} -> ${lpDevice}`);
                    await execAsync(`ln -sf ${lpDevice} ${usbLpDevice}`, { timeout: 1000 });
                    // Verify it was created
                    try {
                      await fs.promises.access(usbLpDevice);
                      const stats = await fs.promises.stat(await fs.promises.realpath(usbLpDevice));
                      if (stats.isCharacterDevice()) {
                        discoveredDevices.push(usbLpDevice);
                        console.log(`PrinterManager: ✅ Created and verified symlink ${usbLpDevice} -> ${lpDevice}`);
                      }
                    } catch {
                      // Verification failed
                    }
                  } catch (linkError: any) {
                    console.debug(`PrinterManager: Could not create symlink ${usbLpDevice} (may need sudo): ${linkError?.message || linkError}`);
                  }
                }
              }
            } catch {
              // Could not read dev file - skip this device
              continue;
            }
          } catch {
            // Error processing this device - skip
            continue;
          }
        }
      } catch {
        // Could not read /sys/class/usbmisc directory
      }
    } catch {
      // Error during discovery
    }
    
    return discoveredDevices;
  }

  /**
   * Normalize a device path by resolving symlinks to the actual device node
   * Returns the normalized path and whether it's a symlink
   */
  private async normalizeDevicePath(path: string): Promise<{ normalized: string; original: string; isSymlink: boolean } | null> {
    try {
      // Check if path exists
      await fs.promises.access(path);
      
      // Resolve symlinks to get the actual device path
      const normalized = await fs.promises.realpath(path);
      const isSymlink = normalized !== path;
      
      return { normalized, original: path, isSymlink };
    } catch {
      // Path doesn't exist or can't be resolved
      return null;
    }
  }

  /**
   * Get priority score for a device path (higher = more preferred)
   * /dev/usb/lp* > /dev/usblp* > /dev/lp*
   */
  private getPathPriority(path: string): number {
    if (path.startsWith('/dev/usb/lp')) return 3;
    if (path.startsWith('/dev/usblp')) return 2;
    if (path.startsWith('/dev/lp')) return 1;
    return 0;
  }

  private async tryInitDirectPrinter(portPath?: string): Promise<boolean> {
    // Map: normalized path -> { original path, priority }
    // This ensures we only keep one candidate per actual device, preferring higher-priority paths
    const normalizedCandidates = new Map<string, { original: string; priority: number }>();

    // If a specific path is provided, normalize and add it
    if (portPath && (portPath.startsWith('/dev/usb/lp') || portPath.startsWith('/dev/usblp') || portPath.startsWith('/dev/lp'))) {
      console.log(`PrinterManager: Checking provided printer path: ${portPath}`);
      const normalized = await this.normalizeDevicePath(portPath);
      if (normalized) {
        const existing = normalizedCandidates.get(normalized.normalized);
        const priority = this.getPathPriority(portPath);
        // Keep the higher-priority path if we already have this device
        if (!existing || priority > existing.priority) {
          normalizedCandidates.set(normalized.normalized, { original: portPath, priority });
        }
      }
    }
    
    // Discover printer devices from /sys/class/usbmisc (authoritative source)
    // This reads directly from kernel's sysfs and constructs correct device paths
    // IMPORTANT: This will automatically run the fix script if devices are missing
    const discoveredDevices = await this.discoverPrinterDevicesFromSys();
    
    // Normalize all discovered paths and add to candidates (preferring higher-priority paths)
    for (const path of discoveredDevices) {
      const normalized = await this.normalizeDevicePath(path);
      if (normalized) {
        const existing = normalizedCandidates.get(normalized.normalized);
        const priority = this.getPathPriority(path);
        // Keep the higher-priority path if we already have this device
        if (existing) {
          if (priority > existing.priority) {
            console.log(`PrinterManager: Deduplicating device paths - keeping ${path} (priority ${priority}) over ${existing.original} (priority ${existing.priority}), both resolve to ${normalized.normalized}`);
            normalizedCandidates.set(normalized.normalized, { original: path, priority });
          } else {
            console.debug(`PrinterManager: Deduplicating device paths - keeping ${existing.original} (priority ${existing.priority}) over ${path} (priority ${priority}), both resolve to ${normalized.normalized}`);
          }
        } else {
          normalizedCandidates.set(normalized.normalized, { original: path, priority });
        }
      }
    }
    
    // Convert normalized candidates map to array of original paths (preferring higher priority)
    const candidates = Array.from(normalizedCandidates.values())
      .sort((a, b) => b.priority - a.priority) // Sort by priority (highest first)
      .map(item => item.original);

    for (const candidate of candidates) {
      if (!candidate) {
        continue;
      }

      try {
        // First check if file exists (async) - only log if found
        try {
          await fs.promises.access(candidate);
        } catch {
          // Device doesn't exist - silently continue (we'll summarize at the end)
          continue;
        }
        console.log(`PrinterManager: Found candidate device: ${candidate}`);
        
        // Prefer keeping the original candidate path (especially /dev/usb/lp* which is udev-managed)
        // Only resolve symlinks if necessary to verify the device exists
        let isSymlink = false;
        try {
          const linkStats = await fs.promises.lstat(candidate);
          isSymlink = linkStats.isSymbolicLink();
        } catch {
          // Can't check if symlink, continue anyway
        }
        
        // Try to resolve symlinks to verify they point to valid devices (async)
        let resolvedPath: string | null = null;
        try {
          resolvedPath = await fs.promises.realpath(candidate);
          if (resolvedPath !== candidate) {
            console.log(`PrinterManager: Resolved ${candidate} -> ${resolvedPath}`);
          }
        } catch {
          // Symlink resolution failed, try to fix it
          if (await this.tryFixPrinterDevice(candidate)) {
            // Device was fixed, try to resolve again
            try {
              resolvedPath = await fs.promises.realpath(candidate);
              console.log(`PrinterManager: After fix, resolved ${candidate} -> ${resolvedPath}`);
            } catch {
              // Still can't resolve, skip this candidate
              console.warn(`PrinterManager: Could not resolve symlink ${candidate} even after fix attempt`);
              continue;
            }
          } else {
            // Could not fix broken symlink, skip
            console.warn(`PrinterManager: Symlink ${candidate} is broken and could not be fixed`);
            continue;
          }
        }
        
        // Prefer the original candidate path if it's a valid symlink (especially /dev/usb/lp*)
        // This ensures we use the udev-managed path rather than the resolved kernel path
        // Only use resolved path if original doesn't work or isn't accessible
        let devicePath = candidate;
        let stats;
        try {
          // Try to stat the original candidate first (preferred path)
          stats = await fs.promises.stat(candidate);
          devicePath = candidate;
        } catch {
          // Original candidate failed, try resolved path if available
          if (resolvedPath) {
            try {
              stats = await fs.promises.stat(resolvedPath);
              devicePath = resolvedPath;
              console.log(`PrinterManager: Using resolved path ${resolvedPath} (original ${candidate} not accessible)`);
            } catch {
              // Neither path works, skip this candidate
              continue;
            }
          } else {
            // No resolved path available, skip
            continue;
          }
        }
        
        if (!stats.isCharacterDevice()) {
          // Not a character device - try to fix it
          console.debug(`PrinterManager: Device ${devicePath} is not a character device (mode: ${stats.mode.toString(8)})`);
          if (await this.tryFixPrinterDevice(devicePath)) {
            // Device was fixed, recheck
            try {
              stats = await fs.promises.stat(devicePath);
              if (!stats.isCharacterDevice()) {
                console.debug(`PrinterManager: Device ${devicePath} still not a character device after fix attempt`);
                continue;
              }
            } catch {
              continue;
            }
          } else {
            continue;
          }
        }
        console.log(`PrinterManager: Device ${devicePath} is a character device${isSymlink ? ' (symlink)' : ''}`);
        
        // Check if readable first (some devices might be readable but not immediately writable) (async)
        try {
          await fs.promises.access(devicePath, fs.constants.R_OK);
          console.log(`PrinterManager: Device ${devicePath} is readable`);
        } catch (readError: any) {
          // Not readable, skip this device
          console.warn(`PrinterManager: Device ${devicePath} is not readable: ${readError?.message || readError}`);
          continue;
        }
        
        // Check if writable before attempting to fix permissions
        // Only try chmod if device is not writable (avoids unnecessary warnings)
        let isWritable = false;
        try {
          await fs.promises.access(devicePath, fs.constants.W_OK);
          isWritable = true;
          console.log(`PrinterManager: Device ${devicePath} is writable`);
        } catch (writeError: any) {
          // Not writable - try to fix permissions (best-effort attempt)
          // This is expected to fail if we don't have sudo, but device might still work
          isWritable = false;
          try {
            await execAsync(`chmod 666 ${devicePath}`, { timeout: 1000 });
            console.log(`PrinterManager: Successfully set permissions on ${devicePath}`);
            // Re-check after chmod
            try {
              await fs.promises.access(devicePath, fs.constants.W_OK);
              isWritable = true;
              console.log(`PrinterManager: Device ${devicePath} is now writable after permission fix`);
            } catch {
              // Still not writable after chmod - might need sudo or udev rules
              console.debug(`PrinterManager: Device ${devicePath} still not writable after permission fix (may need udev rules or sudo)`);
            }
          } catch (chmodError: any) {
            // Permission fix failed - device might still work if udev rules are set correctly
            // Suppress warning - this is expected when permissions are already correct or we don't have sudo
            console.debug(`PrinterManager: Could not set permissions on ${devicePath} (device may still work if udev rules are configured)`);
          }
        }
        
        // If still not writable, log but continue - we'll try to use it anyway
        // Some printers might work even if access check fails
        if (!isWritable) {
          console.debug(`PrinterManager: Device ${devicePath} write access check failed - will attempt to use anyway (may work if udev rules are configured)`);
        }
        
        // Verify device is actually ready by attempting a test open (non-blocking check)
        // This helps catch ENXIO issues early during initialization
        let deviceReady = false;
        try {
          // CRITICAL FIX: Wait for USB device to fully initialize before testing
          // USB printer enumeration typically takes 1-5 seconds, but we wait up to 15 seconds
          console.log(`PrinterManager: Waiting for USB device to fully initialize...`);
          deviceReady = await this.waitForDeviceReady(devicePath, 15000);
          
          if (!deviceReady) {
            console.warn(`PrinterManager: Device ${devicePath} not ready after 15s wait - will retry during first print operation`);
          }
        } catch (error: any) {
          // Non-ENXIO error during readiness check
          console.warn(`PrinterManager: Error waiting for device: ${error?.message || error}`);
          deviceReady = false;
        }
        
        this.portPath = devicePath;
        this.deviceMode = 'direct';
        this.isInitialized = true;
        console.info(`PrinterManager: ✅ Successfully initialized direct printer device at ${devicePath}${!isWritable ? ' (write access may be limited, will attempt to fix during printing)' : ''}${!deviceReady ? ' (device readiness check failed, will retry during printing)' : ''}`);
        console.info(`PrinterManager: Device mode: direct, Initialized: ${this.isInitialized}, Port path: ${this.portPath}`);
        return true;
      } catch (error: any) {
        // Device not accessible, try next candidate
        console.warn(`PrinterManager: Device ${candidate} not accessible: ${error?.message || error}`);
        if (error?.stack) {
          console.debug(`PrinterManager: Error stack: ${error.stack}`);
        }
        continue;
      }
    }
    
    // Log summary if no printer devices were found
    if (candidates.length > 0) {
      console.warn(`PrinterManager: ⚠️ Checked ${candidates.length} printer device path(s), none were accessible`);
      // Only show candidate list if debug logging is enabled (too verbose otherwise)
      if (process.env.DEBUG || process.env.NODE_ENV === 'development') {
        console.debug(`PrinterManager: Candidates checked: ${candidates.join(', ')}`);
      }
    } else {
      console.warn(`PrinterManager: ⚠️ No printer device candidates to check`);
    }

    return false;
  }

  // ... rest of the file remains the same ...
  private async initPrinter(): Promise<void> {
    try {
      if (!SerialPort || !this.portPath) {
        console.error('❌ Printer: Serial port library not available or no port path specified');
        this.isInitialized = false;
        this.deviceMode = null;
        return;
      }

      // Only use explicitly provided serial port path (no auto-detection)
      console.log(`PrinterManager: Attempting to open serial port ${this.portPath} at 9600 baud`);
      this.port = new SerialPort.SerialPort({
        path: this.portPath,
        baudRate: 9600,
        autoOpen: false,
      });

      this.port.open((err: Error | null) => {
        if (err) {
          if (err.message && err.message.includes('No such file or directory')) {
            console.error(`❌ Printer: Port ${this.portPath} not found (printer may not be connected)`);
          } else if (err.message && err.message.includes('Permission denied')) {
            console.error(`❌ Printer: Permission denied opening ${this.portPath}`);
            console.error(`❌ Printer: Check if user is in 'dialout' group: groups $USER`);
          } else {
            console.error(`❌ Printer: Error opening port ${this.portPath}:`, err);
          }
          this.isInitialized = false;
          this.deviceMode = null;
        } else {
          this.isInitialized = true;
          this.deviceMode = 'serial';
          console.log(`✅ Printer: Serial port ${this.portPath} opened successfully at 9600 baud`);
        }
      });
    } catch (error) {
      console.error('❌ Printer: Error initializing printer:', error);
      this.isInitialized = false;
      this.deviceMode = null;
    }
  }

  async print(text: string): Promise<boolean> {
    console.log(`PrinterManager.print() called - initialized: ${this.isInitialized}, mode: ${this.deviceMode}, portPath: ${this.portPath || 'none'}`);
    
    // NO MOCK MODE - Fail if not initialized
    if (!this.isInitialized) {
      const error = new Error(`Printer not initialized - cannot print. Mode: ${this.deviceMode}, PortPath: ${this.portPath || 'none'}`);
      console.error(`PrinterManager: ❌ ${error.message}`);
      throw error;
    }

    // If we have a direct device path, try to use it even if initialization check failed
    if (this.deviceMode === 'direct') {
      if (!this.portPath) {
        const error = new Error('Printer in direct mode but no device path available');
        console.error(`PrinterManager: ❌ ${error.message}`);
        throw error;
      }
      
      console.log(`PrinterManager: Printing to direct device ${this.portPath}`);
      try {
        const result = await this.writeToDirectPrinter(text);
        console.log(`PrinterManager: ✅ Successfully printed to ${this.portPath}`);
        return result;
      } catch (error: any) {
        console.error(`PrinterManager: ❌ Error printing to direct device ${this.portPath}:`, error);
        throw error;
      }
    }

    // Serial mode - must have open port
    if (this.deviceMode === 'serial') {
      if (!this.port) {
        const error = new Error('Printer in serial mode but port object not available');
        console.error(`PrinterManager: ❌ ${error.message}`);
        throw error;
      }
      
      if (!this.port.isOpen) {
        const error = new Error(`Printer serial port ${this.portPath || 'unknown'} is not open`);
        console.error(`PrinterManager: ❌ ${error.message}`);
        throw error;
      }

      console.log(`PrinterManager: Printing to serial port ${this.portPath}`);
      return new Promise((resolve, reject) => {
        this.port.write(text, (err: Error | null) => {
          if (err) {
            console.error(`PrinterManager: ❌ Error printing to serial port ${this.portPath}:`, err);
            reject(err);
            return;
          }
          
          // Drain the port to ensure all data is transmitted before resolving
          this.port.drain((drainErr: Error | null) => {
            if (drainErr) {
              console.error(`PrinterManager: ⚠️ Error draining serial port ${this.portPath}:`, drainErr);
              // Don't fail the print operation if drain fails - data might still be sent
              // Just log the warning and continue
            }
            console.log(`PrinterManager: ✅ Successfully printed to serial port ${this.portPath}`);
            resolve(true);
          });
        });
      });
    }

    // Unknown mode - fail
    const error = new Error(`Printer in unknown mode: ${this.deviceMode}`);
    console.error(`PrinterManager: ❌ ${error.message}`);
    throw error;
  }

  async printTestResult(result: any): Promise<boolean> {
    // Format test result for printing
    const printText = `
AIR LEAKAGE TEST RESULT
=======================
Barcode: ${result.barcode || 'N/A'}
Timestamp: ${result.timestamp || (await require('../utils/TimeUtils').getCurrentTimeISO())}
Chamber: ${result.chamber || 'N/A'}
Result: ${result.result || 'N/A'}
Pressure: ${result.pressure || 'N/A'} mbar
Duration: ${result.duration || 'N/A'} s
========================
`;

    return this.print(printText);
  }

  getStatus(): any {
    const isDirect = this.deviceMode === 'direct';
    const isSerialOpen = this.port ? this.port.isOpen : false;
    let isOpen = isDirect ? true : isSerialOpen;
    
    // Verify device still exists and is accessible (for both direct and serial modes)
    if (this.portPath && this.deviceMode) {
      try {
        if (!fs.existsSync(this.portPath)) {
          // Device removed - reset state
          this.isInitialized = false;
          this.deviceMode = null;
          isOpen = false;
          if (this.port && this.port.isOpen) {
            try {
              this.port.close();
            } catch (closeError) {
              // Ignore close errors
            }
          }
          this.port = null;
        } else {
          // Verify it's still a character device and accessible
          const stats = fs.statSync(this.portPath);
          if (!stats.isCharacterDevice()) {
            this.isInitialized = false;
            this.deviceMode = null;
            isOpen = false;
            if (this.port && this.port.isOpen) {
              try {
                this.port.close();
              } catch (closeError) {
                // Ignore close errors
              }
            }
            this.port = null;
          } else {
            try {
              // For direct mode, be more lenient - only check if readable
              // Write access might fail temporarily (device busy, permissions), but we can still try
              if (isDirect) {
                // For direct mode, just check if readable - write access will be handled during actual printing
                fs.accessSync(this.portPath, fs.constants.R_OK);
                // Device exists and is readable - keep it initialized
                // Write access will be checked and fixed during actual printing if needed
              } else {
                // For serial mode, check both read and write access
                fs.accessSync(this.portPath, fs.constants.R_OK | fs.constants.W_OK);
                // For serial mode, also check if port is actually open
                if (this.port && !this.port.isOpen) {
                  // Port exists but not open - device disconnected
                  this.isInitialized = false;
                  isOpen = false;
                }
              }
            } catch (accessError) {
              // Device not accessible
              // For direct mode, only reset if device is completely inaccessible (not readable)
              // For serial mode, reset if not accessible
              if (isDirect) {
                // For direct mode, only reset if we can't even read it
                // If it's just not writable, we'll try to fix permissions during printing
                try {
                  fs.accessSync(this.portPath, fs.constants.R_OK);
                  // Device is readable, keep it initialized even if write access fails
                  // We'll handle write access issues during actual printing
                } catch {
                  // Device not even readable - reset state
                  this.isInitialized = false;
                  this.deviceMode = null;
                  isOpen = false;
                }
              } else {
                // Serial mode - reset if not accessible
                this.isInitialized = false;
                this.deviceMode = null;
                isOpen = false;
                if (this.port && this.port.isOpen) {
                  try {
                    this.port.close();
                  } catch (closeError) {
                    // Ignore close errors
                  }
                }
                this.port = null;
              }
            }
          }
        }
      } catch (error) {
        // Device removed or inaccessible
        this.isInitialized = false;
        this.deviceMode = null;
        isOpen = false;
        if (this.port && this.port.isOpen) {
          try {
            this.port.close();
          } catch (closeError) {
            // Ignore close errors
          }
        }
        this.port = null;
      }
    }
    
    const connected = this.isInitialized && isOpen;
    const available = this.isInitialized && this.deviceMode !== null;

    return {
      available,
      initialized: this.isInitialized,
      portPath: this.portPath || null,
      isOpen,
      mode: this.deviceMode,
      connected,
      serialLibraryAvailable: SERIAL_AVAILABLE,
      device_path: this.portPath || null, // Alias for compatibility
    };
  }

  cleanup(): void {
    if (this.port && this.port.isOpen && this.deviceMode === 'serial') {
      this.port.close((err: Error | null) => {
        if (err) {
          console.error('Error closing printer port:', err);
        }
      });
    }
  }

  private async writeToDirectPrinter(text: string, attempt = 0): Promise<boolean> {
    const maxAttempts = 6; // CRITICAL FIX: Increased from 4 to 6 to eliminate ENXIO errors
    console.log(`PrinterManager.writeToDirectPrinter() - attempt ${attempt + 1}/${maxAttempts}, device: ${this.portPath}`);
    
    // Extract device name from path (e.g., /dev/lp0 or /dev/usb/lp0 -> lp0)
    const deviceName = this.portPath.replace(/^.*\/(lp\d+)$/, '$1');
    const sysDevicePath = `/sys/class/usbmisc/${deviceName}`;
    
    try {
      // Verify device exists
      await fs.promises.access(this.portPath);
      
      // Verify it's a character device
      const stats = await fs.promises.stat(this.portPath);
      if (!stats.isCharacterDevice()) {
        throw new Error(`Device ${this.portPath} is not a character device`);
      }
      
      // Verify device exists in sysfs
      try {
        await fs.promises.access(sysDevicePath);
        console.log(`PrinterManager: Device ${deviceName} verified in /sys/class/usbmisc`);
      } catch {
        throw new Error(`Device ${this.portPath} is stale - hardware not available. Please reconnect the printer.`);
      }
      
      const payload = Buffer.from(text, 'utf8');
      console.log(`PrinterManager: Preparing to write ${payload.length} bytes to ${this.portPath}`);
      
      // CRITICAL FIX: Always wait for device readiness before attempting to write
      // This eliminates ENXIO errors by ensuring device is fully ready
      if (attempt === 0) {
        console.log(`PrinterManager: Ensuring device is ready before first write attempt...`);
        const deviceReady = await this.waitForDeviceReady(this.portPath, 10000);
        if (!deviceReady) {
          console.warn(`PrinterManager: Device readiness check failed, but continuing with write attempt...`);
        }
      } else {
        // On retry attempts, still wait but with shorter timeout
        console.log(`PrinterManager: Waiting for device to be ready before retry attempt ${attempt + 1}...`);
        const deviceReady = await this.waitForDeviceReady(this.portPath, 5000);
        if (!deviceReady) {
          console.warn(`PrinterManager: Device readiness check failed on retry, but continuing...`);
        }
      }
      
      // Open device in r+ mode (read-write) - this is the correct method for USB printers
      let fd;
      let openAttempts = 0;
      const maxOpenAttempts = 5; // CRITICAL FIX: Increased from 3 to 5 for more retries
      
      while (openAttempts < maxOpenAttempts) {
        try {
          fd = await fs.promises.open(this.portPath, 'r+');
          console.log(`PrinterManager: Successfully opened device ${this.portPath} in r+ mode`);
          break;
        } catch (openError: any) {
          openAttempts++;
          
          if ((openError?.code === 'ENXIO' || openError?.code === 'EBUSY') && openAttempts < maxOpenAttempts) {
            // CRITICAL FIX: Use exponential backoff with longer delays to eliminate ENXIO
            // USB devices may need up to 3-5 seconds to become ready
            const retryDelay = Math.round(1000 * Math.pow(1.5, openAttempts - 1)); // 1000ms, 1500ms, 2250ms, 3375ms, 5062ms
            const cappedDelay = Math.min(retryDelay, 3000); // Cap at 3 seconds per retry
            console.log(`PrinterManager: Device ${this.portPath} not ready (${openError?.code}), waiting ${cappedDelay}ms before retry ${openAttempts}/${maxOpenAttempts}...`);
            await new Promise((resolve) => setTimeout(resolve, cappedDelay));
            
            // CRITICAL FIX: After waiting, check device readiness again before retry
            if (openError?.code === 'ENXIO') {
              console.log(`PrinterManager: Checking device readiness after ENXIO retry delay...`);
              await this.waitForDeviceReady(this.portPath, 3000).catch(() => {
                // Ignore readiness check failures, continue with open attempt
              });
            }
            continue;
          }
          
          throw openError;
        }
      }
      
      if (!fd) {
        throw new Error(`Failed to open device ${this.portPath} after ${maxOpenAttempts} attempts`);
      }
      
      try {
        // Write the payload
        await fd.write(payload, 0, payload.length);
        // Small delay to ensure data is sent
        await new Promise((resolve) => setTimeout(resolve, 100));
      } finally {
        await fd.close();
      }
      
      console.log(`PrinterManager: ✅ Successfully wrote ${payload.length} bytes to ${this.portPath}`);
      return true;
    } catch (error: any) {
      console.error(`PrinterManager: ❌ Error writing to printer device ${this.portPath} (attempt ${attempt + 1}):`, error?.message || error);
      
      // Handle ENXIO (No such device or address) - device file exists but hardware not available
      if (error?.code === 'ENXIO') {
        console.warn(`PrinterManager: ENXIO error on attempt ${attempt + 1}/${maxAttempts} - device file exists but hardware not available`);
        
        // Check if device still exists in sysfs
        let deviceStillExists = false;
        try {
          await fs.promises.access(sysDevicePath);
          deviceStillExists = true;
          console.log(`PrinterManager: Device ${deviceName} still exists in sysfs, waiting for it to become ready...`);
        } catch {
          console.warn(`PrinterManager: Device ${deviceName} no longer exists in sysfs - hardware disconnected`);
          throw new Error(`Device ${this.portPath} hardware disconnected - please reconnect the printer.`);
        }
        
        // CRITICAL FIX: If device still exists, wait longer for it to become ready
        if (deviceStillExists && attempt < maxAttempts - 1) {
          // Use exponential backoff: 2s, 3s, 4s, 5s, 6s
          const retryDelay = Math.min(2000 + (attempt * 1000), 6000);
          console.log(`PrinterManager: Waiting ${retryDelay}ms for device to become ready before retry ${attempt + 1}/${maxAttempts - 1}...`);
          await new Promise((resolve) => setTimeout(resolve, retryDelay));
          
          // CRITICAL FIX: After waiting, explicitly check device readiness
          console.log(`PrinterManager: Checking device readiness after ENXIO retry delay...`);
          const deviceReady = await this.waitForDeviceReady(this.portPath, 8000);
          if (!deviceReady) {
            console.warn(`PrinterManager: Device still not ready after extended wait, but continuing with retry...`);
          }
          
          // If device still exists and we're on attempt 3+, try reloading usblp module
          if (attempt >= 3 && attempt < maxAttempts - 1) {
            try {
              console.log(`PrinterManager: Attempting to reload usblp module to reset device...`);
              await execAsync('sudo modprobe -r usblp', { timeout: 3000 }).catch(() => {});
              await new Promise((resolve) => setTimeout(resolve, 1500));
              await execAsync('sudo modprobe usblp', { timeout: 3000 }).catch(() => {});
              await new Promise((resolve) => setTimeout(resolve, 3000)); // Wait longer after reload
              console.log(`PrinterManager: usblp module reloaded, waiting for device to reinitialize...`);
              
              // Wait for device after module reload
              await this.waitForDeviceReady(this.portPath, 10000);
            } catch (modprobeError) {
              console.debug(`PrinterManager: Could not reload usblp module: ${modprobeError}`);
            }
          }
          
          // Retry the write operation
          return this.writeToDirectPrinter(text, attempt + 1);
        } else {
          throw new Error(`Device ${this.portPath} not accessible (ENXIO) after ${maxAttempts} attempts - printer hardware may not be ready or connected. Please check printer connection and try again.`);
        }
      }
      
      // Handle other error codes with retry
      if ((error?.code === 'EBUSY' || error?.code === 'EACCES' || error?.code === 'EPERM') && attempt < maxAttempts - 1) {
        const delay = 200 * (attempt + 1);
        console.log(`PrinterManager: Retrying in ${delay}ms... (error: ${error?.code})`);
        await new Promise((resolve) => setTimeout(resolve, delay));
        return this.writeToDirectPrinter(text, attempt + 1);
      }
      
      console.error(`PrinterManager: ❌ Failed to write to printer device ${this.portPath} after ${attempt + 1} attempts:`, error);
      throw error;
    }
  }
}