/**
 * QualityOverrideSystem
 * 
 * Manages quality override functionality for sequential scan mode.
 * Handles permission checking, authentication, override application,
 * and audit logging.
 */

import { DatabaseManager } from '../database/DatabaseManager';
import * as crypto from 'crypto';

export interface OverrideRequest {
  barcode: string;
  operatorIdNumber?: string; // id_number (string) of operator who initiated override
  username: string;
  password: string;
  reason: string;
  comment?: string | null;
  originalError: string;
  errorCode?: string; // Error code (e.g., 'DUPLICATE', 'INVALID_SEQUENCE', 'BACKWARD')
  expectedCounter?: number | null;
  scannedCounter?: number | null;
  testResultId?: number | null;
}

export interface OverrideResponse {
  success: boolean;
  overrideId?: number;
  error?: string;
  errorCode?: string; // Error code that was overridden
}

export class QualityOverrideSystem {
  private database: DatabaseManager;
  // Rate limiting: track override attempts per user (userId -> timestamp[])
  private overrideAttempts: Map<number, number[]> = new Map();
  // Configuration: max overrides per time window
  private readonly MAX_OVERRIDES_PER_HOUR = 20;
  private readonly MAX_OVERRIDES_PER_MINUTE = 5;
  private readonly RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
  private readonly RATE_LIMIT_WINDOW_MINUTE_MS = 60 * 1000; // 1 minute

  constructor(database: DatabaseManager) {
    this.database = database;
    // Clean up old rate limit entries every 10 minutes
    setInterval(() => this.cleanupRateLimitEntries(), 10 * 60 * 1000);
  }

  /**
   * Clean up old rate limit entries
   */
  private cleanupRateLimitEntries(): void {
    const now = Date.now();
    const cutoffHour = now - this.RATE_LIMIT_WINDOW_MS;
    const cutoffMinute = now - this.RATE_LIMIT_WINDOW_MINUTE_MS;

    for (const [userId, timestamps] of this.overrideAttempts.entries()) {
      const filtered = timestamps.filter(
        ts => ts > cutoffHour && ts > cutoffMinute
      );
      if (filtered.length === 0) {
        this.overrideAttempts.delete(userId);
      } else {
        this.overrideAttempts.set(userId, filtered);
      }
    }
  }

  /**
   * Check rate limit for override attempts
   */
  private checkRateLimit(userId: number): { allowed: boolean; error?: string } {
    const now = Date.now();
    const cutoffHour = now - this.RATE_LIMIT_WINDOW_MS;
    const cutoffMinute = now - this.RATE_LIMIT_WINDOW_MINUTE_MS;

    const attempts = this.overrideAttempts.get(userId) || [];
    const recentAttempts = attempts.filter(ts => ts > cutoffMinute);
    const hourlyAttempts = attempts.filter(ts => ts > cutoffHour);

    // Check per-minute limit
    if (recentAttempts.length >= this.MAX_OVERRIDES_PER_MINUTE) {
      return {
        allowed: false,
        error: `Rate limit exceeded: Maximum ${this.MAX_OVERRIDES_PER_MINUTE} overrides per minute. Please wait before trying again.`
      };
    }

    // Check per-hour limit
    if (hourlyAttempts.length >= this.MAX_OVERRIDES_PER_HOUR) {
      return {
        allowed: false,
        error: `Rate limit exceeded: Maximum ${this.MAX_OVERRIDES_PER_HOUR} overrides per hour. Please contact an administrator.`
      };
    }

    return { allowed: true };
  }

  /**
   * Record override attempt for rate limiting
   */
  private recordOverrideAttempt(userId: number): void {
    const now = Date.now();
    const attempts = this.overrideAttempts.get(userId) || [];
    attempts.push(now);
    this.overrideAttempts.set(userId, attempts);
  }

  /**
   * Check if user has quality permissions
   */
  async checkQualityPermission(userId: number): Promise<boolean> {
    try {
      return await this.database.checkQualityPermission(userId);
    } catch (error) {
      console.error('Error checking quality permission:', error);
      return false;
    }
  }

  /**
   * Authenticate quality user with password
   * Requires re-authentication for each override action
   */
  async authenticateQualityUser(username: string, password: string): Promise<boolean> {
    try {
      const authResult = await this.database.authenticateUser(username, password);
      if (!authResult.success || !authResult.user) {
        return false;
      }

      // Check if authenticated user has quality permissions
      const hasPermission = await this.database.checkQualityPermission(authResult.user.id);
      return hasPermission;
    } catch (error) {
      console.error('Error authenticating quality user:', error);
      return false;
    }
  }

  /**
   * Apply counter override
   */
  async applyOverride(request: OverrideRequest): Promise<OverrideResponse> {
    try {
      // Step 1: Authenticate quality user FIRST to get their ID
      // This is critical when login is not required (no operator_user_id)
      const authResult = await this.database.authenticateUser(request.username, request.password);
      if (!authResult.success || !authResult.user) {
        return {
          success: false,
          error: 'Authentication failed. Invalid username or password.',
        };
      }

      const qualityUserId = authResult.user.id;
      const qualityIdNumber = authResult.user.id_number;
      console.log('QualityOverrideSystem: Authenticated user:')
      console.log('  Database ID:', qualityUserId)
      console.log('  ID Number:', qualityIdNumber)
      console.log('  Username:', authResult.user.username)
      console.log('  Role:', (authResult.user as any).role)
      console.log('  Quality Level:', authResult.user.quality_level)

      // Step 2: Verify authenticated quality user has permissions
      const hasPermission = await this.checkQualityPermission(qualityUserId);
      console.log('QualityOverrideSystem: Permission check result:')
      console.log('  User ID:', qualityUserId)
      console.log('  Username:', authResult.user.username)
      console.log('  Has Permission:', hasPermission)
      
      if (!hasPermission) {
        // Get more details about why permission check failed
        const qualityLevel = await this.database.getUserQualityLevel(qualityUserId);
        console.error('QualityOverrideSystem: Permission denied for user:', {
          userId: qualityUserId,
          username: authResult.user.username,
          role: (authResult.user as any).role,
          quality_level: qualityLevel,
        });
        return {
          success: false,
          error: `User "${authResult.user.username}" does not have quality override permissions. Only QUALITY or ADMIN users with quality_level >= 1 can override.`,
        };
      }

      // Step 3: Check rate limit for quality user (not operator)
      const rateLimitCheck = this.checkRateLimit(qualityUserId);
      if (!rateLimitCheck.allowed) {
        return {
          success: false,
          error: rateLimitCheck.error || 'Rate limit exceeded',
        };
      }

      // Step 4: Always use quality user's id_number for override tracking
      // The quality user is the one authorizing the override, so they should be tracked
      const overrideUserIdNumber = qualityIdNumber || String(qualityUserId);
      
      console.log('QualityOverrideSystem: Override tracking:')
      console.log('  Override user id_number:', overrideUserIdNumber)
      console.log('  Quality user id_number:', qualityIdNumber)
      console.log('  Quality user database ID:', qualityUserId)
      console.log('  Operator id_number (provided):', request.operatorIdNumber || '(not provided)')
      console.log('  Note: Using quality user id_number for override tracking')

      // Step 5: Apply override
      const overrideId = await this.database.applyCounterOverride(
        request.barcode,
        overrideUserIdNumber,
        request.username, // Quality user username who authorized
        request.reason,
        request.comment || null,
        request.originalError,
        request.expectedCounter || null,
        request.scannedCounter || null,
        request.testResultId || null
      );

      // Step 6: Record successful override for rate limiting (using quality user ID)
      this.recordOverrideAttempt(qualityUserId);

      return {
        success: true,
        overrideId,
        errorCode: request.errorCode, // Return the error code that was overridden
      };
    } catch (error: any) {
      console.error('Error applying override:', error);
      return {
        success: false,
        error: error.message || 'Failed to apply override',
      };
    }
  }

  /**
   * Track override usage for a user
   */
  async trackOverrideUsage(userId: number): Promise<void> {
    try {
      // The override tracking is handled in applyCounterOverride
      // This method can be used for additional tracking if needed
      const qualityLevel = await this.database.getUserQualityLevel(userId);
      // Could add analytics or alerts here if override count exceeds threshold
    } catch (error) {
      console.error('Error tracking override usage:', error);
    }
  }

  /**
   * Get override reasons list
   */
  getOverrideReasons(): string[] {
    return [
      'Rework - Counter skipped',
      'Rework - Duplicate scan',
      'Rework - Sequence error',
      'Quality approval - Manual override',
      'System error - Recovery required',
      'Other',
    ];
  }

  /**
   * Validate override reason
   */
  validateOverrideReason(reason: string): boolean {
    const validReasons = this.getOverrideReasons();
    return validReasons.includes(reason);
  }
}

export default QualityOverrideSystem;

