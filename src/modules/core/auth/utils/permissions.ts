import type { AuthUser } from '../types/auth'

export function hasPermission(
  user: AuthUser | null,
  permissionCode: string
): boolean{
    if(!user) return false
    if(user.isOwner) return true
    return (user.permissions?.includes(permissionCode)) ?? false
}

export function hasEntityPermission(
  user: AuthUser | null,
  entityId: string | null | undefined,
  permissionCode: string
): boolean {
  if (!user || !entityId) return false
  if (user.isOwner) return true

  return user.permissionsByEntity?.[entityId]
    ?.includes(permissionCode) ?? false
}