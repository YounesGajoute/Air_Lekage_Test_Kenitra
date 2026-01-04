import { useRef, useEffect, RefObject } from 'react'

export interface DragToScrollOptions {
  /** Enable drag-to-scroll functionality */
  enabled?: boolean
  /** Prevent default behavior during drag */
  preventDefault?: boolean
  /** Stop event propagation during drag */
  stopPropagation?: boolean
}

/**
 * Hook that enables drag-to-scroll functionality on scrollable containers
 * Allows clicking and dragging anywhere on the page to scroll, not just the scrollbar
 * Works with both mouse and touch events
 */
export function useDragToScroll<T extends HTMLElement = HTMLDivElement>(
  options: DragToScrollOptions = {}
): RefObject<T> {
  const ref = useRef<T>(null)
  const {
    enabled = true,
    preventDefault = true,
    stopPropagation = false,
  } = options

  const dragStateRef = useRef<{
    isDragging: boolean
    startX: number
    startY: number
    scrollLeft: number
    scrollTop: number
    isMouse: boolean
  }>({
    isDragging: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
    isMouse: false,
  })

  useEffect(() => {
    const element = ref.current
    if (!element || !enabled) return

    const dragState = dragStateRef.current

    // Mouse event handlers
    const handleMouseDown = (e: MouseEvent) => {
      // Don't start drag if clicking on interactive elements
      const target = e.target as HTMLElement
      if (
        target.tagName === 'BUTTON' ||
        target.tagName === 'INPUT' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'A' ||
        target.closest('button') ||
        target.closest('input') ||
        target.closest('select') ||
        target.closest('textarea') ||
        target.closest('a')
      ) {
        return
      }

      const rect = element.getBoundingClientRect()
      dragState.isDragging = true
      dragState.isMouse = true
      dragState.startX = e.clientX - rect.left
      dragState.startY = e.clientY - rect.top
      dragState.scrollLeft = element.scrollLeft
      dragState.scrollTop = element.scrollTop

      // Change cursor to grabbing
      element.style.cursor = 'grabbing'
      element.style.userSelect = 'none'

      if (preventDefault) {
        e.preventDefault()
      }
      if (stopPropagation) {
        e.stopPropagation()
      }
    }

    const handleMouseMove = (e: MouseEvent) => {
      if (!dragState.isDragging || !dragState.isMouse) return

      e.preventDefault()
      const rect = element.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const walkX = (x - dragState.startX) * 1 // Scroll speed multiplier
      const walkY = (y - dragState.startY) * 1

      element.scrollLeft = dragState.scrollLeft - walkX
      element.scrollTop = dragState.scrollTop - walkY

      if (stopPropagation) {
        e.stopPropagation()
      }
    }

    const handleMouseUp = () => {
      if (dragState.isDragging && dragState.isMouse) {
        dragState.isDragging = false
        dragState.isMouse = false
        element.style.cursor = ''
        element.style.userSelect = ''
      }
    }

    const handleMouseLeave = () => {
      if (dragState.isDragging && dragState.isMouse) {
        dragState.isDragging = false
        dragState.isMouse = false
        element.style.cursor = ''
        element.style.userSelect = ''
      }
    }

    // Touch event handlers
    const handleTouchStart = (e: TouchEvent) => {
      // Only handle single touch
      if (e.touches.length !== 1) return

      // Don't start drag if touching interactive elements
      const target = e.target as HTMLElement
      if (
        target.tagName === 'BUTTON' ||
        target.tagName === 'INPUT' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'A' ||
        target.closest('button') ||
        target.closest('input') ||
        target.closest('select') ||
        target.closest('textarea') ||
        target.closest('a')
      ) {
        return
      }

      const touch = e.touches[0]
      const rect = element.getBoundingClientRect()
      dragState.isDragging = true
      dragState.isMouse = false
      dragState.startX = touch.clientX - rect.left
      dragState.startY = touch.clientY - rect.top
      dragState.scrollLeft = element.scrollLeft
      dragState.scrollTop = element.scrollTop

      if (preventDefault) {
        e.preventDefault()
      }
      if (stopPropagation) {
        e.stopPropagation()
      }
    }

    const handleTouchMove = (e: TouchEvent) => {
      if (!dragState.isDragging || dragState.isMouse) return

      if (e.touches.length !== 1) {
        dragState.isDragging = false
        return
      }

      const touch = e.touches[0]
      e.preventDefault()
      const rect = element.getBoundingClientRect()
      const x = touch.clientX - rect.left
      const y = touch.clientY - rect.top
      const walkX = (x - dragState.startX) * 1 // Scroll speed multiplier
      const walkY = (y - dragState.startY) * 1

      element.scrollLeft = dragState.scrollLeft - walkX
      element.scrollTop = dragState.scrollTop - walkY

      if (stopPropagation) {
        e.stopPropagation()
      }
    }

    const handleTouchEnd = () => {
      if (dragState.isDragging && !dragState.isMouse) {
        dragState.isDragging = false
      }
    }

    const handleTouchCancel = () => {
      if (dragState.isDragging && !dragState.isMouse) {
        dragState.isDragging = false
      }
    }

    // Add event listeners
    element.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
    element.addEventListener('mouseleave', handleMouseLeave)

    element.addEventListener('touchstart', handleTouchStart, { passive: false })
    element.addEventListener('touchmove', handleTouchMove, { passive: false })
    element.addEventListener('touchend', handleTouchEnd)
    element.addEventListener('touchcancel', handleTouchCancel)

    // Cleanup
    return () => {
      element.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      element.removeEventListener('mouseleave', handleMouseLeave)

      element.removeEventListener('touchstart', handleTouchStart)
      element.removeEventListener('touchmove', handleTouchMove)
      element.removeEventListener('touchend', handleTouchEnd)
      element.removeEventListener('touchcancel', handleTouchCancel)

      // Reset styles
      element.style.cursor = ''
      element.style.userSelect = ''
    }
  }, [enabled, preventDefault, stopPropagation])

  return ref
}

