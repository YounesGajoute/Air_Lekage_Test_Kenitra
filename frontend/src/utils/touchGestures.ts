/**
 * Utility functions for enabling touch gestures on scrollable containers
 * This provides a simple way to add swipe and drag gestures to any element
 */

import { useRef, useEffect } from 'react'
import type { TouchGestureOptions } from '../hooks/useTouchGestures'
import { useTouchGestures } from '../hooks/useTouchGestures'

/**
 * Hook to add touch gesture support to any element
 * Returns a ref that should be attached to the element
 * 
 * @example
 * ```tsx
 * const swipeRef = useTouchGestureSupport({
 *   onSwipeLeft: () => console.log('Swiped left'),
 *   onSwipeRight: () => console.log('Swiped right'),
 * })
 * 
 * return <div ref={swipeRef}>Content</div>
 * ```
 */
export function useTouchGestureSupport(options: TouchGestureOptions = {}) {
  return useTouchGestures(options)
}

/**
 * Check if touch events are supported
 */
export function isTouchSupported(): boolean {
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    (navigator as any).msMaxTouchPoints > 0
  )
}

/**
 * Get touch coordinates from a touch event
 */
export function getTouchCoordinates(e: TouchEvent | { touches?: TouchList; changedTouches?: TouchList }): { x: number; y: number } | null {
  const touch = 'touches' in e && e.touches.length > 0 
    ? e.touches[0] 
    : 'changedTouches' in e && e.changedTouches.length > 0
    ? e.changedTouches[0]
    : null
  
  if (!touch) return null
  
  return { x: touch.clientX, y: touch.clientY }
}

/**
 * Calculate distance between two touch points
 */
export function getTouchDistance(
  touch1: { x: number; y: number },
  touch2: { x: number; y: number }
): number {
  const dx = touch2.x - touch1.x
  const dy = touch2.y - touch1.y
  return Math.sqrt(dx * dx + dy * dy)
}

/**
 * Determine swipe direction from delta values
 */
export function getSwipeDirection(
  deltaX: number,
  deltaY: number,
  threshold: number = 10
): 'left' | 'right' | 'up' | 'down' | null {
  const absX = Math.abs(deltaX)
  const absY = Math.abs(deltaY)
  
  if (absX < threshold && absY < threshold) {
    return null
  }
  
  if (absX > absY) {
    return deltaX > 0 ? 'right' : 'left'
  } else {
    return deltaY > 0 ? 'down' : 'up'
  }
}

