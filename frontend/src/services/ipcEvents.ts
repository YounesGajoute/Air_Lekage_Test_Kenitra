/**
 * IPC Events Service
 * 
 * Handles real-time updates via IPC in Electron
 * Primary communication method between main and renderer processes
 */
import ipcClient from './ipcClient'

export type IPCEventType =
  | 'test_status'
  | 'pressure'
  | 'counter_status'
  | 'time'
  | 'settings_update'
  | 'usb_status'

export interface IPCMessage {
  type: IPCEventType
  timestamp: string
  [key: string]: unknown
}

export type IPCCallback = (message: IPCMessage) => void

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

/**
 * IPC Events Client
 * Manages real-time event subscriptions and callbacks via IPC
 */
class IPCEventsClient {
  private callbacks: Map<IPCEventType, Set<IPCCallback>> = new Map()
  private subscribedEvents: Set<string> = new Set() // Track logged subscriptions to avoid duplicates

  constructor() {
    if (isElectron) {
      this.setupListeners()
    }
  }

  private setupListeners() {
    // Map IPC events to callback system
    ipcClient.on('test_status', (message) => {
      this.emit('test_status', message)
      // Extract elapsed_sec from test_status and emit as 'time' event
      if (message.elapsed_sec !== undefined) {
        this.emit('time', { ...message, type: 'time', value: message.elapsed_sec })
      }
    })

    ipcClient.on('pressure', (message) => {
      this.emit('pressure', message)
    })

    ipcClient.on('counter_status', (message) => {
      this.emit('counter_status', message)
    })

    ipcClient.on('settings_update', (message) => {
      this.emit('settings_update', message)
    })

    ipcClient.on('usb_status', (message) => {
      this.emit('usb_status', message)
    })
  }

  private emit(event: IPCEventType, message: IPCMessage) {
    const callbacks = this.callbacks.get(event)
    if (callbacks) {
      callbacks.forEach((callback) => {
        try {
          callback(message)
        } catch (error) {
          console.error(`Error in IPC event callback for ${event}:`, error)
        }
      })
    }
  }

  connect(): Promise<void> {
    // IPC is always connected in Electron
    if (isElectron) {
      return Promise.resolve()
    }
    return Promise.reject(new Error('Not running in Electron'))
  }

  subscribe(events: IPCEventType[]): void {
    // Events are automatically subscribed when IPC client is created
    // Only log unique subscriptions to avoid duplicate logs from StrictMode double-invocation
    if (import.meta.env.DEV && events.length > 0) {
      // Create a unique key for this set of events (sorted for consistency)
      const eventKey = [...events].sort().join(',')
      if (!this.subscribedEvents.has(eventKey)) {
        this.subscribedEvents.add(eventKey)
        // IPC events subscribed
      }
    }
  }

  on(event: IPCEventType, callback: IPCCallback): void {
    if (!this.callbacks.has(event)) {
      this.callbacks.set(event, new Set())
    }
    this.callbacks.get(event)!.add(callback)
  }

  off(event: IPCEventType, callback: IPCCallback): void {
    const callbacks = this.callbacks.get(event)
    if (callbacks) {
      callbacks.delete(callback)
    }
  }

  disconnect(): void {
    this.callbacks.clear()
    ipcClient.removeAllListeners()
  }
}

// Export singleton instance
const ipcEvents = new IPCEventsClient()
export default ipcEvents

