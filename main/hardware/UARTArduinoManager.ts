import { SerialPort } from 'serialport';
import { EventEmitter } from 'events';
import * as fs from 'fs';

/**
 * Response from Arduino
 */
interface Response {
  sequenceId: number;
  responseCode: number;
  data: Buffer;
  timestamp: number;
}

/**
 * Pending command waiting for response
 */
interface PendingCommand {
  resolve: (response: Response) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
  timestamp: number;
  command: number;
}

/**
 * ValveGPIOController interface for compatibility
 */
export interface ValveGPIOController {
  setInletValve(chamber: number, open: boolean): void;
  setOutletValve(chamber: number, open: boolean): void;
  setEmptyTankValve(chamber: number, open: boolean): void;
  getStatus(): any;
}

/**
 * UART Arduino Manager
 * Implements serial communication with Arduino Uno for GPIO control
 * Replaces direct GPIO control with USB serial communication
 * 
 * Protocol: Binary protocol with checksum
 * Format: [START_BYTE][VERSION][SEQUENCE][COMMAND][LENGTH][DATA...][CHECKSUM]
 * Baud Rate: 9600 (configurable)
 */
export class UARTArduinoManager implements ValveGPIOController {
  // Serial port configuration
  private serialPort: SerialPort | null = null;
  private isInitialized: boolean = false;
  private portPath: string;
  private baudRate: number = 9600;
  private readonly defaultTimeout: number = 1000;
  private readonly maxRetries: number = 3;
  
  // State tracking
  private valveStates: Map<string, boolean> = new Map();
  private ledStates: Map<number, boolean> = new Map();
  private buttonStates: Map<number, boolean> = new Map();
  private outletEmptyState: Map<number, 'outlet' | 'empty' | 'closed'> = new Map();
  
  // Event handlers
  private buttonCallbacks: Map<number, (state: boolean) => void> = new Map();
  private onStartCallback?: () => void;
  private onStopCallback?: () => void;
  private eventEmitter: EventEmitter = new EventEmitter();
  
  // Communication
  private pendingCommands: Map<number, PendingCommand> = new Map();
  private sequenceId: number = 0;
  private readBuffer: Buffer = Buffer.alloc(0);
  private readonly maxBufferSize: number = 1024;
  
  // Health monitoring
  private pingTimer: NodeJS.Timeout | null = null;
  private connectionHealthy: boolean = false;
  private lastPingTime: number = 0;
  private readonly pingInterval: number = 5000; // 5 seconds
  
  // Reconnection management
  private reconnectionAttempts: number = 0;
  private readonly maxReconnectionAttempts: number = 5;
  private isReconnecting: boolean = false;
  
  // Race condition protection for outlet/empty operations
  private outletEmptyOperationQueue: Promise<void> = Promise.resolve();
  
  // Protocol constants
  private readonly MAX_DATA_LENGTH: number = 32; // From Arduino MAX_DATA_LENGTH
  private readonly NUM_CHAMBERS: number = 1; // From Arduino NUM_CHAMBERS
  
  // Timing constants
  private readonly ARDUINO_RESET_DELAY_MS: number = 2000;
  private readonly VALVE_CLOSE_DELAY_MS: number = 50;
  private readonly RECONNECTION_DELAY_MS: number = 1000;
  
  // Protocol constants
  private readonly START_BYTE = 0xAA;
  private readonly VERSION = 0x01;
  private readonly RESP_ACK = 0xA0;
  private readonly RESP_NACK = 0xA1;
  private readonly RESP_BUTTON_EVENT = 0xB0;
  
  // Command codes
  private readonly CMD_PING = 0x01;
  private readonly CMD_RESET = 0x02;
  private readonly CMD_GET_VERSION = 0x03;
  private readonly CMD_GET_ALL_STATUS = 0x04;
  private readonly CMD_SET_VALVE = 0x10;
  private readonly CMD_GET_VALVE = 0x11;
  private readonly CMD_PULSE_VALVE = 0x12;
  private readonly CMD_CLOSE_ALL_VALVES = 0x13;
  private readonly CMD_GET_BUTTON = 0x20;
  private readonly CMD_ENABLE_BUTTON_MONITOR = 0x50;
  private readonly CMD_SET_LED = 0x30;
  private readonly CMD_GET_LED = 0x31;
  private readonly CMD_READ_PIN = 0x60;
  private readonly CMD_WRITE_PIN = 0x61;
  
  constructor(portPath?: string, baudRate?: number) {
    this.portPath = portPath || '/dev/ttyACM0';
    this.baudRate = baudRate || 9600;
  }
  
  /**
   * Initialize serial connection and verify Arduino communication
   */
  async initialize(): Promise<void> {
    try {
      // Verify port exists
      if (!fs.existsSync(this.portPath)) {
        throw new Error(`Serial port not found: ${this.portPath}`);
      }
      
      // Create serial port
      this.serialPort = new SerialPort({
        path: this.portPath,
        baudRate: this.baudRate,
        dataBits: 8,
        stopBits: 1,
        parity: 'none',
        autoOpen: false,
      });
      
      // Set up data handler
      this.serialPort.on('data', (data: Buffer) => {
        this.handleIncomingData(data);
      });
      
      // Set up error handlers
      this.serialPort.on('error', (error) => {
        console.error('Serial port error:', error);
        this.handleConnectionError(error);
      });
      
      this.serialPort.on('close', () => {
        console.warn('Serial port closed');
        this.isInitialized = false;
        this.connectionHealthy = false;
      });
      
      // Open port
      await new Promise<void>((resolve, reject) => {
        this.serialPort!.open((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
      
      // Wait for Arduino to be ready (reset delay)
      await this.delay(this.ARDUINO_RESET_DELAY_MS);
      
      // Reset reconnection attempts on successful initialization
      this.reconnectionAttempts = 0;
      
      // Send PING to verify connection
      const pingResponse = await this.sendCommandWithRetry(this.CMD_PING, [], 2000);
      if (pingResponse.responseCode !== this.RESP_ACK) {
        throw new Error('Arduino did not respond to PING');
      }
      
      // Get version
      try {
        const versionResponse = await this.sendCommand(this.CMD_GET_VERSION, [], 1000);
        if (versionResponse.responseCode === this.RESP_ACK && versionResponse.data.length > 0) {
          const version = versionResponse.data[0];
          console.log(`Arduino protocol version: 0x${version.toString(16).padStart(2, '0')}`);
        }
      } catch (error) {
        console.warn('Could not get Arduino version:', error);
      }
      
      // Synchronize state
      await this.synchronizeState();
      
      this.isInitialized = true;
      this.connectionHealthy = true;
      
      // Start health monitoring
      this.startHealthMonitoring();
      
      console.log(`✅ UART Arduino manager initialized on ${this.portPath} at ${this.baudRate} baud`);
    } catch (error: any) {
      console.error('Failed to initialize UART Arduino manager:', error);
      if (this.serialPort?.isOpen) {
        this.serialPort.close();
      }
      this.serialPort = null;
      throw error;
    }
  }
  
  /**
   * Validate chamber number
   */
  private validateChamber(chamber: number): void {
    if (chamber < 0 || chamber >= this.NUM_CHAMBERS || !Number.isInteger(chamber)) {
      throw new Error(`Invalid chamber number: ${chamber}. Must be 0-${this.NUM_CHAMBERS - 1}`);
    }
  }
  
  /**
   * Validate data array for protocol compliance
   */
  private validateData(data: number[]): void {
    if (data.length > this.MAX_DATA_LENGTH) {
      throw new Error(`Data length ${data.length} exceeds maximum ${this.MAX_DATA_LENGTH} bytes`);
    }
    
    for (let i = 0; i < data.length; i++) {
      const byte = data[i];
      if (byte < 0 || byte > 255 || !Number.isInteger(byte)) {
        throw new Error(`Invalid data byte at index ${i}: ${byte}. Must be 0-255 integer`);
      }
    }
  }
  
  /**
   * Get next available sequence ID (avoiding collisions)
   */
  private getNextSequenceId(): number {
    let attempts = 0;
    const maxAttempts = 256;
    
    while (attempts < maxAttempts) {
      const sequenceId = this.sequenceId++;
      if (this.sequenceId > 255) this.sequenceId = 0;
      
      // Check if this sequence ID is already in use
      if (!this.pendingCommands.has(sequenceId)) {
        return sequenceId;
      }
      
      attempts++;
    }
    
    // If all sequence IDs are in use (shouldn't happen in practice)
    throw new Error('All sequence IDs are in use. Too many pending commands.');
  }
  
  /**
   * Build protocol message
   * Format: [START_BYTE][VERSION][SEQUENCE][COMMAND][LENGTH][DATA...][CHECKSUM]
   */
  private buildMessage(command: number, data: number[]): { message: Buffer; sequenceId: number } {
    // Validate input data
    this.validateData(data);
    
    // Get collision-free sequence ID
    const sequenceId = this.getNextSequenceId();
    
    const length = data.length;
    const message = Buffer.allocUnsafe(6 + length);
    
    let index = 0;
    message[index++] = this.START_BYTE;  // 0xAA
    message[index++] = this.VERSION;     // 0x01
    message[index++] = sequenceId;        // Sequence number
    message[index++] = command;           // Command code
    message[index++] = length;            // Data length
    
    // Copy data
    for (const byte of data) {
      message[index++] = byte;
    }
    
    // Calculate checksum: version ^ sequence ^ command ^ length ^ data[0..n]
    let checksum = this.VERSION ^ sequenceId ^ command ^ length;
    for (const byte of data) {
      checksum ^= byte;
    }
    message[index++] = checksum & 0xFF;
    
    return { message, sequenceId };
  }
  
  /**
   * Parse incoming message from buffer
   */
  private parseMessage(buffer: Buffer): {
    message: Buffer;
    sequenceId: number;
    responseCode: number;
    data: Buffer;
  } | null {
    // Find START_BYTE
    let startIndex = -1;
    for (let i = 0; i < buffer.length; i++) {
      if (buffer[i] === this.START_BYTE) {
        startIndex = i;
        break;
      }
    }
    
    if (startIndex === -1) return null;
    
    // Remove bytes before START_BYTE
    buffer = buffer.slice(startIndex);
    
    // Check minimum size (6 bytes: START + VERSION + SEQ + CMD + LEN + CHK)
    if (buffer.length < 6) return null;
    
    // Validate version byte
    const version = buffer[1];
    if (version !== this.VERSION) {
      console.warn(`Protocol version mismatch: expected 0x${this.VERSION.toString(16).padStart(2, '0')}, got 0x${version.toString(16).padStart(2, '0')}`);
      // Skip this byte and try again
      return null;
    }
    
    const sequenceId = buffer[2];
    const responseCode = buffer[3];
    const length = buffer[4];
    
    // Validate length byte (prevent buffer overflow attacks)
    if (length > this.MAX_DATA_LENGTH) {
      console.warn(`Invalid length byte: ${length} (max: ${this.MAX_DATA_LENGTH}), discarding message`);
      // Skip this byte and try again
      return null;
    }
    
    const totalLength = 6 + length; // START + VERSION + SEQ + CMD + LEN + DATA + CHK
    
    // Check if we have complete message
    if (buffer.length < totalLength) return null;
    
    // Extract message
    const message = buffer.slice(0, totalLength);
    const data = buffer.slice(5, 5 + length);
    const receivedChecksum = buffer[5 + length];
    
    // Verify checksum
    let calculatedChecksum = version ^ sequenceId ^ responseCode ^ length;
    for (let i = 0; i < length; i++) {
      calculatedChecksum ^= data[i];
    }
    
    if ((calculatedChecksum & 0xFF) !== receivedChecksum) {
      console.warn('Checksum mismatch, discarding message');
      return null;
    }
    
    return { message, sequenceId, responseCode, data };
  }
  
  /**
   * Send command and wait for response
   */
  private async sendCommand(
    command: number,
    data: number[],
    timeoutMs: number = this.defaultTimeout
  ): Promise<Response> {
    if (!this.serialPort || !this.serialPort.isOpen) {
      throw new Error('Serial port not open');
    }
    
    const { message, sequenceId } = this.buildMessage(command, data);
    
    return new Promise<Response>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingCommands.delete(sequenceId);
        reject(new Error(`Command 0x${command.toString(16)} timeout after ${timeoutMs}ms`));
      }, timeoutMs);
      
      this.pendingCommands.set(sequenceId, {
        resolve,
        reject,
        timeout,
        timestamp: Date.now(),
        command,
      });
      
      this.serialPort!.write(message, (error) => {
        if (error) {
          clearTimeout(timeout);
          this.pendingCommands.delete(sequenceId);
          reject(error);
        }
      });
    });
  }
  
  /**
   * Send command with retry logic
   */
  private async sendCommandWithRetry(
    command: number,
    data: number[],
    timeoutMs: number = this.defaultTimeout,
    maxRetries: number = this.maxRetries
  ): Promise<Response> {
    let lastError: Error | null = null;
    
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        return await this.sendCommand(command, data, timeoutMs);
      } catch (error: any) {
        lastError = error;
        if (attempt < maxRetries - 1) {
          // Exponential backoff
          await this.delay(100 * (attempt + 1));
        }
      }
    }
    
    throw lastError || new Error('Command failed after retries');
  }
  
  /**
   * Send command asynchronously (fire and forget)
   */
  private sendCommandAsync(command: number, data: number[]): void {
    // Check connection before sending
    if (!this.serialPort || !this.serialPort.isOpen) {
      console.error(`Serial port not open, cannot send async command 0x${command.toString(16)}`);
      return;
    }
    
    this.sendCommand(command, data).catch((error) => {
      console.error(`Async command 0x${command.toString(16)} failed:`, error);
    });
  }
  
  /**
   * Handle incoming serial data
   */
  private handleIncomingData(data: Buffer): void {
    // Append to read buffer
    this.readBuffer = Buffer.concat([this.readBuffer, data]);
    
    // Prevent buffer overflow - try to save valid messages first
    if (this.readBuffer.length > this.maxBufferSize) {
      console.warn('Read buffer overflow, attempting to save valid messages before resetting');
      
      // Try to parse and save any complete messages before resetting
      const savedMessages: Array<{ message: Buffer; sequenceId: number; responseCode: number; data: Buffer }> = [];
      let tempBuffer = this.readBuffer;
      
      while (tempBuffer.length >= 6) {
        const parsed = this.parseMessage(tempBuffer);
        if (parsed) {
          savedMessages.push(parsed);
          tempBuffer = tempBuffer.slice(parsed.message.length);
        } else {
          // Can't parse more, break
          break;
        }
      }
      
      // Process saved messages
      for (const msg of savedMessages) {
        this.handleMessage(msg);
      }
      
      // Reset buffer (keep last few bytes in case of partial message)
      const keepBytes = Math.min(32, tempBuffer.length);
      this.readBuffer = tempBuffer.slice(-keepBytes);
      
      return;
    }
    
    // Process complete messages with infinite loop protection
    let iterations = 0;
    const maxIterations = 100; // Prevent infinite loops
    
    while (this.readBuffer.length >= 6 && iterations < maxIterations) {
      iterations++;
      
      const parsed = this.parseMessage(this.readBuffer);
      if (parsed) {
        // Remove processed message from buffer
        this.readBuffer = this.readBuffer.slice(parsed.message.length);
        
        // Handle message
        this.handleMessage(parsed);
      } else {
        // Can't parse message - might be corrupted
        // Skip one byte and try again (in case START_BYTE was in data)
        if (this.readBuffer.length > 6) {
          // Check if we've been stuck for too long
          if (iterations > 10) {
            console.warn('Unable to parse message after multiple attempts, skipping byte');
            this.readBuffer = this.readBuffer.slice(1);
          } else {
            // Incomplete message, wait for more data
            break;
          }
        } else {
          // Buffer too small, wait for more data
          break;
        }
      }
    }
    
    if (iterations >= maxIterations) {
      console.error('Max iterations reached in handleIncomingData, resetting buffer');
      this.readBuffer = Buffer.alloc(0);
    }
  }
  
  /**
   * Handle parsed message
   */
  private handleMessage(parsed: {
    sequenceId: number;
    responseCode: number;
    data: Buffer;
  }): void {
    // Check if this is a response to a pending command
    const pending = this.pendingCommands.get(parsed.sequenceId);
    if (pending) {
      clearTimeout(pending.timeout);
      this.pendingCommands.delete(parsed.sequenceId);
      
      if (parsed.responseCode === this.RESP_ACK) {
        pending.resolve({
          sequenceId: parsed.sequenceId,
          responseCode: parsed.responseCode,
          data: parsed.data,
          timestamp: Date.now(),
        });
      } else if (parsed.responseCode === this.RESP_NACK) {
        const errorCode = parsed.data.length > 0 ? parsed.data[0] : 0;
        pending.reject(new Error(`Command 0x${pending.command.toString(16)} rejected: error code ${errorCode}`));
      } else {
        pending.reject(new Error(`Unexpected response code: 0x${parsed.responseCode.toString(16)}`));
      }
    } else {
      // Unsolicited response (button event, etc.)
      this.handleUnsolicitedResponse(parsed);
    }
  }
  
  /**
   * Handle unsolicited responses (button events)
   */
  private handleUnsolicitedResponse(parsed: {
    sequenceId: number;
    responseCode: number;
    data: Buffer;
  }): void {
    switch (parsed.responseCode) {
      case this.RESP_BUTTON_EVENT:
        if (parsed.data.length >= 2) {
          const button = parsed.data[0];
          const state = parsed.data[1];
          this.handleButtonEvent(button, state);
        }
        break;
        
      default:
        console.warn('Unknown unsolicited response: 0x' + parsed.responseCode.toString(16));
    }
  }
  
  /**
   * Handle button event
   */
  private handleButtonEvent(button: number, state: number): void {
    const isPressed = state === 1;
    this.buttonStates.set(button, isPressed);
    
    // Map button code to pin (for compatibility)
    // Button 0 = START = Pin 8, Button 1 = STOP = Pin 9
    const pin = button === 0 ? 8 : 9;
    
    // Trigger callbacks
    if (button === 0 && isPressed && this.onStartCallback) {
      console.log('🔘 START button pressed (from Arduino)');
      this.onStartCallback();
    } else if (button === 1 && isPressed && this.onStopCallback) {
      console.log('🔘 STOP button pressed (from Arduino)');
      this.onStopCallback();
    }
    
    // Trigger pin-specific callbacks
    const callback = this.buttonCallbacks.get(pin);
    if (callback) {
      callback(isPressed);
    }
  }
  
  /**
   * Synchronize state with Arduino
   */
  private async synchronizeState(): Promise<void> {
    try {
      const response = await this.sendCommand(this.CMD_GET_ALL_STATUS, []);
      if (response.responseCode === this.RESP_ACK && response.data.length >= 7) {
        // Parse status data
        // Byte 0-2: Valve states (chamber 0: inlet, outlet, empty)
        // Byte 3-4: LED states (green, red)
        // Byte 5-6: Button states (start, stop)
        
        // Update valve states
        this.valveStates.set('ch0_inlet', response.data[0] === 1);
        this.valveStates.set('ch0_outlet', response.data[1] === 1);
        this.valveStates.set('ch0_empty', response.data[2] === 1);
        
        // Update LED states
        this.ledStates.set(0, response.data[3] === 1); // Green
        this.ledStates.set(1, response.data[4] === 1); // Red
        
        // Update button states
        this.buttonStates.set(0, response.data[5] === 1); // START
        this.buttonStates.set(1, response.data[6] === 1); // STOP
        
        // Update outlet/empty shared state
        if (response.data[1] === 1) {
          this.outletEmptyState.set(0, 'outlet');
        } else if (response.data[2] === 1) {
          this.outletEmptyState.set(0, 'empty');
        } else {
          this.outletEmptyState.set(0, 'closed');
        }
        
        console.log('✅ State synchronized with Arduino');
      }
    } catch (error) {
      console.error('Failed to synchronize state:', error);
    }
  }
  
  /**
   * Start health monitoring (PING every 5 seconds)
   */
  private startHealthMonitoring(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
    }
    
    this.pingTimer = setInterval(async () => {
      try {
        const response = await this.sendCommand(this.CMD_PING, [], 500);
        if (response.responseCode === this.RESP_ACK) {
          this.connectionHealthy = true;
          this.lastPingTime = Date.now();
        } else {
          this.connectionHealthy = false;
        }
      } catch (error) {
        this.connectionHealthy = false;
        console.warn('Health check failed:', error);
        // Attempt reconnection
        this.attemptReconnection();
      }
    }, this.pingInterval);
  }
  
  /**
   * Attempt to recover connection with retry limits and backoff
   */
  private async attemptReconnection(): Promise<void> {
    // Prevent multiple simultaneous reconnection attempts
    if (this.isReconnecting) {
      return;
    }
    
    // Check retry limit
    if (this.reconnectionAttempts >= this.maxReconnectionAttempts) {
      console.error(`Max reconnection attempts (${this.maxReconnectionAttempts}) reached, giving up`);
      this.connectionHealthy = false;
      return;
    }
    
    if (!this.connectionHealthy && !this.isReconnecting) {
      this.isReconnecting = true;
      this.reconnectionAttempts++;
      
      console.log(`Attempting to recover connection (attempt ${this.reconnectionAttempts}/${this.maxReconnectionAttempts})...`);
      
      try {
        // Exponential backoff: wait longer with each attempt
        const backoffDelay = this.RECONNECTION_DELAY_MS * Math.pow(2, this.reconnectionAttempts - 1);
        await this.delay(backoffDelay);
        
        // Close and reopen
        if (this.serialPort?.isOpen) {
          this.serialPort.close();
          await this.delay(this.RECONNECTION_DELAY_MS);
        }
        
        await this.initialize();
        console.log('✅ Connection recovered successfully');
      } catch (error) {
        console.error(`Connection recovery failed (attempt ${this.reconnectionAttempts}):`, error);
        // Will retry on next health check if attempts remain
      } finally {
        this.isReconnecting = false;
      }
    }
  }
  
  /**
   * Handle connection errors
   */
  private handleConnectionError(error: Error): void {
    this.connectionHealthy = false;
    this.eventEmitter.emit('connection-error', error);
    
    // Reject all pending commands
    for (const [seqId, pending] of this.pendingCommands.entries()) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('Connection lost'));
    }
    this.pendingCommands.clear();
  }
  
  // ============================================================================
  // ValveGPIOController Interface Implementation
  // ============================================================================
  
  /**
   * Set inlet valve state
   */
  setInletValve(chamber: number, open: boolean): void {
    // Validate chamber number
    try {
      this.validateChamber(chamber);
    } catch (error) {
      console.error(`setInletValve: ${error}`);
      return;
    }
    
    // Send command and update state only on success
    this.sendCommand(this.CMD_SET_VALVE, [chamber, 0, open ? 1 : 0])
      .then(() => {
        // Update cached state only after successful response
        const key = `ch${chamber}_inlet`;
        this.valveStates.set(key, open);
      })
      .catch((error) => {
        console.error(`Failed to set inlet valve ${chamber}:`, error);
        // State remains unchanged on failure
      });
  }
  
  /**
   * Set outlet valve state
   * CRITICAL: Handles shared pin conflict with empty valve
   */
  setOutletValve(chamber: number, open: boolean): void {
    this.setOutletOrEmpty(chamber, 'outlet', open).catch((error) => {
      console.error(`Failed to set outlet valve ${chamber}:`, error);
    });
  }
  
  /**
   * Set empty tank valve state
   * CRITICAL: Handles shared pin conflict with outlet valve
   */
  setEmptyTankValve(chamber: number, open: boolean): void {
    this.setOutletOrEmpty(chamber, 'empty', open).catch((error) => {
      console.error(`Failed to set empty tank valve ${chamber}:`, error);
    });
  }
  
  /**
   * Handle outlet/empty shared pin conflict
   * CRITICAL: Outlet and Empty valves share Arduino Pin 3
   * Uses operation queue to prevent race conditions
   */
  private async setOutletOrEmpty(
    chamber: number,
    type: 'outlet' | 'empty',
    open: boolean
  ): Promise<void> {
    // Validate chamber number
    this.validateChamber(chamber);
    
    // Queue operation to prevent race conditions
    this.outletEmptyOperationQueue = this.outletEmptyOperationQueue.then(async () => {
      try {
        const currentState = this.outletEmptyState.get(chamber) || 'closed';
        
        if (open) {
          // If other type is open, close it first
          if (currentState !== 'closed' && currentState !== type) {
            const closeType = currentState === 'outlet' ? 1 : 2;
            await this.sendCommand(this.CMD_SET_VALVE, [chamber, closeType, 0]);
            await this.delay(this.VALVE_CLOSE_DELAY_MS); // Allow valve to close
            this.outletEmptyState.set(chamber, 'closed');
          }
          
          // Open requested type
          const openType = type === 'outlet' ? 1 : 2;
          await this.sendCommand(this.CMD_SET_VALVE, [chamber, openType, 1]);
          
          // Update state only after successful command
          this.outletEmptyState.set(chamber, type);
          const key = `ch${chamber}_${type}`;
          this.valveStates.set(key, true);
          
          // Update other valve state to false
          const otherKey = `ch${chamber}_${type === 'outlet' ? 'empty' : 'outlet'}`;
          this.valveStates.set(otherKey, false);
        } else {
          // Close
          const closeType = type === 'outlet' ? 1 : 2;
          await this.sendCommand(this.CMD_SET_VALVE, [chamber, closeType, 0]);
          
          // Update state only after successful command
          this.outletEmptyState.set(chamber, 'closed');
          const key = `ch${chamber}_${type}`;
          this.valveStates.set(key, false);
        }
      } catch (error) {
        console.error(`setOutletOrEmpty failed for chamber ${chamber}, type ${type}, open ${open}:`, error);
        throw error; // Re-throw to maintain error propagation
      }
    });
    
    return this.outletEmptyOperationQueue;
  }
  
  /**
   * Get status
   */
  getStatus(): any {
    return {
      available: this.isInitialized && this.connectionHealthy,
      initialized: this.isInitialized,
      portPath: this.portPath,
      baudRate: this.baudRate,
      pendingCommands: this.pendingCommands.size,
      connectionHealthy: this.connectionHealthy,
      lastPingTime: this.lastPingTime,
      library: 'uart-arduino',
    };
  }
  
  /**
   * Get valve states for diagnostic purposes
   * Returns current valve states from internal cache
   */
  getValveStates(): {
    inlet: boolean[];
    outlet: boolean[];
    empty: boolean[];
  } {
    const inlet: boolean[] = [];
    const outlet: boolean[] = [];
    const empty: boolean[] = [];
    
    for (let ch = 0; ch < this.NUM_CHAMBERS; ch++) {
      inlet.push(this.valveStates.get(`ch${ch}_inlet`) || false);
      outlet.push(this.valveStates.get(`ch${ch}_outlet`) || false);
      empty.push(this.valveStates.get(`ch${ch}_empty`) || false);
    }
    
    return { inlet, outlet, empty };
  }
  
  /**
   * Get current error state for frontend display
   */
  getErrorState(): {
    hasErrors: boolean;
    errorCodes: string[];
    connectionHealthy: boolean;
    reconnectionAttempts: number;
    pendingCommands: number;
    isReconnecting: boolean;
  } {
    const errorCodes: string[] = [];
    
    if (!this.isInitialized) {
      errorCodes.push('HW_011'); // INIT_FAILED
    } else if (!this.connectionHealthy) {
      errorCodes.push('HW_012'); // CONNECTION_LOST
    }
    
    if (this.pendingCommands.size > 200) {
      errorCodes.push('HW_013'); // Potential sequence collision
    }
    
    if (this.readBuffer.length > this.maxBufferSize * 0.9) {
      errorCodes.push('HW_014'); // Approaching buffer overflow
    }
    
    if (this.reconnectionAttempts >= this.maxReconnectionAttempts) {
      errorCodes.push('HW_019'); // RECONNECTION_FAILED
    }
    
    return {
      hasErrors: errorCodes.length > 0,
      errorCodes,
      connectionHealthy: this.connectionHealthy,
      reconnectionAttempts: this.reconnectionAttempts,
      pendingCommands: this.pendingCommands.size,
      isReconnecting: this.isReconnecting,
    };
  }
  
  /**
   * Clear error state and attempt recovery based on error code
   * Called when user dismisses an error in the frontend
   */
  async clearError(errorCode: string): Promise<void> {
    console.log(`Clearing error ${errorCode} - attempting recovery...`);
    
    switch (errorCode) {
      case 'HW_011': // INIT_FAILED
        this.reconnectionAttempts = 0;
        this.connectionHealthy = false;
        this.isReconnecting = false;
        await this.attemptReconnection();
        break;
        
      case 'HW_012': // CONNECTION_LOST
        this.reconnectionAttempts = 0;
        // Clear stuck pending commands
        for (const [seqId, pending] of this.pendingCommands.entries()) {
          clearTimeout(pending.timeout);
          pending.reject(new Error('Connection lost - cleared by user'));
        }
        this.pendingCommands.clear();
        this.isReconnecting = false;
        await this.attemptReconnection();
        break;
        
      case 'HW_013': // SEQUENCE_COLLISION
        // Clear all pending commands
        for (const [seqId, pending] of this.pendingCommands.entries()) {
          clearTimeout(pending.timeout);
          pending.reject(new Error('Sequence collision - cleared by user'));
        }
        this.pendingCommands.clear();
        this.sequenceId = 0;
        this.readBuffer = Buffer.alloc(0);
        console.log('✅ Sequence collision cleared');
        break;
        
      case 'HW_014': // BUFFER_OVERFLOW
        this.readBuffer = Buffer.alloc(0);
        console.log('✅ Buffer cleared after overflow');
        break;
        
      case 'HW_015': // PROTOCOL_ERROR
        this.readBuffer = Buffer.alloc(0);
        if (this.isInitialized && this.connectionHealthy) {
          try {
            await this.synchronizeState();
          } catch (error) {
            console.error('Failed to synchronize after protocol error clear:', error);
          }
        }
        break;
        
      case 'HW_016': // COMMAND_TIMEOUT
        // Clear timed-out commands
        const now = Date.now();
        const timeoutThreshold = 5000; // 5 seconds
        for (const [seqId, pending] of this.pendingCommands.entries()) {
          if (now - pending.timestamp > timeoutThreshold) {
            clearTimeout(pending.timeout);
            this.pendingCommands.delete(seqId);
            pending.reject(new Error('Command timeout - cleared by user'));
          }
        }
        // Verify connection
        if (this.isInitialized) {
          try {
            const response = await this.sendCommand(this.CMD_PING, [], 500);
            if (response.responseCode === this.RESP_ACK) {
              this.connectionHealthy = true;
              await this.synchronizeState();
            }
          } catch (error) {
            // Connection still bad
            console.warn('Connection verification failed after timeout clear:', error);
          }
        }
        break;
        
      case 'HW_017': // INPUT_VALIDATION_ERROR
        // No state changes needed - just acknowledge
        console.log('✅ Input validation error acknowledged');
        break;
        
      case 'HW_018': // STATE_DESYNC
        if (this.isInitialized && this.connectionHealthy) {
          try {
            await this.synchronizeState();
            console.log('✅ State re-synchronized after user clear');
          } catch (error) {
            console.error('Failed to synchronize state:', error);
          }
        } else {
          // Clear local cache if not connected
          this.valveStates.clear();
          this.outletEmptyState.clear();
          console.log('✅ Local state cache cleared (not connected)');
        }
        break;
        
      case 'HW_019': // RECONNECTION_FAILED
        this.reconnectionAttempts = 0;
        this.isReconnecting = false;
        this.connectionHealthy = false;
        this.eventEmitter.emit('manual-recovery-attempted', { errorCode, timestamp: Date.now() });
        await this.attemptReconnection();
        break;
        
      case 'HW_020': // PARSE_ERROR
        this.readBuffer = Buffer.alloc(0);
        console.log('✅ Parse buffer cleared');
        break;
        
      default:
        console.warn(`Unknown error code cleared: ${errorCode}`);
    }
    
    // Emit event for error clear
    this.eventEmitter.emit('error-cleared', { errorCode, timestamp: Date.now() });
  }
  
  // ============================================================================
  // GPIO Interface (for compatibility with existing code)
  // ============================================================================
  
  /**
   * Read pin state (for buttons)
   */
  readPin(pin: number): boolean {
    // Map pin to button code
    if (pin === 8) { // START button
      return this.buttonStates.get(0) || false;
    } else if (pin === 9) { // STOP button
      return this.buttonStates.get(1) || false;
    }
    // For other pins, return false (not supported)
    return false;
  }
  
  /**
   * Set pin state (not used, but required for interface)
   */
  setPin(pin: number, value: boolean): void {
    // Not supported - use specific methods instead
    console.warn(`setPin(${pin}) not supported - use setInletValve, setOutletValve, etc.`);
  }
  
  /**
   * Watch pin for changes (button monitoring)
   */
  watchPin(pin: number, callback: (err: Error | null, value: number) => void): void {
    // Map pin to button code
    const buttonCode = pin === 8 ? 0 : pin === 9 ? 1 : -1;
    if (buttonCode === -1) {
      callback(new Error(`Pin ${pin} is not a button pin`), 0);
      return;
    }
    
    // Register callback
    this.buttonCallbacks.set(pin, (state) => {
      callback(null, state ? 1 : 0);
    });
    
    // Enable button monitoring on Arduino
    this.sendCommandAsync(this.CMD_ENABLE_BUTTON_MONITOR, [buttonCode, 1]);
  }
  
  /**
   * Unwatch pin
   */
  unwatchPin(pin: number): void {
    const buttonCode = pin === 8 ? 0 : pin === 9 ? 1 : -1;
    if (buttonCode === -1) return;
    
    this.buttonCallbacks.delete(pin);
    this.sendCommandAsync(this.CMD_ENABLE_BUTTON_MONITOR, [buttonCode, 0]);
  }
  
  /**
   * Set status LED
   */
  setStatusLED(color: 'green' | 'red' | 'yellow', on: boolean): void {
    const ledCode = color === 'green' ? 0 : color === 'red' ? 1 : 2;
    this.sendCommandAsync(this.CMD_SET_LED, [ledCode, on ? 1 : 0]);
    this.ledStates.set(ledCode, on);
  }
  
  /**
   * Get LED state (for diagnostic purposes)
   */
  getLEDState(color: 'green' | 'red' | 'yellow'): boolean {
    const ledCode = color === 'green' ? 0 : color === 'red' ? 1 : 2;
    return this.ledStates.get(ledCode) || false;
  }
  
  /**
   * Read arbitrary pin via Arduino CMD_READ_PIN command
   * For diagnostic purposes - allows reading any pin that Arduino supports
   */
  async readArduinoPin(arduinoPin: number): Promise<boolean> {
    if (!this.isInitialized || !this.connectionHealthy) {
      throw new Error('UART Arduino not initialized or connection not healthy');
    }
    
    try {
      const response = await this.sendCommand(this.CMD_READ_PIN, [arduinoPin], 1000);
      if (response.responseCode === this.RESP_ACK && response.data.length > 0) {
        return response.data[0] === 1;
      }
      return false;
    } catch (error: any) {
      console.error(`Error reading Arduino pin ${arduinoPin}:`, error);
      throw error;
    }
  }
  
  /**
   * Write arbitrary pin via Arduino CMD_WRITE_PIN command
   * For diagnostic purposes - allows writing any pin that Arduino supports
   */
  async writeArduinoPin(arduinoPin: number, value: boolean): Promise<void> {
    if (!this.isInitialized || !this.connectionHealthy) {
      throw new Error('UART Arduino not initialized or connection not healthy');
    }
    
    try {
      const response = await this.sendCommand(this.CMD_WRITE_PIN, [arduinoPin, value ? 1 : 0], 1000);
      if (response.responseCode !== this.RESP_ACK) {
        throw new Error(`Failed to write Arduino pin ${arduinoPin}`);
      }
    } catch (error: any) {
      console.error(`Error writing Arduino pin ${arduinoPin}:`, error);
      throw error;
    }
  }
  
  /**
   * Start button monitoring (HardwareService interface)
   */
  startButtonMonitoring(onStart?: () => void, onStop?: () => void): void {
    this.onStartCallback = onStart;
    this.onStopCallback = onStop;
    
    // Enable button monitoring on Arduino
    // sendCommandAsync handles errors internally
    this.sendCommandAsync(this.CMD_ENABLE_BUTTON_MONITOR, [0, 1]); // START button
    this.sendCommandAsync(this.CMD_ENABLE_BUTTON_MONITOR, [1, 1]); // STOP button
  }
  
  /**
   * Stop button monitoring
   */
  stopButtonMonitoring(): void {
    this.onStartCallback = undefined;
    this.onStopCallback = undefined;
    
    // Disable button monitoring
    // sendCommandAsync handles errors internally
    this.sendCommandAsync(this.CMD_ENABLE_BUTTON_MONITOR, [0, 0]);
    this.sendCommandAsync(this.CMD_ENABLE_BUTTON_MONITOR, [1, 0]);
  }
  
  /**
   * Pulse valve (enhanced command for precise timing)
   */
  async pulseValve(chamber: number, valveType: number, durationMs: number): Promise<void> {
    // Validate inputs
    this.validateChamber(chamber);
    if (valveType < 0 || valveType > 2 || !Number.isInteger(valveType)) {
      throw new Error(`Invalid valve type: ${valveType}. Must be 0-2`);
    }
    if (durationMs < 0 || durationMs > 65535 || !Number.isInteger(durationMs)) {
      throw new Error(`Invalid duration: ${durationMs}ms. Must be 0-65535`);
    }
    
    // Pack duration as 16-bit big-endian
    const durationBytes = Buffer.allocUnsafe(2);
    durationBytes.writeUInt16BE(durationMs, 0);
    
    const data = [chamber, valveType, durationBytes[0], durationBytes[1]];
    await this.sendCommand(this.CMD_PULSE_VALVE, data);
  }
  
  /**
   * Close all valves (enhanced command for fast cleanup)
   */
  async closeAllValves(chamberMask: number = 0x01): Promise<void> {
    // Validate chamber mask
    if (chamberMask < 0 || chamberMask > 0xFF || !Number.isInteger(chamberMask)) {
      throw new Error(`Invalid chamber mask: 0x${chamberMask.toString(16)}. Must be 0x00-0xFF`);
    }
    
    await this.sendCommand(this.CMD_CLOSE_ALL_VALVES, [chamberMask]);
    
    // Update all valve states to closed only after successful command
    for (let ch = 0; ch < this.NUM_CHAMBERS; ch++) {
      if (chamberMask & (1 << ch)) {
        this.valveStates.set(`ch${ch}_inlet`, false);
        this.valveStates.set(`ch${ch}_outlet`, false);
        this.valveStates.set(`ch${ch}_empty`, false);
        this.outletEmptyState.set(ch, 'closed');
      }
    }
  }
  
  /**
   * Delay helper
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  /**
   * Cleanup resources
   */
  cleanup(): void {
    try {
      // Stop health monitoring
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      
      // Stop button monitoring
      this.stopButtonMonitoring();
      
      // Reject all pending commands
      for (const [seqId, pending] of this.pendingCommands.entries()) {
        clearTimeout(pending.timeout);
        pending.reject(new Error('Manager cleanup'));
      }
      this.pendingCommands.clear();
      
      // Close serial port
      if (this.serialPort && this.serialPort.isOpen) {
        try {
          this.serialPort.close();
        } catch (error) {
          console.error('Error closing serial port:', error);
        }
      }
      
      this.isInitialized = false;
      this.connectionHealthy = false;
      this.isReconnecting = false;
      this.reconnectionAttempts = 0;
    } catch (error) {
      console.error('Error during cleanup:', error);
    }
  }
}
