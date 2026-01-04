/**
 * Global initialization for drag-to-scroll functionality
 * Automatically enables drag-to-scroll on all elements with scrollable classes
 */
export function initDragToScroll() {
  const dragStateMap = new WeakMap<HTMLElement, {
    isDragging: boolean
    startX: number
    startY: number
    scrollLeft: number
    scrollTop: number
    isMouse: boolean
  }>()

  const getDragState = (element: HTMLElement) => {
    if (!dragStateMap.has(element)) {
      dragStateMap.set(element, {
        isDragging: false,
        startX: 0,
        startY: 0,
        scrollLeft: 0,
        scrollTop: 0,
        isMouse: false,
      })
    }
    return dragStateMap.get(element)!
  }

  const isInteractiveElement = (target: HTMLElement): boolean => {
    return !!(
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
    )
  }

  const handleMouseDown = (e: MouseEvent) => {
    const target = e.target as HTMLElement
    if (isInteractiveElement(target)) return

    const scrollableElement = target.closest(
      '.scrollable-container, .scrollable-area, .scrollable-vertical, .scrollable-horizontal, .scrollable-both, .settings-content-area'
    ) as HTMLElement

    if (!scrollableElement) return

    const rect = scrollableElement.getBoundingClientRect()
    const dragState = getDragState(scrollableElement)
    dragState.isDragging = true
    dragState.isMouse = true
    dragState.startX = e.clientX - rect.left
    dragState.startY = e.clientY - rect.top
    dragState.scrollLeft = scrollableElement.scrollLeft
    dragState.scrollTop = scrollableElement.scrollTop

    scrollableElement.style.cursor = 'grabbing'
    scrollableElement.style.userSelect = 'none'

    e.preventDefault()
  }

  const handleMouseMove = (e: MouseEvent) => {
    const scrollableElements = document.querySelectorAll(
      '.scrollable-container, .scrollable-area, .scrollable-vertical, .scrollable-horizontal, .scrollable-both, .settings-content-area'
    )

    scrollableElements.forEach((element) => {
      const el = element as HTMLElement
      const dragState = getDragState(el)
      if (!dragState.isDragging || !dragState.isMouse) return

      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const walkX = (x - dragState.startX) * 1
      const walkY = (y - dragState.startY) * 1

      el.scrollLeft = dragState.scrollLeft - walkX
      el.scrollTop = dragState.scrollTop - walkY
    })
  }

  const handleMouseUp = () => {
    const scrollableElements = document.querySelectorAll(
      '.scrollable-container, .scrollable-area, .scrollable-vertical, .scrollable-horizontal, .scrollable-both, .settings-content-area'
    )

    scrollableElements.forEach((element) => {
      const el = element as HTMLElement
      const dragState = getDragState(el)
      if (dragState.isDragging && dragState.isMouse) {
        dragState.isDragging = false
        dragState.isMouse = false
        el.style.cursor = ''
        el.style.userSelect = ''
      }
    })
  }

  const handleTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) return

    const target = e.target as HTMLElement
    if (isInteractiveElement(target)) return

    const scrollableElement = target.closest(
      '.scrollable-container, .scrollable-area, .scrollable-vertical, .scrollable-horizontal, .scrollable-both, .settings-content-area'
    ) as HTMLElement

    if (!scrollableElement) return

    const touch = e.touches[0]
    const rect = scrollableElement.getBoundingClientRect()
    const dragState = getDragState(scrollableElement)
    dragState.isDragging = true
    dragState.isMouse = false
    dragState.startX = touch.clientX - rect.left
    dragState.startY = touch.clientY - rect.top
    dragState.scrollLeft = scrollableElement.scrollLeft
    dragState.scrollTop = scrollableElement.scrollTop

    e.preventDefault()
  }

  const handleTouchMove = (e: TouchEvent) => {
    if (e.touches.length !== 1) {
      // Reset all drag states if multiple touches
      const scrollableElements = document.querySelectorAll(
        '.scrollable-container, .scrollable-area, .scrollable-vertical, .scrollable-horizontal, .scrollable-both, .settings-content-area'
      )
      scrollableElements.forEach((element) => {
        const dragState = getDragState(element as HTMLElement)
        dragState.isDragging = false
      })
      return
    }

    const scrollableElements = document.querySelectorAll(
      '.scrollable-container, .scrollable-area, .scrollable-vertical, .scrollable-horizontal, .scrollable-both, .settings-content-area'
    )

    scrollableElements.forEach((element) => {
      const el = element as HTMLElement
      const dragState = getDragState(el)
      if (!dragState.isDragging || dragState.isMouse) return

      const touch = e.touches[0]
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const x = touch.clientX - rect.left
      const y = touch.clientY - rect.top
      const walkX = (x - dragState.startX) * 1
      const walkY = (y - dragState.startY) * 1

      el.scrollLeft = dragState.scrollLeft - walkX
      el.scrollTop = dragState.scrollTop - walkY
    })
  }

  const handleTouchEnd = () => {
    const scrollableElements = document.querySelectorAll(
      '.scrollable-container, .scrollable-area, .scrollable-vertical, .scrollable-horizontal, .scrollable-both, .settings-content-area'
    )

    scrollableElements.forEach((element) => {
      const el = element as HTMLElement
      const dragState = getDragState(el)
      if (dragState.isDragging && !dragState.isMouse) {
        dragState.isDragging = false
      }
    })
  }

  // Add event listeners
  document.addEventListener('mousedown', handleMouseDown)
  document.addEventListener('mousemove', handleMouseMove)
  document.addEventListener('mouseup', handleMouseUp)

  document.addEventListener('touchstart', handleTouchStart, { passive: false })
  document.addEventListener('touchmove', handleTouchMove, { passive: false })
  document.addEventListener('touchend', handleTouchEnd)

  // Return cleanup function
  return () => {
    document.removeEventListener('mousedown', handleMouseDown)
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('mouseup', handleMouseUp)

    document.removeEventListener('touchstart', handleTouchStart)
    document.removeEventListener('touchmove', handleTouchMove)
    document.removeEventListener('touchend', handleTouchEnd)
  }
}

