/**
 * Service management type definitions
 */

export interface ServiceInfo {
  name: string
  displayName?: string
  systemctlName?: string
  active: boolean
  enabled: boolean
  status: 'active' | 'inactive' | 'failed' | 'unknown'
  filePath: string
  installed?: boolean
  isTemplate?: boolean
  activeInstances?: string[]
}

export interface ServiceDetails {
  name: string
  displayName: string
  description?: string
  status: 'active' | 'inactive' | 'failed' | 'unknown'
  enabled: boolean
  pid?: number
  memory?: number
  cpuPercent?: number
  uptime?: string
  logs: string[]
  dependencies?: string[]
  restartCount?: number
}

