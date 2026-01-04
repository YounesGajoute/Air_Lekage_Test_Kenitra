/**
 * Reference API Service
 * Updated to use IPC when running in Electron, falls back to REST API in browser
 */
import apiClient from './api'
import ipcClient from './ipcClient'
import { cacheService } from './cacheService'
import type { Reference, ReferenceCreateRequest } from '../types/reference.types'

// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

// Request deduplication: track pending requests to prevent duplicate API calls
const pendingRequests = new Map<string, Promise<any>>()

export const referenceApi = {
  async getAllReferences(forceRefresh = false): Promise<Reference[]> {
    try {
      // Check cache first unless force refresh is requested
      if (!forceRefresh) {
        const cached = cacheService.get<Reference[]>(cacheService.KEYS.REFERENCES_LIST)
        if (cached) {
          return cached
        }
      }
      
      // Check if there's already a pending request for references list
      const requestKey = 'references_list'
      const pendingRequest = pendingRequests.get(requestKey)
      if (pendingRequest) {
        // Return the existing pending request instead of making a new one
        return pendingRequest
      }
      
      // Create new request
      const requestPromise = (async () => {
        try {
          // Fetch from API
          let references: Reference[]
          if (isElectron) {
            references = await ipcClient.getAllReferences() || []
          } else {
            const response = await apiClient.get<{ status: string; references: Reference[] }>('/api/refs')
            references = response.references || []
          }
          
          // Cache the result
          cacheService.setReferencesList(references)
          return references
        } finally {
          // Remove from pending requests when done
          pendingRequests.delete(requestKey)
        }
      })()
      
      // Store pending request
      pendingRequests.set(requestKey, requestPromise)
      
      return requestPromise
    } catch (error) {
      console.error('Error loading references:', error)
      return []
    }
  },

  async getReference(referenceId: string, forceRefresh = false): Promise<Reference | null> {
    try {
      // Check cache first unless force refresh is requested
      if (!forceRefresh) {
        const cached = cacheService.get<Reference>(cacheService.KEYS.REFERENCE(referenceId))
        if (cached) {
          return cached
        }
      }
      
      // Check if there's already a pending request for this reference
      const requestKey = `reference_${referenceId}`
      const pendingRequest = pendingRequests.get(requestKey)
      if (pendingRequest) {
        // Return the existing pending request instead of making a new one
        return pendingRequest
      }
      
      // Create new request
      const requestPromise = (async () => {
        try {
          // Fetch from API
          let reference: Reference | null
          if (isElectron) {
            reference = await ipcClient.getReference(referenceId) || null
          } else {
            const response = await apiClient.get<{ status: string; reference: Reference }>(`/api/refs/${referenceId}`)
            reference = response.reference || null
          }
          
          // Cache the result if found
          if (reference) {
            cacheService.setReference(referenceId, reference)
          }
          
          return reference
        } finally {
          // Remove from pending requests when done
          pendingRequests.delete(requestKey)
        }
      })()
      
      // Store pending request
      pendingRequests.set(requestKey, requestPromise)
      
      return requestPromise
    } catch (error) {
      console.error('Error loading reference:', error)
      return null
    }
  },

  async createReference(referenceData: ReferenceCreateRequest): Promise<Reference> {
    try {
      let reference: Reference
      if (isElectron) {
        reference = await ipcClient.createReference(referenceData)
      } else {
        const response = await apiClient.post<{ status: string; reference: Reference }>('/api/refs', referenceData)
        reference = response.reference
      }
      
      // Invalidate references list cache (new reference added)
      cacheService.invalidateReferences()
      // Cache the new reference
      if (reference?.id) {
        cacheService.setReference(reference.id, reference)
      }
      
      // Dispatch event to notify components
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('referenceUpdated', { detail: { type: 'create', id: reference?.id } }))
      }
      
      return reference
    } catch (error) {
      console.error('Error creating reference:', error)
      throw error
    }
  },

  async updateReference(referenceId: string, referenceData: ReferenceCreateRequest): Promise<Reference> {
    try {
      let reference: Reference
      if (isElectron) {
        reference = await ipcClient.updateReference(referenceId, referenceData)
      } else {
        const response = await apiClient.put<{ status: string; reference: Reference }>(`/api/refs/${referenceId}`, referenceData)
        reference = response.reference
      }
      
      // Invalidate cache for this reference and the list
      cacheService.invalidateReference(referenceId)
      // Cache the updated reference
      cacheService.setReference(referenceId, reference)
      
      // Dispatch event to notify components
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('referenceUpdated', { detail: { type: 'update', id: referenceId } }))
      }
      
      return reference
    } catch (error) {
      console.error('Error updating reference:', error)
      throw error
    }
  },

  async deleteReference(referenceId: string): Promise<void> {
    try {
      if (isElectron) {
        await ipcClient.deleteReference(referenceId)
      } else {
        await apiClient.delete(`/api/refs/${referenceId}`)
      }
      
      // Invalidate cache for this reference and the list
      cacheService.invalidateReference(referenceId)
      
      // Dispatch event to notify components
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('referenceUpdated', { detail: { type: 'delete', id: referenceId } }))
      }
    } catch (error) {
      console.error('Error deleting reference:', error)
      throw error
    }
  },
}

