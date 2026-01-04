/**
 * REST API Client
 * 
 * Base API client for all REST endpoints
 */

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'

/**
 * Custom error class for network errors
 */
export class NetworkError extends Error {
  constructor(message: string, public originalError?: unknown) {
    super(message)
    this.name = 'NetworkError'
  }
}

class ApiClient {
  private baseUrl: string

  constructor(baseUrl: string = API_BASE_URL) {
    this.baseUrl = baseUrl
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> || {}),
    }

    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        ...options,
        headers: headers as HeadersInit,
      })

      if (!response.ok) {
        let errorData: any
        try {
          errorData = await response.json()
        } catch {
          errorData = {
            detail: `HTTP ${response.status}: ${response.statusText}`,
            error: `HTTP ${response.status}: ${response.statusText}`,
          }
        }
        // FastAPI returns error in 'detail' field
        const errorMessage = errorData.detail || errorData.error || errorData.message || `Request failed: ${response.status}`
        throw new Error(errorMessage)
      }

      return response.json()
    } catch (error) {
      // Catch network errors (Failed to fetch, connection refused, etc.)
      // These errors occur when the backend server is not available
      // We convert them to NetworkError to allow callers to handle them gracefully
      if (error instanceof TypeError) {
        // Check for various network error messages
        const errorMessage = error.message.toLowerCase()
        if (errorMessage.includes('failed to fetch') || 
            errorMessage.includes('networkerror') ||
            errorMessage.includes('network request failed') ||
            errorMessage.includes('connection refused') ||
            errorMessage.includes('connection reset') ||
            errorMessage.includes('connection closed')) {
          throw new NetworkError('Backend server is not available', error)
        }
      }
      // Re-throw other errors
      throw error
    }
  }

  async get<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET' })
  }

  async post<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
    })
  }

  async put<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
    })
  }

  async delete<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE' })
  }
}

export const apiClient = new ApiClient()
export default apiClient

