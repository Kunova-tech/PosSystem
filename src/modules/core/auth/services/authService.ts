import { apiRequest, refreshSession } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import type {
  ForgotPasswordRequest,
  InvitationDetails,
  InvitationMfaSetup,
  ActivatedAccount,
  LoginRequest,
  LoginResponse,
  LoginSuccessResponse,
  MfaDisableResponse,
  MfaSetupConfirmResponse,
  MfaSetupStartResponse,
  MfaVerifyRequest,
  MessageResponse,
  ResetPasswordRequest,
  TacSendRequest,
  TacVerifyRequest,
} from '@/modules/core/auth/types/auth'
import { isMfaRequired, isMfaSetupRequired } from '@/modules/core/auth/types/auth'

export async function fetchInvitation(token: string) {
  return apiRequest<InvitationDetails>(`/api/auth/invitations/${encodeURIComponent(token)}`)
}

export async function startInvitationMfa(token: string) {
  return apiRequest<InvitationMfaSetup>(`/api/auth/invitations/${encodeURIComponent(token)}/mfa/start`, {
    method: 'POST',
  })
}

export async function activateInvitation(token: string, code: string) {
  return apiRequest<ActivatedAccount>(`/api/auth/invitations/${encodeURIComponent(token)}/activate`, {
    method: 'POST', body: { code },
  })
}

export async function login(payload: LoginRequest): Promise<LoginResponse> {
  const data = await apiRequest<LoginResponse>('/api/auth/login', {
    method: 'POST',
    body: payload,
  })

  if (isMfaSetupRequired(data)) {
    useAuthStore.getState().setMfaSetupTicket(data.setupTicket)
    return data
  }
  if (isMfaRequired(data)) {
    useAuthStore.getState().setMfaTicket(data.mfaTicket)
    return data
  }

  useAuthStore.getState().setSession(data.accessToken, data.user)
  return data
}

export async function requestLoginTac(payload: TacSendRequest) {
  return apiRequest<MessageResponse & { demoHint?: string; resendCooldown?: number }>('/api/auth/login/tac/send', {
    method: 'POST',
    body: payload,
  })
}

export async function verifyLoginTac(payload: TacVerifyRequest): Promise<LoginResponse> {
  const data = await apiRequest<LoginResponse>('/api/auth/login/tac/verify', {
    method: 'POST',
    body: payload,
  })
  if (isMfaSetupRequired(data)) {
    useAuthStore.getState().setMfaSetupTicket(data.setupTicket)
    return data
  }
  if (isMfaRequired(data)) {
    useAuthStore.getState().setMfaTicket(data.mfaTicket)
    return data
  }
  useAuthStore.getState().setSession(data.accessToken, data.user)
  return data
}

export async function verifyMfa(payload: MfaVerifyRequest): Promise<LoginSuccessResponse> {
  const data = await apiRequest<LoginSuccessResponse>('/api/auth/mfa/verify', {
    method: 'POST',
    body: payload,
  })
  useAuthStore.getState().setSession(data.accessToken, data.user)
  return data
}

export function startLoginMfaSetup(setupTicket: string, signal?: AbortSignal) {
  return apiRequest<InvitationMfaSetup>('/api/auth/mfa/login-setup/start', {
    method: 'POST', cache: 'no-store', body: { setupTicket }, signal,
  })
}

export async function confirmLoginMfaSetup(setupTicket: string, code: string) {
  const data = await apiRequest<LoginSuccessResponse>('/api/auth/mfa/login-setup/confirm', {
    method: 'POST', cache: 'no-store', body: { setupTicket, code },
  })
  useAuthStore.getState().setSession(data.accessToken, data.user)
  return data
}

export async function logout(): Promise<void> {
  try {
    await apiRequest<MessageResponse>('/api/auth/logout', {
      method: 'POST',
      csrf: true,
    })
  } finally {
    useAuthStore.getState().clearSession()
  }
}

export type OAuthProvider = 'google' | 'apple'

export async function startOAuth(provider: OAuthProvider): Promise<string> {
  const data = await apiRequest<{ redirectUrl: string }>(`/api/auth/oauth/${provider}/start`)
  return data.redirectUrl
}

export async function completeOAuth(provider: OAuthProvider): Promise<LoginSuccessResponse> {
  const localTest =
    import.meta.env.VITE_AI_BACKEND_MODE?.trim() !== 'main' &&
    provider === 'google' &&
    import.meta.env.DEV &&
    import.meta.env.VITE_LOCAL_TEST_LOGIN === 'true' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(
      window.location.hostname,
    )
  const data = await apiRequest<LoginSuccessResponse>(localTest ? '/api/auth/local-test-login' : `/api/auth/oauth/${provider}/callback`,localTest ? { method:'POST' } : {})
  useAuthStore.getState().setSession(data.accessToken, data.user)
  return data
}

export async function forgotPassword(payload: ForgotPasswordRequest) {
  return apiRequest<MessageResponse & { demoResetToken?: string }>('/api/auth/password/forgot', {
    method: 'POST',
    body: payload,
  })
}

export async function resetPassword(payload: ResetPasswordRequest) {
  return apiRequest<MessageResponse>('/api/auth/password/reset', {
    method: 'POST',
    body: payload,
  })
}

export async function setOwnPassword(password: string) {
  return apiRequest<MessageResponse>('/api/auth/password/set', {
    method: 'POST',
    auth: true,
    body: { password },
  })
}

export async function startMfaSetup() {
  return apiRequest<MfaSetupStartResponse>('/api/auth/mfa/setup/start', {
    method: 'POST',
    auth: true,
  })
}

export async function confirmMfaSetup(code: string) {
  const data = await apiRequest<MfaSetupConfirmResponse>('/api/auth/mfa/setup/confirm', {
    method: 'POST',
    auth: true,
    body: { code },
  })
  useAuthStore.getState().setUser(data.user)
  return data
}

export async function disableMfa(code: string) {
  const data = await apiRequest<MfaDisableResponse>('/api/auth/mfa/disable', {
    method: 'POST',
    auth: true,
    body: { code },
  })
  useAuthStore.getState().setUser(data.user)
  return data
}

export async function hydrateSession(): Promise<void> {
  const store = useAuthStore.getState()
  if (store.accessToken) {
    store.setHydrated(true)
    return
  }

  try {
    await refreshSession()
  } catch {
    // A failed refresh must still let the router display the sign-in page.
    useAuthStore.getState().clearSession()
  } finally {
    useAuthStore.getState().setHydrated(true)
  }
}
