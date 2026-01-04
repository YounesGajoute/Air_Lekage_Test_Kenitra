/**
 * WebSocket Client Service
 * 
 * @deprecated This service is no longer used. The application now uses IPC events exclusively.
 * This file is kept for reference only and can be removed in the future.
 * 
 * Handles WebSocket connections for real-time updates
 */

const WS_BASE_URL = import.meta.env.VITE_WS_BASE_URL || 'ws://localhost:8000'

export type WebSocketEventType =
  | 'pressure'
  | 'time'
  | 'status'
  | 'test_status'
  | 'counter_status'
  | 'barcode_scan'
  | 'settings_update'

export interface WebSocketMessage {
  type: WebSocketEventType
  timestamp: string
  [key: string]: unknown
}

export type WebSocketCallback = (message: WebSocketMessage) => void

class WebSocketClient {
  private ws: WebSocket | null = null
  private url: string
  private reconnectAttempts = 0
  private maxReconnectAttempts = 5
  private reconnectDelay = 1000
  private subscriptions: Set<WebSocketEventType> = new Set()
  private callbacks: Map<WebSocketEventType, Set<WebSocketCallback>> = new Map()

  constructor(url: string = WS_BASE_URL) {
    this.url = url
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(`${this.url}/ws/telemetry`)

        this.ws.onopen = () => {
          console.log('WebSocket connected')
          this.reconnectAttempts = 0
          
          // Subscribe to channels
          if (this.subscriptions.size > 0) {
            this.subscribe(Array.from(this.subscriptions))
          }
          
          resolve()
        }

        this.ws.onmessage = (event) => {
          try {
            const message: WebSocketMessage = JSON.parse(event.data)
            this.handleMessage(message)
          } catch (error) {
            console.error('Error parsing WebSocket message:', error)
          }
        }

        this.ws.onerror = (error) => {
          console.error('WebSocket error:', error)
          reject(error)
        }

        this.ws.onclose = () => {
          console.log('WebSocket disconnected')
          this.ws = null
          this.attemptReconnect()
        }
      } catch (error) {
        reject(error)
      }
    })
  }

  private attemptReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('Max reconnection attempts reached')
      return
    }

    this.reconnectAttempts++
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1)

    console.log(`Reconnecting in ${delay}ms... (attempt ${this.reconnectAttempts})`)

    setTimeout(() => {
      this.connect().catch((error) => {
        console.error('Reconnection failed:', error)
      })
    }, delay)
  }

  private handleMessage(message: WebSocketMessage): void {
    const callbacks = this.callbacks.get(message.type)
    if (callbacks) {
      callbacks.forEach((callback) => callback(message))
    }
  }

  subscribe(channels: WebSocketEventType[]): void {
    channels.forEach((channel) => this.subscriptions.add(channel))

    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'subscribe',
          channels,
        })
      )
    }
  }

  unsubscribe(channels: WebSocketEventType[]): void {
    channels.forEach((channel) => this.subscriptions.delete(channel))

    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'unsubscribe',
          channels,
        })
      )
    }
  }

  on(event: WebSocketEventType, callback: WebSocketCallback): void {
    if (!this.callbacks.has(event)) {
      this.callbacks.set(event, new Set())
    }
    this.callbacks.get(event)!.add(callback)
  }

  off(event: WebSocketEventType, callback: WebSocketCallback): void {
    const callbacks = this.callbacks.get(event)
    if (callbacks) {
      callbacks.delete(callback)
    }
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
    this.callbacks.clear()
    this.subscriptions.clear()
  }

  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }
}

export const wsClient = new WebSocketClient()
export default wsClient

