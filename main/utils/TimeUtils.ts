/**
 * Time Utilities
 * 
 * Provides time functions that prefer RTC hardware time when available,
 * falling back to system time when RTC is not available.
 */

let rtcServiceInstance: any = null;
let rtcServiceInitialized: boolean = false;

/**
 * Get or create RTC service instance (singleton pattern)
 */
function getRTCService(): any | null {
  if (!rtcServiceInitialized) {
    try {
      const { RTCService } = require('../hardware/RTCService');
      rtcServiceInstance = new RTCService();
      rtcServiceInitialized = true;
    } catch (error) {
      // RTC service not available
      rtcServiceInstance = null;
      rtcServiceInitialized = true; // Mark as initialized to avoid repeated attempts
    }
  }
  return rtcServiceInstance;
}

/**
 * Get current time - always uses RTC hardware time when available
 * Falls back to system time only if RTC is completely unavailable
 * @returns Current Date object from RTC if available, otherwise system time
 */
export async function getCurrentTime(): Promise<Date> {
  const rtcService = getRTCService();
  
  if (rtcService) {
    try {
      const status = rtcService.getStatus();
      if (status.initialized) {
        const rtcTime = await rtcService.readRTC();
        if (rtcTime) {
          return rtcTime;
        }
      }
    } catch (error) {
      // RTC read failed, log warning but still try to use system time
      console.warn('[TimeUtils] RTC read failed, using system time as fallback:', error);
    }
  }
  
  // Fall back to system time only if RTC is not available
  // This ensures the application continues to work even without RTC hardware
  return new Date();
}

/**
 * Get current time synchronously (uses system time)
 * For RTC time, use async getCurrentTime() instead
 * Note: This is for non-critical timestamps (broadcasts, logs, etc.)
 * Critical timestamps (test results, database records) should use async getCurrentTime()
 * @returns Current Date object from system time
 */
export function getCurrentTimeSync(): Date {
  return new Date();
}

/**
 * Get current timestamp in milliseconds, preferring RTC hardware time when available
 * @returns Current timestamp in milliseconds
 */
export async function getCurrentTimestamp(): Promise<number> {
  const date = await getCurrentTime();
  return date.getTime();
}

/**
 * Get current time as ISO string, preferring RTC hardware time when available
 * @returns Current time as ISO string
 */
export async function getCurrentTimeISO(): Promise<string> {
  const date = await getCurrentTime();
  return date.toISOString();
}

/**
 * Check if RTC hardware is available and initialized
 * @returns true if RTC hardware is available, false otherwise
 */
export function isRTCAvailable(): boolean {
  const rtcService = getRTCService();
  if (rtcService) {
    const status = rtcService.getStatus();
    return status.initialized;
  }
  return false;
}

/**
 * Cleanup RTC service (call when application is shutting down)
 */
export function cleanupRTCService(): void {
  if (rtcServiceInstance) {
    try {
      rtcServiceInstance.cleanup();
    } catch (error) {
      // Ignore cleanup errors
    }
    rtcServiceInstance = null;
    rtcServiceInitialized = false;
  }
}
