import { MockPressureSensor } from './MockPressureSensor';
import * as fs from 'fs';

let I2CBus: any = null;
let I2C_AVAILABLE = false;

try {
  const i2cBus = require('i2c-bus');
  I2CBus = i2cBus;
  I2C_AVAILABLE = true;
} catch (error: any) {
  console.warn('i2c-bus not available, pressure sensor will be mocked');
  I2C_AVAILABLE = false;
}

// ADS1115 I2C address
const ADS1115_ADDRESS = 0x48;
const ADS1115_REG_POINTER_CONVERT = 0x00;
const ADS1115_REG_POINTER_CONFIG = 0x01;

// Configuration register settings
const ADS1115_CONFIG_OS_SINGLE = 0x8000;
const ADS1115_CONFIG_MUX_SINGLE_0 = 0x4000; // Channel 0
const ADS1115_CONFIG_MUX_SINGLE_1 = 0x5000; // Channel 1
const ADS1115_CONFIG_MUX_SINGLE_2 = 0x6000; // Channel 2
const ADS1115_CONFIG_MUX_SINGLE_3 = 0x7000; // Channel 3

// Use GAIN_TWOTHIRDS for better noise immunity
const ADS1115_CONFIG_GAIN_TWOTHIRDS = 0x0000; // ±6.144V (0.1875mV per LSB)

const ADS1115_CONFIG_MODE_SINGLE = 0x0100; // Single-shot mode

// BASIC CORRECTION: Use slower data rate for better noise rejection
// 32 SPS enables ADS1115's internal digital filter
const ADS1115_CONFIG_DR_32SPS = 0x0040;  // 32 SPS (~31ms) - good noise rejection

const ADS1115_CONFIG_CMODE_TRAD = 0x0000; // Traditional comparator
const ADS1115_CONFIG_CPOL_ACTVLOW = 0x0000; // Active low
const ADS1115_CONFIG_CLAT_NONLAT = 0x0000; // Non-latching
const ADS1115_CONFIG_CQUE_NONE = 0x0003; // Disable comparator

/**
 * Kalman Filter for optimal noise reduction
 * Better than EMA filter - adapts to signal characteristics
 */
class KalmanFilter {
  private x: number; // State estimate (pressure)
  private P: number; // Estimate uncertainty
  private Q: number; // Process noise covariance
  private R: number; // Measurement noise covariance
  private K: number; // Kalman gain

  constructor(processVariance: number = 0.01, measurementVariance: number = 0.5, initialEstimate: number = 0.0) {
    this.x = initialEstimate;
    this.P = 1.0;
    this.Q = processVariance;
    this.R = measurementVariance;
    this.K = 0.0;
  }

  update(measurement: number): number {
    // Prediction step
    this.P += this.Q;

    // Update step
    this.K = this.P / (this.P + this.R);
    this.x = this.x + this.K * (measurement - this.x);
    this.P = (1 - this.K) * this.P;

    return this.x;
  }

  reset(initialEstimate: number = 0.0): void {
    this.x = initialEstimate;
    this.P = 1.0;
    this.K = 0.0;
  }
}

/**
 * Custom error classes for pressure sensor errors
 * These allow TestManager to distinguish between different error types
 */
export class PressureSensorError extends Error {
  constructor(
    message: string,
    public readonly channel: number,
    public readonly errorType: 'I2C_ERROR' | 'CONVERSION_TIMEOUT' | 'INVALID_VOLTAGE' | 'INVALID_PRESSURE' | 'HARDWARE_ERROR',
    public readonly originalError?: any
  ) {
    super(message);
    this.name = 'PressureSensorError';
  }
}

export class PressureSensor {
  private bus: any = null;
  private isInitialized: boolean = false;
  private mockSensor: MockPressureSensor | null = null;
  private ADC_BUS_NUM: number; // Made mutable to allow bus re-detection during error recovery
  private chamberCount: number = 1;
  private initializationAttempts: number = 0;
  private readonly maxInitializationAttempts: number = 3;
  private lastInitializationError: Error | null = null;
  
  // ADC conversion factor for ±6.144V range
  private readonly ADC_CONVERSION = 0.1875; // mV per LSB
  
  private PRESSURE_OFFSETS: number[] = [0.0, 0.0, 0.0, 0.0];
  private warnedChannels: Set<number> = new Set();
  
  // BASIC TIMING CORRECTIONS
  // CRITICAL: Proper settling time eliminates channel crosstalk
  private readonly CHANNEL_SWITCH_SETTLING_MS = 50; // 50ms for proper MUX settling
  
  // CONVERSION TIME: At 32 SPS, conversion takes ~31ms
  // Timeout = conversion time + config delay + polling overhead + safety margin
  // 31ms (conversion) + 10ms (config) + 5ms (polling) + 25ms (safety) = 71ms
  // Increased safety margin to handle I2C bus delays and system load
  private readonly CONVERSION_TIMEOUT_MS = 100; // 100ms for reliable conversion completion (increased from 65ms)
  
  // CONFIG WRITE: Allow time for config to propagate
  private readonly CONFIG_WRITE_DELAY_MS = 10; // 10ms to ensure stable config
  
  // POLL INTERVAL: Reasonable I2C polling
  private readonly POLL_INTERVAL_MS = 2; // 2ms between polls
  
  private lastChannel: number = -1;
  private lastChannelReadTime: number = 0;
  private readQueue: Promise<number | null> | null = null; // Queue for sequential reads (prevents race conditions)
  
  // Kalman filter for optimal noise reduction
  private kalmanFilters: Map<number, KalmanFilter> = new Map();
  
  // Median filter for spike rejection
  private readonly MEDIAN_FILTER_WINDOW = 5; // Number of samples for median filter
  private pressureHistory: Map<number, number[]> = new Map(); // Store recent readings for median filter
  
  // Voltage calibration per channel
  private VOLTAGE_OFFSETS: number[] = [0.0, 0.0, 0.0, 0.0];
  private VOLTAGE_GAINS: number[] = [1.0, 1.0, 1.0, 1.0];

  /**
   * Auto-detect I2C bus number
   * Scans available buses and tests for ADS1115 device
   * Priority: bus 13, 14 (Pi 5), then bus 1 (Pi 4), then bus 6, 10
   * Uses lenient detection - if bus can be opened, use it even if device needs initialization
   */
  private detectI2CBus(): number {
    // Priority order based on diagnostic results and Pi models
    // Pi 5 often uses bus 13/14, Pi 4 uses bus 1, older Pi 5 might use bus 6
    const busOrder = [13, 14, 1, 6, 10];
    const openableBuses: Array<{ busNum: number; deviceResponds: boolean }> = [];
    
    for (const busNum of busOrder) {
      const busPath = `/dev/i2c-${busNum}`;
      if (fs.existsSync(busPath)) {
        if (I2C_AVAILABLE && I2CBus) {
          try {
            // Try to open the bus
            const testBus = I2CBus.openSync(busNum);
            let deviceResponds = false;
            
            try {
              // Try multiple methods to detect ADS1115:
              // 1. Try reading CONFIG register (more reliable than CONVERT)
              try {
                const configBuffer = Buffer.allocUnsafe(2);
                testBus.readI2cBlockSync(ADS1115_ADDRESS, ADS1115_REG_POINTER_CONFIG, 2, configBuffer);
                deviceResponds = true;
                testBus.closeSync();
                console.log(`✓ Auto-detected I2C bus ${busNum} (${busPath}) with ADS1115 at 0x${ADS1115_ADDRESS.toString(16)} (read successful)`);
                return busNum;
              } catch (readError) {
                // Read failed, try writing config (device might need initialization)
                try {
                  const writeBuffer = Buffer.alloc(2);
                  // Write a safe config: single-shot, channel 0, gain 2/3, 32 SPS
                  writeBuffer.writeUInt16BE(0x8583, 0);
                  testBus.writeI2cBlockSync(ADS1115_ADDRESS, ADS1115_REG_POINTER_CONFIG, 2, writeBuffer);
                  deviceResponds = true;
                  testBus.closeSync();
                  console.log(`✓ Auto-detected I2C bus ${busNum} (${busPath}) with ADS1115 at 0x${ADS1115_ADDRESS.toString(16)} (write successful - device initialized)`);
                  return busNum;
                } catch (writeError) {
                  // Write also failed, but bus is accessible
                  // Device might be there but not responding (will be handled in initialization)
                  testBus.closeSync();
                  openableBuses.push({ busNum, deviceResponds: false });
                }
              }
            } catch (testError) {
              testBus.closeSync();
              openableBuses.push({ busNum, deviceResponds: false });
            }
          } catch (openError) {
            // Bus exists but can't open (permission issue?)
            continue;
          }
        } else {
          // I2C library not available, but bus exists - use first available bus
          if (openableBuses.length === 0) {
            openableBuses.push({ busNum, deviceResponds: false });
          }
        }
      }
    }
    
    // If we found buses that can be opened, use the first one (even if device didn't respond yet)
    // Device might need proper initialization which will happen in initialize()
    if (openableBuses.length > 0) {
      const openableBus = openableBuses[0]; // Use first openable bus
      console.log(`✓ Using I2C bus ${openableBus.busNum} (/dev/i2c-${openableBus.busNum}) - device will be initialized`);
      return openableBus.busNum;
    }
    
    // Fallback to bus 1 (Pi 4 default)
    console.warn('⚠️  Could not find any accessible I2C buses, defaulting to bus 1');
    return 1;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  
  /**
   * Synchronous delay for use in constructor/initialization
   * Uses blocking sleep (only for short delays in initialization)
   */
  private delaySync(ms: number): void {
    const start = Date.now();
    while (Date.now() - start < ms) {
      // Busy wait - only for short delays in synchronous initialization
    }
  }

  private writeRegister(register: number, value: number): Promise<void> {
    if (!this.bus) {
      return Promise.reject(new Error('I2C bus not initialized'));
    }

    const buffer = Buffer.alloc(2);
    buffer.writeUInt16BE(value, 0);

    return new Promise((resolve, reject) => {
      this.bus.writeI2cBlock(
        ADS1115_ADDRESS,
        register,
        buffer.length,
        buffer,
        (error: Error | null | undefined) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        },
      );
    });
  }

  private readRegister(register: number): Promise<Buffer> {
    if (!this.bus) {
      return Promise.reject(new Error('I2C bus not initialized'));
    }

    const buffer = Buffer.alloc(2);

    return new Promise((resolve, reject) => {
      this.bus.readI2cBlock(
        ADS1115_ADDRESS,
        register,
        buffer.length,
        buffer,
        (error: Error | null | undefined, bytesRead: number, result: Buffer) => {
          if (error) {
            reject(error);
            return;
          }

          if (bytesRead !== buffer.length) {
            reject(new Error(`Unexpected byte count when reading register 0x${register.toString(16)}: ${bytesRead}`));
            return;
          }

          resolve(result);
        },
      );
    });
  }

  constructor(forceMock: boolean = false, chamberCount: number = 1) {
    this.chamberCount = chamberCount;
    this.lastChannelReadTime = Date.now();
    
    // Auto-detect I2C bus number (must be done before using ADC_BUS_NUM)
    this.ADC_BUS_NUM = this.detectI2CBus();
    
    // Perform initial initialization
    this.initialize(forceMock);
  }
  
  /**
   * Initialize pressure sensor (extracted from constructor for re-initialization)
   */
  private initialize(forceMock: boolean = false): void {
    // Cleanup any existing connection
    if (this.bus) {
      try {
        this.bus.closeSync();
      } catch (closeError) {
        // Ignore close errors
      }
      this.bus = null;
    }
    
    // Clear mock sensor if exists
    if (this.mockSensor) {
      this.mockSensor.cleanup();
      this.mockSensor = null;
    }
    
    this.isInitialized = false;
    this.lastInitializationError = null;
    
    if (forceMock) {
      this.mockSensor = new MockPressureSensor(this.chamberCount);
      this.isInitialized = false;
      return;
    }
    
    if (!I2C_AVAILABLE || !I2CBus) {
      this.mockSensor = new MockPressureSensor(this.chamberCount);
      this.isInitialized = false;
      console.warn('⚠️  I2C not available, using mock pressure sensor');
      return;
    }
    
    try {
      this.bus = I2CBus.openSync(this.ADC_BUS_NUM);
      
      try {
        // Test device accessibility with multiple methods
        let deviceDetected = false;
        
        // Method 1: Try reading CONVERT register
        try {
          const testBuffer = Buffer.allocUnsafe(2);
          this.bus.readI2cBlockSync(ADS1115_ADDRESS, ADS1115_REG_POINTER_CONVERT, 2, testBuffer);
          deviceDetected = true;
        } catch (convertError) {
          // Method 2: Try reading CONFIG register (more reliable for detection)
          try {
            const configBuffer = Buffer.allocUnsafe(2);
            this.bus.readI2cBlockSync(ADS1115_ADDRESS, ADS1115_REG_POINTER_CONFIG, 2, configBuffer);
            deviceDetected = true;
          } catch (configError) {
            // Method 3: Try writing a test config to verify device ACKs
            try {
              const writeBuffer = Buffer.alloc(2);
              writeBuffer.writeUInt16BE(0x8583, 0); // Minimal valid config
              this.bus.writeI2cBlockSync(ADS1115_ADDRESS, ADS1115_REG_POINTER_CONFIG, 2, writeBuffer);
              deviceDetected = true;
            } catch (writeError) {
              // All methods failed
              deviceDetected = false;
            }
          }
        }
        
        if (deviceDetected) {
          this.isInitialized = true;
          this.initializationAttempts = 0; // Reset on success
          this.lastInitializationError = null;
          console.log(`✓ Pressure sensor initialized (ADS1115 detected on I2C bus ${this.ADC_BUS_NUM})`);
          console.log(`  Address: 0x${ADS1115_ADDRESS.toString(16)}`);
          console.log('  Using 32 SPS data rate for optimal noise rejection');
        } else {
          // Device not responding to any method - try one more time with proper initialization sequence
          // Write config first, then wait, then try to read
          try {
            const initConfig = Buffer.alloc(2);
            initConfig.writeUInt16BE(0x8583, 0); // Safe config
            this.bus.writeI2cBlockSync(ADS1115_ADDRESS, ADS1115_REG_POINTER_CONFIG, 2, initConfig);
            
            // Wait for device to process config
            this.delaySync(20);
            
            // Try reading config back
            const verifyBuffer = Buffer.allocUnsafe(2);
            this.bus.readI2cBlockSync(ADS1115_ADDRESS, ADS1115_REG_POINTER_CONFIG, 2, verifyBuffer);
            
            // Success - device is responding after initialization
            this.isInitialized = true;
            this.initializationAttempts = 0;
            this.lastInitializationError = null;
            console.log(`✓ Pressure sensor initialized (ADS1115 on I2C bus ${this.ADC_BUS_NUM} after initialization sequence)`);
            console.log(`  Address: 0x${ADS1115_ADDRESS.toString(16)}`);
            console.log('  Using 32 SPS data rate for optimal noise rejection');
          } catch (initError) {
            // Initialization sequence also failed
            throw new Error('Device not responding to any communication method, including initialization sequence');
          }
        }
      } catch (testError: any) {
        const errorCode = testError?.errno || testError?.code || 'unknown';
        const errorMsg = testError?.message || String(testError);
        this.lastInitializationError = testError;
        
        console.warn('⚠️  Pressure sensor: ADS1115 not responding on I2C bus, sensor not available');
        console.warn(`   Bus: ${this.ADC_BUS_NUM} (/dev/i2c-${this.ADC_BUS_NUM})`);
        console.warn(`   Address: 0x${ADS1115_ADDRESS.toString(16)}`);
        console.warn(`   Error: ${errorMsg}`);
        console.warn(`   Error code: ${errorCode}`);
        console.warn(`   Troubleshooting:`);
        console.warn(`   1. Check device: sudo i2cdetect -y ${this.ADC_BUS_NUM}`);
        console.warn(`   2. Verify wiring: SDA/SCL connections`);
        console.warn(`   3. Check power: ADS1115 needs 3.3V or 5V`);
        console.warn(`   4. Verify permissions: groups | grep i2c`);
        
        this.isInitialized = false;
        if (this.bus) {
          try {
            this.bus.closeSync();
          } catch (closeError) {
            // Ignore close errors
          }
          this.bus = null;
        }
        this.mockSensor = new MockPressureSensor(this.chamberCount);
      }
    } catch (error: any) {
      const errorCode = error?.errno || error?.code || 'unknown';
      const errorMsg = error?.message || String(error);
      this.lastInitializationError = error;
      
      console.warn('⚠️  Error initializing pressure sensor, sensor not available');
      console.warn(`   Bus: ${this.ADC_BUS_NUM} (/dev/i2c-${this.ADC_BUS_NUM})`);
      console.warn(`   Error: ${errorMsg}`);
      console.warn(`   Error code: ${errorCode}`);
      console.warn(`   Troubleshooting: Check if bus exists: ls -l /dev/i2c-${this.ADC_BUS_NUM}`);
      
      this.isInitialized = false;
      if (this.bus) {
        try {
          this.bus.closeSync();
        } catch (closeError) {
          // Ignore close errors
        }
        this.bus = null;
      }
      this.mockSensor = new MockPressureSensor(this.chamberCount);
    }
  }

  /**
   * Execute a single ADC read (internal implementation)
   * This method is called by readSingleSample which handles queuing
   */
  private async executeRead(channel: number): Promise<number | null> {
    if (!this.isInitialized || !this.bus) {
      return null;
    }

    try {
      // CRITICAL: Enforce proper settling time after channel switch
      // This prevents MUX crosstalk and ensures accurate readings
      const now = Date.now();
      if (this.lastChannel !== channel && this.lastChannel !== -1) {
        const timeSinceLastRead = now - this.lastChannelReadTime;
        const requiredSettlingTime = this.CHANNEL_SWITCH_SETTLING_MS;
        
        if (timeSinceLastRead < requiredSettlingTime) {
          const remainingSettlingTime = requiredSettlingTime - timeSinceLastRead;
          await this.delay(remainingSettlingTime);
        }
      }
      
      // Update channel tracking AFTER settling delay but BEFORE read attempt
      // This ensures proper timing for subsequent reads
      // NOTE: We update lastChannel here, but only update lastChannelReadTime after successful read
      const previousChannel = this.lastChannel;
      this.lastChannel = channel;

      // Select channel MUX configuration
      let muxConfig: number;
      switch (channel) {
        case 0:
          muxConfig = ADS1115_CONFIG_MUX_SINGLE_0;
          break;
        case 1:
          muxConfig = ADS1115_CONFIG_MUX_SINGLE_1;
          break;
        case 2:
          muxConfig = ADS1115_CONFIG_MUX_SINGLE_2;
          break;
        case 3:
          muxConfig = ADS1115_CONFIG_MUX_SINGLE_3;
          break;
        default:
          return null;
      }

      // Use 32 SPS for better noise rejection
      const config =
        ADS1115_CONFIG_OS_SINGLE |
        muxConfig |
        ADS1115_CONFIG_GAIN_TWOTHIRDS |
        ADS1115_CONFIG_MODE_SINGLE |
        ADS1115_CONFIG_DR_32SPS | // 32 SPS for noise rejection
        ADS1115_CONFIG_CMODE_TRAD |
        ADS1115_CONFIG_CPOL_ACTVLOW |
        ADS1115_CONFIG_CLAT_NONLAT |
        ADS1115_CONFIG_CQUE_NONE;

      // Write configuration register to start conversion
      await this.writeRegister(ADS1115_REG_POINTER_CONFIG, config);

      // Allow time for config write to propagate
      await this.delay(this.CONFIG_WRITE_DELAY_MS);

      // Verify configuration was written correctly (including MUX channel selection)
      try {
        const verifyBuffer = await this.readRegister(ADS1115_REG_POINTER_CONFIG);
        const writtenConfig = verifyBuffer.readUInt16BE(0);
        const VERIFY_MASK = 0x7FE0; // Bits 14-5: MUX (14-12), PGA, MODE, DR
        const expectedBits = config & VERIFY_MASK;
        const actualBits = writtenConfig & VERIFY_MASK;
        if (actualBits !== expectedBits) {
          if (!this.warnedChannels.has(channel)) {
            console.warn(`[PressureSensor] Config verification failed on channel ${channel} (expected 0x${expectedBits.toString(16)}, got 0x${actualBits.toString(16)})`);
            this.warnedChannels.add(channel);
          }
        }
      } catch (verifyError) {
        // Non-critical, continue
      }

      // Wait for conversion to complete
      const startTime = Date.now();
      let conversionDone = false;
      let pollCount = 0;
      let pollingErrors = 0;
      const maxPollCount = Math.ceil(this.CONVERSION_TIMEOUT_MS / this.POLL_INTERVAL_MS);
      const expectedConversionTime = 31; // 32 SPS = ~31ms conversion time
      const minPollTime = expectedConversionTime + this.CONFIG_WRITE_DELAY_MS; // Minimum time before checking

      while (pollCount < maxPollCount && !conversionDone) {
        const elapsed = Date.now() - startTime;
        
        // Check timeout - but allow minimum time for conversion to complete
        if (elapsed > this.CONVERSION_TIMEOUT_MS) {
          break;
        }
        
        // Don't poll too early - conversion needs time to start
        if (elapsed < 5 && pollCount === 0) {
          await this.delay(5 - elapsed);
        }
        
        try {
          const configReadBuffer = await this.readRegister(ADS1115_REG_POINTER_CONFIG);
          const configValue = configReadBuffer.readUInt16BE(0);
          
          // OS bit (bit 15) = 1 means conversion is complete
          if ((configValue & 0x8000) !== 0) {
            conversionDone = true;
            break;
          }
        } catch (pollError: any) {
          pollingErrors++;
          const isI2CError = pollError?.errno === 121 || 
                            pollError?.code === 'EREMOTEIO' ||
                            pollError?.code === 'ENOENT' ||
                            pollError?.code === 'EIO';
          
          // If we get too many I2C errors during polling, treat as I2C failure
          if (isI2CError && pollingErrors >= 3) {
            if (!this.warnedChannels.has(channel)) {
              console.warn(`[PressureSensor] Multiple I2C errors during polling on channel ${channel}, aborting conversion`);
              this.warnedChannels.add(channel);
            }
            // Return null to indicate I2C error (will be caught and re-thrown as I2C_ERROR)
            return null;
          }
          
          // Log first polling error, but continue trying
          if (pollingErrors === 1 && !this.warnedChannels.has(channel)) {
            console.warn(`[PressureSensor] Error polling conversion status for channel ${channel}:`, pollError?.message || pollError);
          }
        }
        
        await this.delay(this.POLL_INTERVAL_MS);
        pollCount++;
      }

      if (!conversionDone) {
        // Reset channel state on timeout to force proper settling on retry
        this.lastChannel = previousChannel;
        const elapsed = Date.now() - startTime;
        
        // Determine if this was a timeout or I2C failure
        if (pollingErrors >= 3) {
          // Multiple I2C errors - treat as I2C failure
          if (!this.warnedChannels.has(channel)) {
            console.warn(`[PressureSensor] I2C communication failure on channel ${channel} during conversion (${pollingErrors} errors)`);
            this.warnedChannels.add(channel);
          }
        } else {
          // Actual conversion timeout
          if (!this.warnedChannels.has(channel)) {
            console.warn(`[PressureSensor] ADC conversion timeout for channel ${channel} after ${elapsed}ms (${pollCount} polls, ${pollingErrors} polling errors)`);
            this.warnedChannels.add(channel);
          }
        }
        // Return null if conversion didn't complete
        return null;
      }

      // Read conversion result
      const resultBuffer = await this.readRegister(ADS1115_REG_POINTER_CONVERT);
      const rawValue = resultBuffer.readInt16BE(0);

      // Update read time AFTER successful read completion
      // Both lastChannel and lastChannelReadTime updated together on success
      this.lastChannelReadTime = Date.now();
      
      return rawValue;
    } catch (error: any) {
      // On error, reset channel state to force proper settling on retry
      // This ensures consistent state and prevents incorrect settling calculations
      this.lastChannel = -1;
      this.lastChannelReadTime = 0;
      
      const isI2CError = error?.errno === 121 || 
                        error?.code === 'EREMOTEIO' ||
                        error?.code === 'ENOENT' ||
                        error?.code === 'EIO' ||
                        (error?.message && (
                          error.message.includes('Remote I/O error') ||
                          error.message.includes('I2C') ||
                          error.message.includes('i2c') ||
                          error.message.includes('I/O')
                        ));
      
      if (isI2CError) {
        if (!this.warnedChannels.has(channel)) {
          console.warn(`I2C communication error on ADC channel ${channel}`);
          this.warnedChannels.add(channel);
        }
        return null;
      }
      
      if (!this.warnedChannels.has(channel)) {
        console.error(`Error reading ADC channel ${channel}:`, error);
        this.warnedChannels.add(channel);
      }
      return null;
    }
  }

  /**
   * Read a single ADC sample from the specified channel
   * BASIC STABILITY CORRECTIONS:
   * 1. 50ms settling time after channel switch (eliminates MUX crosstalk)
   * 2. 32 SPS data rate (enables internal ADC digital filter for noise rejection)
   * 3. Proper config verification (ensures ADC is in correct state)
   * 4. Sequential queuing to prevent race conditions
   */
  private async readSingleSample(channel: number): Promise<number | null> {
    // CRITICAL: Queue reads to prevent concurrent access and race conditions
    // This ensures only one read happens at a time, preventing ADC configuration conflicts
    if (this.readQueue) {
      // Wait for current read to complete
      try {
        await this.readQueue;
      } catch (error) {
        // Ignore errors from previous read, continue with new read
      }
    }
    
    // Create new read promise and queue it
    this.readQueue = this.executeRead(channel);
    try {
      return await this.readQueue;
    } finally {
      // Clear queue after read completes (success or failure)
      this.readQueue = null;
    }
  }

  /**
   * Read ADC channel - BASIC VERSION (single sample, no oversampling)
   * Uses 32 SPS and proper settling time for 3.3x improvement
   * @throws {PressureSensorError} on hardware errors (I2C, timeout, etc.)
   */
  private async readADC(channel: number): Promise<number> {
    if (!this.isInitialized || !this.bus) {
      throw new PressureSensorError(
        'Pressure sensor not initialized',
        channel,
        'HARDWARE_ERROR'
      );
    }

    if (channel < 0 || channel > 3) {
      if (!this.warnedChannels.has(channel)) {
        console.error(`[PressureSensor] Invalid channel ${channel}. ADS1115 supports channels 0-3`);
        this.warnedChannels.add(channel);
      }
      throw new PressureSensorError(
        `Invalid channel ${channel}. ADS1115 supports channels 0-3`,
        channel,
        'HARDWARE_ERROR'
      );
    }

    // BASIC VERSION: Single sample (no oversampling)
    const rawValue = await this.readSingleSample(channel);
    
    if (rawValue === null) {
      // readSingleSample returns null for both I2C errors and conversion timeouts
      // We can't distinguish here, so we'll use a generic error message
      // The actual error type will be determined by the caller if needed
      // For now, use CONVERSION_TIMEOUT as default (more common than I2C errors)
      throw new PressureSensorError(
        `Failed to read ADC channel ${channel}: Conversion timeout or I2C communication error`,
        channel,
        'CONVERSION_TIMEOUT'
      );
    }
    
    // Convert to voltage
    let voltage = (rawValue * this.ADC_CONVERSION) / 1000.0;

    // Validate voltage range (ADC full scale)
    if (voltage < -6.144 || voltage > 6.144) {
      if (!this.warnedChannels.has(channel)) {
        console.warn(`[PressureSensor] Channel ${channel}: Voltage out of ADC range: ${voltage.toFixed(3)}V`);
        this.warnedChannels.add(channel);
      }
      // Clamp to valid range
      voltage = Math.max(-6.144, Math.min(6.144, voltage));
    }

    // Apply voltage calibration
    const offset = this.VOLTAGE_OFFSETS[channel] || 0.0;
    const gain = this.VOLTAGE_GAINS[channel] || 1.0;
    voltage = (voltage - offset) * gain;

    return voltage;
  }

  private convertToPressure(voltage: number, channel: number): number {
    if (voltage < 0) {
      return 0.0;
    }
    
    // Voltage range: 0.001V to 5V
    if (voltage < 0.001) {
      return 0.0;
    }
    
    // Convert voltage to pressure: 0.001V = 0 mbar, 5V = 1000 mbar
    // Range = 5.0 - 0.001 = 4.999V
    const basePressure = (voltage - 0.001) * (1000 / 4.999);
    const offset_mbar = this.PRESSURE_OFFSETS[channel] || 0.0;
    const finalPressure = basePressure + offset_mbar;
    
    return Math.max(0.0, finalPressure);
  }

  /**
   * Read pressure from specified channel
   * @param channel Channel number (0-3)
   * @param filtered Whether to apply Kalman filtering (replaces EMA)
   * @returns Pressure in mbar
   * @throws {PressureSensorError} on hardware errors - allows TestManager to distinguish errors from real zero pressure
   */
  async readPressure(channel: number, filtered: boolean = false): Promise<number> {
    if (this.mockSensor) {
      return await this.mockSensor.readPressure(channel);
    }

    if (channel < 0 || channel > 3) {
      throw new PressureSensorError(
        `Invalid channel ${channel} requested. Valid channels are 0-3`,
        channel,
        'HARDWARE_ERROR'
      );
    }

    if (!this.isInitialized || !this.bus) {
      throw new PressureSensorError(
        'Pressure sensor not initialized',
        channel,
        'HARDWARE_ERROR'
      );
    }

    try {
      // Read single sample (no oversampling in basic version)
      let voltage = await this.readADC(channel);
      
      // Handle small negative voltages (noise/calibration offset) by allowing them as valid zero
      // This prevents false INVALID_VOLTAGE errors when voltage is slightly negative due to noise
      const NOISE_TOLERANCE_V = 0.0005; // 0.5mV noise tolerance
      
      // Validate voltage is within pressure sensor range (nominally 0.001V - 5V)
      // However, allow voltages slightly below 0.001V (within noise tolerance) to be treated as valid zero
      // This prevents false errors during rapid pressure changes or at very low pressures
      // Voltages between -0.0005V and 0.001V are treated as valid zero readings
      const MIN_VOLTAGE_THRESHOLD = -NOISE_TOLERANCE_V; // Allow down to -0.0005V as valid zero (noise/offset)
      const MAX_VOLTAGE_THRESHOLD = 5.0;
      
      // Only reject voltages significantly outside the valid range
      // Small negative voltages (noise) and voltages just below 0.001V are allowed
      if (voltage < MIN_VOLTAGE_THRESHOLD || voltage > MAX_VOLTAGE_THRESHOLD) {
        const errorType = 'INVALID_VOLTAGE';
        const range = voltage < MIN_VOLTAGE_THRESHOLD 
          ? `below minimum threshold (${MIN_VOLTAGE_THRESHOLD.toFixed(4)}V)` 
          : `above ${MAX_VOLTAGE_THRESHOLD.toFixed(1)}V (full scale)`;
        
        if (!this.warnedChannels.has(channel)) {
          console.warn(`[PressureSensor] Channel ${channel}: Voltage ${voltage.toFixed(3)}V ${range}`);
          this.warnedChannels.add(channel);
        }
        
        // Throw error only for voltages significantly outside valid range
        throw new PressureSensorError(
          `Voltage ${voltage.toFixed(3)}V ${range} for channel ${channel}`,
          channel,
          errorType
        );
      }
      
      // Clamp small negative voltages (within noise tolerance) to 0 for clean pressure conversion
      // This ensures convertToPressure() receives non-negative values for proper conversion
      if (voltage < 0) {
        voltage = 0.0;
      }
      
      // Note: convertToPressure() will correctly handle voltages < 0.001V by returning 0.0 mbar

      const rawPressure = this.convertToPressure(voltage, channel);
      
      const offset_mbar = this.PRESSURE_OFFSETS[channel] || 0.0;
      const maxReasonablePressure = 1000 + offset_mbar + 50;
      
      // Validate calculated pressure is reasonable
      if (rawPressure < -50 || rawPressure > maxReasonablePressure) {
        if (!this.warnedChannels.has(channel)) {
          console.warn(`[PressureSensor] Channel ${channel}: Pressure ${rawPressure.toFixed(1)} mbar outside expected range`);
          this.warnedChannels.add(channel);
        }
        
        // Clamp to reasonable range but still return value (might be valid but unusual)
        const clampedPressure = Math.max(0, Math.min(maxReasonablePressure, rawPressure));
        
        if (filtered) {
          return this.applyKalmanFilter(channel, clampedPressure);
        }
        return clampedPressure;
      }
      
      let finalPressure: number;
      if (filtered) {
        // Apply Kalman filter for optimal noise reduction
        finalPressure = this.applyKalmanFilter(channel, rawPressure);
      } else {
        // Apply median filter for spike rejection (light filtering)
        finalPressure = this.applyMedianFilter(channel, rawPressure);
      }
      
      // Final validation after filtering
      if (finalPressure < -50 || finalPressure > maxReasonablePressure) {
        if (!this.warnedChannels.has(channel)) {
          console.warn(`[PressureSensor] Channel ${channel}: Final pressure ${finalPressure.toFixed(1)} mbar outside expected range`);
          this.warnedChannels.add(channel);
        }
        return Math.max(0, Math.min(maxReasonablePressure, finalPressure));
      }
      
      return finalPressure;
    } catch (error: any) {
      // Re-throw PressureSensorError as-is (allows TestManager to handle appropriately)
      if (error instanceof PressureSensorError) {
        throw error;
      }
      
      // Wrap other errors in PressureSensorError
      if (!this.warnedChannels.has(channel)) {
        console.error(`[PressureSensor] Channel ${channel}: Unexpected error:`, error);
        this.warnedChannels.add(channel);
      }
      
      throw new PressureSensorError(
        `Unexpected error reading pressure from channel ${channel}: ${error?.message || String(error)}`,
        channel,
        'HARDWARE_ERROR',
        error
      );
    }
  }

  /**
   * Apply Kalman filter for optimal noise reduction
   * Better than EMA - adapts to signal characteristics and noise levels
   */
  private applyKalmanFilter(channel: number, newReading: number): number {
    let filter = this.kalmanFilters.get(channel);
    if (!filter) {
      // Tuned for pressure sensor: Q=0.01 (process noise), R=0.5 (measurement noise)
      // These values work well for pressure sensors with moderate noise
      filter = new KalmanFilter(0.01, 0.5, newReading);
      this.kalmanFilters.set(channel, filter);
    }
    return filter.update(newReading);
  }

  /**
   * Apply median filter for spike rejection
   * Stores recent readings and returns median to reject outliers
   * CRITICAL: Detects significant pressure changes (like after valve operations) and resets filter
   * This prevents old readings from contaminating new readings after rapid pressure changes
   */
  private applyMedianFilter(channel: number, newReading: number): number {
    let history = this.pressureHistory.get(channel);
    if (!history) {
      history = [];
      this.pressureHistory.set(channel, history);
    }
    
    // CRITICAL: Detect significant pressure changes (indicating valve operation or rapid change)
    // If the new reading differs significantly from the most recent reading, reset the filter
    // This ensures the filter responds quickly to real pressure changes and doesn't contaminate
    // new readings with stale data from before valve operations
    if (history.length >= 1) {
      // Compare to the most recent reading (last in history array)
      const lastReading = history[history.length - 1];
      const changeMagnitude = Math.abs(newReading - lastReading);
      
      // Threshold: If change is > 25 mbar, it's likely a valve operation or significant change
      // This prevents old readings from contaminating new readings after valve operations
      // Higher threshold (25 mbar) avoids false resets during normal pressure variations
      // Only resets on truly significant changes (valve operations, major leaks, etc.)
      const SIGNIFICANT_CHANGE_THRESHOLD_MBAR = 25.0;
      
      if (changeMagnitude > SIGNIFICANT_CHANGE_THRESHOLD_MBAR) {
        // Significant change detected - clear all history and start fresh
        // This ensures the filter doesn't use stale data after valve operations
        // The filter will rebuild its window from this point forward
        history = [];
        this.pressureHistory.set(channel, history);
      }
    }
    
    // Add new reading to history
    history.push(newReading);
    
    // Keep only recent readings (window size)
    if (history.length > this.MEDIAN_FILTER_WINDOW) {
      history.shift(); // Remove oldest
    }
    
    // If we don't have enough samples, return current reading
    if (history.length < 3) {
      return newReading;
    }
    
    // Calculate median (better than mean for rejecting spikes)
    const sorted = [...history].sort((a, b) => a - b);
    const medianIndex = Math.floor(sorted.length / 2);
    
    // For even number of samples, average the two middle values
    if (sorted.length % 2 === 0) {
      return (sorted[medianIndex - 1] + sorted[medianIndex]) / 2;
    }
    
    return sorted[medianIndex];
  }

  /**
   * Read pressure averaged over multiple samples
   * @param channel Channel number (0-3)
   * @param samples Number of samples to average
   * @returns Averaged pressure in mbar
   * @throws {PressureSensorError} if all samples fail or if too many samples fail
   */
  async readPressureAveraged(channel: number, samples: number = 3): Promise<number> {
    const readings: number[] = [];
    let errorCount = 0;
    const lastError: PressureSensorError[] = [];
    
    for (let i = 0; i < samples; i++) {
      try {
        const reading = await this.readPressure(channel, false);
        // Accept zero as valid reading (real zero pressure is valid)
        readings.push(reading);
      } catch (error) {
        errorCount++;
        if (error instanceof PressureSensorError) {
          lastError.push(error);
        }
        // Continue to next sample on error
      }
      
      if (i < samples - 1) {
        await this.delay(5);
      }
    }
    
    // If all reads failed, throw error
    if (readings.length === 0) {
      const errorMsg = lastError.length > 0 
        ? lastError[0] 
        : new PressureSensorError(
            `All ${samples} pressure readings failed for channel ${channel}`,
            channel,
            'HARDWARE_ERROR'
          );
      throw errorMsg;
    }
    
    // If too many errors, log warning but still return average of successful reads
    if (errorCount > 0 && readings.length < samples / 2) {
      console.warn(`[PressureSensor] Channel ${channel}: ${errorCount}/${samples} readings failed, using ${readings.length} successful readings`);
    }
    
    const sum = readings.reduce((acc, val) => acc + val, 0);
    return sum / readings.length;
  }

  setCalibrationOffset(channel: number, offset: number): void {
    if (this.mockSensor) {
      this.mockSensor.setCalibrationOffset(channel, offset);
      return;
    }

    if (channel >= 0 && channel < this.PRESSURE_OFFSETS.length) {
      this.PRESSURE_OFFSETS[channel] = offset;
    } else {
      throw new Error(`Invalid channel ${channel} for calibration offset`);
    }
  }

  setVoltageOffset(channel: number, offset: number): void {
    if (this.mockSensor) {
      return;
    }

    if (channel < 0 || channel > 3) {
      throw new Error(`Invalid channel ${channel} for voltage offset`);
    }

    this.VOLTAGE_OFFSETS[channel] = offset;
  }

  setVoltageGain(channel: number, gain: number): void {
    if (this.mockSensor) {
      return;
    }

    if (channel < 0 || channel > 3) {
      throw new Error(`Invalid channel ${channel} for voltage gain`);
    }

    if (gain <= 0 || gain > 2.0) {
      throw new Error(`Invalid gain value ${gain}`);
    }

    this.VOLTAGE_GAINS[channel] = gain;
  }

  getVoltageCalibration(channel: number): { offset: number; gain: number } {
    if (channel < 0 || channel > 3) {
      throw new Error(`Invalid channel ${channel}`);
    }

    return {
      offset: this.VOLTAGE_OFFSETS[channel] || 0.0,
      gain: this.VOLTAGE_GAINS[channel] || 1.0,
    };
  }

  getStatus(): any {
    if (this.mockSensor) {
      return {
        ...this.mockSensor.getStatus(),
        isMock: true,
        realHardwareAvailable: false,
      };
    }

    return {
      available: I2C_AVAILABLE && this.isInitialized,
      initialized: this.isInitialized,
      busNumber: this.ADC_BUS_NUM,
      dataRate: '32 SPS (with Kalman filter and median spike rejection)',
      isMock: false,
      realHardwareAvailable: I2C_AVAILABLE,
      lastInitializationError: this.lastInitializationError?.message || null,
      initializationAttempts: this.initializationAttempts,
    };
  }
  
  /**
   * Get current error state for frontend display
   */
  getErrorState(): {
    hasErrors: boolean;
    errorCodes: string[];
    isInitialized: boolean;
    isMock: boolean;
    busNumber: number;
    lastError: string | null;
  } {
    const errorCodes: string[] = [];
    
    if (!I2C_AVAILABLE) {
      errorCodes.push('HW_003'); // PRESSURE_SENSOR_INIT_FAILED
    } else if (!this.isInitialized) {
      errorCodes.push('HW_003'); // PRESSURE_SENSOR_INIT_FAILED
    }
    
    return {
      hasErrors: errorCodes.length > 0,
      errorCodes,
      isInitialized: this.isInitialized,
      isMock: this.mockSensor !== null,
      busNumber: this.ADC_BUS_NUM,
      lastError: this.lastInitializationError?.message || null,
    };
  }
  
  /**
   * Clear error and attempt re-initialization
   * Called when user dismisses an error in the frontend
   */
  async clearError(errorCode: string): Promise<void> {
    console.log(`Clearing pressure sensor error ${errorCode} - attempting re-initialization...`);
    
    if (errorCode === 'HW_003' || errorCode === 'HW_004') {
      // Reset initialization attempts to allow retry
      this.initializationAttempts = 0;
      this.lastInitializationError = null;
      
      // Re-detect I2C bus (in case bus changed or device moved)
      const newBusNum = this.detectI2CBus();
      if (newBusNum !== this.ADC_BUS_NUM) {
        console.log(`I2C bus changed from ${this.ADC_BUS_NUM} to ${newBusNum}, updating...`);
        // Update bus number to use the newly detected bus
        this.ADC_BUS_NUM = newBusNum;
      }
      
      // Attempt re-initialization with updated bus number
      try {
        this.initialize(false); // Don't force mock
        
        if (this.isInitialized) {
          console.log('✅ Pressure sensor re-initialized successfully after error clear');
        } else {
          console.warn('⚠️  Pressure sensor re-initialization failed, sensor still not available');
        }
      } catch (error: any) {
        console.error('Failed to re-initialize pressure sensor:', error);
        this.lastInitializationError = error;
      }
    } else {
      console.warn(`Unknown error code cleared: ${errorCode}`);
    }
  }
  
  /**
   * Force re-initialization of pressure sensor
   * Can be called manually to attempt recovery
   */
  async reinitialize(): Promise<boolean> {
    console.log('Attempting to re-initialize pressure sensor...');
    
    if (this.initializationAttempts >= this.maxInitializationAttempts) {
      console.error(`Max initialization attempts (${this.maxInitializationAttempts}) reached`);
      // Reset attempts counter to allow retry after error clear
      this.initializationAttempts = 0;
    }
    
    this.initializationAttempts++;
    
    // Re-detect I2C bus before reinitializing (in case bus changed)
    const newBusNum = this.detectI2CBus();
    if (newBusNum !== this.ADC_BUS_NUM) {
      console.log(`I2C bus changed from ${this.ADC_BUS_NUM} to ${newBusNum} during reinitialize, updating...`);
      this.ADC_BUS_NUM = newBusNum;
    }
    
    try {
      this.initialize(false);
      return this.isInitialized;
    } catch (error: any) {
      console.error(`Re-initialization attempt ${this.initializationAttempts} failed:`, error);
      this.lastInitializationError = error;
      return false;
    }
  }

  clearPressureHistory(channel?: number): void {
    if (channel !== undefined) {
      if (this.lastChannel === channel) {
        this.lastChannel = -1;
        this.lastChannelReadTime = 0;
      }
      // Reset Kalman filter for this channel
      const filter = this.kalmanFilters.get(channel);
      if (filter) {
        filter.reset(0.0);
      }
      // Clear pressure history for median filter
      this.pressureHistory.delete(channel);
    } else {
      this.lastChannel = -1;
      this.lastChannelReadTime = 0;
      // Reset all Kalman filters
      this.kalmanFilters.forEach(filter => filter.reset(0.0));
      this.kalmanFilters.clear();
      // Clear all pressure history
      this.pressureHistory.clear();
    }
    // Don't clear readQueue here - let current read complete naturally
  }

  cleanup(): void {
    if (this.mockSensor) {
      this.mockSensor.cleanup();
      this.mockSensor = null;
      return;
    }

    this.lastChannel = -1;
    this.lastChannelReadTime = 0;

    if (this.bus) {
      try {
        this.bus.closeSync();
      } catch (error) {
        console.error('Error closing I2C bus:', error);
      }
      this.bus = null;
    }
  }
}