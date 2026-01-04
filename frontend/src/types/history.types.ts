export interface TestResult {
  id: number
  timestamp: string
  operator_id: string
  operator_name: string
  reference: string
  barcode?: string
  counter?: number
  test_mode: 'manual' | 'reference' | 'sequential'
  test_duration: number
  overall_result: boolean
  chambers: ChamberResult[]
  quality_override?: {
    applied: boolean
    quality_user?: string
    reason?: string
    comment?: string
    error_code?: string
  }
}

export interface ChamberResult {
  chamber_id: number
  enabled: boolean
  pressure_target: number
  pressure_threshold: number
  pressure_tolerance: number
  final_pressure: number
  mean_pressure?: number
  pressure_std?: number
  result: boolean
  pressure_readings?: number[]
}

export interface TestHistoryFilters {
  start_date?: string
  end_date?: string
  reference_id?: string
  operator_id?: string
  result?: 'PASS' | 'FAIL'
  limit?: number
  offset?: number
}

export interface TestStatistics {
  total_tests: number
  pass_count: number
  fail_count: number
  pass_rate: number
  tests_today: number
  tests_this_week: number
  tests_this_month: number
  average_duration: number
  by_reference: Record<string, { total: number; pass: number; fail: number }>
  by_operator: Record<string, { total: number; pass: number }>
}

