export type TestMode = 'manual' | 'reference' | 'sequential'

export type TestState = 
  | 'IDLE'
  | 'FILLING'
  | 'REGULATING'
  | 'STABILIZING'
  | 'TESTING'
  | 'EMPTYING'
  | 'ERROR'

export type ChamberPhase = 
  | 'IDLE'
  | 'FILLING'
  | 'REGULATING'
  | 'STABILIZING'
  | 'TESTING'
  | 'EMPTYING'

export interface ChamberState {
  chamber: number
  enabled: boolean
  pressure_target: number | null
  pressure_threshold: number | null
  pressure_tolerance: number | null
  current_pressure: number
  phase: ChamberPhase
  result: boolean | null
  failureReason?: string | null
}

export interface TestStatus {
  test_running: boolean
  test_state?: TestState
  test_mode?: TestMode
  current_reference?: string | null
  current_pressure?: number[]
  time_remaining?: number
  elapsed_time?: number
  chambers?: ChamberState[]
  statusMessage?: string
}

export interface TestStartRequest {
  mode: TestMode
  barcode?: string
  reference_id?: string
  counter?: number
  operator_id: string
  operator_username: string
}

export interface TestStartResponse {
  status: string
  test_id: string
  test_state: TestState
  message: string
  estimated_duration?: number
}

