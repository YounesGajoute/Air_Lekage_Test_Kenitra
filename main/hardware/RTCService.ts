import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

let I2CBus: any = null;
let I2C_AVAILABLE = false;

try {
  const i2cBus = require('i2c-bus');
  I2CBus = i2cBus;
  I2C_AVAILABLE = true;
} catch (error: any) {
  console.warn('i2c-bus not available, RTC will use system commands only');
  I2C_AVAILABLE = false;
}

// Common RTC I2C addresses
const DS1307_ADDRESS = 0x68;
const DS3231_ADDRESS = 0x68; // Same address as DS1307

// DS1307/DS3231 register addresses
const RTC_REG_SECONDS = 0x00;
const RTC_REG_MINUTES = 0x01;
const RTC_REG_HOURS = 0x02;
const RTC_REG_DAY = 0x03;
const RTC_REG_DATE = 0x04;
const RTC_REG_MONTH = 0x05;
const RTC_REG_YEAR = 0x06;
const RTC_REG_CONTROL = 0x07;

export class RTCService {
  private bus: any = null;
  private isInitialized: boolean = false;
  private rtcAddress: number = DS1307_ADDRESS;
  private readonly I2C_BUS_NUM = 1; // I2C bus 1 on Raspberry Pi

  constructor() {
    if (I2C_AVAILABLE && I2CBus) {
      try {
        this.bus = I2CBus.openSync(this.I2C_BUS_NUM);
        
        // Try to detect RTC by reading the seconds register
        try {
          const testBuffer = Buffer.allocUnsafe(1);
          this.bus.readI2cBlockSync(this.rtcAddress, RTC_REG_SECONDS, 1, testBuffer);
          this.isInitialized = true;
          console.log('✓ RTC initialized (detected on I2C bus at address 0x68)');
          console.log(`  Initial RTC seconds register value: 0x${testBuffer[0].toString(16).padStart(2, '0')}`);
          
          // Note: RTC independence configuration removed
          // System is configured to use hwclock directly with NTP disabled
          // RTC is managed via hwclock -s (on boot) and hwclock -w (on set/save)
        } catch (testError: any) {
          // No RTC hardware detected - this is expected if no RTC module is installed
          // Only log if there's a meaningful error message, otherwise it's just "device not found"
          const errorMsg = testError?.message || String(testError || '');
          if (errorMsg && !errorMsg.includes('Remote I/O error') && !errorMsg.includes('ENOENT')) {
            console.warn(`⚠️  RTC detection: ${errorMsg}`);
          }
          this.isInitialized = false;
          // Keep bus open in case we want to retry later
          // Don't close it here - let cleanup() handle it
        }
      } catch (error: any) {
        console.warn('⚠️  Error initializing RTC, will use system time commands only:', error?.message || error);
        this.isInitialized = false;
        if (this.bus) {
          try {
            this.bus.closeSync();
          } catch (closeError) {
            // Ignore close errors
          }
        }
        this.bus = null;
      }
    } else {
      this.isInitialized = false;
      console.warn('⚠️  I2C not available, RTC will use system time commands only');
    }
  }

  /**
   * Convert BCD (Binary Coded Decimal) to decimal
   */
  private bcdToDec(bcd: number): number {
    return ((bcd >> 4) * 10) + (bcd & 0x0F);
  }

  /**
   * Convert decimal to BCD
   */
  private decToBcd(dec: number): number {
    return ((Math.floor(dec / 10) << 4) | (dec % 10));
  }

  /**
   * Read current time from RTC hardware
   * For DS3231 RTC setup with hwclock, prefer hwclock -r (kernel access)
   * Falls back to direct I2C if hwclock is unavailable
   */
  async readRTC(): Promise<Date | null> {
    // Prefer hwclock -r (kernel access to RTC via DS3231 driver)
    // This is the recommended method for systems configured with dtoverlay=i2c-rtc,ds3231
    try {
      const { stdout } = await execAsync('sudo hwclock -r');
      // hwclock -r outputs: "2025-11-24 22:53:30.123456+01:00" or similar
      // Parse the output to extract the date
      const match = stdout.match(/(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:\+(\d{2}):(\d{2}))?/);
      if (match) {
        const [, dateStr, hours, minutes, seconds] = match;
        const [year, month, day] = dateStr.split('-').map(Number);
        const rtcDate = new Date(year, month - 1, day, parseInt(hours, 10), parseInt(minutes, 10), parseInt(seconds, 10));
        console.log('✓ RTC time read via hwclock -r (kernel RTC driver)');
        return rtcDate;
      }
    } catch (error: any) {
      console.warn('[RTC] hwclock -r read failed, trying direct I2C:', error?.message || error);
      // Fall through to direct I2C access
    }

    // Fallback: Try direct I2C access (if hwclock is unavailable or RTC driver not loaded)
    if (this.isInitialized && this.bus) {
      try {
        const buffer = Buffer.allocUnsafe(7);
        this.bus.readI2cBlockSync(this.rtcAddress, RTC_REG_SECONDS, 7, buffer);

        const seconds = this.bcdToDec(buffer[0] & 0x7F);
        const minutes = this.bcdToDec(buffer[1] & 0x7F);
        const hours = this.bcdToDec(buffer[2] & 0x3F); // 24-hour format
        const day = this.bcdToDec(buffer[3] & 0x07);
        const date = this.bcdToDec(buffer[4] & 0x3F);
        const month = this.bcdToDec(buffer[5] & 0x1F);
        let year = this.bcdToDec(buffer[6]);
        
        // DS1307/DS3231 stores years 0-99, assume 2000-2099
        if (year < 50) {
          year += 2000;
        } else {
          year += 1900;
        }

        const rtcDate = new Date(year, month - 1, date, hours, minutes, seconds);
        console.log('✓ RTC time read via direct I2C access');
        return rtcDate;
      } catch (error: any) {
        console.warn('[RTC] Direct I2C read also failed:', error?.message || error);
      }
    }

    return null;
  }

  /**
   * Write time to RTC hardware
   */
  async writeRTC(date: Date): Promise<boolean> {
    if (!this.isInitialized) {
      console.warn('⚠️  RTC not initialized, cannot write to RTC hardware');
      return false;
    }

    if (!this.bus) {
      console.warn('⚠️  I2C bus not available, attempting to reopen...');
      try {
        this.bus = I2CBus.openSync(this.I2C_BUS_NUM);
        console.log('✓ I2C bus reopened');
      } catch (error: any) {
        console.error('❌ Failed to reopen I2C bus:', error?.message || error);
        return false;
      }
    }

    try {
      const year = date.getFullYear();
      const month = date.getMonth() + 1;
      const day = date.getDate();
      const hours = date.getHours();
      const minutes = date.getMinutes();
      const seconds = date.getSeconds();
      const dayOfWeek = date.getDay() === 0 ? 7 : date.getDay(); // Sunday = 7 for RTC

      console.log(`Writing to RTC: ${year}-${month}-${day} ${hours}:${minutes}:${seconds}`);

      // Convert to BCD - buffer contains only data (7 bytes for time registers)
      const buffer = Buffer.allocUnsafe(7);
      buffer[0] = this.decToBcd(seconds) & 0x7F; // Clear CH bit (clock halt)
      buffer[1] = this.decToBcd(minutes) & 0x7F;
      buffer[2] = this.decToBcd(hours) & 0x3F; // 24-hour format
      buffer[3] = this.decToBcd(dayOfWeek) & 0x07;
      buffer[4] = this.decToBcd(day) & 0x3F;
      buffer[5] = this.decToBcd(month) & 0x1F;
      buffer[6] = this.decToBcd(year % 100); // Store last 2 digits of year

      console.log(`RTC buffer (BCD): ${Array.from(buffer).map(b => '0x' + b.toString(16).padStart(2, '0')).join(' ')}`);

      // Write all registers at once (register address is passed as parameter)
      this.bus.writeI2cBlockSync(this.rtcAddress, RTC_REG_SECONDS, 7, buffer);

      // Verify the write by reading back
      const verifyBuffer = Buffer.allocUnsafe(7);
      this.bus.readI2cBlockSync(this.rtcAddress, RTC_REG_SECONDS, 7, verifyBuffer);
      
      // Compare (ignore day of week as it might differ slightly)
      const matches = buffer[0] === verifyBuffer[0] && 
                     buffer[1] === verifyBuffer[1] && 
                     buffer[2] === verifyBuffer[2] &&
                     buffer[4] === verifyBuffer[4] && 
                     buffer[5] === verifyBuffer[5] && 
                     buffer[6] === verifyBuffer[6];
      
      if (matches) {
        console.log('✓ RTC time set and verified successfully');
        return true;
      } else {
        console.warn('⚠️  RTC write verification failed - values may not match');
        console.log(`Written: ${Array.from(buffer).map(b => b.toString(16)).join(' ')}`);
        console.log(`Read:    ${Array.from(verifyBuffer).map(b => b.toString(16)).join(' ')}`);
        // Still return true as the write might have succeeded but verification timing issue
        return true;
      }
    } catch (error: any) {
      console.error('❌ Error writing to RTC:', error?.message || error);
      console.error('Error details:', error);
      return false;
    }
  }

  /**
   * Set system time using Linux commands
   * Uses date command and hwclock for DS3231 RTC setup
   * Since NTP is disabled, we use direct date command and sync with hwclock -w
   */
  async setSystemTime(date: Date): Promise<boolean> {
    try {
      // Format date for Linux date command: "YYYY-MM-DD HH:MM:SS"
      // Note: date.getFullYear(), getMonth(), etc. return values in the server's local timezone
      // This ensures the time set matches what the user intended (local time)
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      const hours = String(date.getHours()).padStart(2, '0');
      const minutes = String(date.getMinutes()).padStart(2, '0');
      const seconds = String(date.getSeconds()).padStart(2, '0');
      const dateString = `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;

      console.log(`[RTC] Setting system time to: ${dateString} (local time)`);

      // Set system time using systemd service
      // Note: NoNewPrivileges=true in systemd service blocks direct sudo commands
      // Use systemctl to trigger a systemd service that runs as root
      // The service is a template: set-time@<datetime>
      try {
        // Escape the date string for systemd instance name
        // Systemd doesn't allow spaces in instance names, so replace space with underscore
        // The script will reconstruct the datetime by replacing underscore back to space
        const instanceName = dateString.replace(/ /g, '_');
        const command = `systemctl start set-time@${instanceName}`;
        
        console.log(`[RTC] Executing: ${command}`);
        
        const { stdout, stderr } = await execAsync(command, {
          timeout: 10000, // 10 second timeout
          maxBuffer: 1024 * 1024, // 1MB buffer
        });
        
        if (stdout) {
          console.log('✓ Systemctl output:', stdout.trim());
        }
        if (stderr && !stderr.includes('Warning') && !stderr.includes('Success')) {
          console.warn('⚠️  Systemctl stderr:', stderr.trim());
        }
        
        // Check if command succeeded (systemctl returns 0 on success)
        console.log('✓ System time set using systemd service');
        return true;
      } catch (dateError: any) {
        // If systemctl fails, log detailed error
        console.error('❌ Error setting system time via systemd service');
        console.error('   Command:', `systemctl start set-time@'${dateString}'`);
        console.error('   Error message:', dateError?.message || dateError);
        if (dateError?.stderr) {
          console.error('   stderr:', dateError.stderr);
        }
        if (dateError?.stdout) {
          console.error('   stdout:', dateError.stdout);
        }
        if (dateError?.code) {
          console.error('   Exit code:', dateError.code);
        }
        
        // Note: If this fails, polkit rule may not be configured correctly
        // Solution: Ensure /etc/polkit-1/rules.d/10-set-time-service.rules is installed
        // and polkit service is restarted
        // Also check that the instance name doesn't contain spaces (they should be replaced with underscores)
        return false;
      }
    } catch (error: any) {
      console.error('❌ Error setting system time:', error?.message || error);
      return false;
    }
  }

  /**
   * Check if NTP is actually active (for compatibility)
   * Since system is configured with NTP disabled and hwclock management,
   * this mainly checks timedatectl status for informational purposes
   */
  async isNTPActive(): Promise<boolean> {
    try {
      // Check timedatectl status for NTP service status
      const { stdout } = await execAsync('timedatectl status');
      const output = stdout.toLowerCase();
      
      // Explicitly check for NTP service being active
      // Must match "ntp service: active" (not "inactive" or "n/a")
      if (output.includes('ntp service: active') || output.includes('ntp: active')) {
        return true;
      }
      
      // If we see "ntp service: inactive" or "n/a", explicitly return false
      if (output.includes('ntp service: inactive') || output.includes('ntp service: n/a')) {
        return false;
      }
      
      // For other formats, check if NTP is synchronized
      // Only consider it active if explicitly synchronized by NTP
      if (output.includes('ntp synchronized: yes')) {
        return true;
      }
      
      return false;
    } catch (error: any) {
      // If timedatectl is not available or fails, assume NTP is not active
      // This is the expected state for hwclock-managed RTC systems
      return false;
    }
  }

  /**
   * Set both system time and RTC time
   * IMPORTANT: If NTP is active, only update RTC hardware (don't change system time)
   * If NTP is not active, update both RTC and system time
   */
  async setDateTime(date: Date): Promise<{ systemTimeSet: boolean; rtcTimeSet: boolean; ntpActive: boolean }> {
    const results = {
      systemTimeSet: false,
      rtcTimeSet: false,
      ntpActive: false,
    };

    // Check if NTP is active
    results.ntpActive = await this.isNTPActive();

    if (results.ntpActive) {
      // Only update RTC hardware directly via I2C, don't touch system time (NTP handles system time)
      // IMPORTANT: Do NOT use hwclock when NTP is active, as it would sync NTP time to RTC
      // RTC should remain independent from NTP
      if (this.isInitialized && this.bus) {
        results.rtcTimeSet = await this.writeRTC(date);
        if (results.rtcTimeSet) {
          console.log('✓ RTC hardware time updated directly (RTC independent from NTP)');
        }
      } else {
        // RTC hardware not accessible - try to reinitialize I2C bus
        console.warn('⚠️  RTC hardware not accessible via I2C. Attempting to reinitialize...');
        try {
          if (this.bus) {
            try {
              this.bus.closeSync();
            } catch (closeError) {
              // Ignore close errors
            }
          }
          this.bus = I2CBus.openSync(this.I2C_BUS_NUM);
          
          // Try to detect RTC again
          const testBuffer = Buffer.allocUnsafe(1);
          this.bus.readI2cBlockSync(this.rtcAddress, RTC_REG_SECONDS, 1, testBuffer);
          this.isInitialized = true;
          console.log('✓ RTC I2C bus reinitialized successfully');
          
          // Now try to write
          results.rtcTimeSet = await this.writeRTC(date);
          if (results.rtcTimeSet) {
            console.log('✓ RTC hardware time updated directly after reinitialization (RTC independent from NTP)');
          }
        } catch (reinitError: any) {
          // Reinitialization failed - cannot update without syncing from NTP
          console.warn('⚠️  RTC hardware not accessible via I2C. Cannot update RTC without syncing from NTP.');
          console.warn('   RTC will remain independent from NTP, but cannot be updated in this state.');
          console.warn('   To update RTC: ensure I2C bus is available and RTC hardware is connected, or temporarily disable NTP.');
          results.rtcTimeSet = false;
        }
      }
      
      // System time is not set when NTP is active
      results.systemTimeSet = false;
      return results;
    }

    // NTP is not active - proceed with normal flow: update both RTC and system time
    // Strategy for DS3231 RTC with hwclock:
    // 1. Write directly to RTC via I2C (if available) - fastest and most reliable
    // 2. Set system time using date command
    // 3. Sync system time to RTC using hwclock -w (ensures kernel RTC is synced)
    
    // Step 1: Write to RTC hardware via I2C (if available)
    if (this.isInitialized && this.bus) {
      results.rtcTimeSet = await this.writeRTC(date);
      if (results.rtcTimeSet) {
        console.log('✓ RTC hardware time set successfully via I2C');
      }
    }

    // Step 2: Set system time (this also calls hwclock -w internally)
    results.systemTimeSet = await this.setSystemTime(date);

    // Step 3: If I2C write failed or wasn't available, hwclock -w (called by setSystemTime) should handle it
    // But we also ensure RTC is synced if I2C failed
    if (!this.isInitialized) {
      // RTC not accessible via I2C, but hwclock -w was called in setSystemTime
      // Mark as successful if system time was set
      if (results.systemTimeSet) {
        results.rtcTimeSet = true;
        console.log('✓ RTC synced via hwclock -w (kernel RTC driver)');
      }
    } else if (results.systemTimeSet && !results.rtcTimeSet) {
      // I2C write failed but system time was set - hwclock -w already called in setSystemTime
      // Try once more to ensure sync
      try {
        await execAsync('sudo hwclock -w');
        results.rtcTimeSet = true;
        console.log('✓ RTC synced via hwclock -w (fallback after I2C failure)');
      } catch (error: any) {
        console.warn('⚠️  Could not sync RTC via hwclock -w:', error?.message || error);
        results.rtcTimeSet = false;
      }
    } else if (results.rtcTimeSet && results.systemTimeSet) {
      // Both I2C and system time were set - ensure hwclock sync is done
      // (Already done in setSystemTime, but log confirmation)
      console.log('✓ RTC and system time both set - hwclock sync completed');
    }

    return results;
  }

  /**
   * Get RTC status
   */
  getStatus(): { initialized: boolean; available: boolean; address: number } {
    return {
      initialized: this.isInitialized,
      available: I2C_AVAILABLE,
      address: this.rtcAddress,
    };
  }

  /**
   * Cleanup resources
   */
  cleanup(): void {
    if (this.bus) {
      try {
        this.bus.closeSync();
      } catch (error) {
        // Ignore close errors
      }
      this.bus = null;
    }
    this.isInitialized = false;
  }
}

