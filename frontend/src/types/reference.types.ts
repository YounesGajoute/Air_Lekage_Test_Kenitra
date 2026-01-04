export interface ChamberConfig {
  chamber: number
  target_pressure: number  // mbar (0-450)
  pressure_threshold: number  // mbar (0-450)
  pressure_tolerance: number  // mbar (0-100)
  enabled: boolean
  // Legacy field for backward compatibility
  inspection_time?: number  // minutes (0-120) - deprecated, use test_duration instead
  test_duration?: number  // seconds (0-7200) - deprecated, use reference-level test_duration instead
}

export interface Reference {
  id: string
  name: string
  description?: string
  part_number?: string
  chambers?: ChamberConfig[]
  // Legacy format support
  parameters?: {
    target_pressure: number
    inspection_time: number
  }
  units?: {
    target_pressure: 'mbar'
    inspection_time: 'min'
  }
  test_duration?: number  // seconds (for backward compatibility)
  created_at?: string
  updated_at?: string
}

export interface ReferenceCreateRequest {
  id: string
  name: string
  description?: string
  part_number?: string
  chambers: ChamberConfig[]
  test_duration: number  // seconds (0-7200)
}

