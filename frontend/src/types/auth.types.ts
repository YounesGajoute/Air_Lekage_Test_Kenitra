export type Role = 'ADMIN' | 'MAINTENANCE' | 'OPERATOR' | 'QUALITY' | 'NONE'

export interface User {
  id: string
  username: string
  id_number: string
  role: Role
  is_active: boolean
  is_bypassed?: boolean | number // Can be boolean (true/false) or number (1/0) from backend
  email?: string
  created_at?: string
  last_login?: string
}

export interface LoginRequest {
  username: string
  password: string
}

export interface LoginResponse {
  status: string
  user_id: string
  username: string
  role: Role
}

export interface AuthState {
  isAuthenticated: boolean
  user: User | null
  isLoading: boolean
}

