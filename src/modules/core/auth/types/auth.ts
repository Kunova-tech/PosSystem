export type AuthUser = {
  id: string
  email: string
  name: string
  mfaEnabled: boolean
  profileComplete: boolean
  isOwner?: boolean
  canManageUsers?: boolean
  permissions?: string[]
  permissionsByEntity?: Record<string, string[]>
}

export type LoginSuccessResponse = {
  accessToken: string
  user: AuthUser
}

export type MfaRequiredResponse = {
  status: 'mfa_required'
  mfaTicket: string
}

export type MfaSetupRequiredResponse = {
  status: 'mfa_setup_required'
  setupTicket: string
}

export type LoginResponse = LoginSuccessResponse | MfaRequiredResponse | MfaSetupRequiredResponse

export type LoginRequest = {
  email: string
  password: string
}

export type TacSendRequest = {
  email?: string
  phone?: string
}

export type TacVerifyRequest = {
  email?: string
  phone?: string
  code: string
}

export type MfaVerifyRequest = {
  mfaTicket: string
  code: string
}

export type ForgotPasswordRequest = {
  email: string
}

export type ResetPasswordRequest = {
  token: string
  password: string
}

export type MfaSetupStartResponse = {
  secret: string
  otpauthUri: string
}

export type MfaSetupConfirmRequest = {
  code: string
}

export type MfaSetupConfirmResponse = {
  recoveryCodes: string[]
  user: AuthUser
}

export type MfaDisableRequest = {
  code: string
}

export type MfaDisableResponse = {
  user: AuthUser
}

export type MessageResponse = {
  message: string
}

export type InvitationDetails = {
  userId: string
  email: string
  fullName: string
  companies: string[]
  groups?: string[]
  requireMfa: boolean
  expiresAt: string
}

export type ActivatedAccount = {
  userId: string
  email: string
  fullName: string
  requireMfa: boolean
  mfaEnabled: boolean
}

export type InvitationMfaSetup = {
  secret: string
  qrCodeSvg: string
}

export function isMfaRequired(response: LoginResponse): response is MfaRequiredResponse {
  return 'status' in response && response.status === 'mfa_required'
}

export function isMfaSetupRequired(response: LoginResponse): response is MfaSetupRequiredResponse {
  return 'status' in response && response.status === 'mfa_setup_required'
}

export function postAuthPath() {
  return '/'
}
