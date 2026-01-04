import { promises as fsPromises } from 'fs';
import * as path from 'path';

import { DatabaseManager } from '../database/DatabaseManager';
import { HardwareService } from './HardwareService';
import { IPCBridge } from './IPCBridge';
import { ValveController } from '../hardware/ValveController';
import { loadTestTimeoutsConfig } from '../config/TestTimeoutsConfig';
import { CHAMBER_COUNT } from '../constants/chamberCount';
import { HARDWARE_MODE, IS_ETHERCAT_MODE } from '../constants/hardwareConfig';

const DEFAULT_TEST_DURATION = 90;
const DEFAULT_TARGET_PRESSURE = 150;
const DEFAULT_THRESHOLD_DELTA = 10;
const DEFAULT_TOLERANCE = 2;
// STABILITY_VARIATION_THRESHOLD is now configurable (default: 20 mbar, loaded from config/settings)
const PRESSURE_READ_INTERVAL_MS = 50; // Reduced from 100ms for faster updates (20 reads/second)
const REGULATION_PULSE_INLET_MS = 80;
const REGULATION_PULSE_OUTLET_MS = 120;
const FILL_POLL_DELAY_MS = 60; // Reduced from 120ms for faster updates (~16.7 reads/second)
const REGULATION_POLL_DELAY_MS = 60; // Reduced from 120ms for faster updates (~16.7 reads/second)
const VALVE_STABILIZATION_DELAY_MS = 50; // Delay after valve operation before reading pressure
const PRESSURE_READ_RETRY_COUNT = 3; // Number of retries for failed pressure reads
const PRESSURE_READ_RETRY_DELAY_MS = 20; // Delay between retries
const REGULATION_POST_PULSE_DELAY_MS = 100; // Additional delay after closing valve to allow pressure to stabilize
const REGULATION_MIN_PULSE_INTERVAL_MS = 200; // Minimum time between valve pulses for same chamber (debouncing)
const STABILIZATION_POLL_DELAY_MS = 100; // Reduced from 200ms for faster updates (10 reads/second)
const EMPTYING_POLL_DELAY_MS = 100; // Reduced from 200ms for faster updates (10 reads/second)
const EMPTY_PRESSURE_THRESHOLD = 5;

/**
 * ERROR CODE REFERENCE
 * ====================
 * 
 * This TestManager uses error codes defined in config/error.config.json.
 * All errors are logged to the database with their corresponding error codes.
 * 
 * TEST EXECUTION ERRORS (TEST_001 - TEST_025):
 * ---------------------------------------------
 * TEST_001 - FILL_TIMEOUT: Fill timeout exceeded
 * TEST_002 - REGULATION_TIMEOUT: Regulation timeout exceeded
 * TEST_003 - STABILITY_FAILURE: Stability variation threshold exceeded
 * TEST_004 - PRESSURE_BELOW_THRESHOLD: Pressure below threshold during test
 * TEST_005 - TEST_ALREADY_RUNNING: Test is already running
 * TEST_006 - NO_CHAMBERS_ENABLED: No chambers enabled for testing
 * TEST_007 - TEST_STOPPED: Test stopped by operator
 * TEST_008 - REFERENCE_NOT_FOUND: Reference not found
 * TEST_009 - REFERENCE_ID_REQUIRED: Reference mode requires a reference identifier
 * TEST_010 - FILL_VALVE_CONTROL_ERROR: Valve control error during fill phase
 * TEST_011 - REGULATION_VALVE_CONTROL_ERROR: Valve control error during regulation phase
 * TEST_012 - INVALID_PRESSURE_READING: Invalid pressure reading detected
 * TEST_013 - PRESSURE_READ_ERROR_DURING_PHASE: Failed to read pressure during test phase
 * TEST_014 - EMPTYING_VALVE_CONTROL_ERROR: Valve control error during emptying phase
 * TEST_015 - CHAMBER_INDIVIDUAL_FAILURE: Individual chamber failure during test
 * TEST_016 - STABILITY_CHECK_ERROR: Stability check error
 * TEST_017 - INVALID_PRESSURE_TOLERANCE: Invalid pressure tolerance configuration
 * TEST_018 - INVALID_PRESSURE_THRESHOLD: Invalid pressure threshold configuration
 * TEST_019 - STABILIZATION_INITIALIZATION_ERROR: Stabilization initialization error
 * TEST_020 - TESTING_PHASE_ERROR: Testing phase error
 * TEST_021 - EMPTYING_PHASE_ERROR: Emptying phase error
 * TEST_022 - INVALID_FINAL_PRESSURE_READING: Invalid final pressure reading
 * TEST_023 - GPIO_BUTTON_ERROR: GPIO button error
 * TEST_024 - PHASE_INITIALIZATION_ERROR: Phase initialization error
 * TEST_025 - CONFIGURATION_VALIDATION_ERROR: Configuration validation error
 * 
 * For complete error definitions, see: config/error.config.json
 * Error codes are automatically extracted from error messages using match_patterns.
 */

class StopTestError extends Error {
  constructor() {
    super('TEST_STOP_REQUESTED');
    this.name = 'StopTestError';
  }
}

export enum ChamberPhase {
  IDLE = 0,
  FILLING = 1,
  REGULATING = 2,
  STABILIZING = 3,
  TESTING = 4,
  EMPTYING = 5,
}

export enum TestState {
  IDLE = 'IDLE',
  FILLING = 'FILLING',
  REGULATING = 'REGULATING',
  STABILIZING = 'STABILIZING',
  TESTING = 'TESTING',
  EMPTYING = 'EMPTYING',
  ERROR = 'ERROR',
}

/**
 * LED state dependency types for event-driven LED updates
 * Used to track which state changes triggered LED update requests
 */
enum LEDStateDependency {
  PAGE_CHANGED = 'page_changed',
  UI_BUTTON_STATE_CHANGED = 'ui_button_state_changed',
  TEST_STATE_CHANGED = 'test_state_changed',
  TEST_MODE_CHANGED = 'test_mode_changed',
  REFERENCE_STATE_CHANGED = 'reference_state_changed',
  HARDWARE_STATE_CHANGED = 'hardware_state_changed',
  TEST_EXECUTION_CHANGED = 'test_execution_changed',
  INITIALIZATION = 'initialization',
  HARDWARE_READY = 'hardware_ready',
  TEST_START = 'test_start',
  TEST_STOP = 'test_stop',
  TEST_COMPLETE = 'test_complete',
  EMPTYING_START = 'emptying_start',
  EMPTYING_COMPLETE = 'emptying_complete',
  STATUS_REQUEST = 'status_request',
}

export interface ChamberState {
  chamber: number;
  enabled: boolean;
  current_pressure: number;
  phase: ChamberPhase;
  result: boolean | null;
  start_pressure?: number;
  final_pressure?: number;
  pressure_target?: number;
  pressureTarget?: number;
  pressure_threshold?: number;
  pressureThreshold?: number;
  pressure_tolerance?: number;
  pressureTolerance?: number;
  stabilityAchieved?: boolean;
  regulationState?: 'idle' | 'filling' | 'venting' | 'stable';
  lastPressure?: number | null;
  pressureRates?: number[];
  pressureReadings?: number[];
  consecutiveStable?: number;
  mean_pressure?: number;
  meanPressure?: number;
  pressure_std?: number;
  pressureStd?: number;
  min_pressure?: number;
  max_pressure?: number;
  minPressure?: number;
  maxPressure?: number;
  test_complete?: boolean;
  testComplete?: boolean;
  fillErrorCount?: number; // Track consecutive fill valve errors
  regulationErrorCount?: number; // Track consecutive regulation valve errors
  failureReason?: string | null;
}

export interface TestStatus {
  test_state: TestState;
  elapsed_sec: number;
  chambers: ChamberState[];
  timestamp: string;
  status_message?: string;
}

interface ChamberResultSummary {
  chamber_index: number;
  enabled: boolean;
  result: boolean | null;
  target_pressure?: number;
  start_pressure?: number;
  final_pressure?: number;
  mean_pressure?: number;
  pressure_std?: number;
  threshold?: number;
  stabilityAchieved?: boolean;
  failureReason?: string | null;
}

export class TestManager {
  private database: DatabaseManager;
  private hardware: HardwareService;
  private testState: TestState = TestState.IDLE;
  private chamberStates: ChamberState[] = [];
  private startTime = 0;
  private statusBroadcastInterval: NodeJS.Timeout | null = null;
  private previousState: TestStatus | null = null;
  private ipcBridge: IPCBridge | null = null;
  private lastBroadcastTime: number = 0;
  private readonly MIN_BROADCAST_INTERVAL_MS = 50; // Reduced to 50ms for smoother gauge updates during test phases
  private readonly MAX_BROADCAST_INTERVAL_MS = 500; // Maximum 500ms between broadcasts
  private lastGaugeUpdateTime: number = 0; // Track last gauge update time for optimized updates
  private readonly GAUGE_UPDATE_INTERVAL_MS = 30; // Minimum interval for gauge updates (30ms = ~33 updates/sec)

  private runningTest = false;
  private stopRequested = false;
  private wasStopped = false; // Persistent flag to track if test was stopped (even after stopRequested is reset)
  private emptyingInProgress = false;
  private valveController: ValveController | null = null;
  private deepCorrectionPerformed = false; // Track if deep correction was performed (for reference mode)

  private testMode: 'manual' | 'reference' | 'sequential' = 'manual';
  private testModeInitialized: boolean = false; // Track if test mode has been initialized (prevents duplicate initialization)
  private currentReference: string | null = null;
  private currentBarcode: string | null = null;
  private currentCounter: number | null = null;
  private currentOverride: boolean = false;
  private currentOverrideReason: string | null = null;
  // Track loaded reference state separately (for UI/hardware button validation)
  private loadedReferenceId: string | null = null;
  private loadedBarcode: string | null = null;
  private loadedCounter: number | null = null;
  private testDuration = DEFAULT_TEST_DURATION;
  private fillTimeout = 50; // Default: 50 seconds (matches UI configuration)
  private stabilizationDuration = 20; // Default: 20 seconds (matches UI configuration)
  private regulationTimeout = 30; // Default: 30 seconds (matches UI configuration)
  private emptyingDuration = 15; // Default: 15 seconds (matches UI configuration)
  private stabilityVariationThreshold = 20; // Default: 20 mbar (matches UI configuration)
  private regulationTolerance = 20; // Default: 20 mbar (matches UI configuration), configurable from settings
  // Valve timing settings (in milliseconds)
  private valveTimingFillInletMs = 500; // Maximum inlet valve open time during filling phase (default: 500ms)
  private valveTimingRegulationLevel1Ms = 150; // Large adjustment valve timing for regulation (default: 150ms)
  private valveTimingRegulationLevel2Ms = 100; // Medium adjustment valve timing for regulation (default: 100ms)
  private valveTimingRegulationLevel3Ms = 50; // Small adjustment valve timing for regulation (default: 50ms)
  // Error magnitude thresholds for valve timing selection (in mbar)
  private valveTimingErrorThresholdLevel1 = 10; // Threshold for Level 1 timing - errors above this use Level 1 (default: 10 mbar)
  private valveTimingErrorThresholdLevel2 = 5; // Threshold for Level 2 timing - errors between this and level1 use Level 2 (default: 5 mbar)
  private fastModeEnabled = false;
  private isOnMainPage = true; // Track if user is on main page (default to true)
  private uiStartButtonDisabled = false; // Track if UI start button is disabled
  
  // LED update debouncing system (Phase 2: Event-driven updates)
  private ledUpdateEventQueue: Set<LEDStateDependency> = new Set();
  private ledUpdateDebounceTimer: NodeJS.Timeout | null = null;
  private readonly LED_UPDATE_DEBOUNCE_MS = 50; // Debounce window (50ms) (from frontend)
  private currentStatusMessage: string = ''; // Store current status message for IPC broadcast
  private currentTestId: number | null = null; // Track current test ID for error logging
  private dismissedErrors: Set<string> = new Set(); // Track dismissed errors by normalized message to prevent re-broadcasting
  private lastBroadcastedFailureReasons: Map<number, string> = new Map(); // Track last broadcasted failureReason per chamber
  private lastBroadcastedStatusMessage: string = ''; // Track last broadcasted status message

  // Load default timeouts from config file
  private loadDefaultTimeouts() {
    const defaultTimeouts = loadTestTimeoutsConfig();
    this.fillTimeout = defaultTimeouts.filling_timeout;
    this.regulationTimeout = defaultTimeouts.regulation_timeout;
    this.emptyingDuration = defaultTimeouts.emptying_timeout;
    this.stabilityVariationThreshold = defaultTimeouts.stability_variation_threshold;
    this.regulationTolerance = defaultTimeouts.regulation_tolerance;
  }

  private statusCallback: ((state: TestState, message: string) => void) | null = null;
  private progressCallback: ((current: number, total: number, info?: any) => void) | null = null;
  private resultCallback: ((overall: boolean, chambers: ChamberResultSummary[]) => void) | null = null;

  private testPromise: Promise<boolean> | null = null;
  private databaseSaveCompleted = false;

  private currentUserName: string | null = null;
  private currentUserId: string | null = null;

  constructor(database: DatabaseManager, hardware: HardwareService) {
    this.database = database;
    this.hardware = hardware;
    // Load default timeouts from config file
    this.loadDefaultTimeouts();
    // Initialize chambers synchronously for constructor
    this.chamberStates = [];
    for (let i = 0; i < CHAMBER_COUNT; i++) {
      this.chamberStates.push(this.createDefaultChamberState(i));
    }
    
    // Initialize test mode from settings
    this.initializeTestMode().catch((error: any) => {
      console.error('Error initializing test mode from settings:', error);
    });
    
    // Initialize button monitoring and LED control
    this.initializeButtonMonitoring();
    // Request LED update via event system (debounced)
    this.requestLEDUpdate(LEDStateDependency.INITIALIZATION);
  }

  /**
   * Initialize test mode from system settings
   * This ensures backend knows the current test mode for hardware button validation
   * NOTE: This is only called from constructor. If test mode is already initialized (via setTestMode from UI),
   * this will skip to prevent duplicate initialization.
   */
  private async initializeTestMode(): Promise<void> {
    // Skip if test mode was already initialized (e.g., from UI before constructor finishes)
    if (this.testModeInitialized) {
      return;
    }
    
    try {
      const settings = await this.database.getSystemSettings();
      if (settings && settings.test_mode) {
        const mode = String(settings.test_mode).toLowerCase();
        if (mode === 'reference' || mode === 'sequential') {
          this.testMode = mode as 'reference' | 'sequential';
        } else {
          this.testMode = 'manual';
        }
        this.testModeInitialized = true; // Mark as initialized
        
        // Request LED update after initializing test mode (will be handled by setTestMode if called from UI)
        // Note: If UI hasn't called setTestMode yet, this ensures LEDs are updated
        this.requestLEDUpdate(LEDStateDependency.TEST_MODE_CHANGED);
      } else {
        // No settings available, default to manual and mark as initialized
        this.testMode = 'manual';
        this.testModeInitialized = true;
      }
    } catch (error: any) {
      console.warn('Failed to initialize test mode from settings:', error?.message || error);
      // Default to manual mode if settings can't be loaded
      this.testMode = 'manual';
      this.testModeInitialized = true; // Mark as initialized even on error
    }
  }

  /**
   * Check if START button should be enabled (same logic as UI)
   * Returns true if START button is enabled, false otherwise
   * 
   * CRITICAL: This method performs comprehensive hardware state validation
   * to ensure all hardware components are ready before starting a test.
   */
  private async isStartButtonEnabled(): Promise<boolean> {
    // START button is disabled if test is running
    if (this.runningTest || this.emptyingInProgress) {
      return false;
    }

    // CRITICAL: Disable START button when test is in ERROR state
    // This ensures hardware button respects the same error state as UI
    // User must dismiss all error messages before starting a new test
    if (this.testState === TestState.ERROR) {
      console.log('âš ï¸  START button disabled: Test is in ERROR state. Please dismiss all error messages first.');
      return false;
    }

    // CRITICAL: Comprehensive hardware state validation
    // Check system safety (hardware must be initialized and all components available)
    try {
      const hardwareStatus = await this.hardware.getStatus();
      if (!hardwareStatus || !hardwareStatus.initialized) {
        console.log('âš ï¸  START button disabled: Hardware not initialized');
        return false;
      }

      // Validate GPIO/Buttons/LEDs status (mode-aware check)
      // NOTE: hardwareStatus.gpio contains the appropriate manager based on HARDWARE_MODE:
      //   - EtherCAT mode: EtherCATManager.getStatus() returns { available: boolean, ... }
      //   - UART mode: UARTArduinoManager.getStatus() returns { available: boolean, ... }
      //   - GPIO mode: GPIOManager.getStatus() returns { available: boolean, ... }
      // All managers implement getStatus() with an 'available' field, so this check works for all modes
      if (!hardwareStatus.gpio || !hardwareStatus.gpio.available) {
        // Log mode-specific error message for clarity
        if (IS_ETHERCAT_MODE) {
          console.log('âš ï¸  START button disabled: EtherCAT not available');
        } else if (HARDWARE_MODE === 'uart') {
          console.log('âš ï¸  START button disabled: UART Arduino not available');
        } else {
          console.log('âš ï¸  START button disabled: GPIO not available');
        }
        return false;
      }

      // Validate pressure sensor status
      if (!hardwareStatus.pressureSensor || !hardwareStatus.pressureSensor.available) {
        console.log('âš ï¸  START button disabled: Pressure sensor not available');
        return false;
      }

      // Validate valve controller status
      if (!hardwareStatus.valveController || !hardwareStatus.valveController.available) {
        console.log('âš ï¸  START button disabled: Valve controller not available');
        return false;
      }

      // Additional validation: Check if valve controller can be obtained
      try {
        const valveController = this.hardware.getValveController({ forTest: false });
        if (!valveController) {
          console.log('âš ï¸  START button disabled: Cannot obtain valve controller');
          return false;
        }
      } catch (valveError: any) {
        console.log(`âš ï¸  START button disabled: Valve controller error: ${valveError?.message || valveError}`);
        return false;
      }

      // Log hardware validation success
      if (process.env.NODE_ENV === 'development') {
        console.log('âœ… Hardware state validation passed: GPIO, pressure sensor, and valve controller are available');
      }
    } catch (error: any) {
      console.warn(`âš ï¸  START button disabled: Hardware state check failed: ${error?.message || error}`);
      return false;
    }

    // For reference/sequential modes, check if reference/barcode is available
    // Note: We can't check login state from backend, but startTest will validate it
    // The UI handles login requirement check, so GPIO button will work if user is logged in
    if (this.testMode === 'reference' || this.testMode === 'sequential') {
      if (!this.loadedReferenceId) {
        console.log(`âš ï¸  START button disabled: Reference not loaded in ${this.testMode} mode (loadedReferenceId=${this.loadedReferenceId})`);
        return false;
      }
      
      // For sequential mode, also check if barcode is available
      if (this.testMode === 'sequential' && !this.loadedBarcode) {
        console.log(`âš ï¸  START button disabled: Barcode not loaded in sequential mode (loadedBarcode=${this.loadedBarcode})`);
        return false;
      }
      
      // Log success case for debugging
      console.log(`âœ… START button enabled: Reference loaded in ${this.testMode} mode (referenceId=${this.loadedReferenceId}, barcode=${this.loadedBarcode})`);
    }
    
    return true;
  }

  /**
   * Check if STOP button should be enabled (same logic as UI)
   * Returns true if STOP button is enabled, false otherwise
   * 
   * CRITICAL: Stop button is DISABLED during emptying phase to prevent interruption
   * of the emptying process. This applies to all test modes (reference, sequential, manual).
   */
  private isStopButtonEnabled(): boolean {
    // STOP button is enabled only when test is running, but NOT during emptying
    return this.runningTest && !this.emptyingInProgress;
  }

  /**
   * Initialize button monitoring for start/stop buttons
   * Buttons respect the same conditions as UI buttons for all test modes
   */
  private initializeButtonMonitoring(): void {
    // Delay button monitoring initialization slightly to ensure GPIO is fully ready
    // This is especially important for GPIO library which may need a moment to initialize pins
    // Use retry logic to ensure GPIO is ready
    let retryCount = 0;
    const maxRetries = 5;
    const retryDelay = 500; // 500ms between retries

    const attemptInitialization = async () => {
      try {
        // Check if hardware is available before attempting to start monitoring
        const hardwareStatus = await this.hardware.getStatus().catch(() => null);
        if (!hardwareStatus || !hardwareStatus.initialized) {
          retryCount++;
          const hardwareType = IS_ETHERCAT_MODE ? 'EtherCAT' : (HARDWARE_MODE === 'uart' ? 'UART Arduino' : 'GPIO');
          if (retryCount < maxRetries) {
            console.log(`â³ ${hardwareType} not ready yet, retrying button monitoring initialization (${retryCount}/${maxRetries})...`);
            setTimeout(attemptInitialization, retryDelay);
            return;
          } else {
            if (IS_ETHERCAT_MODE) {
              console.error('âŒ Failed to initialize button monitoring: EtherCAT not available after retries');
            } else if (HARDWARE_MODE === 'uart') {
              console.error('âŒ Failed to initialize button monitoring: UART Arduino not available after retries');
            } else {
              console.error('âŒ Failed to initialize button monitoring: GPIO not available after retries');
            }
            return;
          }
        }

        // Hardware is ready, start button monitoring
        const hardwareType = IS_ETHERCAT_MODE ? 'EtherCAT' : (HARDWARE_MODE === 'uart' ? 'UART Arduino' : 'GPIO');
        console.log(`âœ… ${hardwareType} is ready, starting button monitoring...`);
        
        // Request LED update after hardware is confirmed ready
        this.requestLEDUpdate(LEDStateDependency.HARDWARE_READY);
        
        this.hardware.startButtonMonitoring(
          async () => {
            // ====================================================================
            // HARDWARE START BUTTON HANDLER
            // ====================================================================
            // CRITICAL: Hardware button uses the same enable logic as the UI button and LEDs.
            // When the start button is enabled on the main page, both UI and hardware buttons work.
            // The button is enabled when: isOnMainPage && !uiStartButtonDisabled && hardwareCanStart
            // ====================================================================
            
            // Check if user is on main page (required for button to work)
            if (!this.isOnMainPage) {
              console.log('GPIO START button: Ignored - user is not on main page');
              return;
            }

            // CRITICAL: If UI start button is disabled, hardware button should not work
            // UI button is disabled when: login required, errors present, test running, etc.
            if (this.uiStartButtonDisabled) {
              console.log('GPIO START button: Ignored - UI start button is disabled');
              return;
            }

            // CRITICAL: Check if hardware/backend allows start (same check as LED logic)
            // This ensures hardware button works only when the green LED is ON
            // hardwareCanStart checks: hardware initialized, not running, not in error state, 
            // reference loaded (for ref/seq modes), barcode loaded (for seq mode), etc.
            const hardwareCanStart = await this.isStartButtonEnabled();
            if (!hardwareCanStart) {
              console.log('GPIO START button: Ignored - hardware/backend does not allow start');
              return;
            }

            // Determine current test mode and prepare start parameters
            const testMode = this.testMode || 'manual';
            console.log(`ðŸ”˜ GPIO START button: Processing start request [test mode: ${testMode}]`);

            try {
              // Prepare start parameters based on current mode
              // Use current logged-in user info if available, same as UI tests
              const startParams: any = {
                mode: testMode,
                operator_username: this.currentUserName || 'operator',
                operator_id: this.currentUserId || 'N/A',
              };

              // For reference/sequential modes, use loaded reference/barcode if available
              // These are already validated by UI, so we can trust they exist if UI button is enabled
              if (testMode === 'reference' || testMode === 'sequential') {
                if (this.loadedReferenceId) {
                  startParams.reference_id = this.loadedReferenceId;
                }
                if (this.loadedBarcode) {
                  startParams.barcode = this.loadedBarcode;
                }
                if (this.loadedCounter !== null) {
                  startParams.counter_value = this.loadedCounter;
                }
              }

              const result = await this.startTest(startParams);
              
              if (result) {
                console.log(`âœ… GPIO START button: Test started successfully [test mode: ${testMode}]`);
                this.updateStatus('Test started from GPIO button', true);
                // Request LED update to reflect new test state
                this.requestLEDUpdate(LEDStateDependency.TEST_START);
              } else {
                console.log(`âš ï¸  GPIO START button: startTest() returned false [test mode: ${testMode}]`);
                this.updateStatus(`GPIO START button: Test start returned false [${testMode} mode]`, true);
                // Request LED update to ensure they reflect that test didn't start
                this.requestLEDUpdate(LEDStateDependency.TEST_START);
              }
            } catch (error: any) {
              console.error(`âŒ GPIO START button: Error starting test [test mode: ${testMode}]:`, error);
              const errorMessage = error?.message || 'Unknown error';
              this.updateStatus(`GPIO START button failed [${testMode} mode]: ${errorMessage}`, true);
              // Request LED update to ensure they reflect error state
              this.requestLEDUpdate(LEDStateDependency.TEST_START);
            }
          },
          async () => {
            // ====================================================================
            // HARDWARE STOP BUTTON HANDLER
            // ====================================================================
            // CRITICAL: Hardware button uses the same enable logic as the UI button and LEDs.
            // When the stop button is enabled on the main page, both UI and hardware buttons work.
            // The button is enabled when: isOnMainPage && isStopButtonEnabled()
            // isStopButtonEnabled() returns: runningTest && !emptyingInProgress
            // ====================================================================
            
            // Check if user is on main page (required for button to work)
            if (!this.isOnMainPage) {
              console.log('GPIO STOP button: Ignored - user is not on main page');
              return;
            }

            // CRITICAL: Check if STOP button is enabled (same logic as UI and LED)
            // Stop button is enabled when test is running AND not during emptying phase
            // This ensures hardware button works only when the red LED is ON
            const canStop = this.isStopButtonEnabled();
            if (!canStop) {
              console.log('GPIO STOP button: Ignored - stop button is disabled (test not running or in emptying phase)');
              return;
            }

            // Determine current test mode for logging
            const testMode = this.testMode || 'manual';
            console.log(`ðŸ”˜ GPIO STOP button: Processing stop request (test mode: ${testMode})`);

            try {
              const result = await this.stopTest();
              
              if (result) {
                // Test stopped successfully
                console.log(`âœ… GPIO STOP button: Test stopped successfully (test mode: ${testMode})`);
                // Clear any error status since stop was successful
                this.updateStatus('', false);
                // Request LED update to reflect new test state
                this.requestLEDUpdate(LEDStateDependency.TEST_STOP);
              } else {
                // No test was running - this shouldn't happen if canStop was true, but handle gracefully
                console.log(`âš ï¸  GPIO STOP button: stopTest() returned false, but canStop was true (test mode: ${testMode})`);
                this.updateStatus('', false);
                // Request LED update to ensure they reflect current state
                this.requestLEDUpdate(LEDStateDependency.TEST_STOP);
              }
            } catch (error: any) {
              console.error(`âŒ GPIO STOP button: Error stopping test (test mode: ${testMode}):`, error);
              const errorMessage = error?.message || 'Unknown error';
              this.updateStatus(`GPIO STOP button failed: ${errorMessage}`, true);
              // Request LED update to ensure they reflect error state
              this.requestLEDUpdate(LEDStateDependency.TEST_STOP);
            }
          }
        );
      } catch (error: any) {
        retryCount++;
        if (retryCount < maxRetries) {
          console.warn(`âš ï¸  Button monitoring initialization failed, retrying (${retryCount}/${maxRetries}):`, error?.message || error);
          setTimeout(attemptInitialization, retryDelay);
        } else {
          console.error('âŒ Failed to initialize button monitoring after retries:', error);
        }
      }
    };

    // Start first attempt after initial delay
    setTimeout(attemptInitialization, retryDelay);
  }

  /**
   * Update LEDs based on current test state
   * LEDs reflect button states:
   * - Green LED: ON when START button is enabled (test can be started)
   * - Red LED: ON when STOP button is enabled (test is running, can be stopped)
   */
  /**
   * Set whether user is on main page
   * This affects LED state - start button LED should be OFF when not on main page
   */
  setCurrentPage(isMainPage: boolean): void {
    // State change guard: skip update if page state hasn't changed
    if (this.isOnMainPage === isMainPage) {
      return; // No change, skip update
    }
    
    this.isOnMainPage = isMainPage;
    // Request LED update when page changes
    this.requestLEDUpdate(LEDStateDependency.PAGE_CHANGED);
  }

  /**
   * Set whether UI start button is disabled
   * This ensures the green LED is OFF when the UI start button is disabled
   * (e.g., when login is required, errors are present, etc.)
   */
  setUIStartButtonDisabled(disabled: boolean): void {
    // State change guard: skip update if button state hasn't changed
    if (this.uiStartButtonDisabled === disabled) {
      return; // No change, skip update
    }
    
    this.uiStartButtonDisabled = disabled;
    // Request LED update when button state changes
    this.requestLEDUpdate(LEDStateDependency.UI_BUTTON_STATE_CHANGED);
  }

  /**
   * Set loaded reference state (called from UI when reference is loaded)
   * This allows hardware button to check if reference is loaded before enabling start
   */
  setLoadedReference(referenceId: string | null, barcode: string | null = null, counter: number | null = null): void {
    // State change guard: skip update if reference state hasn't changed
    if (this.loadedReferenceId === referenceId && 
        this.loadedBarcode === barcode && 
        this.loadedCounter === counter) {
      return; // No change, skip update
    }
    
    console.log(`[TestManager] Setting loaded reference: referenceId=${referenceId}, barcode=${barcode}, counter=${counter}, currentTestMode=${this.testMode}`);
    this.loadedReferenceId = referenceId;
    this.loadedBarcode = barcode;
    this.loadedCounter = counter;
    
    // CRITICAL: When reference is loaded in reference/sequential mode, request LED update
    // The debouncing system will handle timing, and the UI button state will be synchronized
    // Note: Delayed setTimeout calls removed - debouncing handles rapid updates
    this.requestLEDUpdate(LEDStateDependency.REFERENCE_STATE_CHANGED);
  }

  /**
   * Clear loaded reference state (called from UI when reference is cleared)
   */
  clearLoadedReference(): void {
    // State change guard: skip update if reference state is already cleared
    if (this.loadedReferenceId === null && 
        this.loadedBarcode === null && 
        this.loadedCounter === null) {
      return; // Already cleared, skip update
    }
    
    this.loadedReferenceId = null;
    this.loadedBarcode = null;
    this.loadedCounter = null;
    // Request LED update when reference state changes
    this.requestLEDUpdate(LEDStateDependency.REFERENCE_STATE_CHANGED);
  }

  /**
   * Set current test mode (called from UI when test mode changes)
   * This allows hardware button to know which mode is active for validation
   * CRITICAL: This marks test mode as initialized to prevent duplicate initialization from constructor
   */
  setTestMode(mode: 'manual' | 'reference' | 'sequential'): void {
    // State change guard: only update if mode actually changed
    if (this.testMode === mode && this.testModeInitialized) {
      return; // Skip if no change and already initialized
    }
    
    const previousMode = this.testMode;
    this.testMode = mode;
    this.testModeInitialized = true; // Mark as initialized (prevents constructor initializeTestMode from overriding)
    
    // Only log if mode actually changed
    if (previousMode !== mode) {
      console.log(`[TestManager] Setting test mode: ${mode}, currentLoadedReference=${this.loadedReferenceId}`);
      
      // Request LED update when test mode changes
      this.requestLEDUpdate(LEDStateDependency.TEST_MODE_CHANGED);
    }
  }

  /**
   * Request LED update (event-driven with debouncing)
   * Adds dependency to queue and schedules debounced update
   * This coalesces rapid sequential calls into a single update
   */
  private requestLEDUpdate(dependency: LEDStateDependency): void {
    this.ledUpdateEventQueue.add(dependency);
    
    // Clear existing timer
    if (this.ledUpdateDebounceTimer) {
      clearTimeout(this.ledUpdateDebounceTimer);
    }
    
    // Schedule debounced update
    this.ledUpdateDebounceTimer = setTimeout(() => {
      this.processLEDUpdate();
    }, this.LED_UPDATE_DEBOUNCE_MS);
  }
  
  /**
   * Process accumulated LED update requests
   * Called after debounce window expires
   */
  private async processLEDUpdate(): Promise<void> {
    // Clear timer
    this.ledUpdateDebounceTimer = null;
    
    // Get all dependencies that changed
    const dependencies = Array.from(this.ledUpdateEventQueue);
    this.ledUpdateEventQueue.clear();
    
    try {
      await this.updateLEDsImmediate();
      
      // Log update reason (for debugging)
      if (process.env.NODE_ENV === 'development') {
        console.log(`[TestManager] LED update processed (dependencies: ${dependencies.join(', ')})`);
      }
    } catch (error: any) {
      console.error('Error updating LEDs:', error);
    }
  }
  
  /**
   * Update status LEDs based on button states (actual implementation)
   * Green LED = START button enabled (same logic as UI and hardware button)
   * Red LED = STOP button enabled (same logic as UI and hardware button)
   * 
   * CRITICAL: This method uses isStartButtonEnabled() directly to ensure perfect synchronization
   * between UI, hardware buttons, and LEDs. The green LED will be ON when START button is enabled,
   * and OFF when START button is disabled (including when errors are present).
   * 
   * CRITICAL: LED state logic is UNIFIED for all test modes (manual/reference/sequential).
   * The formula is identical for all modes - mode-specific validation is handled internally by isStartButtonEnabled().
   */
  private async updateLEDsImmediate(): Promise<void> {
    // CRITICAL: Green LED must be ON only when BOTH conditions are met:
    // 1. UI START button is enabled (not disabled)
    // 2. Hardware/backend allows start (isStartButtonEnabled returns true)
    // This ensures perfect synchronization between UI, hardware buttons, and LED
    
    // Get backend/hardware capability to start test
    // This checks: hardware initialized, not running, not in error state, reference loaded (for ref/seq modes), etc.
    const hardwareCanStart = await this.isStartButtonEnabled();
    
    // CRITICAL: LED is ON only when ALL of these are true:
    // - On main page (user can see and use buttons)
    // - UI button is enabled (not disabled by frontend - login, errors, etc.)
    // - Hardware/backend allows start (hardwareCanStart - includes reference/barcode checks)
    // This applies to ALL test modes (manual, reference, sequential) for consistency
    const finalStartEnabled = this.isOnMainPage && !this.uiStartButtonDisabled && hardwareCanStart;
    
    // Use the same logic as isStopButtonEnabled() for consistency
    // Red LED reflects when STOP button is enabled: test running AND not during emptying
    // This matches the UI STOP button behavior exactly
    const stopEnabled = this.isStopButtonEnabled();
    
    // Log LED update for debugging (especially important for reference/sequential modes)
    if (this.testMode === 'reference' || this.testMode === 'sequential') {
      console.log(`[TestManager] updateLEDs: testMode=${this.testMode}, loadedReferenceId=${this.loadedReferenceId}, loadedBarcode=${this.loadedBarcode}, hardwareCanStart=${hardwareCanStart}, isOnMainPage=${this.isOnMainPage}, uiStartButtonDisabled=${this.uiStartButtonDisabled}, finalStartEnabled=${finalStartEnabled}, stopEnabled=${stopEnabled}`);
    } else if (process.env.NODE_ENV === 'development') {
      // Log in manual mode only in dev for debugging
      console.log(`[TestManager] updateLEDs: testMode=${this.testMode}, hardwareCanStart=${hardwareCanStart}, isOnMainPage=${this.isOnMainPage}, uiStartButtonDisabled=${this.uiStartButtonDisabled}, finalStartEnabled=${finalStartEnabled}, stopEnabled=${stopEnabled}`);
    }
    
    // Update LEDs to reflect button states - synchronized with UI button
    // Green LED ON = START button enabled in UI AND hardware can start
    // Green LED OFF = START button disabled in UI OR hardware cannot start
    // Red LED ON = STOP button enabled (test running, not emptying)
    // Red LED OFF = STOP button disabled (no test running OR during emptying)
    this.hardware.updateStatusLEDs(finalStartEnabled, stopEnabled);
  }

  /**
   * Set test state and update LEDs
   * Also triggers status broadcast to update UI immediately
   */
  private setTestState(newState: TestState): void {
    // State change guard: skip update if state hasn't changed
    if (this.testState === newState) {
      return; // No change, skip update
    }
    
    const previousState = this.testState;
    this.testState = newState;
    
    // Request LED update when test state changes
    this.requestLEDUpdate(LEDStateDependency.TEST_STATE_CHANGED);
    
    // Force status broadcast for critical state changes to update UI immediately
    // This ensures UI buttons update when hardware buttons trigger state changes
    if (newState !== previousState) {
      this.forceStatusBroadcast();
    }
  }

  /**
   * Normalize error message for comparison (same logic as frontend)
   * This prevents treating "Fill timeout: Chambers 2 failed" and "Fill phase error: Fill timeout exceeded (30s) for chambers: 2" as different
   */
  private normalizeError(error: string): string {
    if (!error || typeof error !== 'string') return '';
    const lower = error.toLowerCase();
    
    // Normalize fill timeout errors
    if (lower.includes('fill') && lower.includes('timeout')) {
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/);
      const chamber = chamberMatch ? chamberMatch[1] : '';
      return `fill_timeout_${chamber}`;
    }
    
    // Normalize regulation timeout errors
    if (lower.includes('regulation') && lower.includes('timeout')) {
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/);
      const chamber = chamberMatch ? chamberMatch[1] : '';
      return `regulation_timeout_${chamber}`;
    }
    
    // Normalize emptying timeout errors
    if (lower.includes('emptying') && lower.includes('timeout')) {
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/);
      const chamber = chamberMatch ? chamberMatch[1] : '';
      return `emptying_timeout_${chamber}`;
    }
    
    // Normalize stability errors
    if (lower.includes('stability')) {
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/);
      const chamber = chamberMatch ? chamberMatch[1] : '';
      return `stability_${chamber}`;
    }
    
    // Normalize pressure below threshold errors
    if (lower.includes('pressure') && lower.includes('below')) {
      const chamberMatch = lower.match(/chamber[s]?[:\s]+(\d+)/) || lower.match(/chambers?[:\s]+(\d+)/);
      const chamber = chamberMatch ? chamberMatch[1] : '';
      return `pressure_below_${chamber}`;
    }
    
    // For other errors, use a hash of the normalized message
    return error.toLowerCase().replace(/\s+/g, '_').replace(/[^\w_]/g, '');
  }

  /**
   * Clear error state and reset to IDLE
   * Called when all errors are dismissed in the UI
   * This ensures the green LED turns ON when errors are cleared
   * CRITICAL: Always resets to IDLE when called, unless test is actively running
   */
  clearErrorState(): void {
    // Only reset to IDLE if test is not actively running
    // This prevents interrupting an active test, but clears error state when test is stopped
    if (!this.runningTest && !this.emptyingInProgress) {
      const previousState = this.testState;
      console.log(`âœ… Clearing error state: resetting from ${previousState} to IDLE`);
      this.setTestState(TestState.IDLE);
      
      // Clear any error-related status messages
      this.currentStatusMessage = '';
      
      // CRITICAL: Reset all chambers to idle state with pressure at 0
      // This ensures gauges display 0 when transitioning from ERROR to IDLE
      const allChambers = this.chamberStates.map((_, idx) => idx);
      this.resetChambersToIdle(allChambers);
      
      // Clear last broadcasted status message if it was an error
      if (this.lastBroadcastedStatusMessage) {
        const lowerStatus = this.lastBroadcastedStatusMessage.toLowerCase();
        if (lowerStatus.includes('error') || lowerStatus.includes('timeout') || lowerStatus.includes('failed')) {
          const normalizedError = this.normalizeError(this.lastBroadcastedStatusMessage);
          this.dismissedErrors.add(normalizedError);
          this.lastBroadcastedStatusMessage = '';
        }
      }
      
      // Clear last broadcasted failure reasons
      this.lastBroadcastedFailureReasons.clear();
      
      // Force status broadcast to update UI with cleared errors
      this.forceStatusBroadcast();
    } else if (process.env.NODE_ENV === 'development') {
      console.log('âš ï¸  Cannot clear error state: test is running or emptying in progress');
    }
  }

  setCallbacks(
    statusCallback?: (state: TestState, message: string) => void,
    progressCallback?: (current: number, total: number, info?: any) => void,
    resultCallback?: (overall: boolean, chambers: ChamberResultSummary[]) => void,
  ) {
    this.statusCallback = statusCallback ?? null;
    this.progressCallback = progressCallback ?? null;
    this.resultCallback = resultCallback ?? null;
  }

  enableFastMode(enabled: boolean) {
    this.fastModeEnabled = enabled;
    // Fast mode uses reduced timeouts, but still respects config/settings
    // We'll apply fast mode multipliers in prepareTestConfiguration
  }

  /**
   * Set the current logged-in user
   * This ensures GPIO button tests use the same user info as UI tests
   */
  setCurrentUser(userId: string | null, username: string | null): void {
    this.currentUserId = userId;
    this.currentUserName = username;
  }

  /**
   * Reload test phase configuration from settings
   * This method should be called when settings are updated to ensure TestManager
   * uses the latest test phase configuration (timeouts, thresholds, etc.)
   * 
   * @param force - If true, reload even if test is running (use with caution)
   */
  async reloadTestPhaseConfiguration(force: boolean = false): Promise<void> {
    // Don't reload during an active test unless forced
    if (this.runningTest && !force) {
      console.log('âš ï¸  Settings update detected, but test is running. Configuration will be reloaded after test completes.');
      return;
    }

    try {
      console.log('ðŸ”„ Reloading test phase configuration from settings...');
      await this.loadTimeoutsFromSettings();
      console.log('âœ… Test phase configuration reloaded successfully');
      console.log(`   - Fill timeout: ${this.fillTimeout}s`);
      console.log(`   - Regulation timeout: ${this.regulationTimeout}s`);
      console.log(`   - Stabilization duration: ${this.stabilizationDuration}s`);
      console.log(`   - Emptying duration: ${this.emptyingDuration}s`);
      console.log(`   - Stability variation threshold: ${this.stabilityVariationThreshold} mbar`);
      console.log(`   - Regulation tolerance: ${this.regulationTolerance} mbar`);
      console.log(`   - Test duration: ${this.testDuration}s`);
      console.log(`   - Valve timing - Fill inlet: ${this.valveTimingFillInletMs}ms`);
      console.log(`   - Valve timing - Regulation Level 1: ${this.valveTimingRegulationLevel1Ms}ms (threshold: >${this.valveTimingErrorThresholdLevel1} mbar)`);
      console.log(`   - Valve timing - Regulation Level 2: ${this.valveTimingRegulationLevel2Ms}ms (threshold: >${this.valveTimingErrorThresholdLevel2} mbar)`);
      console.log(`   - Valve timing - Regulation Level 3: ${this.valveTimingRegulationLevel3Ms}ms (threshold: <=${this.valveTimingErrorThresholdLevel2} mbar)`);
    } catch (error) {
      console.error('âŒ Error reloading test phase configuration:', error);
    }
  }

  /**
   * Load timeouts from settings or use defaults from config
   * Returns the systemSettings object for reuse in prepareTestConfiguration
   */
  private async loadTimeoutsFromSettings(): Promise<any> {
    try {
      const systemSettings = await this.database.getSystemSettings().catch(() => ({}));
      const defaultTimeouts = loadTestTimeoutsConfig();
      
      // Use settings if available, otherwise use config defaults
      this.fillTimeout = systemSettings.filling_timeout ?? defaultTimeouts.filling_timeout;
      this.regulationTimeout = systemSettings.regulation_timeout ?? defaultTimeouts.regulation_timeout;
      this.emptyingDuration = systemSettings.emptying_timeout ?? defaultTimeouts.emptying_timeout;
      this.stabilityVariationThreshold = systemSettings.stability_variation_threshold ?? defaultTimeouts.stability_variation_threshold;
      this.regulationTolerance = systemSettings.regulation_tolerance ?? defaultTimeouts.regulation_tolerance;
      
      // Load stabilization duration from settings (if available), otherwise use default
      // Default stabilization duration is 20 seconds (or 16 in fast mode)
      // Note: stabilization_duration is for the phase duration, stabilization_timeout is for error timeout
      const defaultStabilizationDuration = this.fastModeEnabled ? 16 : 20;
      this.stabilizationDuration = systemSettings.stabilization_duration ?? defaultStabilizationDuration;
      
      // Load test duration from settings (if available), otherwise keep current value
      // This will be overridden in prepareTestConfiguration if params/reference provide it
      if (typeof systemSettings.test_duration === 'number') {
        this.testDuration = systemSettings.test_duration;
      }
      
      // Load valve timing settings from settings (if available), otherwise use defaults
      this.valveTimingFillInletMs = systemSettings.valve_timing_fill_inlet_ms ?? 500;
      this.valveTimingRegulationLevel1Ms = systemSettings.valve_timing_regulation_level1_ms ?? 150;
      this.valveTimingRegulationLevel2Ms = systemSettings.valve_timing_regulation_level2_ms ?? 100;
      this.valveTimingRegulationLevel3Ms = systemSettings.valve_timing_regulation_level3_ms ?? 50;
      // Load error magnitude thresholds from settings (if available), otherwise use defaults
      this.valveTimingErrorThresholdLevel1 = systemSettings.valve_timing_error_threshold_level1 ?? 10;
      this.valveTimingErrorThresholdLevel2 = systemSettings.valve_timing_error_threshold_level2 ?? 5;
      
      // Apply fast mode adjustments if enabled
      if (this.fastModeEnabled) {
        this.fillTimeout = Math.max(1, Math.floor(this.fillTimeout * 0.83)); // ~42s from 50s
        this.regulationTimeout = Math.max(1, Math.floor(this.regulationTimeout * 0.83)); // ~25s from 30s
        this.emptyingDuration = Math.max(1, Math.floor(this.emptyingDuration * 0.8)); // ~12s from 15s
        this.stabilizationDuration = Math.max(1, Math.floor(this.stabilizationDuration * 0.8)); // ~16s from 20s (80% of base)
      }
      
      // Return systemSettings for reuse
      return systemSettings;
    } catch (error) {
      console.warn('Error loading timeouts from settings, using defaults:', error);
      this.loadDefaultTimeouts();
      if (this.fastModeEnabled) {
        this.fillTimeout = 42; // 83% of 50
        this.regulationTimeout = 25; // 83% of 30
        this.emptyingDuration = 12; // 80% of 15
        this.stabilizationDuration = 16; // 80% of 20
      } else {
        this.stabilizationDuration = 20;
      }
      return {};
    }
  }

  async startTest(params: any): Promise<boolean> {
    if (this.runningTest) {
      throw new Error('Test is already running');
    }

    // CRITICAL: Comprehensive hardware state validation before starting test
    // This ensures all hardware components are ready and prevents test failures
    try {
      const hardwareStatus = await this.hardware.getStatus();
      if (!hardwareStatus || !hardwareStatus.initialized) {
        throw new Error('Hardware not initialized. Cannot start test.');
      }

      // Validate GPIO status
      if (!hardwareStatus.gpio || !hardwareStatus.gpio.available) {
        throw new Error('GPIO not available. Cannot start test.');
      }

      // Validate pressure sensor status
      if (!hardwareStatus.pressureSensor || !hardwareStatus.pressureSensor.available) {
        throw new Error('Pressure sensor not available. Cannot start test.');
      }

      // Validate valve controller status
      if (!hardwareStatus.valveController || !hardwareStatus.valveController.available) {
        throw new Error('Valve controller not available. Cannot start test.');
      }

      // Additional validation: Verify valve controller can be obtained
      const valveController = this.hardware.getValveController({ forTest: false });
      if (!valveController) {
        throw new Error('Cannot obtain valve controller. Cannot start test.');
      }

      console.log('âœ… Hardware state validation passed before test start');
    } catch (hardwareError: any) {
      const errorMessage = hardwareError?.message || 'Hardware state validation failed';
      console.error(`âŒ Hardware state validation failed: ${errorMessage}`);
      this.setTestState(TestState.ERROR);
      this.updateStatus(`Hardware error: ${errorMessage}`, true);
      throw new Error(errorMessage);
    }

    // For reference/sequential modes, validate reference and barcode before starting
    const mode = String(params?.mode ?? params?.testMode ?? this.testMode).toLowerCase();
    if (mode === 'reference' || mode === 'sequential') {
      const refId = params?.reference_id ?? params?.referenceId ?? params?.reference ?? this.loadedReferenceId;
      if (!refId) {
        const errorMsg = `${mode === 'reference' ? 'Reference' : 'Sequential'} mode requires a reference identifier`;
        console.error(`âŒ ${errorMsg}`);
        this.setTestState(TestState.ERROR);
        this.updateStatus(`Error: ${errorMsg}`, true);
        throw new Error(errorMsg);
      }

      // For sequential mode, also validate barcode
      if (mode === 'sequential') {
        const barcode = params?.barcode ?? this.loadedBarcode;
        if (!barcode) {
          const errorMsg = 'Sequential mode requires a barcode to be scanned';
          console.error(`âŒ ${errorMsg}`);
          this.setTestState(TestState.ERROR);
          this.updateStatus(`Error: ${errorMsg}`, true);
          throw new Error(errorMsg);
        }
      }
    }

    this.setTestState(TestState.FILLING);
    this.startTime = Date.now();
    this.runningTest = true;
    this.databaseSaveCompleted = false;
    this.wasStopped = false; // Reset stopped flag when starting new test
    this.deepCorrectionPerformed = false; // Reset deep correction flag when starting new test
    this.currentTestId = null; // Reset test ID for new test
    // Request LED update to reflect new running state
    this.requestLEDUpdate(LEDStateDependency.TEST_START);
    // Force immediate status broadcast to update UI
    this.forceStatusBroadcast();

    try {
      await this.prepareTestConfiguration(params ?? {});

    this.stopRequested = false;
    this.emptyingInProgress = false;
    
    // CRITICAL: Clear dismissed errors when starting a new test
    // This allows the same error to be shown again if it occurs in a new test context
    this.dismissedErrors.clear();
    this.lastBroadcastedFailureReasons.clear();
    this.lastBroadcastedStatusMessage = '';
    if (process.env.NODE_ENV === 'development') {
      console.log('[TestManager] Cleared dismissed errors set - new test context allows errors to be shown again');
    }
      
    console.log('âœ“ Using REAL hardware for test');
    
    this.valveController = this.hardware.getValveController();

      // CRITICAL: Create test run placeholder at test start to enable error linking during execution
      // This ensures errors saved during test execution will have test_id
      try {
        const operatorId = this.currentUserId || 'N/A';
        const testRunId = await this.database.createTestRunPlaceholder({
          operator_id: operatorId,
          operator_username: this.currentUserName || null,
          test_mode: this.testMode,
          reference_barcode: (this.testMode === 'reference' || this.testMode === 'sequential') ? this.currentReference : null,
          barcode: this.testMode === 'sequential' ? this.currentBarcode : null,
          counter_value: this.testMode === 'sequential' ? this.currentCounter : null,
          counter_override: this.currentOverride,
          override_reason: this.currentOverrideReason,
        });
        this.currentTestId = testRunId;
        console.log(`[startTest] Test run placeholder created with ID: ${testRunId} - errors will be linked during execution`);
      } catch (placeholderError) {
        // Log error but don't fail test - we can still save results at end
        console.error('[startTest] Failed to create test run placeholder:', placeholderError);
        console.warn('[startTest] Errors during test execution may not be linked to test result');
        // Continue with test - results will be saved at end
      }

      const workflowPromise = this.runTestWorkflow()
        .then((result) => {
          if (!this.stopRequested && this.testState !== TestState.ERROR) {
            this.setTestState(TestState.IDLE);
          }
          return result;
        })
        .catch((error) => {
          if (error instanceof StopTestError) {
            // CRITICAL: Clear all chamber failureReasons when test is stopped
            // This prevents errors from being extracted and displayed in frontend
            for (let i = 0; i < this.chamberStates.length; i++) {
              const state = this.chamberStates[i];
              if (state) {
                state.failureReason = null;
              }
            }
            // Clear status message - test was stopped, no error to show
            this.updateStatus('', false);
            this.setTestState(TestState.IDLE);
            return false;
          }

          console.error('Error during test execution:', error);
          this.setTestState(TestState.ERROR);
          return false;
        })
        .finally(() => {
          this.runningTest = false;
          this.emptyingInProgress = false;
          this.stopRequested = false;
          this.testPromise = null;
          // Defensive: Request LED update after test execution state changes
          // (Usually handled by setTestState, but ensure LED reflects final state)
          this.requestLEDUpdate(LEDStateDependency.TEST_EXECUTION_CHANGED);
          // Reload test phase configuration from settings in case they changed during the test
          this.reloadTestPhaseConfiguration().catch((error: any) => {
            console.error('Error reloading test phase configuration after test completion:', error);
          });
          // Request LED update to reflect test completion
          this.requestLEDUpdate(LEDStateDependency.TEST_COMPLETE);
          // Force immediate status broadcast to update UI
          this.forceStatusBroadcast();
        });

      this.testPromise = workflowPromise;
      return true;
    } catch (error) {
      this.runningTest = false;
      this.emptyingInProgress = false;
      this.stopRequested = false;
      this.testState = TestState.IDLE;
      await this.initializeChambers();
      // Request LED update to reflect stopped state
      this.requestLEDUpdate(LEDStateDependency.TEST_STOP);
      throw error;
    }
  }

  async stopTest(): Promise<boolean> {
    // Determine current test mode for logging
    const testMode = this.testMode || 'manual';
    
    if (!this.runningTest && !this.emptyingInProgress) {
      if (this.testState !== TestState.IDLE) {
        this.testState = TestState.IDLE;
        await this.initializeChambers();
      }
      console.log(`âš ï¸  stopTest() called but no test is running (test mode: ${testMode})`);
      return false;
    }

    console.log(`ðŸ›‘ Stopping test (test mode: ${testMode}, runningTest: ${this.runningTest}, emptyingInProgress: ${this.emptyingInProgress})`);

    this.stopRequested = true;
    this.wasStopped = true; // Mark that test was stopped (persistent flag)
    
    // CRITICAL: In reference mode, clear reference state when test stops
    // This ensures the user must scan a new reference before starting the next test
    // Sequential mode preserves reference state for immediate reuse
    if (testMode === 'reference') {
      // Clear reference state in reference mode - user must scan new reference
      this.currentReference = null;
      this.loadedReferenceId = null;
      this.loadedBarcode = null;
      this.currentBarcode = null;
      this.currentCounter = null;
      this.loadedCounter = null;
      console.log(`â„¹ï¸  Cleared reference state in reference mode - waiting for new reference scan`);
    } else if (testMode === 'sequential') {
      // Preserve reference state in sequential mode for immediate reuse
      console.log(`â„¹ï¸  Preserving reference state for sequential mode: referenceId=${this.loadedReferenceId}, barcode=${this.loadedBarcode}`);
    }
    
    // Clear status message - stopping is a normal action, not an error
    this.updateStatus('', false);
    // Force immediate status broadcast to update UI
    this.forceStatusBroadcast();

    // Wait for test workflow to complete (it will detect stopRequested and throw StopTestError)
    if (this.testPromise) {
      try {
        await this.testPromise;
      } catch (error) {
        if (!(error instanceof StopTestError)) {
          console.error(`Error while stopping test (test mode: ${testMode}):`, error);
        } else {
          console.log(`âœ… Test workflow stopped successfully (test mode: ${testMode})`);
        }
      }
    }

    // CRITICAL: Delete test run placeholder if test was stopped
    // Stopped tests should not be recorded in database
    if (this.currentTestId) {
      try {
        await this.database.deleteTestRun(this.currentTestId);
        console.log(`[stopTest] Deleted test run placeholder ${this.currentTestId} - test was stopped by user`);
        this.currentTestId = null;
      } catch (deleteError) {
        console.warn('[stopTest] Failed to delete test run placeholder:', deleteError);
      }
    }

    // CRITICAL: Reset test state flags in correct order
    // First reset running flags, then state, to prevent race conditions
    this.runningTest = false;
    this.emptyingInProgress = false;
    this.stopRequested = false;
    this.testState = TestState.IDLE;
    
    // CRITICAL: Clear all chamber failureReasons when test is stopped
    // This prevents errors from being extracted and displayed in frontend
    // This applies to all test modes (manual, reference, sequential)
    for (let i = 0; i < this.chamberStates.length; i++) {
      const state = this.chamberStates[i];
      if (state) {
        state.failureReason = null;
        state.result = null;
        // Reset chamber phase to IDLE
        state.phase = ChamberPhase.IDLE;
        state.test_complete = false;
        state.testComplete = false;
      }
    }
    
    // Reinitialize chambers to clean state
    await this.initializeChambers();
    
    // CRITICAL: In reference mode, reference state is cleared - user must scan new reference
    // In sequential mode, reference state is preserved for immediate reuse
    if (testMode === 'reference') {
      if (this.loadedReferenceId) {
        console.warn(`âš ï¸  Reference state still exists after stop in reference mode - this should have been cleared`);
      } else {
        console.log(`âœ… Reference state cleared in reference mode - waiting for new reference scan`);
      }
    } else if (testMode === 'sequential') {
      if (this.loadedReferenceId) {
        console.log(`âœ… Reference state preserved after stop: referenceId=${this.loadedReferenceId}, barcode=${this.loadedBarcode}`);
      } else {
        console.warn(`âš ï¸  Reference state lost after stop in sequential mode - user will need to reload reference`);
      }
    }
    
    // Request LED update to reflect stopped state
    this.requestLEDUpdate(LEDStateDependency.TEST_STOP);
    
    // Force immediate status broadcast to update UI with cleared failureReasons
    this.forceStatusBroadcast();
    
    console.log(`âœ… Test stopped successfully (test mode: ${testMode})`);
    return true;
  }

  async getStatus(): Promise<TestStatus> {
    const elapsedSec = this.startTime > 0 ? Math.floor((Date.now() - this.startTime) / 1000) : 0;
    
    // Only update pressure readings when NOT in a test (during test, pressure is updated in phase loops)
    // This ensures we don't interfere with test phase pressure readings
    if (!this.runningTest && !this.emptyingInProgress) {
      this.updatePressureReadings();
    }

    // CRITICAL: Update LEDs when status is requested, but ONLY when test is NOT running
    // During test execution, LED state is fixed (green OFF, red ON), so no need to update
    // This prevents excessive LED update commands during status broadcasts (every 50-500ms)
    // LED updates during test are handled by setTestState() when test starts/stops
    if (!this.runningTest && !this.emptyingInProgress) {
      // Update LEDs when status is requested to ensure they match UI button state
      // This ensures the green LED is ON when START button is enabled, OFF when disabled
      // Status requests can come from frontend when error state changes, so request LED update
      // This provides real-time synchronization between UI button state and hardware LED state
      this.requestLEDUpdate(LEDStateDependency.STATUS_REQUEST);
    }

    // Get RTC time for timestamp
    const { getCurrentTimeISO } = require('../utils/TimeUtils');
    const rtcTimestamp = await getCurrentTimeISO();

    // Filter chambers to only include configured ones (chamberStates is already initialized with correct count)
    return {
      test_state: this.testState,
      elapsed_sec: elapsedSec,
      chambers: this.chamberStates
        .filter((ch, idx) => idx < CHAMBER_COUNT)
        .map((ch) => ({ ...ch })),
      timestamp: rtcTimestamp,
      status_message: this.currentStatusMessage || undefined,
    };
  }

  isTestRunning(): boolean {
    return this.runningTest || this.emptyingInProgress;
  }

  startStatusBroadcast(ipcBridge: IPCBridge) {
    if (this.statusBroadcastInterval) {
      return;
    }

    this.ipcBridge = ipcBridge;
    this.lastBroadcastTime = Date.now();

    // Adaptive broadcast interval: faster during active phases, slower when idle
    const getBroadcastInterval = (): number => {
      if (this.isTestRunning()) {
        // During active test phases, use faster updates (100ms for smooth updates without overwhelming renderer)
        // Reduced from 50ms to prevent renderer process from becoming unresponsive
        return 100;
      }
      // When idle, use slower updates (500ms)
      return 500;
    };

    this.statusBroadcastInterval = setInterval(async () => {
      const now = Date.now();
      const timeSinceLastBroadcast = now - this.lastBroadcastTime;
      
      if (this.isTestRunning()) {
        const currentStatus = await this.getStatus();
        const deltaStatus = this.buildDeltaStatus(currentStatus);

        // Broadcast if there are changes detected, or if enough time has passed
        // This ensures smooth gauge updates even with small pressure changes
        const shouldBroadcast = this.hasChanges(deltaStatus) || 
                                timeSinceLastBroadcast >= this.MAX_BROADCAST_INTERVAL_MS;

        if (shouldBroadcast) {
          ipcBridge.broadcastTestStatus(deltaStatus);
          this.previousState = currentStatus;
          this.lastBroadcastTime = now;
        }
      } else if (this.previousState !== null) {
        const { getCurrentTimeISO } = require('../utils/TimeUtils');
        const rtcTimestamp = await getCurrentTimeISO();
        const finalStatus: Partial<TestStatus> = {
          test_state: this.testState,
          elapsed_sec: this.startTime > 0 ? Math.floor((Date.now() - this.startTime) / 1000) : 0,
          chambers: this.chamberStates
            .filter((ch, idx) => idx < CHAMBER_COUNT)
            .map((ch) => ({ ...ch })),
          timestamp: rtcTimestamp,
        };

        ipcBridge.broadcastTestStatus(finalStatus);
        this.previousState = null;
        this.lastBroadcastTime = now;
      }
    }, getBroadcastInterval());
  }

  /**
   * Force immediate status broadcast (e.g., on phase change or error)
   */
  private async forceStatusBroadcast(): Promise<void> {
    if (!this.ipcBridge) {
      return;
    }

    const now = Date.now();
    const currentStatus = await this.getStatus();
    
    // Always broadcast critical state transitions (IDLE, ERROR) immediately
    // to ensure UI buttons update correctly when hardware stops occur
    const isCriticalState = currentStatus.test_state === TestState.IDLE || 
                           currentStatus.test_state === TestState.ERROR;
    
    if (!isCriticalState && now - this.lastBroadcastTime < this.MIN_BROADCAST_INTERVAL_MS) {
      return; // Throttle to prevent excessive broadcasts for non-critical states
    }

    const deltaStatus = this.buildDeltaStatus(currentStatus);
    
    this.ipcBridge.broadcastTestStatus(deltaStatus);
    this.previousState = currentStatus;
    this.lastBroadcastTime = now;
  }

  stopStatusBroadcast() {
    if (this.statusBroadcastInterval) {
      clearInterval(this.statusBroadcastInterval);
      this.statusBroadcastInterval = null;
    }
  }

  cleanup() {
    this.stopStatusBroadcast();
    if (this.runningTest || this.emptyingInProgress) {
      this.stopTest().catch((error) => {
        console.error('Error cleaning up TestManager:', error);
      });
    }
  }

  private async initializeChambers() {
    this.chamberStates = [];
    for (let i = 0; i < CHAMBER_COUNT; i++) {
      this.chamberStates.push(this.createDefaultChamberState(i));
    }
  }

  private createDefaultChamberState(chamber: number): ChamberState {
    return {
      chamber,
      enabled: false,
      current_pressure: 0,
      phase: ChamberPhase.IDLE,
      result: null,
      start_pressure: undefined,
      final_pressure: undefined,
      pressure_target: undefined,
      pressureTarget: undefined,
      pressure_threshold: undefined,
      pressureThreshold: undefined,
      pressure_tolerance: undefined,
      pressureTolerance: undefined,
      stabilityAchieved: false,
      regulationState: 'idle',
      lastPressure: null,
      pressureRates: [],
      pressureReadings: [],
      consecutiveStable: 0,
      mean_pressure: undefined,
      meanPressure: undefined,
      pressure_std: undefined,
      pressureStd: undefined,
      min_pressure: undefined,
      max_pressure: undefined,
      minPressure: undefined,
      maxPressure: undefined,
      test_complete: false,
      testComplete: false,
      failureReason: null,
    };
  }

  private async prepareTestConfiguration(params: any): Promise<void> {
    await this.initializeChambers();
    this.enableFastMode(Boolean(params?.fastMode));
    
    // Load timeouts from settings/config (respects fast mode)
    // This loads: filling_timeout, regulation_timeout, emptying_timeout, 
    // stability_variation_threshold, stabilization_timeout, and test_duration
    const systemSettings = await this.loadTimeoutsFromSettings();

    const mode = String(params?.mode ?? params?.testMode ?? 'manual').toLowerCase();
    if (mode === 'reference' || mode === 'sequential') {
      this.testMode = mode as 'reference' | 'sequential';
    } else {
      this.testMode = 'manual';
    }
    const usesReferenceProfiles = this.testMode === 'reference' || this.testMode === 'sequential';

    this.currentUserName =
      params?.user?.username ??
      params?.operator_name ??
      params?.username ??
      null;
    // Use id_number consistently - prefer operator_id (which should be id_number) or user.id_number
    this.currentUserId =
      params?.operator_id ??
      params?.user?.id_number ??
      params?.user_id ??
      null;
    let referenceChambers: any[] | null = null;
    let reference: any = null;

    if (usesReferenceProfiles) {
      const refId = params?.reference_id ?? params?.referenceId ?? params?.reference;
      if (!refId) {
        throw new Error('Reference mode requires a reference identifier');
      }

      reference = await this.database.getReference(refId);
      if (!reference) {
        throw new Error(`Reference "${refId}" not found`);
      }

      this.currentReference = reference.id ?? refId;
      // For sequential mode, store barcode and counter if available
      // Check if barcode is provided in params (from validation result)
      // NOTE: Barcode validation (including deep duplicate detection when sequence validation is disabled)
      // is performed in the frontend (BarcodeScanner) before calling startTest.
      // When sequence validation is disabled, deep duplicate detection checks scan_history, test_runs,
      // and counter_overrides tables. If duplicates are found, a DUPLICATE error is returned that can
      // be overridden by quality users, same as INVALID_SEQUENCE and BACKWARD errors.
      if (this.testMode === 'sequential') {
        if (params?.barcode) {
          this.currentBarcode = params.barcode;
        } else if (reference.barcode) {
          this.currentBarcode = reference.barcode;
        }
        
        // Counter value can come from params (from validation result) or be extracted from barcode
        if (params?.counter_value !== undefined && params?.counter_value !== null) {
          this.currentCounter = params.counter_value;
        } else if (this.currentBarcode) {
          // Extract counter from barcode using configurable lengths
          try {
            const settings = await this.database.getSystemSettings();
            const refIdLength = settings.sequential_barcode_reference_id_length || 5;
            const counterLength = settings.sequential_barcode_counter_length || 5;
            const expectedLength = refIdLength + counterLength;
            
            if (this.currentBarcode.length === expectedLength) {
              const counterStr = this.currentBarcode.substring(refIdLength);
              const counter = parseInt(counterStr, 10);
              if (!isNaN(counter)) {
                this.currentCounter = counter;
              }
            }
          } catch (error) {
            // Fallback to default 5+5=10 format if settings read fails
            if (this.currentBarcode.length === 10) {
              const counterStr = this.currentBarcode.substring(5);
              const counter = parseInt(counterStr, 10);
              if (!isNaN(counter)) {
                this.currentCounter = counter;
              }
            }
          }
        }
        
        // Store override information if present (indicates quality override was applied for duplicate/sequence errors)
        if (params?.counter_override) {
          this.currentOverride = true;
          this.currentOverrideReason = params?.override_reason || null;
        }
      }

      referenceChambers = Array.isArray(reference.chambers) ? reference.chambers : null;
    } else {
      this.currentReference = null;
      this.currentBarcode = null;
      this.currentCounter = null;
      this.currentOverride = false;
      this.currentOverrideReason = null;
    }

    // Set test duration according to test mode, settings, and reference loaded
    // Priority: params override > reference test_duration > system settings > default
    if (typeof params?.test_duration === 'number') {
      this.testDuration = params.test_duration;
    } else if (usesReferenceProfiles && reference && typeof reference.test_duration === 'number') {
      this.testDuration = reference.test_duration;
    } else if (typeof systemSettings?.test_duration === 'number') {
      this.testDuration = systemSettings.test_duration;
    } else {
      this.testDuration = DEFAULT_TEST_DURATION;
    }

    const chamberConfig = await this.database.getChamberSettings().catch(() => []);

    for (let idx = 0; idx < this.chamberStates.length; idx++) {
      const state = this.chamberStates[idx];
      const dbSetting = chamberConfig.find(
        (cfg: any) => cfg.chamber_number === idx + 1 || cfg.chamber_index === idx,
      );

      const override = Array.isArray(params?.chambers)
        ? params.chambers.find((c: any) => {
            const chamberValue =
              c.chamber ??
              c.chamber_index ??
              (typeof c.chamber_number === 'number' ? c.chamber_number - 1 : undefined);
            return chamberValue === idx;
          })
        : undefined;

      let enabled = this.testMode === 'manual' ? false : true;
      let target = DEFAULT_TARGET_PRESSURE;
      let threshold = target - DEFAULT_THRESHOLD_DELTA;
      let tolerance = DEFAULT_TOLERANCE;

      if (dbSetting) {
        target = typeof dbSetting.pressure_target === 'number' ? dbSetting.pressure_target : target;
        const thresholdCandidate =
          typeof dbSetting.pressure_threshold === 'number' ? dbSetting.pressure_threshold : undefined;
        threshold = thresholdCandidate ?? Math.max(0, target - DEFAULT_THRESHOLD_DELTA);
        tolerance =
          typeof dbSetting.pressure_tolerance === 'number' ? dbSetting.pressure_tolerance : tolerance;
        if (this.testMode === 'manual') {
          enabled = dbSetting.is_enabled === 1 || dbSetting.enabled === 1 || dbSetting.enabled === true;
        }
      }

      if (usesReferenceProfiles && referenceChambers) {
        const ref = referenceChambers.find((c: any) => {
          // Reference chambers use 1-based numbering (chamber: 1, 2, 3)
          // idx is 0-based (0, 1, 2), so we need to convert appropriately
          if (typeof c.chamber === 'number') {
            // c.chamber is 1-based, convert to 0-based for comparison
            return (c.chamber - 1) === idx;
          } else if (typeof c.chamber_index === 'number') {
            // chamber_index is already 0-based
            return c.chamber_index === idx;
          } else if (typeof c.chamber_number === 'number') {
            // chamber_number is 1-based, convert to 0-based
            return (c.chamber_number - 1) === idx;
          }
          return false;
        });

        if (ref) {
          if (typeof ref.target_pressure === 'number') {
            target = ref.target_pressure;
          } else if (typeof ref.pressure_target === 'number') {
            target = ref.pressure_target;
          }

          if (typeof ref.pressure_threshold === 'number') {
            threshold = ref.pressure_threshold;
          }

          if (typeof ref.pressure_tolerance === 'number') {
            tolerance = ref.pressure_tolerance;
          }

          // CRITICAL: Only enable chambers that are explicitly enabled in the reference
          // Do NOT default to true - only enable if ref.enabled === true
          if (ref.enabled !== undefined) {
            enabled = Boolean(ref.enabled); // Convert to boolean: true if enabled === true, false otherwise
          } else {
            // If enabled property is not defined, disable the chamber
            // Only chambers with enabled: true should be active
            enabled = false;
          }
        } else {
          // No matching reference chamber found - disable this chamber
          // In reference/sequential mode, only chambers explicitly enabled in the reference should be active
          enabled = false;
        }
      }

      if (override) {
        if (override.enabled !== undefined) {
          enabled = Boolean(override.enabled);
        }
        if (typeof override.target_pressure === 'number') {
          target = override.target_pressure;
        } else if (typeof override.pressure_target === 'number') {
          target = override.pressure_target;
        }
        if (typeof override.pressure_threshold === 'number') {
          threshold = override.pressure_threshold;
        }
        if (typeof override.pressure_tolerance === 'number') {
          tolerance = override.pressure_tolerance;
        }
      }

      threshold = Math.max(0, Math.min(target, threshold));
      tolerance = Math.max(0.1, tolerance);

      state.enabled = enabled;
      state.current_pressure = 0;
      state.phase = enabled ? ChamberPhase.FILLING : ChamberPhase.IDLE;
      state.result = null;
      state.start_pressure = undefined;
      state.final_pressure = undefined;
      state.pressureReadings = [];
      state.pressureRates = [];
      state.consecutiveStable = 0;
      state.stabilityAchieved = false;
      state.regulationState = 'idle';
      state.mean_pressure = undefined;
      state.meanPressure = undefined;
      state.pressure_std = undefined;
      state.pressureStd = undefined;
      state.min_pressure = undefined;
      state.max_pressure = undefined;
      state.minPressure = undefined;
      state.maxPressure = undefined;
      state.failureReason = null;
      state.test_complete = false;
      state.testComplete = false;

      state.pressure_target = target;
      state.pressureTarget = target;
      state.pressure_threshold = threshold;
      state.pressureThreshold = threshold;
      state.pressure_tolerance = tolerance;
      state.pressureTolerance = tolerance;
    }

    const active = this.getActiveChambers();
    if (!active.length) {
      throw new Error('No chambers enabled for testing');
    }
  }

  private async runTestWorkflow(): Promise<boolean> {
    const activeChambers = this.getActiveChambers();
    if (!activeChambers.length) {
      throw new Error('No chambers enabled for testing');
    }

    let completionPerformed = false;
    let testHadProgressed = false; // Track if test had progressed past initial setup

    try {
      await this.closeAllChamberValves(activeChambers);

      this.setTestState(TestState.FILLING);
      this.updateStatus('Filling chambers...', true);
      await this.fillPhase(activeChambers);
      testHadProgressed = true; // Test has progressed past initial setup

      this.setTestState(TestState.REGULATING);
      this.updateStatus('Regulating pressures...', true);
      await this.regulationPhase(activeChambers);

      this.setTestState(TestState.STABILIZING);
      this.updateStatus('Stabilizing pressure...', true);
      const stabilityPass = await this.stabilizationPhase(activeChambers);
      if (!stabilityPass) {
        // CRITICAL: Stop the test immediately when stabilization fails
        // This ensures the test cannot continue when a failure is detected
        console.error('[runTestWorkflow] Stabilization phase failed - stopping test immediately');
        this.runningTest = false;
        this.setTestState(TestState.ERROR);
        
        // Check if test was stopped before saving results
        if (this.stopRequested) {
          throw new StopTestError();
        }
        completionPerformed = true;
        try {
          await this.performEmptying(activeChambers, { finalState: TestState.ERROR });
        } catch (emptyError) {
          // If emptying was stopped, re-throw StopTestError
          if (emptyError instanceof StopTestError) {
            throw emptyError;
          }
          // Otherwise continue - emptying errors are handled in performEmptying
        }
        // Check again after emptying (in case it was stopped during emptying)
        if (this.stopRequested || this.wasStopped) {
          throw new StopTestError();
        }
        // Reset chambers to idle state after emptying
        this.resetChambersToIdle(activeChambers);
        // Only save results if test wasn't stopped (saveResults also checks, but double-check here)
        if (!this.stopRequested && !this.wasStopped) {
          await this.saveResults(false, activeChambers);
          // Only emit result and update status if test wasn't stopped
          this.emitResult(false, activeChambers);
          this.updateStatus('Test completed with stability failure', true);
        }
        return false;
      }

      this.setTestState(TestState.TESTING);
      this.updateStatus('Testing in progress...', true);
      const overallPass = await this.testingPhase(activeChambers);

      this.logTestOutcome(overallPass, activeChambers);

      // Check if test was stopped before completion phase
      if (this.stopRequested) {
        throw new StopTestError();
      }

      completionPerformed = true;
      await this.completionPhase(activeChambers, overallPass);
      return overallPass;
    } catch (error) {
      if (error instanceof StopTestError) {
        if (!completionPerformed) {
          try {
            await this.performEmptying(activeChambers, { immediate: true, finalState: TestState.IDLE });
          } catch (emptyError) {
            // If emptying was also stopped, that's fine - just continue
            if (!(emptyError instanceof StopTestError)) {
              console.error('[runTestWorkflow] Error during emptying on stop:', emptyError);
            }
          }
          // Reset chambers to idle state after emptying
          this.resetChambersToIdle(activeChambers);
        }
        
        // CRITICAL: Clear all chamber failureReasons when test is stopped
        // This prevents errors from being extracted and displayed in frontend
        // Clear for ALL chambers, not just active ones, to ensure complete cleanup
        for (let i = 0; i < this.chamberStates.length; i++) {
          const state = this.chamberStates[i];
          if (state) {
            state.failureReason = null;
            state.result = null;
          }
        }
        
        // CRITICAL: Clear status message - no errors should be shown
        this.updateStatus('', false);
        
        // Force status broadcast to update UI with cleared failureReasons and status
        this.forceStatusBroadcast();
        
        // Do NOT save test results when stopped - user requested stop, no need to record in history
        // Do NOT show errors when stopped - this is a normal user action, not a failure
        // Do NOT emit results when stopped - no results to show
        
        // CRITICAL: Delete test run placeholder if test was stopped
        // Stopped tests should not be recorded in database
        if (this.currentTestId) {
          try {
            await this.database.deleteTestRun(this.currentTestId);
            console.log(`[stopTest] Deleted test run placeholder ${this.currentTestId} - test was stopped by user`);
            this.currentTestId = null;
          } catch (deleteError) {
            console.warn('[stopTest] Failed to delete test run placeholder:', deleteError);
          }
        }
        
        throw error;
      }

      console.error('Test workflow error:', error);

      // CRITICAL: Stop the test immediately when any phase fails
      // This ensures the test is properly stopped and cannot continue
      this.runningTest = false;
      
      // Set test state to ERROR if not already stopped by user
      if (!this.stopRequested && !this.wasStopped) {
        this.setTestState(TestState.ERROR);
      }

      if (!completionPerformed) {
        try {
          // If test was stopped, use IDLE state instead of ERROR
          const finalState = this.stopRequested ? TestState.IDLE : TestState.ERROR;
          await this.performEmptying(activeChambers, { immediate: true, finalState });
          // Reset chambers to idle state after emptying
          this.resetChambersToIdle(activeChambers);
        } catch (emptyError) {
          // If emptying was stopped, handle it
          if (emptyError instanceof StopTestError) {
            // Already handled - just ensure chambers are reset
            this.resetChambersToIdle(activeChambers);
            throw emptyError; // Re-throw to be caught by outer handler
          }
          // Other emptying errors are handled in performEmptying
        }
      }

      // CRITICAL: Save test results when errors occur, if test had progressed
      // This ensures all failures are recorded in test history
      // BUT: Never save if test was stopped - stopped tests are not failures
      // Use wasStopped flag (persistent) in addition to stopRequested (may be reset)
      if (testHadProgressed && !this.databaseSaveCompleted && !this.stopRequested && !this.wasStopped) {
        try {
          // CRITICAL: Only mark chambers as failed if they don't already have a failureReason
          // This ensures that only the failed chamber is marked (chamber-specific errors are already marked in phase)
          // For general errors (no chamber-specific failureReason), mark all chambers
          const errorMessage = error instanceof Error ? error.message : String(error);
          
          for (const chamber of activeChambers) {
            const state = this.chamberStates[chamber];
            if (state) {
              // Only mark as failed if not already marked (chamber-specific errors are already marked)
              if (!state.failureReason) {
                state.result = false;
                state.failureReason = `Test error: ${errorMessage}`;
              }
              // If chamber already has failureReason, it's the failed chamber - don't override
            }
          }
          await this.saveResults(false, activeChambers);
          console.log('[runTestWorkflow] Test result saved after error');
        } catch (saveError) {
          console.error('[runTestWorkflow] Failed to save test result after error:', saveError);
          // Still throw the original error
        }
      }

      throw error;
    }
  }

  private async fillPhase(activeChambers: number[]): Promise<void> {
    const pending = new Set(activeChambers);
    const start = Date.now();
    let initialFillStarted = false; // Track if we've started filling all chambers
    // Track last valve pulse time per chamber for debouncing
    const lastPulseTime: Map<number, number> = new Map();

    try {
      // CRITICAL: Start all chambers filling simultaneously at the beginning
      // This ensures all chambers begin filling at the same time
      // Valve operations can be parallel, but pressure readings must be sequential
      if (!initialFillStarted && pending.size > 0) {
        console.log(`[FILLING] Starting simultaneous fill for ${pending.size} chamber(s): ${[...pending].map(c => c + 1).join(', ')}`);
        
        // Initialize all chambers to FILLING phase
        await Promise.all([...pending].map(async (chamber) => {
          try {
            const state = this.chamberStates[chamber];
            state.phase = ChamberPhase.FILLING;
            console.log(`[FILLING] Chamber ${chamber + 1}: Fill phase initialized (simultaneous start)`);
          } catch (chamberError) {
            console.error(`[FILLING ERROR] Chamber ${chamber + 1}: Failed to initialize fill phase:`, chamberError);
            const state = this.chamberStates[chamber];
            state.result = false;
            state.failureReason = `Fill initialization error: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
            // CRITICAL: Immediate termination on chamber failure
            // Mark only this chamber as failed and stop the test immediately
            const errorMsg = `Chamber ${chamber + 1} fill initialization failure: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
            this.updateStatus(`Chamber ${chamber + 1} failed during fill initialization - stopping test`, true);
            this.forceStatusBroadcast();
            throw new Error(errorMsg);
          }
        }));
        
        initialFillStarted = true;
        this.forceStatusBroadcast();
        
        // Small delay after initialization to allow state to settle
        await this.delay(50);
      }

      while (pending.size > 0) {
        this.ensureNotStopped();

        const elapsed = (Date.now() - start) / 1000;
        if (elapsed > this.fillTimeout) {
          const errorMsg = `Fill timeout exceeded (${this.fillTimeout}s) for chambers: ${[...pending].map(c => c + 1).join(', ')}`;
          const statusMsg = `Fill timeout: Chambers ${[...pending].map(c => c + 1).join(', ')} failed to reach target`;
          console.error(`[FILLING ERROR] ${errorMsg}`);
          
          // CRITICAL: Mark only the pending chambers as failed (they failed to reach target)
          // Each pending chamber is individually marked as failed
          for (const chamber of [...pending]) {
            const state = this.chamberStates[chamber];
            if (state) {
              state.result = false;
              state.failureReason = `Fill timeout: Chamber ${chamber + 1} failed to reach target within ${this.fillTimeout}s`;
            }
          }
          
          // Update status and force immediate broadcast
          this.updateStatus(statusMsg, true);
          this.forceStatusBroadcast();
          
          throw new Error(errorMsg);
        }

        try {
          // CRITICAL: Read pressures SEQUENTIALLY to avoid ADC race conditions
          // The pressure sensor ADC is a single ADC with multiplexer - must read one channel at a time
          // IMPORTANT: Read ALL active chambers (not just pending) to keep pressure updated for chambers
          // that have already moved to REGULATING phase but are waiting for fill phase to complete
          const pressures = await this.readPressuresForChambers(activeChambers);
          
          // Update pressure for ALL active chambers (including those that moved to REGULATING)
          // This ensures chambers waiting for fill phase to complete still get updated pressure readings
          for (const chamber of activeChambers) {
            const pressure = pressures[chamber];
            if (typeof pressure === 'number' && !Number.isNaN(pressure) && pressure >= 0) {
              const state = this.chamberStates[chamber];
              if (state && state.phase === ChamberPhase.REGULATING) {
                // Update pressure for chambers already in REGULATING phase
                state.current_pressure = pressure;
              }
            }
          }

          // Process all chambers in parallel (only for chambers still in pending/filling)
          await Promise.all([...pending].map(async (chamber) => {
            try {
              const state = this.chamberStates[chamber];
              const current = pressures[chamber];
              const target = state.pressure_target ?? state.pressureTarget ?? DEFAULT_TARGET_PRESSURE;
              // FILLING phase requires pressure_tolerance (no default value)
              const tolerance = state.pressure_tolerance ?? state.pressureTolerance;
              if (tolerance === undefined || tolerance === null) {
                const errorMsg = `Chamber ${chamber + 1}: pressure_tolerance is required for FILLING phase but is not set`;
                console.error(`[FILLING ERROR] ${errorMsg}`);
                state.failureReason = errorMsg;
                throw new Error(errorMsg);
              }
              const fillStopPressure = target - tolerance;

              // Validate pressure reading - readPressuresForChambers now handles validation, but double-check
              if (typeof current !== 'number' || Number.isNaN(current) || current < 0) {
                console.warn(`[FILLING WARNING] Chamber ${chamber + 1}: Invalid pressure reading (${current}), skipping this iteration`);
                return;
              }

              // Update state with validated pressure
              state.current_pressure = current;
              
              // Note: Pressure updates are broadcast at end of loop iteration for efficiency

              // CRITICAL: Filling phase maintains pressure within acceptable range [target - tolerance, target]
              // State transition to REGULATING phase occurs ONLY when pressure is within this acceptable range
              // Acceptable range: [fillStopPressure, target] where fillStopPressure = target - tolerance
              // 
              // Pressure control strategy:
              // 1. If pressure is IN acceptable range: Close all valves and transition to REGULATING phase
              // 2. If pressure is ABOVE acceptable range: Reduce pressure to acceptable range, then transition
              // 3. If pressure is BELOW acceptable range: Continue filling until pressure enters acceptable range
              
              // Stop filling when pressure reaches any value between target and target - pressure_tolerance
              // Acceptable range: [target - tolerance, target]
              if (current >= fillStopPressure && current <= target) {
                // Pressure is within acceptable range (target - tolerance to target)
                // REQUIREMENT: Pressure must be in acceptable range before state transition
                // Close all valves to maintain pressure and transition to regulating phase
                try {
                  console.log(`[FILLING] Chamber ${chamber + 1}: Closing all valves - pressure within acceptable range (${current.toFixed(1)} mbar, target=${target.toFixed(1)} mbar, tolerance=${tolerance.toFixed(1)} mbar, range: ${fillStopPressure.toFixed(1)}-${target.toFixed(1)} mbar)`);
                  await this.controlValveSafe(chamber, false, false);
                  // Small delay after closing valves before moving to next phase
                  await this.delay(50);
                  // State transition: FILLING -> REGULATING (pressure confirmed to be in acceptable range)
                  state.phase = ChamberPhase.REGULATING;
                  pending.delete(chamber);
                  this.forceStatusBroadcast();
                } catch (valveError) {
                  console.error(`[FILLING ERROR] Chamber ${chamber + 1}: Failed to close valve:`, valveError);
                  state.failureReason = `Valve control failed: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                  state.result = false;
                  // CRITICAL: Immediate termination on chamber failure
                  const errorMsg = `Chamber ${chamber + 1} valve control failed: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                  this.updateStatus(`Chamber ${chamber + 1} failed during fill - stopping test`, true);
                  this.forceStatusBroadcast();
                  throw new Error(errorMsg);
                }
              } else if (current > target) {
                // Pressure exceeded target - need to reduce to acceptable range before moving to regulation
                // REQUIREMENT: Pressure must be reduced to acceptable range [target - tolerance, target] before state transition
                // Acceptable zone: [target - tolerance, target]
                console.log(`[FILLING] Chamber ${chamber + 1}: Pressure exceeded target (${current.toFixed(1)} mbar > ${target.toFixed(1)} mbar). Reducing to acceptable zone (${fillStopPressure.toFixed(1)}-${target.toFixed(1)} mbar)`);
                
                // Close inlet valve immediately
                try {
                  await this.controlValveSafe(chamber, false, false);
                } catch (valveError) {
                  console.error(`[FILLING ERROR] Chamber ${chamber + 1}: Failed to close inlet valve:`, valveError);
                  state.failureReason = `Valve control failed during fill: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                  state.result = false;
                  // CRITICAL: Immediate termination on chamber failure
                  const errorMsg = `Chamber ${chamber + 1} valve control failed during fill: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                  this.updateStatus(`Chamber ${chamber + 1} failed during fill - stopping test`, true);
                  this.forceStatusBroadcast();
                  throw new Error(errorMsg);
                }
                
                // Reduce pressure by pulsing outlet valve until it's back in acceptable zone
                let pressureReduced = false;
                const reductionStartTime = Date.now();
                const maxReductionTime = 10000; // Maximum 10 seconds to reduce pressure
                
                while (!pressureReduced) {
                  this.ensureNotStopped();
                  
                  // Check timeout
                  const reductionElapsed = Date.now() - reductionStartTime;
                  if (reductionElapsed > maxReductionTime) {
                    const errorMsg = `Chamber ${chamber + 1}: Failed to reduce pressure to acceptable zone within ${maxReductionTime/1000}s`;
                    console.error(`[FILLING ERROR] ${errorMsg}`);
                    state.failureReason = errorMsg;
                    state.result = false;
                    // CRITICAL: Immediate termination on chamber failure
                    this.updateStatus(`Chamber ${chamber + 1} failed during fill - stopping test`, true);
                    this.forceStatusBroadcast();
                    throw new Error(errorMsg);
                  }
                  
                  // Read current pressure
                  try {
                    const pressures = await this.readPressuresForChambers([chamber]);
                    const currentPressure = pressures[chamber];
                    
                    if (typeof currentPressure !== 'number' || Number.isNaN(currentPressure) || currentPressure < 0) {
                      console.warn(`[FILLING WARNING] Chamber ${chamber + 1}: Invalid pressure reading during reduction (${currentPressure}), retrying...`);
                      await this.delay(100);
                      continue;
                    }
                    
                    state.current_pressure = currentPressure;
                    
                    // Check if pressure is now in acceptable zone
                    // REQUIREMENT: Pressure must be within acceptable range [fillStopPressure, target] before state transition
                    if (currentPressure >= fillStopPressure && currentPressure <= target) {
                      // Pressure is now in acceptable zone - transition to regulation phase
                      console.log(`[FILLING] Chamber ${chamber + 1}: Pressure reduced to acceptable zone (${currentPressure.toFixed(1)} mbar, target=${target.toFixed(1)} mbar, tolerance=${tolerance.toFixed(1)} mbar, range: ${fillStopPressure.toFixed(1)}-${target.toFixed(1)} mbar)`);
                      await this.controlValveSafe(chamber, false, false);
                      await this.delay(50);
                      // State transition: FILLING -> REGULATING (pressure confirmed to be in acceptable range)
                      state.phase = ChamberPhase.REGULATING;
                      pending.delete(chamber);
                      this.forceStatusBroadcast();
                      pressureReduced = true;
                      break;
                    } else if (currentPressure > target) {
                      // Still above target - pulse outlet valve to reduce pressure
                      // Use regulation level 1 timing for pressure reduction
                      const pulseDurationMs = this.valveTimingRegulationLevel1Ms;
                      
                      // Debouncing: Check if enough time has passed since last pulse
                      const now = Date.now();
                      const lastPulse = lastPulseTime.get(chamber) || 0;
                      const timeSinceLastPulse = now - lastPulse;
                      
                      if (timeSinceLastPulse >= REGULATION_MIN_PULSE_INTERVAL_MS) {
                        try {
                          console.log(`[FILLING] Chamber ${chamber + 1}: Pulsing outlet valve to reduce pressure - current=${currentPressure.toFixed(1)} mbar, target=${target.toFixed(1)} mbar (pulse duration: ${pulseDurationMs}ms)`);
                          
                          // Open outlet valve
                          await this.controlValveSafe(chamber, false, true);
                          // Wait for the pulse duration
                          const remainingPulseTime = Math.max(0, pulseDurationMs - VALVE_STABILIZATION_DELAY_MS);
                          if (remainingPulseTime > 0) {
                            await this.delay(remainingPulseTime);
                          }
                          
                          // Close outlet valve
                          await this.controlValveSafe(chamber, false, false);
                          // Wait for pressure to stabilize after closing valve
                          await this.delay(REGULATION_POST_PULSE_DELAY_MS);
                          
                          // Record pulse time for debouncing
                          lastPulseTime.set(chamber, Date.now());
                          console.log(`[FILLING] Chamber ${chamber + 1}: Outlet valve pulse completed (${pulseDurationMs}ms)`);
                        } catch (valveError) {
                          console.error(`[FILLING ERROR] Chamber ${chamber + 1}: Failed to pulse outlet valve:`, valveError);
                          state.failureReason = `Valve control error during pressure reduction: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                          state.result = false;
                          // CRITICAL: Immediate termination on chamber failure
                          const errorMsg = `Chamber ${chamber + 1} valve control failed during pressure reduction: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                          this.updateStatus(`Chamber ${chamber + 1} failed during fill - stopping test`, true);
                          this.forceStatusBroadcast();
                          throw new Error(errorMsg);
                        }
                      } else {
                        // Too soon since last pulse - wait a bit before next check
                        await this.delay(REGULATION_MIN_PULSE_INTERVAL_MS - timeSinceLastPulse);
                      }
                    } else {
                      // Pressure dropped below acceptable zone (below target - tolerance)
                      // This shouldn't happen if we're reducing from above target, but handle it anyway
                      console.log(`[FILLING] Chamber ${chamber + 1}: Pressure dropped below acceptable zone (${currentPressure.toFixed(1)} mbar < ${fillStopPressure.toFixed(1)} mbar). Closing valves and moving to regulation.`);
                      await this.controlValveSafe(chamber, false, false);
                      await this.delay(50);
                      state.phase = ChamberPhase.REGULATING;
                      pending.delete(chamber);
                      this.forceStatusBroadcast();
                      pressureReduced = true;
                      break;
                    }
                  } catch (readError) {
                    console.error(`[FILLING ERROR] Chamber ${chamber + 1}: Failed to read pressure during reduction:`, readError);
                    await this.delay(100);
                    continue;
                  }
                  
                  // Small delay before next check
                  await this.delay(FILL_POLL_DELAY_MS);
                }
                
                // Exit this iteration - chamber has been moved to regulation phase
                return;
              } else {
                // Still below target - tolerance, pulse inlet valve with maximum 500ms
                // Use pulsing approach instead of keeping valve open continuously
                // Only log periodically to avoid console spam (every 2 seconds)
                try {
                  const shouldLog = Math.floor(elapsed * 10) % 20 === 0; // Log roughly every 2 seconds
                  if (shouldLog) {
                    console.log(`[FILLING] Chamber ${chamber + 1}: Continuing fill - current=${current.toFixed(1)} mbar, target=${target.toFixed(1)} mbar, tolerance=${tolerance.toFixed(1)} mbar, fillStop=${fillStopPressure.toFixed(1)} mbar`);
                  }
                  
                  // Debouncing: Check if enough time has passed since last pulse
                  const now = Date.now();
                  const lastPulse = lastPulseTime.get(chamber) || 0;
                  const timeSinceLastPulse = now - lastPulse;
                  
                  // Minimum interval between pulses (same as regulation phase)
                  if (timeSinceLastPulse < REGULATION_MIN_PULSE_INTERVAL_MS) {
                    // Too soon since last pulse - skip this iteration
                    return;
                  }
                  
                  // Pulse inlet valve with maximum fill timing (500ms)
                  const pressureBeforePulse = current;
                  console.log(`[FILLING] Chamber ${chamber + 1}: Pulsing inlet valve - current=${current.toFixed(1)} mbar, target=${target.toFixed(1)} mbar (pulse duration: ${this.valveTimingFillInletMs}ms)`);
                  
                  // Open inlet valve
                  await this.controlValveSafe(chamber, true, false);
                  // Wait for the pulse duration (controlValveSafe already includes VALVE_STABILIZATION_DELAY_MS)
                  // So we need to wait for the remaining pulse time
                  const remainingPulseTime = Math.max(0, this.valveTimingFillInletMs - VALVE_STABILIZATION_DELAY_MS);
                  if (remainingPulseTime > 0) {
                    await this.delay(remainingPulseTime);
                  }
                  
                  // Close inlet valve
                  await this.controlValveSafe(chamber, false, false);
                  // Wait for pressure to stabilize after closing valve
                  await this.delay(REGULATION_POST_PULSE_DELAY_MS);
                  
                  // Record pulse time for debouncing
                  lastPulseTime.set(chamber, Date.now());
                  console.log(`[FILLING] Chamber ${chamber + 1}: Inlet valve pulse completed (${this.valveTimingFillInletMs}ms)`);
                } catch (valveError) {
                  console.error(`[FILLING ERROR] Chamber ${chamber + 1}: Failed to pulse inlet valve:`, valveError);
                  state.failureReason = `Valve control error: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                  state.result = false;
                  // CRITICAL: Immediate termination on chamber failure
                  // Mark only this chamber as failed and stop the test immediately
                  const errorMsg = `Chamber ${chamber + 1} fill failure: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                  this.updateStatus(`Chamber ${chamber + 1} failed during fill - stopping test`, true);
                  this.forceStatusBroadcast();
                  throw new Error(errorMsg);
                }
              }
            } catch (chamberError) {
              console.error(`[FILLING ERROR] Chamber ${chamber + 1}:`, chamberError);
              const state = this.chamberStates[chamber];
              state.failureReason = `Fill error: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
              state.result = false;
              // CRITICAL: Immediate termination on chamber failure
              // Mark only this chamber as failed and stop the test immediately
              const errorMsg = `Chamber ${chamber + 1} fill failure: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
              this.updateStatus(`Chamber ${chamber + 1} failed during fill - stopping test`, true);
              this.forceStatusBroadcast();
              throw new Error(errorMsg);
            }
          }));

          this.updateProgress(activeChambers.length - pending.size, activeChambers.length, { phase: 'filling' });
          
          // Broadcast pressure updates to frontend for real-time gauge rendering
          this.forceStatusBroadcast();
        } catch (pressureReadError) {
          console.error(`[FILLING ERROR] Failed to read pressures:`, pressureReadError);
          this.updateStatus(`Error reading pressures during fill: ${pressureReadError instanceof Error ? pressureReadError.message : String(pressureReadError)}`, true);
          // Continue loop to retry, but will timeout if persistent
        }

        await this.delay(FILL_POLL_DELAY_MS);
      }

      try {
        await this.closeAllChamberValves(activeChambers);
      } catch (valveError) {
        console.error(`[FILLING ERROR] Failed to close all valves:`, valveError);
        this.updateStatus(`Warning: Some valves may not have closed properly`, true);
        // Don't throw - continue to next phase
      }
    } catch (error) {
      console.error(`[FILLING PHASE ERROR]`, error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.updateStatus(`Fill phase error: ${errorMessage}`, true);
      
      // Save error to database (error_code and error_type will be extracted from error.config.json)
      await this.saveErrorToDatabase({
        error_message: errorMessage,
        error_type: 'Fill Phase Error', // Will be overridden by error.config.json if found
        phase: 'FILLING',
        status_message: this.currentStatusMessage,
        chamber_number: activeChambers.length === 1 ? activeChambers[0] + 1 : undefined,
        failure_reason: this.chamberStates.find(s => activeChambers.includes(s.chamber))?.failureReason || null,
      });
      
      // Ensure valves are closed on error
      try {
        await this.closeAllChamberValves(activeChambers);
      } catch (closeError) {
        console.error(`[FILLING ERROR] Failed to close valves on error:`, closeError);
      }
      throw error;
    }
  }

  private async regulationPhase(activeChambers: number[]): Promise<void> {
    const pending = new Set(activeChambers);
    const start = Date.now();
    // Track last valve pulse time per chamber for debouncing
    const lastPulseTime: Map<number, number> = new Map();
    let initialRegulationStarted = false; // Track if we've started regulating all chambers

    try {
      // CRITICAL: Start all chambers regulating simultaneously at the beginning
      // This ensures all chambers begin regulation adjustments at the same time
      // Valve operations can be parallel, but pressure readings must be sequential
      if (!initialRegulationStarted && pending.size > 0) {
        console.log(`[REGULATING] Starting simultaneous regulation for ${pending.size} chamber(s): ${[...pending].map(c => c + 1).join(', ')}`);
        
        // Set all chambers to REGULATING phase simultaneously
        await Promise.all([...pending].map(async (chamber) => {
          try {
            const state = this.chamberStates[chamber];
            state.phase = ChamberPhase.REGULATING;
            state.regulationState = 'filling'; // Initial state for regulation
            state.consecutiveStable = 0; // Reset stability counter
            state.regulationErrorCount = 0; // Reset error counter
            
            // CRITICAL: Clear pressure sensor filter history when entering regulation
            // This ensures no artifacts from fill phase affect regulation/stabilization/testing measurements
            // The filter will rebuild during regulation and continue through stabilization and testing
            // This provides consistent filtered readings across regulation, stabilization, and testing phases
            try {
              await this.hardware.control('clearPressureHistory', {
                channel: chamber,
              });
            } catch (filterError) {
              // Non-critical - log but continue
              console.warn(`[REGULATING] Chamber ${chamber + 1}: Could not clear filter history:`, filterError);
            }
            
            console.log(`[REGULATING] Chamber ${chamber + 1}: Regulation started (simultaneous start)`);
          } catch (chamberError) {
            console.error(`[REGULATING ERROR] Chamber ${chamber + 1}: Failed to initialize regulation:`, chamberError);
            const state = this.chamberStates[chamber];
            state.result = false;
            state.failureReason = `Regulation initialization error: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
            // CRITICAL: Immediate termination on chamber failure
            // Mark only this chamber as failed and stop the test immediately
            const errorMsg = `Chamber ${chamber + 1} regulation initialization failure: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
            this.updateStatus(`Chamber ${chamber + 1} failed during regulation initialization - stopping test`, true);
            this.forceStatusBroadcast();
            throw new Error(errorMsg);
          }
        }));
        
        initialRegulationStarted = true;
        this.forceStatusBroadcast();
        
        // Small delay after initialization to allow state to settle
        await this.delay(50);
      }

      while (pending.size > 0) {
        this.ensureNotStopped();

        const elapsed = (Date.now() - start) / 1000;
        if (elapsed > this.regulationTimeout) {
          const errorMsg = `Regulation timeout exceeded (${this.regulationTimeout}s) for chambers: ${[...pending].map(c => c + 1).join(', ')}`;
          const statusMsg = `Regulation timeout: Chambers ${[...pending].map(c => c + 1).join(', ')} failed to stabilize`;
          console.error(`[REGULATING ERROR] ${errorMsg}`);
          
          // CRITICAL: Mark only the pending chambers as failed (they failed to stabilize)
          // Each pending chamber is individually marked as failed
          for (const chamber of [...pending]) {
            const state = this.chamberStates[chamber];
            if (state) {
              state.result = false;
              state.failureReason = `Regulation timeout: Chamber ${chamber + 1} failed to stabilize within ${this.regulationTimeout}s`;
            }
          }
          
          // Ensure all valves are closed on timeout
          try {
            await this.closeAllChamberValves([...pending]);
          } catch (closeError) {
            console.error(`[REGULATING ERROR] Failed to close valves on timeout:`, closeError);
          }
          
          // Update status and force immediate broadcast
          this.updateStatus(statusMsg, true);
          this.forceStatusBroadcast();
          
          throw new Error(errorMsg);
        }

        try {
          // CRITICAL: Read pressures SEQUENTIALLY to avoid ADC race conditions
          // The pressure sensor ADC is a single ADC with multiplexer - must read one channel at a time
          // IMPORTANT: Read ALL active chambers (not just pending) to keep pressure updated for chambers
          // that have already moved to STABILIZING phase but are waiting for regulation phase to complete
          const pressures = await this.readPressuresForChambers(activeChambers);
          
          // Update pressure for ALL active chambers (including those that moved to STABILIZING or beyond)
          // This ensures chambers waiting for regulation phase to complete still get updated pressure readings
          // Note: Chambers in pending will also get updated in the processing loop below, but this ensures
          // all chambers get updates regardless of their phase status
          for (const chamber of activeChambers) {
            const pressure = pressures[chamber];
            if (typeof pressure === 'number' && !Number.isNaN(pressure) && pressure >= 0) {
              const state = this.chamberStates[chamber];
              if (state && !pending.has(chamber)) {
                // Update pressure for chambers not in pending (have moved to next phase)
                // This ensures continuous pressure updates throughout all test phases
                state.current_pressure = pressure;
              }
            }
          }

          // Process all chambers in parallel (valve operations can be simultaneous)
          // Only process chambers still in pending/regulating
          await Promise.all([...pending].map(async (chamber) => {
            try {
              const state = this.chamberStates[chamber];
              const current = pressures[chamber];
              const target = state.pressure_target ?? state.pressureTarget ?? DEFAULT_TARGET_PRESSURE;
              // Regulation tolerance is configurable from settings (default: 20 mbar)
              const tolerance = this.regulationTolerance;
              const error = target - current;

              // Validate pressure reading - readPressuresForChambers now handles validation, but double-check
              if (typeof current !== 'number' || Number.isNaN(current) || current < 0) {
                console.warn(`[REGULATING WARNING] Chamber ${chamber + 1}: Invalid pressure reading (${current}), skipping this iteration`);
                return;
              }

              // Update state with validated pressure
              state.current_pressure = current;

              // Note: Pressure updates are broadcast at end of loop iteration for efficiency

              // CRITICAL: Regulation phase maintains pressure within acceptable range [target - tolerance, target]
              // State transition to STABILIZING phase occurs ONLY when pressure is stable within this acceptable range
              // Acceptable range: [minAcceptable, maxAcceptable] where:
              //   minAcceptable = target - regulationTolerance
              //   maxAcceptable = target
              // 
              // Regulation tolerance is configurable from settings (default: 20 mbar, loaded from test-timeouts.config.json)
              // Example: target=150 mbar, tolerance=20 mbar â†’ acceptable range: [130, 150] mbar
              // 
              // Pressure control strategy:
              // 1. If pressure is IN acceptable range: Count consecutive stable readings (need 5 consecutive)
              // 2. If 5 consecutive readings are stable: Close valves and remove from pending (ready for STABILIZING phase)
              // 3. If pressure is OUTSIDE acceptable range: Adjust pressure using inlet/outlet valve pulses
              
              // Regulation tolerance: pressure must be between (target - tolerance) and target
              // Acceptable range: [target - tolerance, target]
              const minAcceptable = target - tolerance;
              const maxAcceptable = target;
              const isWithinTolerance = current >= minAcceptable && current <= maxAcceptable;

              if (isWithinTolerance) {
                // Pressure is within acceptable range (between target-tolerance and target)
                // REQUIREMENT: Need 5 consecutive stable readings before state transition
                state.consecutiveStable = (state.consecutiveStable ?? 0) + 1;
                if (state.consecutiveStable >= 5) {
                  // Chamber is stable (5 consecutive readings in acceptable range)
                  // REQUIREMENT: Pressure confirmed to be stable within acceptable range before removal from regulation phase
                  // All chambers must complete regulation before global transition to STABILIZING phase
                  try {
                    console.log(`[REGULATING] Chamber ${chamber + 1}: Closing all valves - pressure stable (${current.toFixed(1)} mbar, target=${target.toFixed(1)} mbar, acceptable range: ${minAcceptable.toFixed(1)}-${maxAcceptable.toFixed(1)} mbar, consecutive stable: ${state.consecutiveStable})`);
                    await this.controlValveSafe(chamber, false, false);
                    // Verify valves are closed by reading pressure after a delay
                    await this.delay(REGULATION_POST_PULSE_DELAY_MS);
                    // Clear last pulse time since we're done regulating
                    lastPulseTime.delete(chamber);
                    // Remove from pending - chamber is ready for STABILIZING phase (will transition when all chambers complete)
                    pending.delete(chamber);
                    this.forceStatusBroadcast();
                  } catch (valveError) {
                    console.error(`[REGULATING ERROR] Chamber ${chamber + 1}: Failed to close valve:`, valveError);
                    state.failureReason = `Valve control failed: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                    throw new Error(`Chamber ${chamber + 1} valve control failed: ${valveError instanceof Error ? valveError.message : String(valveError)}`);
                  }
                }
              } else {
                // Pressure is outside acceptable range - need adjustment
                // REQUIREMENT: Reset stability counter when pressure exits acceptable range
                // Chamber must maintain pressure within acceptable range for 5 consecutive readings
                state.consecutiveStable = 0;
                
                // Debouncing: Check if enough time has passed since last pulse
                const now = Date.now();
                const lastPulse = lastPulseTime.get(chamber) || 0;
                const timeSinceLastPulse = now - lastPulse;
                
                if (timeSinceLastPulse < REGULATION_MIN_PULSE_INTERVAL_MS) {
                  // Too soon since last pulse - skip this iteration to prevent oscillations
                  const remainingTime = REGULATION_MIN_PULSE_INTERVAL_MS - timeSinceLastPulse;
                  console.log(`[REGULATING] Chamber ${chamber + 1}: Debouncing - waiting ${remainingTime.toFixed(0)}ms before next pulse (error=${error.toFixed(2)} mbar)`);
                  return;
                }
                
                try {
                  const pressureBeforePulse = current;
                  
                  // Determine valve timing level based on error magnitude
                  // Use absolute error value and configurable thresholds to determine timing level
                  const absError = Math.abs(error);
                  let pulseDurationMs: number;
                  let timingLevel: string;
                  
                  if (absError > this.valveTimingErrorThresholdLevel1) {
                    // Large error - use level 1 (150ms default)
                    pulseDurationMs = this.valveTimingRegulationLevel1Ms;
                    timingLevel = 'Level 1 (Large)';
                  } else if (absError > this.valveTimingErrorThresholdLevel2) {
                    // Medium error - use level 2 (100ms default)
                    pulseDurationMs = this.valveTimingRegulationLevel2Ms;
                    timingLevel = 'Level 2 (Medium)';
                  } else {
                    // Small error - use level 3 (50ms default)
                    pulseDurationMs = this.valveTimingRegulationLevel3Ms;
                    timingLevel = 'Level 3 (Small)';
                  }
                  
                  if (error > 0) {
                    // Pressure too low - pulse inlet valve to add pressure
                    console.log(`[REGULATING] Chamber ${chamber + 1}: Pulsing inlet valve - current=${current.toFixed(1)} mbar, target=${target.toFixed(1)} mbar, error=+${error.toFixed(2)} mbar (too low, ${timingLevel}, ${pulseDurationMs}ms)`);
                    
                    // Open inlet valve
                    await this.controlValveSafe(chamber, true, false);
                    // Wait for the pulse duration (controlValveSafe already includes VALVE_STABILIZATION_DELAY_MS)
                    // So we need to wait for the remaining pulse time
                    const remainingPulseTime = Math.max(0, pulseDurationMs - VALVE_STABILIZATION_DELAY_MS);
                    if (remainingPulseTime > 0) {
                      await this.delay(remainingPulseTime);
                    }
                    
                    // Close inlet valve
                    await this.controlValveSafe(chamber, false, false);
                    // Wait for pressure to stabilize after closing valve
                    await this.delay(REGULATION_POST_PULSE_DELAY_MS);
                    
                    // Verify pressure changed (read again to confirm)
                    try {
                      const verifyPressures = await this.readPressuresForChambers([chamber]);
                      const pressureAfterPulse = verifyPressures[chamber];
                      if (typeof pressureAfterPulse === 'number' && !Number.isNaN(pressureAfterPulse)) {
                        const pressureChange = pressureAfterPulse - pressureBeforePulse;
                        console.log(`[REGULATING] Chamber ${chamber + 1}: Inlet pulse complete - pressure changed from ${pressureBeforePulse.toFixed(1)} to ${pressureAfterPulse.toFixed(1)} mbar (Î”${pressureChange > 0 ? '+' : ''}${pressureChange.toFixed(1)} mbar)`);
                        state.current_pressure = pressureAfterPulse;
                      }
                    } catch (verifyError) {
                      console.warn(`[REGULATING WARNING] Chamber ${chamber + 1}: Could not verify pressure after inlet pulse:`, verifyError);
                    }
                    
                    // Record pulse time for debouncing
                    lastPulseTime.set(chamber, Date.now());
                    console.log(`[REGULATING] Chamber ${chamber + 1}: Inlet valve pulse completed (${pulseDurationMs}ms, ${timingLevel})`);
                  } else {
                    // Pressure too high - pulse outlet valve to reduce pressure
                    console.log(`[REGULATING] Chamber ${chamber + 1}: Pulsing outlet valve - current=${current.toFixed(1)} mbar, target=${target.toFixed(1)} mbar, error=${error.toFixed(2)} mbar (too high, ${timingLevel}, ${pulseDurationMs}ms)`);
                    
                    // Open outlet valve
                    await this.controlValveSafe(chamber, false, true);
                    // Wait for the pulse duration (controlValveSafe already includes VALVE_STABILIZATION_DELAY_MS)
                    // So we need to wait for the remaining pulse time
                    const remainingPulseTime = Math.max(0, pulseDurationMs - VALVE_STABILIZATION_DELAY_MS);
                    if (remainingPulseTime > 0) {
                      await this.delay(remainingPulseTime);
                    }
                    
                    // Close outlet valve
                    await this.controlValveSafe(chamber, false, false);
                    // Wait for pressure to stabilize after closing valve
                    await this.delay(REGULATION_POST_PULSE_DELAY_MS);
                    
                    // Verify pressure changed (read again to confirm)
                    try {
                      const verifyPressures = await this.readPressuresForChambers([chamber]);
                      const pressureAfterPulse = verifyPressures[chamber];
                      if (typeof pressureAfterPulse === 'number' && !Number.isNaN(pressureAfterPulse)) {
                        const pressureChange = pressureAfterPulse - pressureBeforePulse;
                        console.log(`[REGULATING] Chamber ${chamber + 1}: Outlet pulse complete - pressure changed from ${pressureBeforePulse.toFixed(1)} to ${pressureAfterPulse.toFixed(1)} mbar (Î”${pressureChange > 0 ? '+' : ''}${pressureChange.toFixed(1)} mbar)`);
                        state.current_pressure = pressureAfterPulse;
                      }
                    } catch (verifyError) {
                      console.warn(`[REGULATING WARNING] Chamber ${chamber + 1}: Could not verify pressure after outlet pulse:`, verifyError);
                    }
                    
                    // Record pulse time for debouncing
                    lastPulseTime.set(chamber, Date.now());
                    console.log(`[REGULATING] Chamber ${chamber + 1}: Outlet valve pulse completed (${pulseDurationMs}ms, ${timingLevel})`);
                  }
                } catch (valveError) {
                  console.error(`[REGULATING ERROR] Chamber ${chamber + 1}: Valve control failed:`, valveError);
                  state.failureReason = `Regulation valve error: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                  state.result = false;
                  
                  // Try to close valves on error
                  try {
                    await this.controlValveSafe(chamber, false, false);
                  } catch (closeError) {
                    console.error(`[REGULATING ERROR] Chamber ${chamber + 1}: Failed to close valves after error:`, closeError);
                  }
                  
                  // CRITICAL: Immediate termination on chamber failure
                  // Mark only this chamber as failed and stop the test immediately
                  const errorMsg = `Chamber ${chamber + 1} regulation failure: ${valveError instanceof Error ? valveError.message : String(valveError)}`;
                  this.updateStatus(`Chamber ${chamber + 1} failed during regulation - stopping test`, true);
                  this.forceStatusBroadcast();
                  throw new Error(errorMsg);
                }
              }
            } catch (chamberError) {
              console.error(`[REGULATING ERROR] Chamber ${chamber + 1}:`, chamberError);
              const state = this.chamberStates[chamber];
              state.failureReason = `Regulation error: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
              state.result = false;
              // CRITICAL: Immediate termination on chamber failure
              // Mark only this chamber as failed and stop the test immediately
              const errorMsg = `Chamber ${chamber + 1} regulation failure: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
              this.updateStatus(`Chamber ${chamber + 1} failed during regulation - stopping test`, true);
              this.forceStatusBroadcast();
              throw new Error(errorMsg);
            }
          }));

          this.updateProgress(activeChambers.length - pending.size, activeChambers.length, { phase: 'regulating' });
          
          // Broadcast pressure updates to frontend for real-time gauge rendering
          this.forceStatusBroadcast();
        } catch (pressureReadError) {
          console.error(`[REGULATING ERROR] Failed to read pressures:`, pressureReadError);
          this.updateStatus(`Error reading pressures during regulation: ${pressureReadError instanceof Error ? pressureReadError.message : String(pressureReadError)}`, true);
          // Continue loop to retry, but will timeout if persistent
        }

        await this.delay(REGULATION_POLL_DELAY_MS);
      }

      // All chambers have completed regulation - move all to STABILIZING phase together
      for (const chamber of activeChambers) {
        this.chamberStates[chamber].phase = ChamberPhase.STABILIZING;
      }
      this.forceStatusBroadcast();
    } catch (error) {
      console.error(`[REGULATING PHASE ERROR]`, error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.updateStatus(`Regulation phase error: ${errorMessage}`, true);
      
      // Save error to database (error_code and error_type will be extracted from error.config.json)
      await this.saveErrorToDatabase({
        error_message: errorMessage,
        error_type: 'Regulation Phase Error', // Will be overridden by error.config.json if found
        phase: 'REGULATING',
        status_message: this.currentStatusMessage,
        chamber_number: activeChambers.length === 1 ? activeChambers[0] + 1 : undefined,
        failure_reason: this.chamberStates.find(s => activeChambers.includes(s.chamber))?.failureReason || null,
      });
      
      // Ensure valves are closed on error
      try {
        await this.closeAllChamberValves(activeChambers);
      } catch (closeError) {
        console.error(`[REGULATING ERROR] Failed to close valves on error:`, closeError);
      }
      throw error;
    }
  }

  private async stabilizationPhase(activeChambers: number[]): Promise<boolean> {
    const start = Date.now();
    const durationMs = this.stabilizationDuration * 1000;
    let earlyFailureDetected = false;
    let initialStabilizationStarted = false; // Track if we've started stabilizing all chambers

    try {
      // CRITICAL: Start all chambers stabilizing simultaneously at the beginning
      // This ensures all chambers begin stabilization monitoring at the same time
      // Pressure readings must be sequential to avoid ADC race conditions
      if (!initialStabilizationStarted && activeChambers.length > 0) {
        console.log(`[STABILIZING] Starting simultaneous stabilization for ${activeChambers.length} chamber(s): ${activeChambers.map(c => c + 1).join(', ')}`);
        
        // Set all chambers to STABILIZING phase simultaneously
        await Promise.all(activeChambers.map(async (chamber) => {
          try {
            const state = this.chamberStates[chamber];
            state.phase = ChamberPhase.STABILIZING;
            state.pressureReadings = []; // Reset pressure readings array for stabilization
            state.consecutiveStable = 0; // Reset stability counter
            
            // NOTE: Filter history was cleared at the start of regulation phase
            // The filter continues from regulation through stabilization and testing
            // This ensures consistent filtered readings across all three phases
            
            console.log(`[STABILIZING] Chamber ${chamber + 1}: Stabilization started (simultaneous start)`);
          } catch (chamberError) {
            console.error(`[STABILIZING ERROR] Chamber ${chamber + 1}: Failed to initialize stabilization:`, chamberError);
            const state = this.chamberStates[chamber];
            state.failureReason = `Stabilization initialization error: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
            state.result = false;
          }
        }));
        
        initialStabilizationStarted = true;
        this.forceStatusBroadcast();
        
        // Small delay after initialization to allow state to settle
        await this.delay(50);
      }

      while (Date.now() - start < durationMs && !earlyFailureDetected) {
        this.ensureNotStopped();

        try {
          // CRITICAL: Read pressures SEQUENTIALLY to avoid ADC race conditions
          // The pressure sensor ADC is a single ADC with multiplexer - must read one channel at a time
          const pressures = await this.readPressuresForChambers(activeChambers);
          
          // Process all chambers in parallel and check for failures
          const stabilityChecks = await Promise.all(activeChambers.map(async (chamber) => {
            try {
              const state = this.chamberStates[chamber];
              const current = pressures[chamber];
              const target = state.pressure_target ?? state.pressureTarget ?? DEFAULT_TARGET_PRESSURE;

              // Validate pressure reading - readPressuresForChambers handles validation, but double-check
              if (typeof current !== 'number' || Number.isNaN(current) || current < 0) {
                console.warn(`[STABILIZING WARNING] Chamber ${chamber + 1}: Invalid pressure reading (${current}), skipping this iteration`);
                return { chamber, stable: true, variation: 0 };
              }

              // Update state with validated pressure
              state.current_pressure = current;
              state.pressureReadings = state.pressureReadings ?? [];
              state.pressureReadings.push(current);
              if (state.pressureReadings.length > 1000) {
                state.pressureReadings.shift();
              }

              // Broadcast pressure update to frontend for real-time gauge rendering
              // Note: forceStatusBroadcast is called at end of loop iteration for efficiency

              // Check stability during the phase - calculate ACTUAL variation (max - min) from recent readings
              // Stability variation means how much the pressure varies, not how far it is from target
              // Need at least 5 readings to calculate meaningful variation
              let variation = 0;
              if (state.pressureReadings.length >= 5) {
                const recentReadings = state.pressureReadings.slice(-10); // Use last 10 readings for variation calculation
                const minReading = Math.min(...recentReadings);
                const maxReading = Math.max(...recentReadings);
                variation = maxReading - minReading; // Actual variation range
              } else {
                // Not enough readings yet - don't fail, just track
                variation = 0;
              }
              
              // Only check variation if we have enough readings
              if (state.pressureReadings.length >= 5 && variation > this.stabilityVariationThreshold) {
                console.error(`[STABILIZING FAILURE] Chamber ${chamber + 1}: Stability failure detected during stabilization - variation ${variation.toFixed(1)} mbar > ${this.stabilityVariationThreshold} mbar (readings: ${state.pressureReadings.length}, range: ${Math.min(...state.pressureReadings.slice(-10)).toFixed(1)}-${Math.max(...state.pressureReadings.slice(-10)).toFixed(1)} mbar)`);
                state.result = false;
                const failureReason = `Stability variation ${variation.toFixed(1)} mbar > ${this.stabilityVariationThreshold} mbar`;
                state.failureReason = failureReason;
                this.updateStatus(`Chamber ${chamber + 1} stability failure (${variation.toFixed(1)} mbar) - stopping test`, true);
                
                // Save error to database for stability failure
                await this.saveErrorToDatabase({
                  error_message: failureReason,
                  error_type: 'Stability Failure',
                  phase: 'STABILIZING',
                  status_message: this.currentStatusMessage,
                  chamber_number: chamber + 1,
                  failure_reason: failureReason,
                });
                
                // Immediately broadcast failure to frontend
                this.forceStatusBroadcast();
                return { chamber, stable: false, variation };
              }

              return { chamber, stable: true, variation };
            } catch (chamberError) {
              console.error(`[STABILIZING ERROR] Chamber ${chamber + 1}:`, chamberError);
              const state = this.chamberStates[chamber];
              state.result = false;
              state.failureReason = `Stability check error: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
              this.forceStatusBroadcast();
              return { chamber, stable: false, variation: Infinity };
            }
          }));

          // Check if any chamber failed - if so, stop immediately
          for (const check of stabilityChecks) {
            if (!check.stable) {
              earlyFailureDetected = true;
              console.error(`[STABILIZING] Early failure detected - stopping stabilization phase immediately`);
              break;
            }
          }

          const elapsed = (Date.now() - start) / 1000;
          this.updateProgress(elapsed, this.stabilizationDuration, { phase: 'stabilizing' });
          
          // Broadcast pressure updates to frontend for real-time gauge rendering
          this.forceStatusBroadcast();
          
          // If failure detected, break out of loop immediately
          if (earlyFailureDetected) {
            break;
          }
        } catch (pressureReadError) {
          console.error(`[STABILIZING ERROR] Failed to read pressures:`, pressureReadError);
          const errorMessage = pressureReadError instanceof Error ? pressureReadError.message : String(pressureReadError);
          this.updateStatus(`Error reading pressures during stabilization: ${errorMessage}`, true);
          // CRITICAL: Only mark chambers as failed if they don't already have a failureReason
          // This ensures that only chambers that actually failed are marked, not all chambers
          earlyFailureDetected = true;
          // Don't mark all chambers - only mark if we can't identify which chamber failed
          // Individual chamber errors are already handled in the chamber processing loop above
          break;
        }

        await this.delay(STABILIZATION_POLL_DELAY_MS);
      }

      // If early failure was detected, skip final check and return false immediately
      if (earlyFailureDetected) {
        console.log('[STABILIZING] Early failure detected - skipping final stability check');
        this.forceStatusBroadcast();
        return false;
      }

      let stabilityPass = true;
        try {
          const pressures = await this.readPressuresForChambers(activeChambers);

        // Process all chambers in parallel for final stability check
        const stabilityResults = await Promise.all(activeChambers.map(async (chamber) => {
          try {
            const state = this.chamberStates[chamber];
            const current = pressures[chamber];
            const target = state.pressure_target ?? state.pressureTarget ?? DEFAULT_TARGET_PRESSURE;
            
            // Validate pressure reading (single validation check)
            if (typeof current !== 'number' || Number.isNaN(current) || current < 0) {
              console.error(`[STABILIZING ERROR] Chamber ${chamber + 1}: Invalid final pressure reading (${current})`);
              state.result = false;
              state.failureReason = 'Invalid pressure reading during stability check';
              // Immediately broadcast failure to frontend so gauge shows error visuals
              this.forceStatusBroadcast();
              return { chamber, pass: false, reason: 'Invalid pressure reading' };
            }

            state.current_pressure = current;
            
            // Calculate ACTUAL variation (max - min) from recent readings during stabilization
            // Stability variation means how much the pressure varies over time, not deviation from target
            let variation = 0;
            if (state.pressureReadings && state.pressureReadings.length >= 5) {
              const recentReadings = state.pressureReadings.slice(-10); // Use last 10 readings
              const minReading = Math.min(...recentReadings);
              const maxReading = Math.max(...recentReadings);
              variation = maxReading - minReading; // Actual variation range
            } else {
              // Not enough readings - calculate from current vs target as fallback
              variation = Math.abs(current - target);
            }

            if (variation > this.stabilityVariationThreshold) {
              state.result = false;
              const failureReason = state.pressureReadings && state.pressureReadings.length >= 5
                ? `Stability variation ${variation.toFixed(1)} mbar > ${this.stabilityVariationThreshold} mbar`
                : `Pressure deviation ${variation.toFixed(1)} mbar > ${this.stabilityVariationThreshold} mbar`;
              state.failureReason = failureReason;
              this.updateStatus(`Chamber ${chamber + 1} stability failure (${variation.toFixed(1)} mbar)`, true);
              
              // Save error to database for stability failure
              await this.saveErrorToDatabase({
                error_message: failureReason,
                error_type: 'Stability Failure',
                phase: 'STABILIZING',
                status_message: this.currentStatusMessage,
                chamber_number: chamber + 1,
                failure_reason: failureReason,
              });
              
              // Immediately broadcast failure to frontend so gauge shows error visuals
              this.forceStatusBroadcast();
              return { chamber, pass: false, reason: failureReason };
            } else {
              state.stabilityAchieved = true;
              state.phase = ChamberPhase.TESTING;
              return { chamber, pass: true, reason: null };
            }
          } catch (chamberError) {
            console.error(`[STABILIZING ERROR] Chamber ${chamber + 1} validation:`, chamberError);
            const state = this.chamberStates[chamber];
            state.result = false;
            state.failureReason = `Stability check error: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
            // Immediately broadcast failure to frontend so gauge shows error visuals
            this.forceStatusBroadcast();
            return { chamber, pass: false, reason: state.failureReason };
          }
        }));

        // Check if any chamber failed stability
        for (const result of stabilityResults) {
          if (!result.pass) {
            stabilityPass = false;
          }
        }
      } catch (finalReadError) {
        console.error(`[STABILIZING ERROR] Failed to read final pressures:`, finalReadError);
        const errorMessage = finalReadError instanceof Error ? finalReadError.message : String(finalReadError);
        this.updateStatus(`Error reading final pressures: ${errorMessage}`, true);
        stabilityPass = false;
        // CRITICAL: Only mark chambers as failed if they don't already have a failureReason
        // This ensures that only chambers that actually failed are marked, not all chambers
        // Individual chamber errors are already handled in the chamber processing loop above
        for (const chamber of activeChambers) {
          const state = this.chamberStates[chamber];
          // Only mark if not already marked as failed
          if (!state.failureReason) {
            state.result = false;
            state.failureReason = `Failed to read final pressure: ${errorMessage}`;
          }
        }
        
        // Save error to database
        await this.saveErrorToDatabase({
          error_message: errorMessage,
          error_type: 'Stabilization Phase Error',
          phase: 'STABILIZING',
          status_message: this.currentStatusMessage,
          chamber_number: activeChambers.length === 1 ? activeChambers[0] + 1 : undefined,
          failure_reason: activeChambers.map(c => this.chamberStates[c].failureReason).filter(Boolean).join('; ') || null,
        });
      }

      this.forceStatusBroadcast();
      return stabilityPass;
    } catch (error) {
      console.error(`[STABILIZING PHASE ERROR]`, error);
      this.updateStatus(`Stabilization phase error: ${error instanceof Error ? error.message : String(error)}`, true);
      this.forceStatusBroadcast();
      return false;
    }
  }

  private async testingPhase(activeChambers: number[]): Promise<boolean> {
    const start = Date.now();
    const durationMs = this.testDuration * 1000;
    let iteration = 0;

    try {
      while (Date.now() - start < durationMs) {
        this.ensureNotStopped();

        try {
          // CRITICAL: Read pressures SEQUENTIALLY to avoid ADC race conditions
          // The pressure sensor ADC is a single ADC with multiplexer - must read one channel at a time
          const pressures = await this.readPressuresForChambers(activeChambers);
          for (const chamber of activeChambers) {
            try {
              const state = this.chamberStates[chamber];
              const current = pressures[chamber];
              // TESTING phase requires pressure_threshold (no default value)
              const threshold = state.pressure_threshold ?? state.pressureThreshold;
              if (threshold === undefined || threshold === null) {
                const errorMsg = `Chamber ${chamber + 1}: pressure_threshold is required for TESTING phase but is not set`;
                console.error(`[TESTING ERROR] ${errorMsg}`);
                state.result = false;
                state.failureReason = errorMsg;
                this.updateStatus(`Chamber ${chamber + 1} error: pressure_threshold not set`, true);
                continue;
              }

              // Validate pressure reading - readPressuresForChambers handles validation, but double-check
              if (typeof current !== 'number' || Number.isNaN(current) || current < 0) {
                console.warn(`[TESTING WARNING] Chamber ${chamber + 1}: Invalid pressure reading (${current}), skipping this iteration`);
                continue;
              }

              // Update state with validated pressure
              state.current_pressure = current;
              state.pressureReadings = state.pressureReadings ?? [];
              state.pressureReadings.push(current);
              if (state.pressureReadings.length > 2000) {
                state.pressureReadings.shift();
              }

              if (iteration === 0) {
                state.start_pressure = current;
              }

              state.min_pressure = state.min_pressure !== undefined ? Math.min(state.min_pressure, current) : current;
              state.max_pressure = state.max_pressure !== undefined ? Math.max(state.max_pressure, current) : current;
              state.minPressure = state.min_pressure;
              state.maxPressure = state.max_pressure;

              // Note: Pressure updates are broadcast at end of loop iteration for efficiency

              if (state.enabled && current < threshold) {
                state.result = false;
                const failureReason = `Pressure below threshold (${current.toFixed(1)} < ${threshold.toFixed(1)})`;
                state.failureReason = failureReason;
                this.updateStatus(`Chamber ${chamber + 1} failed: pressure below threshold`, true);
                
                // Save error to database for pressure below threshold
                await this.saveErrorToDatabase({
                  error_message: failureReason,
                  error_type: 'Pressure Below Threshold',
                  phase: 'TESTING',
                  status_message: this.currentStatusMessage,
                  chamber_number: chamber + 1,
                  failure_reason: failureReason,
                });
                
                this.forceStatusBroadcast();
                
                // CRITICAL: Stop the test immediately when any chamber fails during testing phase
                // This ensures the test does not continue when a failure is detected
                console.error(`[TESTING ERROR] Chamber ${chamber + 1} failed: ${failureReason}. Stopping test immediately.`);
                this.runningTest = false;
                this.setTestState(TestState.ERROR);
                throw new Error(`Chamber ${chamber + 1} failed during testing phase: ${failureReason}`);
              }
            } catch (chamberError) {
              console.error(`[TESTING ERROR] Chamber ${chamber + 1}:`, chamberError);
              const state = this.chamberStates[chamber];
              state.result = false;
              state.failureReason = `Test error: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
              // CRITICAL: Immediate termination on chamber failure
              // Mark only this chamber as failed and stop the test immediately
              const errorMsg = `Chamber ${chamber + 1} failed during testing phase: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
              this.updateStatus(`Chamber ${chamber + 1} failed during testing - stopping test`, true);
              this.forceStatusBroadcast();
              this.runningTest = false;
              this.setTestState(TestState.ERROR);
              throw new Error(errorMsg);
            }
          }

          iteration += 1;
          const elapsed = (Date.now() - start) / 1000;
          this.updateProgress(elapsed, this.testDuration, { phase: 'testing' });
          
          // Broadcast pressure updates to frontend for real-time gauge rendering
          this.forceStatusBroadcast();
        } catch (pressureReadError) {
          console.error(`[TESTING ERROR] Failed to read pressures:`, pressureReadError);
          this.updateStatus(`Error reading pressures during test: ${pressureReadError instanceof Error ? pressureReadError.message : String(pressureReadError)}`, true);
          // Continue loop to retry
        }

        await this.delay(PRESSURE_READ_INTERVAL_MS);
      }

      try {
        const pressures = await this.readPressuresForChambers(activeChambers);
        for (const chamber of activeChambers) {
          try {
            const state = this.chamberStates[chamber];
            const current = pressures[chamber] ?? state.current_pressure;

            // Validate pressure reading
            if (typeof current !== 'number' || Number.isNaN(current)) {
              console.error(`[TESTING ERROR] Chamber ${chamber + 1}: Invalid final pressure reading`);
              state.result = false;
              state.failureReason = 'Invalid final pressure reading';
              continue;
            }

            const stats = this.computeStatistics(state.pressureReadings ?? []);

            state.current_pressure = current;
            state.final_pressure = current;
            state.test_complete = true;
            state.testComplete = true;
            state.mean_pressure = stats.mean;
            state.meanPressure = stats.mean;
            state.pressure_std = stats.std;
            state.pressureStd = stats.std;
            state.min_pressure = stats.min;
            state.max_pressure = stats.max;
            state.minPressure = stats.min;
            state.maxPressure = stats.max;

            if (state.result === null) {
              state.result = state.enabled ? true : null;
            }
          } catch (chamberError) {
            console.error(`[TESTING ERROR] Chamber ${chamber + 1} final processing:`, chamberError);
            const state = this.chamberStates[chamber];
            state.result = false;
            state.failureReason = `Final processing error: ${chamberError instanceof Error ? chamberError.message : String(chamberError)}`;
            // CRITICAL: Mark only this chamber as failed
            // Continue processing other chambers for final statistics, but this chamber is marked as failed
            // The error handler in runTestWorkflow will handle stopping the test if needed
          }
        }

        this.forceStatusBroadcast();
      } catch (finalReadError) {
        console.error(`[TESTING ERROR] Failed to read final pressures:`, finalReadError);
        const errorMessage = finalReadError instanceof Error ? finalReadError.message : String(finalReadError);
        this.updateStatus(`Error reading final test pressures: ${errorMessage}`, true);
        
        // Save error to database
        await this.saveErrorToDatabase({
          error_message: errorMessage,
          error_type: 'Testing Phase Error',
          phase: 'TESTING',
          status_message: this.currentStatusMessage,
          chamber_number: activeChambers.length === 1 ? activeChambers[0] + 1 : undefined,
          failure_reason: activeChambers.map(c => this.chamberStates[c].failureReason).filter(Boolean).join('; ') || null,
        });
        
        // CRITICAL: Only mark chambers as failed if they don't already have a failureReason
        // This ensures that only chambers that actually failed are marked, not all chambers
        // Individual chamber errors are already handled in the chamber processing loop above
        for (const chamber of activeChambers) {
          const state = this.chamberStates[chamber];
          // Only mark if not already marked as failed
          if (!state.failureReason) {
            state.result = false;
            state.failureReason = `Failed to read final pressure: ${errorMessage}`;
          }
        }
      }

      // Determine overall result
      const overallPass = activeChambers.every((chamber) => {
        const state = this.chamberStates[chamber];
        return state.result !== false;
      });
      
      // Printing is handled in completionPhase to avoid duplicate prints
      return overallPass;
    } catch (error) {
      console.error(`[TESTING PHASE ERROR]`, error);
      this.updateStatus(`Testing phase error: ${error instanceof Error ? error.message : String(error)}`, true);
      this.forceStatusBroadcast();
      // Mark all chambers as failed
      for (const chamber of activeChambers) {
        const state = this.chamberStates[chamber];
        state.result = false;
        state.failureReason = `Test phase error: ${error instanceof Error ? error.message : String(error)}`;
      }
      
      // CRITICAL: Re-throw the error to stop the test immediately
      // This ensures the test is stopped when any failure occurs during testing phase
      // The error will be caught by runTestWorkflow's error handler which will:
      // 1. Set runningTest = false
      // 2. Set test state to ERROR
      // 3. Perform emptying
      // 4. Save results
      throw error;
    }
  }

  private async completionPhase(activeChambers: number[], overallPass: boolean): Promise<void> {
    // CRITICAL: Check if test was stopped before proceeding with completion
    if (this.stopRequested || this.wasStopped) {
      throw new StopTestError();
    }

    // Save results, emit, and print BEFORE emptying phase
    // This allows the operator to get the label immediately after test completion
    // and while the system is emptying
    if (!this.stopRequested && !this.wasStopped) {
      await this.saveResults(overallPass, activeChambers);
      this.emitResult(overallPass, activeChambers);
      
      // Print labels for all test modes BEFORE emptying phase
      // This allows labels to be printed while emptying is happening
      await this.printModeResults(overallPass, activeChambers);
    }

    await this.performEmptying(activeChambers, { finalState: TestState.IDLE });
    
    // Check again after emptying (in case it was stopped during emptying)
    if (this.stopRequested || this.wasStopped) {
      throw new StopTestError();
    }
    
    // Reset all active chambers to idle state with pressure at 0
    this.resetChambersToIdle(activeChambers);
    
    // Update status after emptying completes
    if (!this.stopRequested && !this.wasStopped) {
      this.updateStatus(
        overallPass ? 'Test completed successfully' : 'Test completed with failures',
        true,
      );
    }
    
    // CRITICAL: Deep correction for reference mode - prepare system for next test
    // This ensures the system is ready to load reference and start the next test immediately
    if (this.testMode === 'reference' && !this.stopRequested && !this.wasStopped) {
      await this.performDeepCorrection(activeChambers);
    }
  }

  private logTestOutcome(overallPass: boolean, activeChambers: number[]): void {
    const outcome = overallPass ? 'PASS' : 'FAIL';
    const chamberSummaries = activeChambers.map((index) => {
      const state = this.chamberStates[index];
      const chamberResult = state.result === false ? 'FAIL' : state.result === true ? 'PASS' : 'N/A';
      const reason = state.failureReason ? ` (${state.failureReason})` : '';
      return `Chamber ${index + 1}: ${chamberResult}${reason}`;
    });

    const message = `Test result: ${outcome}${chamberSummaries.length ? ` | ${chamberSummaries.join(' | ')}` : ''}`;
    console.info(message);
    this.updateStatus(message, true);
  }


  private resetChambersToIdle(activeChambers: number[]): void {
    for (const chamber of activeChambers) {
      this.chamberStates[chamber].phase = ChamberPhase.IDLE;
      this.chamberStates[chamber].current_pressure = 0;
      
      // CRITICAL: Clear failureReason when resetting to idle
      // This prevents dismissed errors from being re-broadcast via IPC
      if (this.chamberStates[chamber].failureReason) {
        const normalizedError = this.normalizeError(this.chamberStates[chamber].failureReason);
        this.dismissedErrors.add(normalizedError);
        this.chamberStates[chamber].failureReason = null;
        this.lastBroadcastedFailureReasons.delete(chamber);
        if (process.env.NODE_ENV === 'development') {
          console.log(`[TestManager] Cleared failureReason for chamber ${chamber + 1} when resetting to idle`);
        }
      }
      
    }
  }

  /**
   * Perform deep correction after test completion in reference mode
   * This ensures the system is ready to load reference and start the next test immediately
   * 
   * Deep correction includes:
   * 1. Clearing pressure sensor filter history for all active chambers (removes artifacts from previous test)
   * 2. Ensuring all valves are properly closed
   * 3. Preserving loaded reference state for immediate reuse
   * 4. Resetting test state flags to allow next test
   */
  private async performDeepCorrection(activeChambers: number[]): Promise<void> {
    try {
      console.log(`[DEEP CORRECTION] Starting deep correction for reference mode (${activeChambers.length} chamber(s))`);
      
      // 1. Clear pressure sensor filter history for all active chambers
      // This removes any artifacts from the previous test that could affect the next test
      // CRITICAL: This must be done for all active chambers to ensure clean state
      for (const chamber of activeChambers) {
        try {
          await this.hardware.control('clearPressureHistory', {
            channel: chamber,
          });
          if (process.env.NODE_ENV === 'development') {
            console.log(`[DEEP CORRECTION] Cleared pressure sensor filter history for chamber ${chamber + 1}`);
          }
        } catch (filterError) {
          // Non-critical - log but continue
          console.warn(`[DEEP CORRECTION] Chamber ${chamber + 1}: Could not clear filter history:`, filterError);
        }
      }
      
      // 2. Ensure all valves are properly closed (safety check)
      try {
        await this.closeAllChamberValves(activeChambers);
        if (process.env.NODE_ENV === 'development') {
          console.log(`[DEEP CORRECTION] Verified all valves are closed`);
        }
      } catch (valveError) {
        // Non-critical - log but continue
        console.warn(`[DEEP CORRECTION] Could not verify valve closure:`, valveError);
      }
      
      // 3. Clear reference state in reference mode - user must scan new reference
      // CRITICAL: In reference mode, clear all reference state after test completion
      // This ensures the user must scan a new reference before starting the next test
      this.currentReference = null;
      this.loadedReferenceId = null;
      this.loadedBarcode = null;
      this.currentBarcode = null;
      this.currentCounter = null;
      this.loadedCounter = null;
      if (process.env.NODE_ENV === 'development') {
        console.log(`[DEEP CORRECTION] Cleared reference state in reference mode - waiting for new reference scan`);
      }
      
      // 4. Reset test state flags to allow next test
      // Note: runningTest and emptyingInProgress are already reset in the finally block of runTestWorkflow
      // But we ensure they're reset here as well for safety
      this.runningTest = false;
      this.emptyingInProgress = false;
      this.stopRequested = false;
      
      // 5. Set test state to IDLE to indicate system is ready for next test
      // Set flag so .then() block in runTest won't override IDLE state
      this.deepCorrectionPerformed = true;
      this.setTestState(TestState.IDLE);
      
      // 6. Force status broadcast to update UI with ready state
      this.forceStatusBroadcast();
      
      console.log(`[DEEP CORRECTION] Deep correction completed - system ready for next test in reference mode`);
    } catch (error) {
      // Non-critical - log error but don't throw
      // Deep correction failure should not prevent test completion
      console.error(`[DEEP CORRECTION ERROR] Failed to perform deep correction:`, error);
    }
  }

  private async performEmptying(
    activeChambers: number[],
    options: { immediate?: boolean; finalState?: TestState } = {},
  ): Promise<void> {
    if (!activeChambers.length) {
      if (options.finalState) {
        this.setTestState(options.finalState);
      }
      return;
    }

    const { immediate = false, finalState } = options;

    this.emptyingInProgress = true;
    this.setTestState(TestState.EMPTYING);
    // LEDs will be updated by setTestState, but also request update to ensure emptying state is reflected
    this.requestLEDUpdate(LEDStateDependency.EMPTYING_START);

    // Update mock hardware to emptying phase

    try {
      // Open outlet valves for all chambers in parallel
      await Promise.all(activeChambers.map(async (chamber) => {
        try {
          this.chamberStates[chamber].phase = ChamberPhase.EMPTYING;
          await this.controlValveSafe(chamber, false, true);
        } catch (valveError) {
          console.error(`[EMPTYING ERROR] Chamber ${chamber + 1}: Failed to open outlet valve:`, valveError);
          this.updateStatus(`Warning: Chamber ${chamber + 1} outlet valve may not have opened`, true);
          // Continue with other chambers
        }
      }));

      const start = Date.now();
      const timeoutMs = (immediate ? this.emptyingDuration + 5 : this.emptyingDuration) * 1000;

      while (Date.now() - start < timeoutMs) {
        try {
          const pressures = await this.readPressuresForChambers(activeChambers);
          let allEmpty = true;

          // Process all chambers in parallel
          const emptyResults = await Promise.all(activeChambers.map(async (chamber) => {
            try {
              const pressure = pressures[chamber] ?? this.chamberStates[chamber].current_pressure;
              
              // Validate pressure reading
              if (typeof pressure === 'number' && !Number.isNaN(pressure) && pressure >= 0) {
                this.chamberStates[chamber].current_pressure = pressure;
                const isEmpty = pressure <= EMPTY_PRESSURE_THRESHOLD;
                return { chamber, isEmpty, pressure };
              } else {
                console.warn(`[EMPTYING WARNING] Chamber ${chamber + 1}: Invalid pressure reading (${pressure})`);
                return { chamber, isEmpty: false, pressure: pressure || 0 };
              }
            } catch (chamberError) {
              console.error(`[EMPTYING ERROR] Chamber ${chamber + 1}:`, chamberError);
              // Continue with other chambers - assume not empty on error
              return { chamber, isEmpty: false, pressure: 0 };
            }
          }));

          // Check if all chambers are empty
          for (const result of emptyResults) {
            if (!result.isEmpty) {
              allEmpty = false;
            }
          }

          if (allEmpty) {
            break;
          }

          // CRITICAL: Only broadcast if there are actual changes
          // During emptying, we don't want to repeatedly broadcast the same status
          // The buildDeltaStatus method will handle filtering, but we can optimize here
          // by only broadcasting when pressure actually changes significantly
          this.forceStatusBroadcast();
        } catch (pressureReadError) {
          console.error(`[EMPTYING ERROR] Failed to read pressures:`, pressureReadError);
          this.updateStatus(`Error reading pressures during emptying: ${pressureReadError instanceof Error ? pressureReadError.message : String(pressureReadError)}`, true);
          // Continue loop to retry
        }

        await this.delay(EMPTYING_POLL_DELAY_MS);
      }

      // Close all valves after emptying
      try {
        await this.closeAllChamberValves(activeChambers);
      } catch (valveError) {
        console.error(`[EMPTYING ERROR] Failed to close all valves:`, valveError);
        this.updateStatus(`Warning: Some valves may not have closed properly after emptying`, true);
        // Don't throw - emptying is mostly complete
      }

      // Always set chambers to IDLE after emptying
      this.resetChambersToIdle(activeChambers);

      this.forceStatusBroadcast();
    } catch (error) {
      // CRITICAL: If test was stopped, don't treat it as an error
      if (error instanceof StopTestError) {
        // CRITICAL: Clear all chamber failureReasons when test is stopped
        // This prevents errors from being extracted and displayed in frontend
        for (let i = 0; i < this.chamberStates.length; i++) {
          const state = this.chamberStates[i];
          if (state) {
            state.failureReason = null;
          }
        }
        // Clear status message - test was stopped, no error to show
        this.updateStatus('', false);
        // Ensure valves are closed
        try {
          await this.closeAllChamberValves(activeChambers);
        } catch (closeError) {
          console.error(`[EMPTYING ERROR] Failed to close valves on stop:`, closeError);
        }
        this.forceStatusBroadcast();
        // Re-throw to be handled by caller
        throw error;
      }

      console.error(`[EMPTYING PHASE ERROR]`, error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.updateStatus(`Emptying phase error: ${errorMessage}`, true);
      
      // Save error to database
      await this.saveErrorToDatabase({
        error_message: errorMessage,
        error_type: 'Emptying Phase Error',
        phase: 'EMPTYING',
        status_message: this.currentStatusMessage,
        chamber_number: activeChambers.length === 1 ? activeChambers[0] + 1 : undefined,
        failure_reason: activeChambers.map(c => this.chamberStates[c].failureReason).filter(Boolean).join('; ') || null,
      });
      
      // Ensure valves are closed on error
      try {
        await this.closeAllChamberValves(activeChambers);
      } catch (closeError) {
        console.error(`[EMPTYING ERROR] Failed to close valves on error:`, closeError);
      }
      this.forceStatusBroadcast();
      // Don't throw - allow test to complete even if emptying had issues
    } finally {
      this.emptyingInProgress = false;
      // Request LED update to reflect emptying completion
      this.requestLEDUpdate(LEDStateDependency.EMPTYING_COMPLETE);
    }

    if (finalState) {
      this.setTestState(finalState);
    } else if (!this.runningTest && !this.stopRequested) {
      this.setTestState(TestState.IDLE);
    }
  }

  private async saveResults(overallPass: boolean, activeChambers: number[], customNotes?: string): Promise<void> {
    // CRITICAL: Never save test results when test was stopped by user
    // Stopped tests are not failures and should not be recorded in history
    // Use wasStopped flag (persistent) in addition to stopRequested (may be reset)
    if (this.stopRequested || this.wasStopped) {
      console.log('[saveResults] Test was stopped - skipping save to history');
      return;
    }

    if (this.databaseSaveCompleted) {
      return;
    }

    // operator_id is now stored as TEXT (id_number), not INTEGER
    // Use 'N/A' when no user is logged in (NONE role)
    const operatorId = this.currentUserId || 'N/A';
    
    // Determine failure notes based on chamber failure reasons or custom notes
    let failureNotes: string | null = null;
    if (customNotes) {
      // Use custom notes if provided (e.g., for stopped tests)
      failureNotes = customNotes;
    } else if (!overallPass) {
      const failureReasons = activeChambers
        .map(c => this.chamberStates[c]?.failureReason)
        .filter(Boolean);
      
      if (failureReasons.length > 0) {
        // Check if test had an error
        if (failureReasons.some(r => r?.includes('Test error:'))) {
          failureNotes = 'Test error occurred during execution';
        } else {
          failureNotes = 'Automatic failure detected by system';
        }
      } else {
        failureNotes = 'Automatic failure detected by system';
      }
    }
    
    // Get chamber count from build-time constant
    // CRITICAL: Chamber count is ONLY checked at build time (npm run build)
    // In production, it works according to the chamber_count set before building
    // No runtime reading from system.config.json - uses build-time constant only
    const buildTimeChamberCount = this.database.getChamberCount();
    
    // Filter chambers to only include those within build-time chamber_count
    // chamberStates array is initialized with CHAMBER_COUNT elements (build-time constant)
    // We only save chambers 1 to buildTimeChamberCount (ensures compliance with build-time config)
    const chambers = this.chamberStates
      .slice(0, buildTimeChamberCount) // Only take first N chambers up to build-time count
      .map((state, idx) => ({
        chamber_number: idx + 1,
        is_enabled: state.enabled,
        pressure_target: state.pressure_target ?? state.pressureTarget ?? DEFAULT_TARGET_PRESSURE,
        pressure_threshold:
          state.pressure_threshold ??
          state.pressureThreshold ??
          (state.pressure_target ?? DEFAULT_TARGET_PRESSURE) - DEFAULT_THRESHOLD_DELTA,
        pressure_tolerance: state.pressure_tolerance ?? state.pressureTolerance ?? DEFAULT_TOLERANCE,
        initial_pressure: state.start_pressure ?? 0,
        final_pressure: state.final_pressure ?? 0,
        min_pressure: state.min_pressure ?? 0,
        max_pressure: state.max_pressure ?? 0,
        average_pressure: state.mean_pressure ?? state.meanPressure ?? 0,
        result: state.enabled ? (state.result === false ? 0 : 1) : 0,
        failure_reason: state.failureReason ?? null,
      }));

    // Prepare payload data for error logging (in case of failure)
    // Defined outside try block so it's accessible in catch block
    const payloadData = {
      operator_id: operatorId,
      operator_username: this.currentUserName || null,
      test_mode: this.testMode,
      overall_result: overallPass ? 1 : 0,
      build_time_chamber_count: buildTimeChamberCount,
      chambers_count: chambers.length,
    };

    try {
      console.log('[saveResults] Saving test result to database...', {
        operator_id: operatorId,
        operator_username: this.currentUserName,
        test_mode: this.testMode,
        overall_result: overallPass,
        build_time_chamber_count: buildTimeChamberCount,
        chambers_to_save: chambers.length
      });

      // If test run was created at start (currentTestId exists), update it
      // Otherwise, create new test result (backward compatibility)
      if (this.currentTestId) {
        // Update existing test run with complete data
        await this.database.updateTestResult(this.currentTestId, {
          test_duration: Math.floor(this.testDuration),
          overall_result: overallPass ? 1 : 0,
          notes: failureNotes,
          chambers: chambers,
        });
        console.log(`âœ… [saveResults] Test result updated successfully for ID: ${this.currentTestId}`);
      } else {
        // Backward compatibility: create new test result if placeholder wasn't created
        const payload = {
          operator_id: operatorId,
          operator_username: this.currentUserName || null,
          reference_id: null,
          reference_barcode:
            this.testMode === 'reference' || this.testMode === 'sequential' ? this.currentReference : null,
          barcode: this.testMode === 'sequential' ? this.currentBarcode : null,
          counter_value: this.testMode === 'sequential' ? this.currentCounter : null,
          counter_override: this.currentOverride,
          override_reason: this.currentOverrideReason,
          test_mode: this.testMode,
          test_duration: Math.floor(this.testDuration),
          overall_result: overallPass ? 1 : 0,
          notes: failureNotes,
          chambers: chambers,
        };
        const testRunId = await this.database.createTestResult(payload);
        this.currentTestId = testRunId;
        console.log(`âœ… [saveResults] Test result saved successfully with ID: ${testRunId}`);
      }
      
      this.databaseSaveCompleted = true;
      
      // ALWAYS try to link override if barcode exists, regardless of currentOverride flag
      // This ensures overrides are linked even if the flag wasn't set properly
      // The override might have been applied but currentOverride not set due to timing issues
      if (this.currentBarcode && this.currentTestId) {
        try {
          // Get reference_barcode for better matching (convert null to undefined for type compatibility)
          const referenceBarcode = (this.testMode === 'reference' || this.testMode === 'sequential') 
            ? (this.currentReference || undefined) 
            : undefined;
          // Try to link override - this will find the most recent unlinked override for this barcode
          const linked = await this.database.linkOverrideToTestResult(this.currentBarcode, this.currentTestId, referenceBarcode);
          
          // If override was linked but currentOverride wasn't set, update it for consistency
          if (linked && !this.currentOverride) {
            console.log(`[saveTestResult] Override linked for test ${this.currentTestId} but currentOverride flag was not set - this is now fixed`);
            this.currentOverride = true;
          }
        } catch (error) {
          console.warn('Unable to link override to test result:', error);
        }
      }
    } catch (error) {
      console.error('âŒ CRITICAL: Unable to save test result to database:', error);
      console.error('   Payload data that failed to save:', JSON.stringify(payloadData, null, 2));
      // Re-throw to ensure the error is visible
      throw error;
    }
  }

  private emitResult(overall: boolean, activeChambers: number[]): void {
    if (!this.resultCallback) {
      return;
    }

    const payload: ChamberResultSummary[] = activeChambers.map((index) => {
      const state = this.chamberStates[index];
      return {
        chamber_index: index,
        enabled: state.enabled,
        result: state.result,
        target_pressure: state.pressure_target ?? state.pressureTarget,
        start_pressure: state.start_pressure,
        final_pressure: state.final_pressure,
        mean_pressure: state.mean_pressure ?? state.meanPressure,
        pressure_std: state.pressure_std ?? state.pressureStd,
        threshold: state.pressure_threshold ?? state.pressureThreshold,
        stabilityAchieved: state.stabilityAchieved ?? false,
        failureReason: state.failureReason ?? null,
      };
    });

    try {
      this.resultCallback(overall, payload);
    } catch (error) {
      console.error('Result callback error:', error);
    }
  }

  private buildDeltaStatus(current: TestStatus): Partial<TestStatus> {
    if (!this.previousState) {
      return current;
    }

    const delta: Partial<TestStatus> = {
      timestamp: current.timestamp,
    };

    if (this.previousState.test_state !== current.test_state) {
      delta.test_state = current.test_state;
    }

    if (this.previousState.elapsed_sec !== current.elapsed_sec) {
      delta.elapsed_sec = current.elapsed_sec;
    }

    // Filter to only compare configured chambers
    const currentFiltered = current.chambers.filter((ch, idx) => idx < CHAMBER_COUNT);
    const prevFiltered = this.previousState?.chambers?.filter((ch, idx) => idx < CHAMBER_COUNT) || [];
    
    // Pressure change threshold: 0.1 mbar (detects meaningful changes, avoids floating point precision issues)
    const PRESSURE_CHANGE_THRESHOLD = 0.1;
    
    const changedChambers = currentFiltered.filter((chamber, idx) => {
      const prev = prevFiltered[idx];
      if (!prev) {
        return true; // New chamber, always include
      }
      
      // Check for changes using threshold-based comparison for pressure
      const pressureChanged = prev.current_pressure === undefined || 
                             chamber.current_pressure === undefined ||
                             Math.abs((prev.current_pressure || 0) - (chamber.current_pressure || 0)) >= PRESSURE_CHANGE_THRESHOLD;
      
      // Also check if failureReason changed (critical for error detection via IPC)
      // CRITICAL: Only broadcast failureReason if it's new AND not dismissed
      let failureReasonChanged = false;
      if (prev.failureReason !== chamber.failureReason) {
        if (chamber.failureReason) {
          // Check if this error was previously dismissed
          const normalizedError = this.normalizeError(chamber.failureReason);
          if (!this.dismissedErrors.has(normalizedError)) {
            // Check if this is the same error as last broadcasted for this chamber
            const lastBroadcasted = this.lastBroadcastedFailureReasons.get(chamber.chamber);
            if (lastBroadcasted !== chamber.failureReason) {
              failureReasonChanged = true;
              // Update last broadcasted for this chamber
              this.lastBroadcastedFailureReasons.set(chamber.chamber, chamber.failureReason);
            }
          }
          // Error was dismissed - don't broadcast (no logging to avoid spam)
        } else {
          // failureReason was cleared - this is a change
          failureReasonChanged = true;
          this.lastBroadcastedFailureReasons.delete(chamber.chamber);
        }
      }
      
      return (
        prev.enabled !== chamber.enabled ||
        pressureChanged ||
        prev.phase !== chamber.phase ||
        prev.result !== chamber.result ||
        failureReasonChanged
      );
    });

    if (changedChambers.length > 0) {
      delta.chambers = changedChambers;
    }

    // CRITICAL: Include status_message in delta if it changed or contains error keywords
    // This ensures error messages are broadcast immediately via IPC
    // BUT: Don't broadcast if the error was previously dismissed
    const prevStatusMessage = this.previousState.status_message || '';
    const currentStatusMessage = current.status_message || '';
    
    if (prevStatusMessage !== currentStatusMessage) {
      // Status message changed - check if it's a dismissed error
      if (currentStatusMessage) {
        const lowerStatus = currentStatusMessage.toLowerCase();
        const hasErrorKeyword = lowerStatus.includes('error') || 
                               lowerStatus.includes('timeout') || 
                               lowerStatus.includes('failed') ||
                               lowerStatus.includes('phase error') ||
                               lowerStatus.includes('fill timeout') ||
                               lowerStatus.includes('regulation timeout') ||
                               lowerStatus.includes('emptying timeout') ||
                               lowerStatus.includes('stability') ||
                               lowerStatus.includes('pressure below') ||
                               lowerStatus.includes('below threshold');
        
        if (hasErrorKeyword) {
          // Check if this error was previously dismissed
          const normalizedError = this.normalizeError(currentStatusMessage);
          if (!this.dismissedErrors.has(normalizedError)) {
            // Not dismissed - broadcast it
            delta.status_message = current.status_message;
            this.lastBroadcastedStatusMessage = currentStatusMessage;
          } else if (process.env.NODE_ENV === 'development') {
            // Error was dismissed - don't broadcast
            console.log(`[TestManager] Skipping broadcast of dismissed status message: ${currentStatusMessage.substring(0, 50)}`);
          }
        } else {
          // Not an error message - always broadcast
          delta.status_message = current.status_message;
          this.lastBroadcastedStatusMessage = currentStatusMessage;
        }
      } else {
        // Status message cleared - broadcast the change
        delta.status_message = current.status_message;
        this.lastBroadcastedStatusMessage = '';
      }
    } else if (currentStatusMessage) {
      // Status message hasn't changed - check if we should still broadcast it
      // CRITICAL: During emptying, the same status_message is broadcast repeatedly
      // We should NOT include it in delta if:
      // 1. It's the same as last broadcasted AND it's an error that was dismissed
      // 2. It's the same as last broadcasted AND we've already broadcast it (prevent duplicates)
      const lowerStatus = currentStatusMessage.toLowerCase();
      const hasErrorKeyword = lowerStatus.includes('error') || 
                             lowerStatus.includes('timeout') || 
                             lowerStatus.includes('failed') ||
                             lowerStatus.includes('phase error') ||
                             lowerStatus.includes('fill timeout') ||
                             lowerStatus.includes('regulation timeout') ||
                             lowerStatus.includes('emptying timeout') ||
                             lowerStatus.includes('stability') ||
                             lowerStatus.includes('pressure below') ||
                             lowerStatus.includes('below threshold');
      if (hasErrorKeyword) {
        // Check if this error was previously dismissed
        const normalizedError = this.normalizeError(currentStatusMessage);
        if (this.dismissedErrors.has(normalizedError)) {
          // Error was dismissed - don't include it (prevents repeated broadcasts during emptying)
          if (process.env.NODE_ENV === 'development') {
            console.log(`[TestManager] Skipping broadcast of dismissed status message (unchanged): ${currentStatusMessage.substring(0, 50)}`);
          }
          // Don't include in delta
        } else if (currentStatusMessage === this.lastBroadcastedStatusMessage) {
          // Same message as last broadcast - don't include it again (prevents repeated broadcasts)
          // This is especially important during emptying when status_message doesn't change
          // Only include if it's a new error message
          if (process.env.NODE_ENV === 'development') {
            // Log occasionally to avoid spam (every 10th time)
            if (Math.random() < 0.1) {
              console.log(`[TestManager] Skipping duplicate status message broadcast: ${currentStatusMessage.substring(0, 50)}`);
            }
          }
          // Don't include in delta
        } else {
          // New error message (not dismissed, not same as last) - include it
          delta.status_message = current.status_message;
          this.lastBroadcastedStatusMessage = currentStatusMessage;
        }
      } else {
        // Not an error message - only include if it changed from last broadcasted
        if (currentStatusMessage !== this.lastBroadcastedStatusMessage) {
          delta.status_message = current.status_message;
          this.lastBroadcastedStatusMessage = currentStatusMessage;
        }
      }
    }

    return delta;
  }

  private hasChanges(delta: Partial<TestStatus>): boolean {
    return (
      delta.test_state !== undefined ||
      delta.elapsed_sec !== undefined ||
      (delta.chambers !== undefined && delta.chambers.length > 0) ||
      delta.status_message !== undefined
    );
  }

  private getActiveChambers(): number[] {
    return this.chamberStates.filter((state) => state.enabled).map((state) => state.chamber);
  }

  /**
   * Read pressures for multiple chambers with retry logic and validation
   * Returns a record of chamber index to pressure value
   */
  /**
   * Read pressures for multiple chambers
   * 
   * CRITICAL: This method reads chambers SEQUENTIALLY (not in parallel) to avoid race conditions.
   * 
   * Technical Details:
   * - The pressure sensor ADC is a single ADC chip with a multiplexer (not multiple ADCs)
   * - Only one channel can be read at a time
   * - Concurrent reads cause interference where all chambers show the same value
   * - Channel mapping: Chamber 0 â†’ A0, Chamber 1 â†’ A1, Chamber 2 â†’ A2
   * 
   * TIMING: The PressureSensor requires 50ms settling time between channel switches.
   * This delay ensures:
   * - ADC multiplexer switches channels properly
   * - Input signal settles after channel switch (prevents MUX crosstalk)
   * - Prevents configuration register conflicts
   * - Ensures accurate pressure readings
   * 
   * FILTERING: Pressure readings use filtered values (Kalman filter) for REGULATING, STABILIZING, and TESTING phases.
   * Unfiltered readings (median filter) are used for other phases for faster response.
   * The PressureSensor's internal settling time and 32 SPS data rate provide noise rejection.
   * TestManager applies its own validation and error handling.
   * 
   * GAUGE RENDERING: Updates are broadcast immediately after each chamber reading
   * to ensure smooth, real-time gauge rendering. The sequential reading delay
   * is a hardware constraint but does not affect gauge update smoothness.
   * 
   * @param chambers Array of chamber indices to read
   * @param updateGaugesImmediately If true, update state and broadcast after each reading (default: true)
   * @returns Record mapping chamber index to pressure value in mbar (filtered during REGULATING/STABILIZING/TESTING phases, validated)
   */
  private async readPressuresForChambers(chambers: number[], updateGaugesImmediately: boolean = true): Promise<Record<number, number>> {
    const readings: Record<number, number> = {};

    // CRITICAL: Read chambers SEQUENTIALLY with proper delays to avoid race conditions
    // The pressure sensor ADC is a single ADC with multiplexer - concurrent reads interfere with each other
    // Each channel must be read one at a time with settling time between channel switches
    // PressureSensor internally handles 50ms settling time, but we add delay here for:
    // 1. Ensuring previous channel read completes fully
    // 2. Allowing ADC configuration register to stabilize
    // 3. Preventing multiplexer conflicts
    for (let i = 0; i < chambers.length; i++) {
      const chamber = chambers[i];
      let pressure: number | undefined = undefined;
      let lastError: any = null;
      
      // CRITICAL: Add delay between different chambers to allow ADC multiplexer to settle
      // PressureSensor requires 50ms settling time between channel switches
      // This delay ensures proper channel switching and prevents MUX crosstalk
      // The delay is a hardware requirement for accurate readings
      if (i > 0) {
        // Use 50ms delay to match PressureSensor's CHANNEL_SWITCH_SETTLING_MS requirement
        // This ensures proper settling time between channel switches
        await this.delay(50); // 50ms delay between chamber reads for proper ADC channel switching
      }
      
      // Retry logic for pressure reading
      // CRITICAL: Use filtered readings (Kalman) during REGULATING, STABILIZING, and TESTING phases for better stability
      // Use unfiltered readings (median filter) for other phases for faster response
      const chamberState = this.chamberStates[chamber];
      const useFiltered = chamberState?.phase === ChamberPhase.REGULATING || 
                          chamberState?.phase === ChamberPhase.STABILIZING || 
                          chamberState?.phase === ChamberPhase.TESTING;
      
      // CRITICAL: Each retry must respect channel switching settling time
      for (let attempt = 0; attempt < PRESSURE_READ_RETRY_COUNT; attempt++) {
        try {
          const response = await this.hardware.control('readPressure', {
            channel: chamber,
            filtered: useFiltered, // Use filtered readings during regulation, stabilization, and testing phases for better stability
          });
          
          // Extract pressure value from response
          const rawPressure =
            typeof response === 'number'
              ? response
              : typeof response?.pressure === 'number'
              ? response.pressure
              : undefined;
          
          // Validate pressure reading
          if (typeof rawPressure === 'number' && !Number.isNaN(rawPressure) && rawPressure >= 0 && rawPressure < 10000) {
            pressure = rawPressure;
            break; // Success, exit retry loop
          } else {
            // Invalid reading, log and retry
            if (attempt === 0) {
              console.warn(`[PRESSURE READ] Chamber ${chamber + 1}: Invalid pressure reading (${rawPressure}), retrying...`);
            }
            lastError = new Error(`Invalid pressure reading: ${rawPressure}`);
          }
        } catch (error) {
          lastError = error;
          if (attempt < PRESSURE_READ_RETRY_COUNT - 1) {
            // CRITICAL: On retry, ensure proper settling time for channel switch
            // PressureSensor requires 50ms settling time between channel switches
            // Use longer delay on retry to ensure proper settling
            await this.delay(Math.max(PRESSURE_READ_RETRY_DELAY_MS, 50));
          }
        }
      }
      
      // Use valid reading or fallback to last known value
      if (pressure !== undefined) {
        readings[chamber] = pressure;
      } else {
        // Fallback to last known pressure or 0
        const fallbackPressure = this.chamberStates[chamber]?.current_pressure ?? 0;
        readings[chamber] = fallbackPressure;
        
        // Log warning if we're using fallback
        if (this.chamberStates[chamber]?.current_pressure === undefined || this.chamberStates[chamber]?.current_pressure === 0) {
          console.warn(`[PRESSURE READ] Chamber ${chamber + 1}: Failed to read pressure after ${PRESSURE_READ_RETRY_COUNT} attempts, using fallback: ${fallbackPressure} mbar`, lastError);
        } else {
          console.warn(`[PRESSURE READ] Chamber ${chamber + 1}: Using last known pressure (${fallbackPressure.toFixed(1)} mbar) after read failure`, lastError);
        }
      }

      // CRITICAL: Update gauge immediately after each reading for smooth, real-time rendering
      // This ensures gauges update as soon as each chamber reading completes, not waiting for all chambers
      // The sequential reading delay is a hardware constraint but doesn't affect gauge smoothness
      if (updateGaugesImmediately && pressure !== undefined) {
        const state = this.chamberStates[chamber];
        if (state) {
          // Update state immediately - this ensures the reading is available for gauge rendering
          state.current_pressure = pressure;
          
          // Optimized broadcast: Update gauges immediately but throttle to prevent excessive IPC
          // This provides smooth, real-time gauge updates while respecting hardware sequential reading
          const now = Date.now();
          if (now - this.lastGaugeUpdateTime >= this.GAUGE_UPDATE_INTERVAL_MS) {
            // Throttled broadcast - ensures smooth updates without overwhelming IPC
            this.forceStatusBroadcast();
            this.lastGaugeUpdateTime = now;
          }
        }
      }
    }

    return readings;
  }

  private async closeAllChamberValves(chambers?: number[]): Promise<void> {
    if (!this.valveController) {
      this.valveController = this.hardware.getValveController();
    }
    const controller = this.valveController;
    // Use build-time chamber count if chambers not specified
    const defaultChambers = Array.from({ length: CHAMBER_COUNT }, (_, i) => i);
    const targets = chambers ?? defaultChambers;

    for (const chamber of targets) {
      try {
        await controller.controlValve(chamber, 'closeInlet');
        await controller.controlValve(chamber, 'closeOutlet');
      } catch (error) {
        console.warn(`Failed to close valves for chamber ${chamber}:`, error);
      }
    }
  }

  /**
   * Safely control valves for a chamber with proper error handling
   * @param chamber - Chamber index (0-based)
   * @param inlet - Whether to open inlet valve (true) or close it (false)
   * @param outlet - Whether to open outlet valve (true) or close it (false)
   * @throws Error if valve control fails critically
   */
  private async controlValveSafe(chamber: number, inlet: boolean, outlet: boolean): Promise<void> {
    if (!this.valveController) {
      this.valveController = this.hardware.getValveController();
    }

    const controller = this.valveController;
    
    // Validate chamber number
    if (chamber < 0 || chamber >= CHAMBER_COUNT) {
      throw new Error(`Invalid chamber number: ${chamber} (valid range: 0-${CHAMBER_COUNT - 1})`);
    }
    
    try {
      // Prevent both valves from being open simultaneously
      if (inlet && outlet) {
        console.warn(`[VALVE CONTROL] Chamber ${chamber + 1}: Both inlet and outlet requested, closing outlet first`);
        outlet = false;
      }

      if (inlet) {
        // Open inlet: ensure outlet is closed first, then open inlet
        try {
          await controller.controlValve(chamber, 'closeOutlet');
          await this.delay(10); // Small delay between valve operations
          await controller.controlValve(chamber, 'openInlet');
          console.log(`[VALVE CONTROL] Chamber ${chamber + 1}: Inlet valve opened, outlet valve closed`);
        } catch (error) {
          console.error(`[VALVE CONTROL ERROR] Chamber ${chamber + 1}: Failed to open inlet valve:`, error);
          throw new Error(`Failed to open inlet valve for chamber ${chamber + 1}: ${error instanceof Error ? error.message : String(error)}`);
        }
      } else if (outlet) {
        // Open outlet: ensure inlet is closed first, then open outlet
        try {
          await controller.controlValve(chamber, 'closeInlet');
          await this.delay(10); // Small delay between valve operations
          await controller.controlValve(chamber, 'openOutlet');
          console.log(`[VALVE CONTROL] Chamber ${chamber + 1}: Outlet valve opened, inlet valve closed`);
        } catch (error) {
          console.error(`[VALVE CONTROL ERROR] Chamber ${chamber + 1}: Failed to open outlet valve:`, error);
          throw new Error(`Failed to open outlet valve for chamber ${chamber + 1}: ${error instanceof Error ? error.message : String(error)}`);
        }
      } else {
        // Close both valves
        try {
          await controller.controlValve(chamber, 'closeInlet');
          await this.delay(10); // Small delay between valve operations
          await controller.controlValve(chamber, 'closeOutlet');
          console.log(`[VALVE CONTROL] Chamber ${chamber + 1}: All valves closed`);
        } catch (error) {
          console.error(`[VALVE CONTROL ERROR] Chamber ${chamber + 1}: Failed to close valves:`, error);
          throw new Error(`Failed to close valves for chamber ${chamber + 1}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      
      // Small delay after valve operation to allow hardware to stabilize
      await this.delay(VALVE_STABILIZATION_DELAY_MS);
    } catch (error) {
      // Re-throw if it's already our formatted error
      if (error instanceof Error && error.message.includes('Failed to')) {
        throw error;
      }
      // Otherwise, wrap and throw
      console.error(`[VALVE CONTROL ERROR] Chamber ${chamber + 1}: Unexpected valve control error:`, error);
      throw new Error(`Valve control error for chamber ${chamber + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Save error to database with error.config.json integration
   */
  private async saveErrorToDatabase(errorData: {
    error_message: string
    error_type?: string
    error_code?: string
    severity?: 'low' | 'medium' | 'high' | 'critical'
    chamber_number?: number
    phase?: string
    status_message?: string
    failure_reason?: string | null
    details?: string
  }): Promise<void> {
    try {
      // CRITICAL: Never save errors when test was stopped by user
      // Stopped tests are not failures and should not generate error logs
      // Use wasStopped flag (persistent) in addition to stopRequested (may be reset)
      if (this.stopRequested || this.wasStopped) {
        console.log('[saveErrorToDatabase] Test was stopped - skipping error save');
        return;
      }

      // Validate required field
      if (!errorData.error_message || typeof errorData.error_message !== 'string' || errorData.error_message.trim().length === 0) {
        console.error('[TestManager] Cannot save error: error_message is required and must be non-empty')
        return
      }

      // Load error config to extract error_code and error_type
      let errorCode: string | undefined = errorData.error_code
      let errorType: string | undefined = errorData.error_type
      let severity: 'low' | 'medium' | 'high' | 'critical' = errorData.severity || 'medium'
      
      try {
        const { loadErrorConfig, findErrorDefinition } = await import('../config/ErrorConfig')
        const errorConfig = loadErrorConfig()
        
        // Try to find error definition using the error message
        // Also try using failure_reason if available (more specific)
        const searchMessage = errorData.failure_reason || errorData.error_message
        const errorDef = findErrorDefinition(searchMessage, errorConfig)
        
        if (errorDef) {
          // Extract error code and type from config
          errorCode = errorDef.code || errorCode
          errorType = errorDef.message || errorType
          severity = (errorDef.severity as 'low' | 'medium' | 'high' | 'critical') || severity
          
          if (process.env.NODE_ENV === 'development') {
            console.log(`[TestManager] Error matched in config: code=${errorCode}, type=${errorType}, severity=${severity}`)
          }
        } else if (process.env.NODE_ENV === 'development') {
          console.log(`[TestManager] Error not found in config: "${searchMessage}"`)
        }
      } catch (configError: any) {
        // If error config loading fails, use fallback logic
        console.warn('[TestManager] Failed to load error config, using fallback:', configError?.message || configError)
      }
      
      // Fallback severity determination if not from config
      if (!errorData.severity && !errorCode) {
        const lowerMessage = errorData.error_message.toLowerCase()
        if (lowerMessage.includes('timeout')) {
          severity = 'high'
        } else if (lowerMessage.includes('critical') || lowerMessage.includes('fatal')) {
          severity = 'critical'
        } else if (lowerMessage.includes('warning')) {
          severity = 'low'
        }
      }

      // Normalize phase value
      let phase: string | undefined = errorData.phase || this.testState
      if (phase) {
        // Ensure phase matches valid values
        const validPhases = ['FILLING', 'REGULATING', 'STABILIZING', 'TESTING', 'EMPTYING', 'IDLE']
        if (!validPhases.includes(phase.toUpperCase())) {
          // Try to map common variations
          const phaseUpper = phase.toUpperCase()
          if (phaseUpper.includes('FILL')) phase = 'FILLING'
          else if (phaseUpper.includes('REGULAT')) phase = 'REGULATING'
          else if (phaseUpper.includes('STABILIZ')) phase = 'STABILIZING'
          else if (phaseUpper.includes('TEST')) phase = 'TESTING'
          else if (phaseUpper.includes('EMPTY')) phase = 'EMPTYING'
          else phase = undefined
        } else {
          phase = phase.toUpperCase()
        }
      }

      // Prepare data for database save
      const saveData = {
        error_message: errorData.error_message.trim(),
        error_type: errorType,
        error_code: errorCode,
        severity,
        test_id: this.currentTestId ?? undefined,
        test_timestamp: this.startTime > 0 ? (await require('../utils/TimeUtils').getCurrentTime()) : undefined,
        chamber_number: errorData.chamber_number,
        phase,
        status_message: errorData.status_message || this.currentStatusMessage,
        failure_reason: errorData.failure_reason ?? undefined,
        operator_id: this.currentUserId ?? undefined,
        operator_username: this.currentUserName ?? undefined,
        test_mode: this.testMode,
        reference_id: this.currentReference ?? undefined,
        barcode: this.currentBarcode ?? undefined,
        details: errorData.details,
      }

      // Save to database
      const errorId = await this.database.saveError(saveData)
      
      if (process.env.NODE_ENV === 'development') {
        console.log(`[TestManager] Error saved to database with ID: ${errorId}`)
      }
    } catch (dbError: any) {
      // Don't throw - error logging should not break the test flow
      // But log detailed error information for debugging
      console.error('[TestManager] Failed to save error to database:', dbError?.message || dbError)
      console.error('[TestManager] Error data:', JSON.stringify(errorData, null, 2))
      if (dbError?.stack) {
        console.error('[TestManager] Stack trace:', dbError.stack)
      }
    }
  }

  private computeStatistics(readings: number[]): { mean: number; std: number; min: number; max: number } {
    if (!readings.length) {
      return { mean: 0, std: 0, min: 0, max: 0 };
    }

    const min = Math.min(...readings);
    const max = Math.max(...readings);
    const mean = readings.reduce((acc, value) => acc + value, 0) / readings.length;
    const variance = readings.reduce((acc, value) => acc + Math.pow(value - mean, 2), 0) / readings.length;
    const std = Math.sqrt(variance);

    return { mean, std, min, max };
  }

  private updatePressureReadings() {
    if (this.runningTest || this.emptyingInProgress) {
      return;
    }

    this.chamberStates.forEach((chamber) => {
      if (chamber.enabled) {
        // Use unfiltered readings (no EMA filtering)
        this.hardware
          .control('readPressure', { 
            channel: chamber.chamber,
            filtered: false // Use unfiltered readings
          })
          .then((result) => {
            const pressure =
              typeof result === 'number'
                ? result
                : typeof result?.pressure === 'number'
                ? result.pressure
                : undefined;
            if (typeof pressure === 'number') {
              chamber.current_pressure = pressure;
            }
          })
          .catch((error) => {
            console.error(`Error reading pressure for chamber ${chamber.chamber}:`, error);
          });
      }
    });
  }

  private ensureNotStopped() {
    if (this.stopRequested) {
      throw new StopTestError();
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private updateStatus(message: string, log: boolean = false) {
    if (log) {
      console.info(message);
    }

    // CRITICAL: Filter out stop-related messages - they should never be stored or broadcast
    // Stopped tests are normal user actions, not errors or status updates
    if (message && typeof message === 'string') {
      const lowerMessage = message.toLowerCase().trim();
      if (lowerMessage.includes('stop requested') || 
          lowerMessage.includes('test stopped') || 
          lowerMessage.includes('stopped by') ||
          lowerMessage === 'test_stop_requested' ||
          lowerMessage.includes('test_stop_requested') ||
          lowerMessage === '') {
        // Clear status message instead of storing stop messages
        this.currentStatusMessage = '';
        // Still call status callback for logging if needed
        if (this.statusCallback) {
          try {
            this.statusCallback(this.testState, '');
          } catch (error) {
            console.error('Status callback error:', error);
          }
        }
        return; // Don't store or broadcast stop messages
      }
    }

    // CRITICAL: Check if this is a dismissed error before setting status message
    // This prevents dismissed errors from being re-broadcast via IPC
    if (message && message.trim() !== '') {
      const lowerMessage = message.toLowerCase();
      const hasErrorKeyword = lowerMessage.includes('error') || 
                             lowerMessage.includes('timeout') || 
                             lowerMessage.includes('failed') ||
                             lowerMessage.includes('phase error') ||
                             lowerMessage.includes('fill timeout') ||
                             lowerMessage.includes('regulation timeout') ||
                             lowerMessage.includes('emptying timeout') ||
                             lowerMessage.includes('stability') ||
                             lowerMessage.includes('pressure below') ||
                             lowerMessage.includes('below threshold');
      
      if (hasErrorKeyword) {
        // Check if this error was previously dismissed
        const normalizedError = this.normalizeError(message);
        if (this.dismissedErrors.has(normalizedError)) {
          if (process.env.NODE_ENV === 'development') {
            console.log(`[TestManager] Skipping updateStatus for dismissed error: ${message.substring(0, 50)}`);
          }
          // Don't update status message if error was dismissed
          // But still call status callback if provided (for logging purposes)
          if (this.statusCallback) {
            try {
              this.statusCallback(this.testState, message);
            } catch (error) {
              console.error('Status callback error:', error);
            }
          }
          return; // Don't update currentStatusMessage
        }
      }
    }

    // Store status message for IPC broadcast
    this.currentStatusMessage = message;

    if (this.statusCallback) {
      try {
        this.statusCallback(this.testState, message);
      } catch (error) {
        console.error('Status callback error:', error);
      }
    }
  }

  private updateProgress(current: number, total: number, info?: any) {
    if (!this.progressCallback) {
      return;
    }

    try {
      this.progressCallback(current, total, info ?? {});
    } catch (error) {
      console.error('Progress callback error:', error);
    }
  }

  private async printModeResults(overallPass: boolean, activeChambers: number[]): Promise<void> {
    await this.printManualModeResult(overallPass, activeChambers);
    await this.printSequentialModeResult(overallPass, activeChambers);
    await this.printReferenceModeResult(overallPass, activeChambers);
  }

  private async printManualModeResult(overallPass: boolean, activeChambers: number[]): Promise<void> {
    if (!overallPass) {
      return;
    }

    if (this.testMode !== 'manual') {
      return;
    }

    // Allow printing even with mock hardware for testing
    // if (this.currentTestUsesMockHardware) {
    //   return;
    // }

    if (!activeChambers.length) {
      return;
    }

    const allPassed = activeChambers.every((index) => {
      const state = this.chamberStates[index];
      if (!state || !state.enabled) {
        return true;
      }
      return state.result === true;
    });

    if (!allPassed) {
      return;
    }

    try {
      const printer = this.hardware.getPrinter();
      // Get project root: from dist/main/services/ go up to project root, or use cwd if in dev
      const projectRoot = __dirname.includes('/dist/') 
        ? path.resolve(__dirname, '../../../') 
        : process.cwd();
      const labelPath = path.resolve(projectRoot, 'main/hardware/Label_Manual_Mode.zpl');
      const template = await fsPromises.readFile(labelPath, 'utf8');

      // Get RTC time for label
      const { getCurrentTime } = require('../utils/TimeUtils');
      const now = await getCurrentTime();
      const pad = (value: number) => value.toString().padStart(2, '0');
      const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
      const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

      const operatorId = this.currentUserId ?? this.currentUserName ?? '';

      const replacements: Record<string, string> = {
        OPERATOR_ID: operatorId,
        DATE: dateStr,
        TIME: timeStr,
      };

      let payload = template;
      Object.entries(replacements).forEach(([key, value]) => {
        const safeValue = value ?? '';
        payload = payload.replace(new RegExp(`{{${key}}}`, 'g'), safeValue);
      });

      const result = await printer.print(payload);
      if (!result) {
        console.warn('Printer did not confirm manual mode label print');
      }
    } catch (error) {
      console.error('Unable to print manual mode label:', error);
    }
  }

  private async printReferenceModeResult(overallPass: boolean, activeChambers: number[]): Promise<void> {
    if (!overallPass) {
      return;
    }

    if (this.testMode !== 'reference') {
      return;
    }

    // Allow printing even with mock hardware for testing
    // if (this.currentTestUsesMockHardware) {
    //   return;
    // }

    if (!activeChambers.length) {
      return;
    }

    const allPassed = activeChambers.every((index) => {
      const state = this.chamberStates[index];
      if (!state || !state.enabled) {
        return true;
      }
      return state.result === true;
    });

    if (!allPassed) {
      return;
    }

    try {
      const printer = this.hardware.getPrinter();
      // Get project root: from dist/main/services/ go up to project root, or use cwd if in dev
      const projectRoot = __dirname.includes('/dist/') 
        ? path.resolve(__dirname, '../../../') 
        : process.cwd();
      const labelPath = path.resolve(projectRoot, 'main/hardware/Label_Referance_Mode.zpl');
      const template = await fsPromises.readFile(labelPath, 'utf8');

      // Get RTC time for label
      const { getCurrentTime } = require('../utils/TimeUtils');
      const now = await getCurrentTime();
      const pad = (value: number) => value.toString().padStart(2, '0');
      const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
      const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

      const reference = this.currentReference ?? '';
      const strippedModel = reference.length > 3 ? reference.substring(3) : reference;
      const strippedBarcode = reference.length > 7 ? reference.substring(7) : reference;
      const operatorId = this.currentUserId ?? '';

      const replacements: Record<string, string> = {
        OPERATOR_ID: operatorId,
        DATE: dateStr,
        TIME: timeStr,
        STRIPPED_MODEL: strippedModel,
        STRIPPED_BARCODE: strippedBarcode,
      };

      let payload = template;
      Object.entries(replacements).forEach(([key, value]) => {
        const safeValue = value ?? '';
        payload = payload.replace(new RegExp(`{{${key}}}`, 'g'), safeValue);
      });

      const result = await printer.print(payload);
      if (!result) {
        console.warn('Printer did not confirm reference mode label print');
      }
    } catch (error) {
      console.error('Unable to print reference mode label:', error);
    }
  }

  private async printSequentialModeResult(overallPass: boolean, activeChambers: number[]): Promise<void> {
    if (!overallPass) {
      return;
    }

    if (this.testMode !== 'sequential') {
      return;
    }

    // Allow printing even with mock hardware for testing
    // if (this.currentTestUsesMockHardware) {
    //   return;
    // }

    if (!activeChambers.length) {
      return;
    }

    const allPassed = activeChambers.every((index) => {
      const state = this.chamberStates[index];
      if (!state || !state.enabled) {
        return true;
      }
      return state.result === true;
    });

    if (!allPassed) {
      return;
    }

    try {
      const printer = this.hardware.getPrinter();
      // Get project root: from dist/main/services/ go up to project root, or use cwd if in dev
      const projectRoot = __dirname.includes('/dist/') 
        ? path.resolve(__dirname, '../../../') 
        : process.cwd();
      const labelPath = path.resolve(projectRoot, 'main/hardware/Label_Sequential_Mode.zpl');
      const template = await fsPromises.readFile(labelPath, 'utf8');

      // Get RTC time for label
      const { getCurrentTime } = require('../utils/TimeUtils');
      const now = await getCurrentTime();
      const pad = (value: number) => value.toString().padStart(2, '0');
      const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
      const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

      // Use the full barcode for sequential mode (configurable length: default 5+5=10 characters)
      const fullBarcode = this.currentBarcode ?? '';
      const operatorId = this.currentUserId ?? this.currentUserName ?? '';

      const replacements: Record<string, string> = {
        OPERATOR_ID: operatorId,
        DATE: dateStr,
        TIME: timeStr,
        SEQUENTIAL_BARCODE: fullBarcode,
      };

      let payload = template;
      Object.entries(replacements).forEach(([key, value]) => {
        const safeValue = value ?? '';
        payload = payload.replace(new RegExp(`{{${key}}}`, 'g'), safeValue);
      });

      const result = await printer.print(payload);
      if (!result) {
        console.warn('Printer did not confirm sequential mode label print');
      }
    } catch (error) {
      console.error('Unable to print sequential mode label:', error);
    }
  }
}

export default TestManager;

