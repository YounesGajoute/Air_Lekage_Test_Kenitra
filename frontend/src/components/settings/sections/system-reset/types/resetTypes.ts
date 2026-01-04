/**
 * Reset-related type definitions
 * Replaces 'any' types with proper interfaces
 */

export interface ResetOptions {
  all: boolean
  testData: boolean
  calibration: boolean
  state: boolean
  config: boolean
  disableMock?: boolean
  dryRun: boolean
  noBackup: boolean
  dbPath?: string
  keepUsers?: string
  removeUsers?: string
  enableLogin?: boolean
}

export interface ResetResult {
  success: boolean
  output: string
  error?: string
  clearedCategories?: string[]
  backupPath?: string
}

export interface DatabaseBackup {
  id: string
  path: string
  name: string
  createdAt: string
  size: number
}

