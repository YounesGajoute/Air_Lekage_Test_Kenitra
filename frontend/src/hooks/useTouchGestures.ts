import { useRef, useEffect, RefObject, TouchEvent as ReactTouchEvent } from 'react'

export interface TouchGestureOptions {
  /** Minimum distance in pixels to trigger a swipe */
  swipeThreshold?: number
  /** Maximum time in ms to complete a swipe */
  swipeTimeout?: number
  /** Enable vertical swiping */
  enableVerticalSwipe?: boolean
  /** Enable horizontal swiping */
  enableHorizontalSwipe?: boolean
  /** Callback for vertical swipe up */
  onSwipeUp?: () => void
  /** Callback for vertical swipe down */
  onSwipeDown?: () => void
  /** Callback for horizontal swipe left */
  onSwipeLeft?: () => void
  /** Callback for horizontal swipe right */
  onSwipeRight?: () => void
  /** Callback for any swipe */
  onSwipe?: (direction: 'up' | 'down' | 'left' | 'right') => void
  /** Enable drag gestures */
  enableDrag?: boolean
  /** Callback for drag start */
  onDragStart?: (e: TouchEvent) => void
  /** Callback for drag move */
  onDragMove?: (e: TouchEvent, deltaX: number, deltaY: number) => void
  /** Callback for drag end */
  onDragEnd?: (e: TouchEvent) => void
  /** Prevent default touch behavior */
  preventDefault?: boolean
  /** Stop event propagation */
  stopPropagation?: boolean
}

interface TouchState {
  startX: number
  startY: number
  startTime: number
  currentX: number
  currentY: number
  isDragging: boolean
  touchId: number | null
}

/**
 * Hook for handling touch gestures (swipe, drag) on elements
 * Properly handles touch events without blocking native scrolling
 */
export function useTouchGestures<T extends HTMLElement = HTMLDivElement>(
  options: TouchGestureOptions = {}
): RefObject<T> {
  const ref = useRef<T>(null)
  const touchStateRef = useRef<TouchState>({
    startX: 0,
    startY: 0,
    startTime: 0,
    currentX: 0,
    currentY: 0,
    isDragging: false,
    touchId: null,
  })

  const {
    swipeThreshold = 50,
    swipeTimeout = 300,
    enableVerticalSwipe = true,
    enableHorizontalSwipe = true,
    onSwipeUp,
    onSwipeDown,
    onSwipeLeft,
    onSwipeRight,
    onSwipe,
    enableDrag = false,
    onDragStart,
    onDragMove,
    onDragEnd,
    preventDefault = false,
    stopPropagation = false,
  } = options

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const touchState = touchStateRef.current

    const handleTouchStart = (e: TouchEvent) => {
      // Only handle single touch
      if (e.touches.length !== 1) return

      const touch = e.touches[0]
      touchState.startX = touch.clientX
      touchState.startY = touch.clientY
      touchState.currentX = touch.clientX
      touchState.currentY = touch.clientY
      touchState.startTime = Date.now()
      touchState.touchId = touch.identifier
      touchState.isDragging = false

      if (onDragStart) {
        onDragStart(e)
      }

      if (preventDefault) {
        e.preventDefault()
      }
      if (stopPropagation) {
        e.stopPropagation()
      }
    }

    const handleTouchMove = (e: TouchEvent) => {
      // Only handle the tracked touch
      const touch = Array.from(e.touches).find(
        (t) => t.identifier === touchState.touchId
      )
      if (!touch) {
        // Also check changedTouches in case touch moved to different element
        const changedTouch = Array.from(e.changedTouches).find(
          (t) => t.identifier === touchState.touchId
        )
        if (!changedTouch) return
      }

      const currentTouch = touch || Array.from(e.changedTouches).find(
        (t) => t.identifier === touchState.touchId
      )
      if (!currentTouch) return

      const deltaX = currentTouch.clientX - touchState.startX
      const deltaY = currentTouch.clientY - touchState.startY
      const absDeltaX = Math.abs(deltaX)
      const absDeltaY = Math.abs(deltaY)

      touchState.currentX = currentTouch.clientX
      touchState.currentY = currentTouch.clientY

      // Determine if this is a drag or scroll
      // If movement is primarily in one direction, it's likely a gesture
      const isHorizontalGesture = absDeltaX > absDeltaY && absDeltaX > 10
      const isVerticalGesture = absDeltaY > absDeltaX && absDeltaY > 10

      if (enableDrag && (isHorizontalGesture || isVerticalGesture)) {
        touchState.isDragging = true
        if (onDragMove) {
          onDragMove(e, deltaX, deltaY)
        }
        // For drag gestures, prevent default to allow custom handling
        if (enableDrag) {
          e.preventDefault()
        }
      }

      // Don't prevent default for scrolling - let the browser handle it
      // Only prevent if explicitly dragging
      if (stopPropagation && touchState.isDragging) {
        e.stopPropagation()
      }
    }

    const handleTouchEnd = (e: TouchEvent) => {
      if (touchState.touchId === null) return

      // Get final touch position from changedTouches
      const finalTouch = Array.from(e.changedTouches).find(
        (t) => t.identifier === touchState.touchId
      )
      
      if (!finalTouch) {
        // Reset state if touch not found
        touchState.touchId = null
        touchState.isDragging = false
        return
      }

      // Update current position with final touch
      touchState.currentX = finalTouch.clientX
      touchState.currentY = finalTouch.clientY

      const deltaX = touchState.currentX - touchState.startX
      const deltaY = touchState.currentY - touchState.startY
      const absDeltaX = Math.abs(deltaX)
      const absDeltaY = Math.abs(deltaY)
      const deltaTime = Date.now() - touchState.startTime

      // Check if this was a swipe gesture
      // Swipe must be fast (< timeout) and move enough distance (> threshold)
      if (
        !touchState.isDragging &&
        deltaTime < swipeTimeout &&
        (absDeltaX > swipeThreshold || absDeltaY > swipeThreshold)
      ) {
        // Determine swipe direction
        if (absDeltaX > absDeltaY) {
          // Horizontal swipe
          if (enableHorizontalSwipe) {
            if (deltaX > 0) {
              onSwipeRight?.()
              onSwipe?.('right')
            } else {
              onSwipeLeft?.()
              onSwipe?.('left')
            }
          }
        } else {
          // Vertical swipe
          if (enableVerticalSwipe) {
            if (deltaY > 0) {
              onSwipeDown?.()
              onSwipe?.('down')
            } else {
              onSwipeUp?.()
              onSwipe?.('up')
            }
          }
        }
      }

      if (touchState.isDragging && onDragEnd) {
        onDragEnd(e)
      }

      // Reset touch state
      touchState.touchId = null
      touchState.isDragging = false

      if (preventDefault) {
        e.preventDefault()
      }
      if (stopPropagation) {
        e.stopPropagation()
      }
    }

    const handleTouchCancel = (e: TouchEvent) => {
      // Reset touch state on cancel
      touchState.touchId = null
      touchState.isDragging = false

      if (onDragEnd) {
        onDragEnd(e)
      }

      if (stopPropagation) {
        e.stopPropagation()
      }
    }

    // Use passive listeners for better performance when not preventing default
    // touchmove must be non-passive if we might preventDefault (for drag)
    // touchstart and touchend can be passive if we're not preventing default
    const passiveStart = !preventDefault && !enableDrag
    const passiveEnd = !preventDefault && !enableDrag
    const passiveMove = false // Always non-passive for move to allow preventDefault if needed

    element.addEventListener('touchstart', handleTouchStart, { passive: passiveStart, capture: false })
    element.addEventListener('touchmove', handleTouchMove, { passive: passiveMove, capture: false })
    element.addEventListener('touchend', handleTouchEnd, { passive: passiveEnd, capture: false })
    element.addEventListener('touchcancel', handleTouchCancel, { passive: passiveEnd, capture: false })

    return () => {
      element.removeEventListener('touchstart', handleTouchStart)
      element.removeEventListener('touchmove', handleTouchMove)
      element.removeEventListener('touchend', handleTouchEnd)
      element.removeEventListener('touchcancel', handleTouchCancel)
    }
  }, [
    swipeThreshold,
    swipeTimeout,
    enableVerticalSwipe,
    enableHorizontalSwipe,
    onSwipeUp,
    onSwipeDown,
    onSwipeLeft,
    onSwipeRight,
    onSwipe,
    enableDrag,
    onDragStart,
    onDragMove,
    onDragEnd,
    preventDefault,
    stopPropagation,
  ])

  return ref
}

/**
 * React event handler wrapper for touch events that doesn't block scrolling
 * Use this for buttons and interactive elements that need touch support
 */
export function createTouchHandler(
  onClick: () => void,
  options?: {
    preventDefault?: boolean
    stopPropagation?: boolean
  }
) {
  const { preventDefault = false, stopPropagation = false } = options || {}
  let touchStartTime = 0
  let touchStartPos = { x: 0, y: 0 }

  return {
    onTouchStart: (e: ReactTouchEvent) => {
      touchStartTime = Date.now()
      touchStartPos = {
        x: e.touches[0]?.clientX || 0,
        y: e.touches[0]?.clientY || 0,
      }
      if (stopPropagation) {
        e.stopPropagation()
      }
      // Don't prevent default here - allow scrolling
    },
    onTouchEnd: (e: ReactTouchEvent) => {
      const touchEndTime = Date.now()
      const touchDuration = touchEndTime - touchStartTime
      const touchEndPos = {
        x: e.changedTouches[0]?.clientX || 0,
        y: e.changedTouches[0]?.clientY || 0,
      }

      // Calculate movement
      const deltaX = Math.abs(touchEndPos.x - touchStartPos.x)
      const deltaY = Math.abs(touchEndPos.y - touchStartPos.y)
      const totalMovement = Math.sqrt(deltaX * deltaX + deltaY * deltaY)

      // Only trigger click if:
      // 1. Touch duration is short (< 300ms) - not a long press
      // 2. Movement is small (< 10px) - not a swipe/scroll
      // 3. This is a tap, not a scroll gesture
      if (touchDuration < 300 && totalMovement < 10) {
        if (preventDefault) {
          e.preventDefault()
        }
        if (stopPropagation) {
          e.stopPropagation()
        }
        onClick()
      }
      // If it was a scroll/swipe, don't trigger click
    },
    onTouchCancel: (e: ReactTouchEvent) => {
      if (stopPropagation) {
        e.stopPropagation()
      }
    },
  }
}

