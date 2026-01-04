export type BarcodeValidationResult = {
  valid: boolean
  barcode: string
  reference_id?: string
  counter_value?: number
  error_type?: 'format_error' | 'sequence_error' | 'duplicate' | 'system_error'
  error_message?: string
  expected_counter?: number
  scanned_counter?: number
  can_override?: boolean
}

export interface BarcodeScanRequest {
  barcode: string
  test_mode: 'manual' | 'reference' | 'sequential'
  user_id?: string
  username?: string
}

export interface BarcodeScanResponse {
  status: string
  valid: boolean
  barcode: string
  reference_id?: string
  counter_value?: number
  message?: string
  error_type?: string
  error_message?: string
  error_code?: string
  expected_counter?: number
  scanned_counter?: number
  can_override?: boolean
  reference_loaded?: boolean
}

