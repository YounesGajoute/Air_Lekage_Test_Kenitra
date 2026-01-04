/**
 * Mock Pressure Sensor
 * 
 * Provides mock implementation of pressure sensor operations for development and testing
 * without requiring physical hardware.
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

interface ChannelTestState {
  targetPressure: number;
  testStartTime: number | null;
  currentPhase: 'idle' | 'filling' | 'regulating' | 'stabilizing' | 'testing' | 'emptying';
  rampDuration: number; // Duration in milliseconds to reach target pressure
}

export interface MockTestConfig {
  enabled: boolean;
  chambers: Map<number, {
    filling: 'pass' | 'fail';
    regulating: 'pass' | 'fail';
    stabilizing: 'pass' | 'fail';
    testing: 'pass' | 'fail';
  }>;
}

export class MockPressureSensor {
  private filters: Map<number, KalmanFilter> = new Map();
  private isInitialized: boolean = true; // Mock is always "initialized"
  private PRESSURE_OFFSETS: number[] = [0.0, 0.0, 0.0]; // Chamber-specific offsets (dynamic size)
  private warnedChannels: Set<number> = new Set();
  
  // Mock pressure values (can be set for testing)
  private mockPressures: Map<number, number> = new Map();
  
  // Test state tracking for realistic pressure simulation
  private testStates: Map<number, ChannelTestState> = new Map();
  private readonly DEFAULT_RAMP_DURATION = 5000; // 5 seconds in milliseconds
  private chamberCount: number = 1; // Default to 1 chamber
  
  // Mock test configuration for pass/fail behavior
  private mockTestConfig: MockTestConfig | null = null;
  private pressureThresholds: Map<number, number> = new Map(); // Store thresholds for each chamber

  constructor(chamberCount: number = 1) {
    this.chamberCount = chamberCount;
    // Initialize PRESSURE_OFFSETS array based on chamber count
    this.PRESSURE_OFFSETS = Array(chamberCount).fill(0.0);
    
    // Initialize Kalman filters for each channel
    for (let i = 0; i < chamberCount; i++) {
      this.filters.set(i, new KalmanFilter());
      // Initialize with 0 pressure
      this.mockPressures.set(i, 0);
      
      // Initialize test state
      this.testStates.set(i, {
        targetPressure: 0,
        testStartTime: null,
        currentPhase: 'idle',
        rampDuration: this.DEFAULT_RAMP_DURATION,
      });
    }
  }

  private readADC(channel: number): number {
    // Mock mode - return simulated voltage
    // Simulate a pressure sensor reading: 0.5V = 0 mbar, 4.5V = 1000 mbar
    // Use stored mock pressure or generate random value
    let mockPressure = this.mockPressures.get(channel);
    if (mockPressure === undefined) {
      mockPressure = Math.random() * 200;
      this.mockPressures.set(channel, mockPressure);
    }
    
    // Add some small random variation to simulate sensor noise
    const noise = (Math.random() - 0.5) * 0.1; // ±0.05V noise
    const voltage = 0.5 + (mockPressure / 200.0) * 4.0 + noise;
    
    return voltage;
  }

  private convertToPressure(voltage: number, channel: number): number {
    // Convert voltage to pressure (mbar)
    // Typical pressure sensor: 0.5V = 0 mbar, 4.5V = 1000 mbar
    // Formula: pressure = (voltage - 0.5) * (1000 / 4.0)
    // Scale factor: 1000 mbar / 4.0V = 250 mbar per volt
    const pressure = ((voltage - 0.5) * (1000 / 4.0)) + this.PRESSURE_OFFSETS[channel];
    return Math.max(0, Math.min(pressure, 1000 + this.PRESSURE_OFFSETS[channel])); // Ensure non-negative and clamp to max
  }

  async readPressure(channel: number): Promise<number> {
    const testState = this.testStates.get(channel);
    if (!testState) {
      // Fallback to basic mock behavior
      const voltage = this.readADC(channel);
      const rawPressure = this.convertToPressure(voltage, channel);
      const filter = this.filters.get(channel);
      if (filter) {
        return filter.update(rawPressure);
      }
      return rawPressure;
    }

    let targetPressure = 0;
    const now = Date.now();
    
    // Debug: Log configuration status (disabled - no logging needed)
    // if (Math.random() < 0.01 && this.mockTestConfig) { // Log ~1% of calls
    //   console.log(`[MOCK DEBUG] Chamber ${channel + 1}, phase ${testState.currentPhase}, config enabled: ${this.mockTestConfig.enabled}`);
    // }

    // Calculate pressure based on test phase
    if (testState.currentPhase === 'idle') {
      // Not in test - return 0
      targetPressure = 0;
    } else if (testState.currentPhase === 'emptying') {
      // Empty phase - immediately return to 0
      targetPressure = 0;
    } else if (testState.currentPhase === 'filling') {
      // Filling phase - gradually increase pressure
      // Check mock test configuration for pass/fail behavior
      const passFail = this.getPassFailSetting(channel, 'filling');
      const threshold = this.pressureThresholds.get(channel) ?? (testState.targetPressure - 10);
      
      // Log configuration application during fill phase (disabled - no logging needed)
      // if (this.mockTestConfig && this.mockTestConfig.enabled && Math.random() < 0.1) {
      //   console.log(`[MOCK FILL] Chamber ${channel + 1}: configured=${passFail}, threshold=${threshold.toFixed(1)} mbar`);
      // }
      
      if (passFail === 'fail') {
        // To fail: don't reach threshold during filling
        // Keep pressure below threshold throughout filling phase
        if (testState.testStartTime === null) {
          targetPressure = 0;
        } else {
          const elapsed = now - testState.testStartTime;
          // Gradually increase but stop before threshold
          const progress = Math.min(0.8, elapsed / testState.rampDuration); // Stop at 80% progress
          const fillTarget = Math.max(0, threshold - 10); // Target is 10 mbar below threshold
          targetPressure = fillTarget * progress;
        }
      } else {
        // To pass: fill normally to reach threshold
        if (testState.testStartTime === null) {
          targetPressure = 0;
        } else {
          const elapsed = now - testState.testStartTime;
          
          if (elapsed < testState.rampDuration) {
            // Gradually increase pressure over ramp duration
            const progress = Math.min(1, elapsed / testState.rampDuration);
            // Fill to target - 20 mbar (as per fill phase logic)
            const fillTarget = Math.max(0, testState.targetPressure - 20);
            targetPressure = fillTarget * progress;
          } else {
            // Ramp complete - maintain at target - 20 mbar (ensure we reach threshold)
            // Add small margin to ensure we exceed the threshold for reliable detection
            const fillTarget = Math.max(0, testState.targetPressure - 20);
            targetPressure = fillTarget + 1.0; // Add 1.0 mbar margin to ensure threshold is reliably reached
          }
        }
      }
    } else if (testState.currentPhase === 'regulating') {
      // Regulating phase - pressure should be near target (within tolerance)
      // Check mock test configuration for pass/fail behavior
      const passFail = this.getPassFailSetting(channel, 'regulating');
      const threshold = this.pressureThresholds.get(channel) ?? (testState.targetPressure - 10);
      
      // Log configuration application during regulation phase (disabled - no logging needed)
      // if (this.mockTestConfig && this.mockTestConfig.enabled && Math.random() < 0.1) {
      //   console.log(`[MOCK REGULATE] Chamber ${channel + 1}: configured=${passFail}, threshold=${threshold.toFixed(1)} mbar, target=${testState.targetPressure.toFixed(1)} mbar`);
      // }
      
      if (passFail === 'fail') {
        // To fail: pressure should drop below threshold during regulation
        // Start from fill level, then drop below threshold
        if (testState.testStartTime === null) {
          targetPressure = threshold - 5; // Keep below threshold
        } else {
          const elapsed = now - testState.testStartTime;
          // After fill phase, pressure starts to drop
          const regulationStartTime = testState.rampDuration;
          if (elapsed >= regulationStartTime) {
            const regulationElapsed = elapsed - regulationStartTime;
            const dropProgress = Math.min(1, regulationElapsed / 3000); // Drop over 3 seconds
            const startPressure = threshold + 5; // Start above threshold
            targetPressure = startPressure - (startPressure - (threshold - 5)) * dropProgress;
          } else {
            targetPressure = threshold - 5; // Keep below threshold
          }
        }
      } else {
        // To pass: pressure should approach target normally
        if (testState.testStartTime === null) {
          targetPressure = testState.targetPressure - 20; // Start from fill level
        } else {
          const elapsed = now - testState.testStartTime;
          // After fill ramp, gradually approach target during regulation
          const fillTarget = testState.targetPressure - 20;
          const regulationProgress = Math.min(1, (elapsed - testState.rampDuration) / 5000); // 5s regulation
          targetPressure = fillTarget + (testState.targetPressure - fillTarget) * regulationProgress;
          // Add small variation to simulate regulation adjustments (±1 mbar)
          const variation = Math.sin(elapsed / 500) * 1; // Small oscillation
          targetPressure = Math.max(0, targetPressure + variation);
        }
      }
    } else if (testState.currentPhase === 'stabilizing') {
      // Stabilizing phase - pressure should be at target with minimal variation
      // Check mock test configuration for pass/fail behavior
      const passFail = this.getPassFailSetting(channel, 'stabilizing');
      const threshold = this.pressureThresholds.get(channel) ?? (testState.targetPressure - 10);
      
      if (passFail === 'fail') {
        // To fail: pressure should drop below threshold during stabilization
        // Pressure should be consistently below threshold
        targetPressure = threshold - 5; // Keep below threshold with margin
      } else {
        // To pass: pressure should be at target with minimal variation
        targetPressure = testState.targetPressure;
        // Add very small variation to simulate stability check (±0.5 mbar)
        const variation = Math.sin(now / 1000) * 0.5;
        targetPressure = Math.max(0, targetPressure + variation);
      }
    } else if (testState.currentPhase === 'testing') {
      // Testing phase - maintain target pressure (simulates stable test)
      // Check mock test configuration for pass/fail behavior
      const passFail = this.getPassFailSetting(channel, 'testing');
      const threshold = this.pressureThresholds.get(channel) ?? (testState.targetPressure - 10);
      
      if (passFail === 'fail') {
        // To make test fail: pressure should drop below threshold
        // Start at target pressure, then gradually drop below threshold
        const elapsed = testState.testStartTime ? (now - testState.testStartTime) : 0;
        // Calculate when testing phase started (after filling + regulating + stabilizing)
        // Rough estimate: rampDuration (filling) + 5000ms (regulating) + 15000ms (stabilizing)
        const testPhaseStart = testState.rampDuration + 5000 + 15000;
        const testPhaseElapsed = Math.max(0, elapsed - testPhaseStart);
        
        if (testPhaseElapsed < 5000) {
          // First 5 seconds: pressure is still at target
          targetPressure = testState.targetPressure;
        } else {
          // After 5 seconds: gradually drop below threshold over 10 seconds
          const dropProgress = Math.min(1, (testPhaseElapsed - 5000) / 10000);
          const dropAmount = (testState.targetPressure - threshold + 10) * dropProgress;
          targetPressure = Math.max(0, testState.targetPressure - dropAmount);
          
          // Log occasionally during drop (disabled - no logging needed)
          // if (Math.random() < 0.1) {
          //   console.log(`[MOCK TEST FAIL] Chamber ${channel + 1}: pressure dropping to ${targetPressure.toFixed(1)} mbar (threshold: ${threshold.toFixed(1)} mbar, elapsed: ${(testPhaseElapsed/1000).toFixed(1)}s)`);
          // }
        }
      } else {
        // To make test pass: pressure should stay above threshold
        targetPressure = testState.targetPressure;
        // Add minimal variation to simulate real sensor noise (±0.3 mbar)
        const variation = Math.sin(now / 800) * 0.3;
        targetPressure = Math.max(threshold + 1, targetPressure + variation); // Ensure above threshold
      }
    }

    // Update mock pressure
    this.mockPressures.set(channel, targetPressure);

    // Convert to voltage for ADC simulation
    const voltage = 0.5 + (targetPressure / 200.0) * 4.0;
    const rawPressure = this.convertToPressure(voltage, channel);

    // Apply Kalman filter - but for fill phase, use raw pressure to ensure threshold is reached quickly
    // The filter can cause lag during rapid pressure changes
    const filter = this.filters.get(channel);
    let finalPressure: number;
    
    if (testState.currentPhase === 'filling') {
      // During fill phase, use raw pressure (or very lightly filtered) to ensure threshold detection
      // This prevents filter lag from preventing the fill phase from completing
      if (filter) {
        // Use filter but with reduced smoothing during fill
        finalPressure = filter.update(rawPressure);
        // If filtered value is significantly lower than raw (more than 2 mbar), use raw instead
        if (rawPressure - finalPressure > 2.0) {
          finalPressure = rawPressure;
          // Reset filter to current value to catch up
          filter.reset(rawPressure);
        }
      } else {
        finalPressure = rawPressure;
      }
    } else {
      // For other phases, use normal filtering
      if (filter) {
        finalPressure = filter.update(rawPressure);
      } else {
        finalPressure = rawPressure;
      }
    }

    // Debug logging for fill phase (disabled - no logging needed)
    // if (testState.currentPhase === 'filling' && Math.random() < 0.1) { // Log ~10% of readings
    //   const elapsed = testState.testStartTime ? (now - testState.testStartTime) : 0;
    //   console.log(`[MOCK PRESSURE] Chamber ${channel + 1}: phase=${testState.currentPhase}, target=${targetPressure.toFixed(1)} mbar, raw=${rawPressure.toFixed(1)} mbar, final=${finalPressure.toFixed(1)} mbar, elapsed=${(elapsed/1000).toFixed(1)}s`);
    // }

    return finalPressure;
  }

  setCalibrationOffset(channel: number, offset: number): void {
    if (channel >= 0 && channel < this.PRESSURE_OFFSETS.length) {
      this.PRESSURE_OFFSETS[channel] = offset;
    }
  }

  getStatus(): any {
    return {
      available: false, // Mock mode - hardware not actually available
      initialized: this.isInitialized,
      busNumber: null,
      mock: true,
    };
  }

  cleanup(): void {
    this.filters.clear();
    this.mockPressures.clear();
  }

  // Mock-specific helper methods for testing
  /**
   * Set a mock pressure value for a specific channel (for testing)
   */
  setMockPressure(channel: number, pressure: number): void {
    if (channel >= 0 && channel < 3) {
      this.mockPressures.set(channel, pressure);
      // Reset Kalman filter to the new value
      const filter = this.filters.get(channel);
      if (filter) {
        filter.reset(pressure);
      }
    }
  }

  /**
   * Get current mock pressure value (for testing/debugging)
   */
  getMockPressure(channel: number): number | undefined {
    return this.mockPressures.get(channel);
  }

  /**
   * Add random variation to mock pressure (simulates sensor drift/noise)
   */
  addPressureVariation(channel: number, variation: number = 5.0): void {
    const current = this.mockPressures.get(channel);
    if (current !== undefined) {
      const variationAmount = (Math.random() - 0.5) * 2 * variation;
      this.mockPressures.set(channel, Math.max(0, current + variationAmount));
    }
  }

  /**
   * Start a test for a specific channel with target pressure
   * Pressure will gradually increase to target over 5 seconds
   */
  startTest(channel: number, targetPressure: number, rampDuration: number = 5000): void {
    if (channel >= 0 && channel < 3) {
      const testState = this.testStates.get(channel);
      if (testState) {
        testState.targetPressure = targetPressure;
        testState.testStartTime = Date.now();
        testState.currentPhase = 'filling';
        testState.rampDuration = rampDuration;
        
        // Reset pressure to 0 at test start
        this.mockPressures.set(channel, 0);
        
        // Reset Kalman filter to 0 to start fresh
        const filter = this.filters.get(channel);
        if (filter) {
          filter.reset(0);
        }
        
        // Logging disabled - no mock sensor logging needed
        // console.log(`[MOCK SENSOR] Chamber ${channel + 1}: Test started - target=${targetPressure.toFixed(1)} mbar, ramp=${rampDuration}ms, startTime=${testState.testStartTime}`);
      }
    }
  }

  /**
   * Set the phase for a specific channel
   * Use 'emptying' to trigger pressure return to 0
   */
  setChannelPhase(channel: number, phase: 'idle' | 'filling' | 'regulating' | 'stabilizing' | 'testing' | 'emptying'): void {
    if (channel >= 0 && channel < 3) {
      const testState = this.testStates.get(channel);
      if (testState) {
        const previousPhase = testState.currentPhase;
        testState.currentPhase = phase;
        
        // Check mock test configuration (logging disabled - no mock sensor logging needed)
        // if (this.mockTestConfig && this.mockTestConfig.enabled) {
        //   const chamberConfig = this.mockTestConfig.chambers.get(channel);
        //   if (chamberConfig && (phase === 'filling' || phase === 'regulating' || phase === 'stabilizing' || phase === 'testing')) {
        //     const passFail = chamberConfig[phase as 'filling' | 'regulating' | 'stabilizing' | 'testing'] || 'pass';
        //     console.log(`[MOCK] Chamber ${channel + 1}: Phase transition ${previousPhase} → ${phase} (configured: ${passFail})`);
        //   } else {
        //     console.log(`[MOCK] Chamber ${channel + 1}: Phase transition ${previousPhase} → ${phase}`);
        //   }
        // } else {
        //   console.log(`[MOCK] Chamber ${channel + 1}: Phase transition ${previousPhase} → ${phase}`);
        // }
        
        if (phase === 'emptying') {
          // When entering empty phase, immediately set pressure to 0
          testState.targetPressure = 0;
          this.mockPressures.set(channel, 0);
          // Reset Kalman filter
          const filter = this.filters.get(channel);
          if (filter) {
            filter.reset(0);
          }
        } else if (phase === 'idle') {
          // Reset test state when returning to idle
          testState.testStartTime = null;
          testState.targetPressure = 0;
          this.mockPressures.set(channel, 0);
        } else if (phase === 'regulating' || phase === 'stabilizing' || phase === 'testing') {
          // Ensure test is started for these phases
          if (testState.testStartTime === null && testState.targetPressure > 0) {
            testState.testStartTime = Date.now();
          }
        }
      }
    }
  }

  /**
   * Stop test for a specific channel (returns to idle)
   */
  stopTest(channel: number): void {
    this.setChannelPhase(channel, 'idle');
  }

  /**
   * Set target pressure for a channel (for testing)
   */
  setTargetPressure(channel: number, targetPressure: number): void {
    if (channel >= 0 && channel < 3) {
      const testState = this.testStates.get(channel);
      if (testState) {
        testState.targetPressure = targetPressure;
      }
    }
  }

  /**
   * Set mock test configuration for pass/fail behavior
   */
  setMockTestConfig(config: MockTestConfig | null): void {
    this.mockTestConfig = config;
    // Logging disabled - no mock sensor logging needed
    // if (config) {
    //   console.log(`[MOCK SENSOR] Configuration set: enabled=${config.enabled}, chambers=${config.chambers.size}`);
    //   if (config.enabled) {
    //     for (const [chamberIdx, phaseConfig] of config.chambers.entries()) {
    //       console.log(`[MOCK SENSOR] Chamber ${chamberIdx + 1}: filling=${phaseConfig.filling}, regulating=${phaseConfig.regulating}, stabilizing=${phaseConfig.stabilizing}, testing=${phaseConfig.testing}`);
    //     }
    //   }
    // } else {
    //   console.log(`[MOCK SENSOR] Configuration cleared`);
    // }
  }

  /**
   * Set pressure threshold for a chamber (used to determine pass/fail)
   */
  setPressureThreshold(channel: number, threshold: number): void {
    if (channel >= 0 && channel < this.chamberCount) {
      this.pressureThresholds.set(channel, threshold);
    }
  }

  /**
   * Get the configured pass/fail setting for a chamber and phase
   */
  private getPassFailSetting(channel: number, phase: 'filling' | 'regulating' | 'stabilizing' | 'testing'): 'pass' | 'fail' {
    // Check if configuration exists and is enabled
    if (!this.mockTestConfig) {
      // Logging disabled - no mock sensor logging needed
      // if (Math.random() < 0.001) { // Very rarely log
      //   console.log(`[MOCK CONFIG] No configuration set for chamber ${channel + 1}`);
      // }
      return 'pass'; // Default to pass if config not set
    }
    
    if (!this.mockTestConfig.enabled) {
      // Logging disabled - no mock sensor logging needed
      // if (Math.random() < 0.01) { // Occasionally log when disabled
      //   console.log(`[MOCK CONFIG] Configuration is DISABLED - using default pass behavior`);
      // }
      return 'pass'; // Default to pass if config not enabled
    }
    
    const chamberConfig = this.mockTestConfig.chambers.get(channel);
    if (!chamberConfig) {
      // Logging disabled - no mock sensor logging needed
      // if (Math.random() < 0.01) {
      //   console.log(`[MOCK CONFIG] Chamber ${channel + 1} not configured - using default pass`);
      // }
      return 'pass'; // Default to pass if chamber not configured
    }
    
    const setting = chamberConfig[phase] || 'pass';
    
    // Log when configuration is being actively used (disabled - no logging needed)
    // if (Math.random() < 0.05) { // Log ~5% of calls
    //   console.log(`[MOCK CONFIG ACTIVE] Chamber ${channel + 1}, phase ${phase}: ${setting}`);
    // }
    
    return setting;
  }

  /**
   * Clear pressure history for a specific channel or all channels
   * Resets Kalman filters to ensure clean measurements
   */
  clearPressureHistory(channel?: number): void {
    if (channel !== undefined) {
      // Reset Kalman filter for this channel
      const filter = this.filters.get(channel);
      if (filter) {
        filter.reset(0.0);
      }
    } else {
      // Reset all Kalman filters
      this.filters.forEach(filter => filter.reset(0.0));
    }
  }
}

