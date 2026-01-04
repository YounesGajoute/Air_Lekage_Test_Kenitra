export type MotorStatus = 'idle' | 'moving' | 'homing' | 'error'

export interface MotorState {
  motor_id: string
  position: number  // mm
  target_position: number | null  // mm
  is_moving: boolean
  is_homed: boolean
  is_enabled: boolean
  speed: number  // steps/second
  status: MotorStatus
  limit_switches: {
    min: boolean
    max: boolean
  }
}

export interface MoveRequest {
  position?: number  // absolute position in mm
  steps?: number  // relative steps
  speed?: number  // steps/second
  direction?: number  // 1 or -1
}

export interface HomeRequest {
  direction: number  // -1 or 1
}

