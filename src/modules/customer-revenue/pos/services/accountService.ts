import { apiRequest } from '@/services/httpClient'
import { posOwnerPath, type PosCatalogContext } from './posCatalogService'
export type Account = { id: number; username: string; name: string; status: 'ACTIVE' | 'INACTIVE'; note: string; membershipStatus: 'ACTIVE' | 'INACTIVE' }
export type AccountDraft = Pick<Account, 'username' | 'name' | 'status' | 'note'> & { password?: string; grantChanges?: AccountGrantChange[] }
export type AccountGrant = { catalogId: number; status: 'ACTIVE' | 'INACTIVE' }
export type AccountGrantChange = AccountGrant & { granted: boolean }
export const saveAccountGrants = (catalog: PosCatalogContext, id: number, changes: AccountGrantChange[]) => apiRequest<void>(path(catalog) + '/' + id + '/grants', { method: 'PUT', body: { changes } })
const path = (catalog: PosCatalogContext) => posOwnerPath(catalog) + '/pos-accounts'
export const fetchAccounts = (catalog: PosCatalogContext, signal?: AbortSignal) => apiRequest<Account[]>(path(catalog), { signal, cache: 'no-store' })
export const saveAccount = (catalog: PosCatalogContext, draft: AccountDraft, id?: number) => apiRequest<Account>(path(catalog) + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: draft })
export const deleteAccount = (catalog: PosCatalogContext, id: number) => apiRequest<void>(path(catalog) + '/' + id, { method: 'DELETE' })
export const fetchAccountGrants = (catalog: PosCatalogContext, id: number, signal?: AbortSignal) => apiRequest<AccountGrant[]>(path(catalog) + '/' + id + '/grants', { signal, cache: 'no-store' })
export const saveAccountGrant = (catalog: PosCatalogContext, id: number, target: PosCatalogContext, granted: boolean, status: 'ACTIVE' | 'INACTIVE') => apiRequest<void>(path(catalog) + '/' + id + '/grants/' + (target.type === 'company' ? 'companies' : 'groups') + '/' + target.id, { method: 'PUT', body: { granted, status } })
