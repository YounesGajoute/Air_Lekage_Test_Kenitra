# Deep Analysis: Error Detection, Multiple Error Queues, and Error Highlight Display Issues

## Executive Summary

This document identifies critical issues in the error handling system related to:
1. **Error Detection During Tests** - Multiple sources adding errors simultaneously
2. **Multiple Error Queues** - Inconsistent error queue management
3. **Error Highlight Display** - Queue advancement and index management problems

---

## Issue 1: Race Condition in Error Queue Updates ⚠️ **CRITICAL**

### Problem

When multiple errors arrive via IPC messages, they are processed in `handleTestStatus()` and added to the queue. However, there's a race condition where:

1. **Multiple IPC messages arrive rapidly** (e.g., during test failure)
2. **Each message triggers `setErrorQueue()`** with a functional update
3. **`firstNewIndex` calculation is incorrect** when errors are filtered out as duplicates
4. **`currentErrorIndex` is set incorrectly**, causing wrong errors to be displayed

### Location

`frontend/src/components/main/MainView.tsx` (lines 1418-1500)

### Code Flow

```typescript
setErrorQueue(prevQueue => {
  let newQueue = [...prevQueue]
  let hasNewErrors = false
  let firstNewIndex = -1
  
  ipcErrors.forEach(errorMsg => {
    // ... duplicate checks ...
    
    newQueue = [...newQueue, newError]
    const newIndex = newQueue.length - 1  // ⚠️ PROBLEM: Index calculated AFTER filtering
    
    if (firstNewIndex === -1) {
      firstNewIndex = newIndex  // ⚠️ PROBLEM: May not be the actual first new error
    }
  })
  
  if (hasNewErrors) {
    if (prevQueue.length === 0) {
      setCurrentErrorIndex(firstNewIndex)  // ⚠️ PROBLEM: Index may be wrong
    }
  }
})
```

### Example Scenario

**Initial State:**
- `errorQueue = []`
- `currentErrorIndex = 0`

**IPC Message 1 arrives with errors:**
- Error A: "Fill timeout: Chambers 2 failed"
- Error B: "Fill timeout: Chambers 2 failed" (duplicate, filtered out)
- Error C: "Regulation timeout: Chambers 3 failed"

**Processing:**
1. Error A added → `newQueue = [A]`, `firstNewIndex = 0`
2. Error B filtered (duplicate) → `newQueue = [A]`, index not updated
3. Error C added → `newQueue = [A, C]`, `firstNewIndex = 0` (correct)

**IPC Message 2 arrives immediately (before state update):**
- Error D: "Stability failure: Chambers 1 failed"
- Error E: "Fill timeout: Chambers 2 failed" (duplicate of A, filtered)

**Processing (with stale `prevQueue = []`):**
1. Error D added → `newQueue = [D]`, `firstNewIndex = 0`
2. Error E filtered → `newQueue = [D]`
3. **Result:** Error D is shown instead of Error A

**Actual Final Queue:** `[A, C, D]` (after React batches updates)
**Displayed Error:** Error D (wrong!)

### Impact

- **Wrong error displayed** to user
- **Errors may be skipped** if index calculation is incorrect
- **User sees errors out of order**

### Solution

```typescript
setErrorQueue(prevQueue => {
  let newQueue = [...prevQueue]
  let hasNewErrors = false
  let firstNewIndex = -1
  
  ipcErrors.forEach(errorMsg => {
    // ... duplicate checks ...
    
    if (!isDuplicate && !isDismissed && !isLastError) {
      const newError: ErrorItem = { ... }
      const insertIndex = newQueue.length  // Calculate BEFORE adding
      newQueue = [...newQueue, newError]
      
      if (firstNewIndex === -1) {
        firstNewIndex = insertIndex  // Use calculated index
      }
      
      hasNewErrors = true
    }
  })
  
  // Only update index if we actually added new errors
  if (hasNewErrors && firstNewIndex !== -1) {
    if (prevQueue.length === 0) {
      setCurrentErrorIndex(firstNewIndex)
    } else if (errorDismissed) {
      setCurrentErrorIndex(firstNewIndex)
    }
    // Otherwise, queue for later (current error still showing)
  }
  
  return newQueue
})
```

---

## Issue 2: Queue Advancement Logic Flaw ⚠️ **CRITICAL**

### Problem

When an error is dismissed via `handleErrorDismiss()`, the queue is filtered to remove the error at `currentErrorIndex`, but then `currentErrorIndex` is **always reset to 0**. This causes issues:

1. **If user is viewing error at index 2**, dismissing it resets to index 0
2. **User loses their position** in the error queue
3. **Errors may be skipped** if the queue is modified during dismissal

### Location

`frontend/src/components/main/MainView.tsx` (lines 2958-3050)

### Code Flow

```typescript
// Remove current error from queue
setErrorQueue(prevQueue => {
  const newQueue = prevQueue.filter((_, index) => index !== currentErrorIndex)
  
  // If there are more errors in queue, show the next one
  if (newQueue.length > 0) {
    setCurrentErrorIndex(0)  // ⚠️ PROBLEM: Always reset to 0
    setErrorDismissed(false)
  } else {
    setCurrentErrorIndex(0)
    setErrorDismissed(true)
  }
  
  return newQueue
})
```

### Example Scenario

**Initial State:**
- `errorQueue = [Error A, Error B, Error C]`
- `currentErrorIndex = 1` (showing Error B)

**User dismisses Error B:**

**Expected Behavior:**
- Remove Error B → `newQueue = [Error A, Error C]`
- Show next error → `currentErrorIndex = 1` (Error C)

**Actual Behavior:**
- Remove Error B → `newQueue = [Error A, Error C]`
- Reset to first → `currentErrorIndex = 0` (Error A) ⚠️ **WRONG!**

**Result:** User sees Error A again instead of Error C

### Impact

- **User sees errors out of order**
- **Errors may be skipped** if user dismisses middle errors
- **Poor user experience** - user expects to see next error, not first error

### Solution

```typescript
// Remove current error from queue
setErrorQueue(prevQueue => {
  const newQueue = prevQueue.filter((_, index) => index !== currentErrorIndex)
  
  // If there are more errors in queue, show the next one
  if (newQueue.length > 0) {
    // CRITICAL: If we removed an error before the end, keep the same index
    // If we removed the last error, move to the previous one
    const nextIndex = currentErrorIndex < newQueue.length 
      ? currentErrorIndex  // Keep same index (next error moved up)
      : newQueue.length - 1  // Move to last error
    
    setCurrentErrorIndex(nextIndex)
    setErrorDismissed(false)
  } else {
    setCurrentErrorIndex(0)
    setErrorDismissed(true)
  }
  
  return newQueue
})
```

---

## Issue 3: Multiple Error Queue Sources Causing Duplicates ⚠️ **HIGH**

### Problem

Errors can be added to the queue from multiple sources simultaneously:

1. **IPC messages** (`handleTestStatus()` → `extractErrorsFromIPC()`)
2. **Hardware initialization errors** (startup checks)
3. **Retry failures** (pressure sensor, UART, GPIO, EtherCAT re-initialization)
4. **State transitions** (IDLE state clearing)

These sources can add errors **concurrently**, causing:
- **Duplicate errors** in queue
- **Inconsistent queue state**
- **Race conditions** when multiple sources update simultaneously

### Location

Multiple locations in `frontend/src/components/main/MainView.tsx`:

1. **IPC Errors** (line 1418)
2. **Hardware Init Errors** (lines 262-286, 299-323)
3. **Retry Failures** (lines 2695-2707, 2762-2778, 2832-2844, 2897-2910, 2932-2951)

### Example Scenario

**During Test Failure:**

1. **IPC Message arrives** with:
   - `failureReason: "Fill timeout: Chambers 2 failed"`
   - `status_message: "Fill phase error: Fill timeout exceeded"`

2. **extractErrorsFromIPC()** extracts:
   - Error A: "Fill timeout: Chambers 2 failed"

3. **Error added to queue** → `errorQueue = [Error A]`

4. **Simultaneously, hardware retry fails:**
   - Pressure sensor re-initialization fails
   - Error B: "Pressure sensor initialization failed again" added

5. **Result:** `errorQueue = [Error A, Error B]` (correct)

**But if IPC message arrives again before state update:**

6. **IPC Message 2 arrives** (same errors, but state hasn't updated yet)
7. **extractErrorsFromIPC()** extracts Error A again
8. **Duplicate check uses stale `errorQueue`** → Error A added again
9. **Result:** `errorQueue = [Error A, Error B, Error A]` ⚠️ **DUPLICATE!**

### Impact

- **Duplicate errors** displayed to user
- **Queue grows unnecessarily**
- **User sees same error multiple times**

### Solution

**Option 1: Use functional updates consistently**

All `setErrorQueue()` calls should use functional updates to ensure they work with the latest state:

```typescript
// ❌ BAD: Uses stale state
setErrorQueue([...errorQueue, newError])

// ✅ GOOD: Uses latest state
setErrorQueue(prevQueue => {
  const exists = prevQueue.some(err => 
    normalizeError(err.message) === normalizeError(newError.message)
  )
  if (exists) return prevQueue
  return [...prevQueue, newError]
})
```

**Option 2: Debounce error queue updates**

Add a debounce mechanism to batch rapid IPC messages:

```typescript
const errorQueueUpdateRef = useRef<NodeJS.Timeout | null>(null)

const debouncedErrorQueueUpdate = useCallback((errors: string[]) => {
  if (errorQueueUpdateRef.current) {
    clearTimeout(errorQueueUpdateRef.current)
  }
  
  errorQueueUpdateRef.current = setTimeout(() => {
    setErrorQueue(prevQueue => {
      // Process errors with latest queue state
      // ...
    })
  }, 100) // Batch updates within 100ms
}, [])
```

---

## Issue 4: Error Extraction Redundancy Detection Complexity ⚠️ **MEDIUM**

### Problem

The `extractErrorsFromIPC()` function has **extremely complex redundancy detection** (lines 972-1341, ~370 lines) that:

1. **Checks multiple conditions** (in queue, dismissed, last error, semantic match, keyword match)
2. **May miss edge cases** due to complexity
3. **Performance impact** from multiple nested loops
4. **Difficult to maintain** and debug

### Location

`frontend/src/components/main/MainView.tsx` (lines 972-1341)

### Issues

1. **Multiple redundancy checks:**
   - Queue check (line 1004)
   - Dismissed check (line 1010)
   - Last error check (line 1013)
   - Semantic match check (line 1121)
   - Keyword match check (line 1146)
   - Normalized match check (line 1230)

2. **Performance:** O(n²) complexity for each IPC message

3. **Maintenance:** Changes to one check may break others

### Impact

- **Performance degradation** with many errors
- **Edge cases may slip through**
- **Difficult to debug** when errors are missed

### Solution

**Simplify redundancy detection:**

```typescript
const extractErrorsFromIPC = (message: any): string[] => {
  const errors: string[] = []
  
  // Early exit if IDLE
  if (message.test_state === 'IDLE') return errors
  
  // Extract from failureReason
  if (message.chambers) {
    message.chambers.forEach((chamber: any) => {
      if (chamber.failureReason?.trim()) {
        const normalized = normalizeError(chamber.failureReason)
        
        // Single check: dismissed OR in queue OR semantic duplicate
        const isDismissed = dismissedErrorsRef.current.has(normalized)
        const isInQueue = errorQueue.some(err => 
          normalizeError(err.message) === normalized
        )
        const isDuplicate = errors.some(err => 
          normalizeError(err) === normalized
        )
        
        if (!isDismissed && !isInQueue && !isDuplicate) {
          errors.push(chamber.failureReason.trim())
        }
      }
    })
  }
  
  // Extract from status_message (simplified)
  if (message.status_message?.trim()) {
    const normalized = normalizeError(message.status_message)
    const isDismissed = dismissedErrorsRef.current.has(normalized)
    const isInQueue = errorQueue.some(err => 
      normalizeError(err.message) === normalized
    )
    const isDuplicate = errors.some(err => 
      normalizeError(err) === normalized
    )
    
    // Check if redundant with failureReason errors
    const isRedundant = errors.some(err => {
      const errNormalized = normalizeError(err)
      return errNormalized === normalized || 
             (normalized.includes('phase error') && errNormalized.includes('timeout'))
    })
    
    if (!isDismissed && !isInQueue && !isDuplicate && !isRedundant) {
      errors.push(message.status_message.trim())
    }
  }
  
  return errors
}
```

---

## Issue 5: Index Management for Multiple Errors ⚠️ **MEDIUM**

### Problem

When multiple errors are in the queue, the system **always shows the first error** (`currentErrorIndex = 0`). There's no way for the user to:

1. **Navigate through errors** (no previous/next buttons)
2. **See error count** (no indicator showing "Error 1 of 3")
3. **Jump to specific errors**

### Location

`frontend/src/components/main/MainView.tsx` (lines 2543-2550, 3106)

### Current Behavior

```typescript
// Always shows error at index 0
const errorMessageForHighlight = useMemo(() => {
  if (errorQueue.length > 0 && currentErrorIndex >= 0 && currentErrorIndex < errorQueue.length) {
    return errorQueue[currentErrorIndex].message
  }
  return ''
}, [errorQueue, currentErrorIndex])

// No navigation controls
{shouldShowErrorHighlight && (
  <ErrorHighlight 
    message={errorMessageForHighlight}
    onDismiss={handleErrorDismiss}  // Only dismiss, no navigation
  />
)}
```

### Impact

- **User can't see all errors** if multiple occur
- **Errors may be missed** if user dismisses first error
- **Poor user experience** - no way to review all errors

### Solution

**Add navigation controls to ErrorHighlight:**

```typescript
// In MainView.tsx
const hasMultipleErrors = errorQueue.length > 1
const currentErrorNumber = currentErrorIndex + 1
const totalErrors = errorQueue.length

{shouldShowErrorHighlight && (
  <ErrorHighlight 
    message={errorMessageForHighlight}
    onDismiss={handleErrorDismiss}
    // Add navigation
    showNavigation={hasMultipleErrors}
    currentIndex={currentErrorNumber}
    totalCount={totalErrors}
    onPrevious={() => {
      if (currentErrorIndex > 0) {
        setCurrentErrorIndex(currentErrorIndex - 1)
        setErrorDismissed(false)
      }
    }}
    onNext={() => {
      if (currentErrorIndex < errorQueue.length - 1) {
        setCurrentErrorIndex(currentErrorIndex + 1)
        setErrorDismissed(false)
      }
    }}
  />
)}
```

---

## Issue 6: Error Queue Cleared on IDLE State Transition ⚠️ **MEDIUM**

### Problem

When test state transitions to `IDLE`, the error queue is **immediately cleared** (lines 1544-1555, 1572-1581). This can cause:

1. **Errors lost** if test stops while errors are being displayed
2. **User can't review errors** after test stops
3. **Inconsistent behavior** - errors disappear suddenly

### Location

`frontend/src/components/main/MainView.tsx` (lines 1544-1555, 1572-1581)

### Code Flow

```typescript
// In applyStateUpdate()
if (mappedState === 'IDLE') {
  // CRITICAL: Clear error queue when test becomes IDLE
  if (errorQueue.length > 0) {
    setErrorQueue([])  // ⚠️ PROBLEM: Clears all errors immediately
    setCurrentErrorIndex(0)
    setErrorDismissed(false)
  }
}

// Also in handleTestStatus()
if (currentState === 'IDLE' && errorQueue.length > 0) {
  setErrorQueue([])  // ⚠️ PROBLEM: Clears again
  // ...
}
```

### Impact

- **Errors disappear** when test stops
- **User can't review** what went wrong
- **Poor debugging experience**

### Solution

**Don't clear errors on IDLE - let user dismiss them:**

```typescript
// In applyStateUpdate()
if (mappedState === 'IDLE') {
  // Don't clear errors - let user review and dismiss them
  // Only reset timing state
  testStartTimeRef.current = null
  testingPhaseStartElapsedRef.current = null
  lastElapsedSecRef.current = 0
  setElapsedTime(0)
  
  // Optionally: Mark errors as "from previous test" but don't clear
  // Errors will remain visible until user dismisses them
}

// Remove the duplicate clearing in handleTestStatus()
// Let errors persist until user dismisses them
```

---

## Issue 7: Dismissed Errors Not Persisted Across Test Restarts ⚠️ **LOW**

### Problem

When a new test starts, `dismissedErrorsRef` is cleared (line 1795), which means:

1. **Previously dismissed errors can reappear** if they occur again
2. **User has to dismiss same errors multiple times**
3. **No memory of dismissed errors** across test sessions

### Location

`frontend/src/components/main/MainView.tsx` (line 1795)

### Code Flow

```typescript
// When starting new test
const handleStartTest = async () => {
  // ...
  dismissedErrorsRef.current.clear()  // ⚠️ PROBLEM: Clears dismissed errors
  // ...
}
```

### Impact

- **User annoyance** - same errors keep appearing
- **No error history** - can't track which errors were dismissed

### Solution

**Option 1: Persist dismissed errors across test restarts**

```typescript
// Don't clear dismissed errors when starting new test
// They will prevent re-adding the same errors

// Only clear when explicitly requested (e.g., system reset)
const clearDismissedErrors = () => {
  dismissedErrorsRef.current.clear()
}
```

**Option 2: Clear dismissed errors only for test-related errors**

```typescript
// When starting new test, only clear test-related dismissed errors
// Keep hardware/system errors dismissed

const testErrorKeywords = ['fill timeout', 'regulation timeout', 'stability', 'pressure below']
dismissedErrorsRef.current.forEach(error => {
  const isTestError = testErrorKeywords.some(keyword => 
    error.toLowerCase().includes(keyword)
  )
  if (isTestError) {
    dismissedErrorsRef.current.delete(error)
  }
})
```

---

## Summary of Critical Issues

| Issue | Severity | Impact | Priority |
|-------|----------|--------|----------|
| Race Condition in Queue Updates | **CRITICAL** | Wrong errors displayed | **P0** |
| Queue Advancement Logic Flaw | **CRITICAL** | Errors skipped, poor UX | **P0** |
| Multiple Error Queue Sources | **HIGH** | Duplicate errors | **P1** |
| Error Extraction Complexity | **MEDIUM** | Performance, maintenance | **P2** |
| Index Management | **MEDIUM** | Poor UX, can't navigate | **P2** |
| Error Queue Cleared on IDLE | **MEDIUM** | Errors lost | **P2** |
| Dismissed Errors Not Persisted | **LOW** | User annoyance | **P3** |

---

## Recommended Fix Priority

1. **P0 - Fix immediately:**
   - Issue 1: Race condition in queue updates
   - Issue 2: Queue advancement logic flaw

2. **P1 - Fix soon:**
   - Issue 3: Multiple error queue sources

3. **P2 - Fix when possible:**
   - Issue 4: Error extraction complexity
   - Issue 5: Index management
   - Issue 6: Error queue cleared on IDLE

4. **P3 - Nice to have:**
   - Issue 7: Dismissed errors not persisted

---

## Testing Recommendations

1. **Test rapid IPC messages:**
   - Send multiple IPC messages with errors rapidly
   - Verify correct errors are displayed
   - Check for duplicates

2. **Test error dismissal:**
   - Add 3+ errors to queue
   - Dismiss middle error
   - Verify next error is shown (not first)

3. **Test multiple error sources:**
   - Trigger IPC errors and hardware errors simultaneously
   - Verify no duplicates
   - Verify correct order

4. **Test IDLE transition:**
   - Have errors in queue
   - Stop test (IDLE state)
   - Verify errors persist (or verify they're cleared if that's desired)

5. **Test error navigation:**
   - Add multiple errors
   - Verify user can navigate through them (if navigation is added)

