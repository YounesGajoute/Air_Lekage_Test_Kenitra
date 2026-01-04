# UARTArduinoManager - Error Clear/Dismiss Analysis

## Overview
When a user dismisses/clears an ErrorHighlight component in the frontend, the UARTArduinoManager should perform appropriate recovery and state reset actions based on the error type and current state.

## Current State Tracking

### Error-Related State Variables
1. **`connectionHealthy`** (boolean) - Indicates if connection is healthy
2. **`reconnectionAttempts`** (number) - Current reconnection attempt count (0-5)
3. **`isReconnecting`** (boolean) - Prevents multiple simultaneous reconnection attempts
4. **`pendingCommands`** (Map) - Commands waiting for responses
5. **`isInitialized`** (boolean) - Whether manager is initialized
6. **`readBuffer`** (Buffer) - Incoming data buffer
7. **`valveStates`** (Map) - Cached valve states (may be desynchronized)
8. **`outletEmptyState`** (Map) - Shared outlet/empty valve state

## Error Types and Required Actions

### HW_011: COMMUNICATION_IO_MODULE_INIT_FAILED
**When User Clears:**
- ✅ **Reset reconnection attempts** - Allow retry even if max attempts reached
- ✅ **Attempt re-initialization** - Try to connect again
- ✅ **Clear error state** - Reset connectionHealthy flag
- ✅ **Emit event** - Notify listeners that recovery is being attempted

**Implementation:**
```typescript
clearError(errorCode: string): void {
  if (errorCode === 'HW_011') {
    this.reconnectionAttempts = 0; // Reset counter
    this.connectionHealthy = false; // Will trigger reconnection
    this.attemptReconnection(); // Manual retry
  }
}
```

### HW_012: COMMUNICATION_IO_MODULE_CONNECTION_LOST
**When User Clears:**
- ✅ **Reset reconnection attempts** - Allow immediate retry
- ✅ **Clear pending commands** - Remove stuck commands
- ✅ **Attempt reconnection** - Try to reconnect immediately
- ✅ **Synchronize state** - Once reconnected, sync with IO module

**Implementation:**
```typescript
if (errorCode === 'HW_012') {
  this.reconnectionAttempts = 0;
  // Clear pending commands that are stuck
  for (const [seqId, pending] of this.pendingCommands.entries()) {
    clearTimeout(pending.timeout);
    pending.reject(new Error('Connection lost - cleared by user'));
  }
  this.pendingCommands.clear();
  this.attemptReconnection();
}
```

### HW_013: COMMUNICATION_IO_MODULE_SEQUENCE_COLLISION
**When User Clears:**
- ✅ **Clear pending commands** - Remove all stuck commands
- ✅ **Reset sequence ID** - Start fresh sequence numbering
- ✅ **Clear read buffer** - Reset buffer to prevent parsing issues
- ✅ **Log recovery** - Track that user cleared the error

**Implementation:**
```typescript
if (errorCode === 'HW_013') {
  // Clear all pending commands
  for (const [seqId, pending] of this.pendingCommands.entries()) {
    clearTimeout(pending.timeout);
    pending.reject(new Error('Sequence collision - cleared by user'));
  }
  this.pendingCommands.clear();
  this.sequenceId = 0; // Reset sequence
  this.readBuffer = Buffer.alloc(0); // Clear buffer
  console.log('✅ Sequence collision cleared by user');
}
```

### HW_014: COMMUNICATION_IO_MODULE_BUFFER_OVERFLOW
**When User Clears:**
- ✅ **Clear read buffer** - Reset buffer completely
- ✅ **Log recovery** - Track buffer reset
- ⚠️ **Monitor** - Watch for recurring overflow

**Implementation:**
```typescript
if (errorCode === 'HW_014') {
  this.readBuffer = Buffer.alloc(0);
  console.log('✅ Buffer cleared by user after overflow');
  // Could optionally increase buffer size if recurring
}
```

### HW_015: COMMUNICATION_IO_MODULE_PROTOCOL_ERROR
**When User Clears:**
- ✅ **Clear read buffer** - Remove corrupted data
- ✅ **Synchronize state** - Re-sync with IO module to get clean state
- ✅ **Verify version** - Check protocol version compatibility
- ⚠️ **Log warning** - If version mismatch persists

**Implementation:**
```typescript
if (errorCode === 'HW_015') {
  this.readBuffer = Buffer.alloc(0);
  // Attempt to re-sync state
  if (this.isInitialized && this.connectionHealthy) {
    this.synchronizeState().catch(err => {
      console.error('Failed to synchronize after protocol error clear:', err);
    });
  }
}
```

### HW_016: COMMUNICATION_IO_MODULE_COMMAND_TIMEOUT
**When User Clears:**
- ✅ **Clear timed-out commands** - Remove stuck commands
- ✅ **Reset timeout counters** - Allow new commands
- ✅ **Attempt ping** - Verify connection is still alive
- ✅ **Re-sync state** - If connection is healthy

**Implementation:**
```typescript
if (errorCode === 'HW_016') {
  // Clear commands older than timeout threshold
  const now = Date.now();
  const timeoutThreshold = 5000; // 5 seconds
  for (const [seqId, pending] of this.pendingCommands.entries()) {
    if (now - pending.timestamp > timeoutThreshold) {
      clearTimeout(pending.timeout);
      this.pendingCommands.delete(seqId);
      pending.reject(new Error('Command timeout - cleared by user'));
    }
  }
  // Verify connection with ping
  if (this.isInitialized) {
    this.sendCommand(this.CMD_PING, [], 500).then(() => {
      this.connectionHealthy = true;
      this.synchronizeState();
    }).catch(() => {
      // Connection still bad
    });
  }
}
```

### HW_017: COMMUNICATION_IO_MODULE_INPUT_VALIDATION_ERROR
**When User Clears:**
- ✅ **Log recovery** - Track that error was acknowledged
- ⚠️ **No state change** - Input validation errors don't affect state
- ℹ️ **Informational** - User acknowledged the error

**Implementation:**
```typescript
if (errorCode === 'HW_017') {
  // Just log - no state changes needed
  console.log('✅ Input validation error acknowledged by user');
}
```

### HW_018: COMMUNICATION_IO_MODULE_STATE_DESYNC
**When User Clears:**
- ✅ **Synchronize state** - Force re-sync with IO module
- ✅ **Clear cached states** - Reset local cache
- ✅ **Verify actual state** - Get real state from IO module
- ✅ **Update cache** - Update with actual values

**Implementation:**
```typescript
if (errorCode === 'HW_018') {
  // Force state synchronization
  if (this.isInitialized && this.connectionHealthy) {
    this.synchronizeState().then(() => {
      console.log('✅ State re-synchronized after user clear');
    }).catch(err => {
      console.error('Failed to synchronize state:', err);
    });
  } else {
    // If not connected, clear local cache
    this.valveStates.clear();
    this.outletEmptyState.clear();
    console.log('✅ Local state cache cleared (not connected)');
  }
}
```

### HW_019: COMMUNICATION_IO_MODULE_RECONNECTION_FAILED
**When User Clears:**
- ✅ **Reset reconnection attempts** - Allow retry even after max attempts
- ✅ **Attempt reconnection** - Try to reconnect immediately
- ✅ **Clear error state** - Reset connectionHealthy flag
- ✅ **Emit event** - Notify that manual recovery is being attempted

**Implementation:**
```typescript
if (errorCode === 'HW_019') {
  this.reconnectionAttempts = 0; // Reset counter
  this.isReconnecting = false; // Allow new attempt
  this.connectionHealthy = false; // Will trigger reconnection
  this.attemptReconnection(); // Manual retry
  this.eventEmitter.emit('manual-recovery-attempted', { errorCode });
}
```

### HW_020: COMMUNICATION_IO_MODULE_PARSE_ERROR
**When User Clears:**
- ✅ **Clear read buffer** - Remove corrupted data
- ✅ **Reset parse state** - Clear any parse error flags
- ✅ **Log recovery** - Track buffer clear

**Implementation:**
```typescript
if (errorCode === 'HW_020') {
  this.readBuffer = Buffer.alloc(0);
  console.log('✅ Parse buffer cleared by user');
}
```

## Proposed Implementation

### New Method: `clearError(errorCode: string): Promise<void>`

```typescript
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
        await this.synchronizeState();
      }
      break;
      
    case 'HW_016': // COMMAND_TIMEOUT
      // Clear timed-out commands
      const now = Date.now();
      const timeoutThreshold = 5000;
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
          await this.sendCommand(this.CMD_PING, [], 500);
          this.connectionHealthy = true;
          await this.synchronizeState();
        } catch (error) {
          // Connection still bad
        }
      }
      break;
      
    case 'HW_017': // INPUT_VALIDATION_ERROR
      // No state changes needed - just acknowledge
      console.log('✅ Input validation error acknowledged');
      break;
      
    case 'HW_018': // STATE_DESYNC
      if (this.isInitialized && this.connectionHealthy) {
        await this.synchronizeState();
      } else {
        // Clear local cache if not connected
        this.valveStates.clear();
        this.outletEmptyState.clear();
        console.log('✅ Local state cache cleared');
      }
      break;
      
    case 'HW_019': // RECONNECTION_FAILED
      this.reconnectionAttempts = 0;
      this.isReconnecting = false;
      this.connectionHealthy = false;
      this.eventEmitter.emit('manual-recovery-attempted', { errorCode });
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
```

### New Method: `getErrorState(): object`

```typescript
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
    errorCodes.push('HW_011');
  } else if (!this.connectionHealthy) {
    errorCodes.push('HW_012');
  }
  
  if (this.pendingCommands.size > 200) {
    errorCodes.push('HW_013'); // Potential sequence collision
  }
  
  if (this.readBuffer.length > this.maxBufferSize * 0.9) {
    errorCodes.push('HW_014'); // Approaching buffer overflow
  }
  
  if (this.reconnectionAttempts >= this.maxReconnectionAttempts) {
    errorCodes.push('HW_019');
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
```

## Event Emission

### New Events
1. **`error-cleared`** - Emitted when user clears an error
   - Data: `{ errorCode: string, timestamp: number }`

2. **`manual-recovery-attempted`** - Emitted when user triggers manual recovery
   - Data: `{ errorCode: string, timestamp: number }`

3. **`state-synchronized`** - Emitted after successful state sync
   - Data: `{ timestamp: number }`

## Integration Points

### Frontend Integration
The frontend should:
1. Call `clearError(errorCode)` when user dismisses ErrorHighlight
2. Listen to `error-cleared` event for UI updates
3. Call `getErrorState()` periodically to check for new errors
4. Display recovery progress when `isReconnecting` is true

### Backend Integration
The backend should:
1. Expose `clearError` method via IPC
2. Expose `getErrorState` method via IPC
3. Forward events to frontend via IPC
4. Log all error clear actions

## Safety Considerations

1. **Don't clear during active operations** - Check if operations are in progress
2. **Preserve critical state** - Don't clear state that's needed for recovery
3. **Rate limiting** - Prevent rapid clear/retry cycles
4. **User confirmation** - For critical errors, require confirmation before clearing
5. **Logging** - Log all clear actions for debugging

## Testing Scenarios

1. **Clear during reconnection** - Should reset attempts and retry
2. **Clear with pending commands** - Should reject stuck commands
3. **Clear state desync** - Should force re-sync
4. **Clear sequence collision** - Should reset sequence and clear commands
5. **Clear buffer overflow** - Should clear buffer
6. **Multiple clears** - Should handle rapid clear actions gracefully

## Summary

When a user clears an ErrorHighlight, the UARTArduinoManager should:
- ✅ Identify the error type
- ✅ Perform appropriate recovery actions
- ✅ Reset relevant state variables
- ✅ Attempt automatic recovery where possible
- ✅ Emit events for frontend updates
- ✅ Log all actions for debugging
- ✅ Preserve critical state information

This ensures that user-initiated error clearing triggers appropriate recovery mechanisms and state resets, improving system resilience and user experience.
