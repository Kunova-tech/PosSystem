import { useAuthStore } from '@/stores/authStore'

export function startPreviewSession() {
  useAuthStore.getState().setHydrated(true)
}