import { create } from 'zustand'
import type { AuthUser } from '@/modules/core/auth/types/auth'

type AuthState = {
  accessToken: string | null
  user: AuthUser | null
  mfaTicket: string | null
  mfaSetupTicket: string | null
  isHydrated: boolean
  setSession: (accessToken: string, user: AuthUser) => void
  setMfaTicket: (mfaTicket: string | null) => void
  setMfaSetupTicket: (ticket: string | null) => void
  setUser: (user: AuthUser) => void
  clearSession: () => void
  setHydrated: (isHydrated: boolean) => void
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  mfaTicket: null,
  mfaSetupTicket: null,
  isHydrated: false,
  setSession: (accessToken, user) =>
    set({
      accessToken,
      user,
      mfaTicket: null,
      mfaSetupTicket: null,
    }),
  setMfaTicket: (mfaTicket) => set({ mfaTicket, mfaSetupTicket: null,
    ...(mfaTicket ? { accessToken: null, user: null } : {}),
  }),
  setMfaSetupTicket: (mfaSetupTicket) => set({ mfaSetupTicket, mfaTicket: null,
    ...(mfaSetupTicket ? { accessToken: null, user: null } : {}),
  }),
  setUser: (user) => set({ user }),
  clearSession: () =>
    set({
      accessToken: null,
      user: null,
      mfaTicket: null,
      mfaSetupTicket: null,
    }),
  setHydrated: (isHydrated) => set({ isHydrated }),
}))
