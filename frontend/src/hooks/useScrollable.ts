import { useEffect, useRef, RefObject } from 'react'
import type { TouchGestureOptions } from './useTouchGestures'

/**
 * Hook to enhance scrollable containers with proper touch and scrollbar interaction
 * Ensures consistent scrolling behavior across different input methods
 */
export function useScrollable<T extends HTMLElement = HTMLDivElement>(
  options?: {
    /** Enable smooth scrolling */
    smooth?: boolean
    /** Prevent overscroll bounce */
    preventOverscroll?: boolean
    /** Enable touch scrolling */
    enableTouch?: boolean
    /** Scroll direction: 'vertical' | 'horizontal' | 'both' */
    direction?: 'vertical' | 'horizontal' | 'both'
    /** Touch gesture options */
    gestures?: TouchGestureOptions
  }
): RefObject<T> {
  const ref = useRef<T>(null)
  const {
    smooth = true,
    preventOverscroll = true,
    enableTouch = true,
    direction = 'vertical',
    gestures,
  } = options || {}

  useEffect(() => {
    const element = ref.current
    if (!element) return

    // Add scrollable class for CSS styling
    element.classList.add('scrollable-container')
    
    // Add direction-specific class
    if (direction === 'vertical') {
      element.classList.add('scrollable-vertical')
    } else if (direction === 'horizontal') {
      element.classList.add('scrollable-horizontal')
    } else {
      element.classList.add('scrollable-both')
    }

    // Set CSS properties for proper scrolling
    const style = element.style
    
    // Ensure proper overflow
    if (direction === 'vertical') {
      style.overflowX = 'hidden'
      style.overflowY = 'auto'
      style.touchAction = 'pan-y'
    } else if (direction === 'horizontal') {
      style.overflowX = 'auto'
      style.overflowY = 'hidden'
      style.touchAction = 'pan-x'
    } else {
      style.overflow = 'auto'
      style.touchAction = 'pan-x pan-y'
    }

    // Smooth scrolling
    if (smooth) {
      style.scrollBehavior = 'smooth'
    }

    // Prevent overscroll
    if (preventOverscroll) {
      style.overscrollBehavior = 'contain'
    }

    // Enable touch scrolling
    if (enableTouch) {
      ;(style as any).WebkitOverflowScrolling = 'touch'
    }

    // Enhanced touch scrolling with momentum support
    let touchStartY = 0
    let touchStartX = 0
    let touchStartScrollTop = 0
    let touchStartScrollLeft = 0
    let touchStartTime = 0
    let lastTouchY = 0
    let lastTouchX = 0
    let lastTouchTime = 0
    let velocityY = 0
    let velocityX = 0
    let momentumAnimationId: number | null = null

    const handleTouchStart = (e: TouchEvent) => {
      // Cancel any ongoing momentum scroll
      if (momentumAnimationId !== null) {
        cancelAnimationFrame(momentumAnimationId)
        momentumAnimationId = null
      }

      if (e.touches.length === 1) {
        const touch = e.touches[0]
        touchStartY = touch.clientY
        touchStartX = touch.clientX
        touchStartScrollTop = element.scrollTop
        touchStartScrollLeft = element.scrollLeft
        touchStartTime = Date.now()
        lastTouchY = touch.clientY
        lastTouchX = touch.clientX
        lastTouchTime = touchStartTime
        velocityY = 0
        velocityX = 0
      }
      // Don't prevent default - allow native scrolling
    }

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const touch = e.touches[0]
        const currentTime = Date.now()
        const deltaTime = currentTime - lastTouchTime

        if (deltaTime > 0) {
          // Calculate velocity for momentum scrolling
          const deltaY = touch.clientY - lastTouchY
          const deltaX = touch.clientX - lastTouchX
          velocityY = deltaY / deltaTime
          velocityX = deltaX / deltaTime
        }

        lastTouchY = touch.clientY
        lastTouchX = touch.clientX
        lastTouchTime = currentTime
      }
      // Don't prevent default - allow native scrolling
    }

    const handleTouchEnd = (e: TouchEvent) => {
      // Apply momentum scrolling if velocity is significant
      const minVelocity = 0.1 // pixels per millisecond
      const friction = 0.95 // Deceleration factor
      const minVelocityThreshold = 0.01

      const applyMomentum = () => {
        if (Math.abs(velocityY) < minVelocityThreshold && Math.abs(velocityX) < minVelocityThreshold) {
          momentumAnimationId = null
          return
        }

        // Apply velocity with friction
        if (direction === 'vertical' || direction === 'both') {
          element.scrollTop += velocityY * 16 // 16ms frame time
        }
        if (direction === 'horizontal' || direction === 'both') {
          element.scrollLeft += velocityX * 16
        }

        // Apply friction
        velocityY *= friction
        velocityX *= friction

        momentumAnimationId = requestAnimationFrame(applyMomentum)
      }

      // Only apply momentum if velocity is significant
      if (Math.abs(velocityY) > minVelocity || Math.abs(velocityX) > minVelocity) {
        momentumAnimationId = requestAnimationFrame(applyMomentum)
      }
    }

    // Enhanced wheel event handling for better scrollbar interaction
    const handleWheel = (e: WheelEvent) => {
      // Allow natural wheel scrolling
      // The browser will handle scrollbar interaction automatically
    }

    // Enhanced scroll event for programmatic scrolling
    const handleScroll = () => {
      // Cancel momentum if user manually scrolls
      if (momentumAnimationId !== null) {
        cancelAnimationFrame(momentumAnimationId)
        momentumAnimationId = null
        velocityY = 0
        velocityX = 0
      }
    }

    // Touch gesture handling (swipe detection)
    let gestureStartX = 0
    let gestureStartY = 0
    let gestureStartTime = 0
    let gestureTouchId: number | null = null

    const handleGestureTouchStart = (e: TouchEvent) => {
      if (!gestures || e.touches.length !== 1) return
      
      const touch = e.touches[0]
      gestureStartX = touch.clientX
      gestureStartY = touch.clientY
      gestureStartTime = Date.now()
      gestureTouchId = touch.identifier
    }

    const handleGestureTouchEnd = (e: TouchEvent) => {
      if (!gestures || gestureTouchId === null) return

      const finalTouch = Array.from(e.changedTouches).find(
        (t) => t.identifier === gestureTouchId
      )
      
      if (!finalTouch) {
        gestureTouchId = null
        return
      }

      const deltaX = finalTouch.clientX - gestureStartX
      const deltaY = finalTouch.clientY - gestureStartY
      const absDeltaX = Math.abs(deltaX)
      const absDeltaY = Math.abs(deltaY)
      const deltaTime = Date.now() - gestureStartTime

      const swipeThreshold = gestures.swipeThreshold || 50
      const swipeTimeout = gestures.swipeTimeout || 300

      // Only detect swipe if it's fast and moves enough, and doesn't interfere with scrolling
      // Check if movement is primarily in one direction (not scrolling)
      if (
        deltaTime < swipeTimeout &&
        (absDeltaX > swipeThreshold || absDeltaY > swipeThreshold)
      ) {
        // Determine if this is a gesture (swipe) or scrolling
        // For gestures, movement should be primarily in one direction
        const isHorizontalGesture = absDeltaX > absDeltaY * 1.5
        const isVerticalGesture = absDeltaY > absDeltaX * 1.5

        if (isHorizontalGesture && gestures.enableHorizontalSwipe !== false) {
          if (deltaX > 0) {
            gestures.onSwipeRight?.()
            gestures.onSwipe?.('right')
          } else {
            gestures.onSwipeLeft?.()
            gestures.onSwipe?.('left')
          }
        } else if (isVerticalGesture && gestures.enableVerticalSwipe !== false) {
          // Only trigger vertical swipe if it's a quick flick (not scrolling)
          // Check if velocity is high enough to be a swipe
          const velocity = Math.abs(deltaY) / deltaTime
          if (velocity > 0.3) { // High velocity indicates swipe, not scroll
            if (deltaY > 0) {
              gestures.onSwipeDown?.()
              gestures.onSwipe?.('down')
            } else {
              gestures.onSwipeUp?.()
              gestures.onSwipe?.('up')
            }
          }
        }
      }

      gestureTouchId = null
    }

    // Add event listeners - use passive for better performance
    element.addEventListener('touchstart', handleTouchStart, { passive: true })
    element.addEventListener('touchmove', handleTouchMove, { passive: true })
    element.addEventListener('touchend', handleTouchEnd, { passive: true })
    element.addEventListener('touchcancel', handleTouchEnd, { passive: true })
    element.addEventListener('wheel', handleWheel, { passive: true })
    element.addEventListener('scroll', handleScroll, { passive: true })

    // Add gesture detection listeners if gestures are enabled
    if (gestures) {
      element.addEventListener('touchstart', handleGestureTouchStart, { passive: true })
      element.addEventListener('touchend', handleGestureTouchEnd, { passive: true })
      element.addEventListener('touchcancel', handleGestureTouchEnd, { passive: true })
    }

    // Cleanup
    return () => {
      if (momentumAnimationId !== null) {
        cancelAnimationFrame(momentumAnimationId)
        momentumAnimationId = null
      }
      element.removeEventListener('touchstart', handleTouchStart)
      element.removeEventListener('touchmove', handleTouchMove)
      element.removeEventListener('touchend', handleTouchEnd)
      element.removeEventListener('touchcancel', handleTouchEnd)
      element.removeEventListener('wheel', handleWheel)
      element.removeEventListener('scroll', handleScroll)
      
      if (gestures) {
        element.removeEventListener('touchstart', handleGestureTouchStart)
        element.removeEventListener('touchend', handleGestureTouchEnd)
        element.removeEventListener('touchcancel', handleGestureTouchEnd)
      }
      element.classList.remove(
        'scrollable-container',
        'scrollable-vertical',
        'scrollable-horizontal',
        'scrollable-both'
      )
    }
  }, [smooth, preventOverscroll, enableTouch, direction, gestures])

  return ref
}

/**
 * Utility function to scroll an element into view with proper behavior
 */
export function scrollIntoView(
  element: HTMLElement | null,
  options?: {
    behavior?: ScrollBehavior
    block?: ScrollLogicalPosition
    inline?: ScrollLogicalPosition
  }
): void {
  if (!element) return

  const {
    behavior = 'smooth',
    block = 'center',
    inline = 'nearest',
  } = options || {}

  // Find the nearest scrollable parent
  let scrollableParent: HTMLElement | null = element.parentElement
  while (scrollableParent) {
    const style = window.getComputedStyle(scrollableParent)
    const overflowY = style.overflowY
    const overflowX = style.overflowX
    const overflow = style.overflow

    if (
      overflowY === 'auto' ||
      overflowY === 'scroll' ||
      overflowX === 'auto' ||
      overflowX === 'scroll' ||
      overflow === 'auto' ||
      overflow === 'scroll'
    ) {
      // Found scrollable parent
      const parentRect = scrollableParent.getBoundingClientRect()
      const elementRect = element.getBoundingClientRect()

      // Calculate scroll position
      let scrollTop = scrollableParent.scrollTop
      let scrollLeft = scrollableParent.scrollLeft

      if (block === 'center') {
        scrollTop +=
          elementRect.top -
          parentRect.top +
          elementRect.height / 2 -
          parentRect.height / 2
      } else if (block === 'start') {
        scrollTop += elementRect.top - parentRect.top
      } else if (block === 'end') {
        scrollTop +=
          elementRect.bottom - parentRect.bottom + scrollableParent.scrollTop
      }

      if (inline === 'center') {
        scrollLeft +=
          elementRect.left -
          parentRect.left +
          elementRect.width / 2 -
          parentRect.width / 2
      } else if (inline === 'start') {
        scrollLeft += elementRect.left - parentRect.left
      } else if (inline === 'end') {
        scrollLeft +=
          elementRect.right - parentRect.right + scrollableParent.scrollLeft
      }

      // Perform scroll
      if (behavior === 'smooth') {
        scrollableParent.scrollTo({
          top: scrollTop,
          left: scrollLeft,
          behavior: 'smooth',
        })
      } else {
        scrollableParent.scrollTop = scrollTop
        scrollableParent.scrollLeft = scrollLeft
      }

      return
    }

    scrollableParent = scrollableParent.parentElement
  }

  // No scrollable parent found, use default scrollIntoView
  element.scrollIntoView({ behavior, block, inline })
}

