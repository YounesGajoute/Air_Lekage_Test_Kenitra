import { useRef, RefObject } from 'react'
import { useTouchGestures, type TouchGestureOptions } from './useTouchGestures'
import { useDragToScroll, type DragToScrollOptions } from './useDragToScroll'

export interface ScrollableOptions {
  direction?: 'vertical' | 'horizontal' | 'both'
  gestures?: TouchGestureOptions
  dragToScroll?: boolean | DragToScrollOptions
}

/**
 * Hook that returns a ref for a scrollable container with optional touch gesture support
 * and drag-to-scroll functionality
 * The ref should be attached to a scrollable element (e.g., div with overflow)
 */
export function useScrollable<T extends HTMLElement = HTMLDivElement>(
  options: ScrollableOptions = {}
): RefObject<T> {
  const { direction = 'vertical', gestures = {}, dragToScroll = true } = options

  // Use drag-to-scroll hook (enabled by default)
  const dragRef = useDragToScroll<T>(
    typeof dragToScroll === 'boolean'
      ? { enabled: dragToScroll }
      : dragToScroll
  )

  // If gestures are provided, use the touch gestures hook
  // Otherwise, use the drag-to-scroll ref
  if (Object.keys(gestures).length > 0) {
    // If both are needed, we need to merge refs
    // For now, prioritize gestures if provided
    return useTouchGestures<T>(gestures)
  }

  // Return drag-to-scroll ref (enabled by default)
  return dragRef
}

