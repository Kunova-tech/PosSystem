import { useAuthStore } from '@/stores/authStore'
import { seedUsers, toPublicUser } from './data/users'

export function startPreviewSession() {
  const store = useAuthStore.getState()
  if (!store.accessToken || !store.user) {
    const demo = seedUsers[0]
    store.setSession(`access_${demo.id}`, {
      ...toPublicUser(demo), isOwner: true, canManageUsers: true,
    })
  }
  store.setHydrated(true)
}
