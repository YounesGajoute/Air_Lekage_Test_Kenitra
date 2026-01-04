/**
 * GlobalCounterManager
 * 
 * Manages global counter validation for sequential scan mode.
 * Handles barcode parsing, format validation, sequence validation,
 * duplicate detection, and counter reset logic.
 */

export interface ParsedBarcode {
  referenceId: string;  // First N characters (N = REFERENCE_ID_LENGTH, can be alphanumeric, numeric, or other formats)
  counter: number;      // Last M numeric digits (M = COUNTER_LENGTH)
  fullBarcode: string;  // Full barcode (length = REFERENCE_ID_LENGTH + COUNTER_LENGTH)
}

export interface CounterValidationResult {
  valid: boolean;
  error?: string;
  errorCode?: 'INVALID_FORMAT' | 'INVALID_SEQUENCE' | 'DUPLICATE' | 'BACKWARD' | 'INVALID_REFERENCE';
  expectedCounter?: number;
  scannedCounter?: number;
  parsed?: ParsedBarcode;
}

export class GlobalCounterManager {
  private readonly REFERENCE_ID_LENGTH: number;
  private readonly COUNTER_LENGTH: number;
  private readonly BARCODE_LENGTH: number;
  private readonly MAX_COUNTER: number;
  private readonly MIN_COUNTER = 1;
  private readonly RESET_TO_COUNTER = 1;

  constructor(referenceIdLength: number = 5, counterLength: number = 5) {
    // Validate reference ID length (must be between 3 and 10)
    if (referenceIdLength < 3 || referenceIdLength > 10) {
      throw new Error(`Invalid reference ID length: ${referenceIdLength}. Must be between 3 and 10.`);
    }
    
    // Validate counter length (must be between 3 and 10)
    if (counterLength < 3 || counterLength > 10) {
      throw new Error(`Invalid counter length: ${counterLength}. Must be between 3 and 10.`);
    }

    this.REFERENCE_ID_LENGTH = referenceIdLength;
    this.COUNTER_LENGTH = counterLength;
    this.BARCODE_LENGTH = referenceIdLength + counterLength;
    // Calculate max counter based on length: e.g., 5 digits = 99999, 6 digits = 999999
    this.MAX_COUNTER = Math.pow(10, counterLength) - 1;
  }

  /**
   * Parse a barcode into reference ID and counter
   * Format: [N chars][M numeric digits]
   * Examples: ABCD10342 (4+5), ABCDE1234 (5+4), ABCDEF123 (6+3)
   */
  parseBarcode(barcode: string): ParsedBarcode | null {
    if (!barcode || barcode.length !== this.BARCODE_LENGTH) {
      return null;
    }

    const referenceId = barcode.substring(0, this.REFERENCE_ID_LENGTH);
    const counterStr = barcode.substring(this.REFERENCE_ID_LENGTH);

    // Validate that last N characters are numeric (where N = COUNTER_LENGTH)
    const counterPattern = new RegExp(`^\\d{${this.COUNTER_LENGTH}}$`);
    if (!counterPattern.test(counterStr)) {
      return null;
    }

    const counter = parseInt(counterStr, 10);

    if (isNaN(counter) || counter < 0 || counter > this.MAX_COUNTER) {
      return null;
    }

    return {
      referenceId,
      counter,
      fullBarcode: barcode,
    };
  }

  /**
   * Validate barcode format
   * - Must be exactly (REFERENCE_ID_LENGTH + COUNTER_LENGTH) characters
   * - First N characters: can be alphanumeric, numeric, or other formats (N = REFERENCE_ID_LENGTH)
   * - Last M characters: must be numeric digits (M = COUNTER_LENGTH)
   */
  validateFormat(barcode: string): boolean {
    if (!barcode || typeof barcode !== 'string') {
      return false;
    }

    if (barcode.length !== this.BARCODE_LENGTH) {
      return false;
    }

    // Pattern: any N characters + exactly M numeric digits
    // First N can be alphanumeric, numeric, or other formats
    // Last M must be numeric
    const pattern = new RegExp(`^.{${this.REFERENCE_ID_LENGTH}}\\d{${this.COUNTER_LENGTH}}$`);
    return pattern.test(barcode);
  }

  /**
   * Validate counter sequence
   * - Counter must be exactly +1 from current counter
   * - Exception: Reset from 99999 to 00001
   * - Exception: If current counter is 0, accept any scanned counter value (counter initialization)
   */
  validateSequence(currentCounter: number, scannedCounter: number): boolean {
    // Handle counter reset: MAX_COUNTER → RESET_TO_COUNTER (1)
    if (currentCounter === this.MAX_COUNTER && scannedCounter === this.RESET_TO_COUNTER) {
      return true;
    }

    // Handle counter initialization: 0 → any value (counter starts from scanned barcode value)
    if (currentCounter === 0) {
      // Accept any valid counter value when starting from 0
      return scannedCounter >= this.MIN_COUNTER && scannedCounter <= this.MAX_COUNTER;
    }

    // Normal sequence: must be exactly +1
    return scannedCounter === currentCounter + 1;
  }

  /**
   * Check if counter is moving backward (not allowed unless reset)
   */
  isBackward(currentCounter: number, scannedCounter: number): boolean {
    // Reset is allowed (MAX_COUNTER → RESET_TO_COUNTER)
    if (currentCounter === this.MAX_COUNTER && scannedCounter === this.RESET_TO_COUNTER) {
      return false;
    }

    // Counter initialization: 0 → any value is allowed (not backward)
    if (currentCounter === 0) {
      return false;
    }

    // Counter going backward is not allowed
    return scannedCounter < currentCounter;
  }

  /**
   * Handle counter reset logic
   * When counter reaches MAX_COUNTER, next counter should be RESET_TO_COUNTER (1)
   */
  handleCounterReset(counter: number): number {
    if (counter === this.MAX_COUNTER) {
      return this.RESET_TO_COUNTER;
    }
    return counter + 1;
  }

  /**
   * Format counter value to N-digit string with leading zeros (N = COUNTER_LENGTH)
   */
  formatCounter(counter: number): string {
    return counter.toString().padStart(this.COUNTER_LENGTH, '0');
  }

  /**
   * Validate barcode against current counter state
   * Returns detailed validation result
   */
  validateBarcode(
    barcode: string,
    currentCounter: number,
    referenceIdExists: boolean,
    isDuplicate: boolean,
    enforceSequential: boolean = true
  ): CounterValidationResult {
    // Step 1: Format validation
    if (!this.validateFormat(barcode)) {
      return {
        valid: false,
        error: `Invalid barcode format. Expected ${this.BARCODE_LENGTH} characters: [${this.REFERENCE_ID_LENGTH} chars][${this.COUNTER_LENGTH} digits]. Got: ${barcode?.length || 0} characters`,
        errorCode: 'INVALID_FORMAT',
        scannedCounter: undefined,
      };
    }

    // Step 2: Parse barcode
    const parsed = this.parseBarcode(barcode);
    if (!parsed) {
      return {
        valid: false,
        error: `Failed to parse barcode. Last ${this.COUNTER_LENGTH} characters must be numeric digits.`,
        errorCode: 'INVALID_FORMAT',
        scannedCounter: undefined,
      };
    }

    // Step 3: Check if reference ID exists
    if (!referenceIdExists) {
      return {
        valid: false,
        error: `Reference ID "${parsed.referenceId}" not found in database`,
        errorCode: 'INVALID_REFERENCE',
        parsed,
        scannedCounter: parsed.counter,
      };
    }

    // Step 4: Check for duplicates (ALWAYS enforced, regardless of enforceSequential setting)
    if (isDuplicate) {
      return {
        valid: false,
        error: `Barcode "${barcode}" has already been scanned`,
        errorCode: 'DUPLICATE',
        parsed,
        scannedCounter: parsed.counter,
      };
    }

    // Steps 5 & 6: Sequence and backward validation
    // When enforceSequential is false, we still detect INVALID_SEQUENCE and BACKWARD but accept them
    // When enforceSequential is true, INVALID_SEQUENCE and BACKWARD are errors
    // DUPLICATE errors are always errors regardless of enforceSequential setting
    
    // Step 5: Check for backward movement
    if (this.isBackward(currentCounter, parsed.counter)) {
      // When currentCounter is 0, any value is allowed, so this won't trigger
      const expectedCounter = currentCounter === 0
        ? parsed.counter // When at 0, accept any scanned value
        : currentCounter < this.MAX_COUNTER 
          ? currentCounter + 1 
          : this.RESET_TO_COUNTER;
      
      // If enforceSequential is false, accept backward movement (don't return error)
      if (enforceSequential) {
        return {
          valid: false,
          error: `Counter sequence error: Cannot move backward. Expected: ${this.formatCounter(expectedCounter)}, Scanned: ${this.formatCounter(parsed.counter)}`,
          errorCode: 'BACKWARD',
          parsed,
          expectedCounter,
          scannedCounter: parsed.counter,
        };
      }
      // When enforceSequential is false, backward movement is allowed - continue validation
    }

    // Step 6: Sequence validation
    if (!this.validateSequence(currentCounter, parsed.counter)) {
      // When currentCounter is 0, any valid value is accepted, so this won't trigger
      const expectedCounter = currentCounter === 0
        ? parsed.counter // When at 0, accept any scanned value
        : currentCounter < this.MAX_COUNTER 
          ? currentCounter + 1 
          : this.RESET_TO_COUNTER;
      
      // If enforceSequential is false, accept invalid sequence (don't return error)
      if (enforceSequential) {
        return {
          valid: false,
          error: `Counter sequence error: Expected ${this.formatCounter(expectedCounter)}, but scanned ${this.formatCounter(parsed.counter)}`,
          errorCode: 'INVALID_SEQUENCE',
          parsed,
          expectedCounter,
          scannedCounter: parsed.counter,
        };
      }
      // When enforceSequential is false, invalid sequence is allowed - continue validation
    }

    // All validations passed
    return {
      valid: true,
      parsed,
      scannedCounter: parsed.counter,
    };
  }
}

export default GlobalCounterManager;

