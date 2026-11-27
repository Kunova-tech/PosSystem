import { SearchField } from '@/components/ui/SearchField'
import { DeleteDialog } from '@/components/ui/DeleteDialog'
import { InvitationPermissions, type InvitationPermissionDraft } from '../components/InvitationPermissions'
import { EmployeeEntityAccessSelection } from '../components/EmployeeEntityAccessSelection'
import { useCallback,useContext,useEffect,useMemo,useRef,useState,type FormEvent } from 'react'
import { Link,useLocation,useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FlashToasts } from '@/components/ui/FlashToasts'
import { TablePanel } from '@/components/ui/TablePanel'
import { TablePagination } from '@/components/ui/TablePagination'
import { DataTable } from '@/components/ui/DataTable'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { TableHeaderWithFilterComponent } from '@/components/ui/TableHeaderWithFilterComponent'
import { Button } from '@/components/ui/Button'
import { GlassButton } from '@/components/ui/GlassButton'
import { IconButton } from '@/components/ui/IconButton'
import { Popover } from '@/components/ui/Popover'
import { IconBuilding } from '@/components/navigation/SidebarIcons'
import { FormField } from '@/components/ui/FormField'
import {
  IconShieldCheck,
  IconClock,
  IconShieldOff,
  IconEye,
  IconPencil,
  IconTrash,
} from '@/components/icons/Icons'
import { ApiError } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import { useCompanyEntityPermissions } from '../hooks/useCompanyEntityPermissions'
import { useCompanyStore } from '@/stores/companyStore'
import type { CompanyListItem } from '@/modules/core/identity/services/identityService'
import type { IdentityUser,UserStatus,InvitationOptions,InvitationAssignment,InvitationPayload } from '@/modules/core/identity/types/identity'
import {
  formatStatusLabel,
} from '@/modules/core/identity/types/identity'
import {
  createUser,
  updateInvitation,
  deleteUser,
  deleteUsers,
  fetchCompanies,
  fetchInvitationOptions,
  fetchInvitationTargets,
  sendScopedInvitation,
  fetchMemberships,
  fetchUsers,
  fetchCompanyDirectory,
  fetchEmployeeAccessSummary,
  fetchScopedEmployees,
  checkInvitationEmail,
  updateScopedEmployeeStatus,
  updateUser,
} from '@/modules/core/identity/services/identityService'
import { fetchInvitationOrganization } from '@/modules/core/identity/services/organizationService'
import { AppShellHeaderContext } from '@/layouts/AppShell'
import { EmployeesInfoComponent } from '../components/EmployeesInfoComponent'
import './IdentityPage.css'
import './UsersDirectoryDesign.css'
import './EmployeeFormDesign.css'


type InviteField = 'email' | 'name' | 'department' | 'position' | 'company'
const INVITE_FIELD_IDS: Record<InviteField, string> = { email: 'user-email', name: 'user-name', department: 'user-department', position: 'user-position', company: 'user-company' }

type SortKey = 'employee' | 'companies' | 'status' | 'mfa' | 'created' | 'createdBy'
const STATUS_FILTERS=['all','active','invited','draft','disabled'] as const

const MFA_FILTERS=['all','enabled','disabled'] as const




function matchesSearch(user: IdentityUser,query: string) {
  if(!query) {
    return true
  }
  const haystack=`${user.displayName} ${user.fullName} ${user.email}`.toLowerCase()
  return haystack.includes(query)
}

export function UsersPage() {
  const company = useCompanyStore(state => state.companyId)
  const group = useCompanyStore(state => state.selectedGroupId)
  const token = useAuthStore(state => state.accessToken)
  return <EmployeeDirectory key={JSON.stringify([token, company, group])} />
}

function EmployeeDirectory() {
  const { t, i18n }=useTranslation()
  const setShellHeader = useContext(AppShellHeaderContext)
  const invitationMessage = (locale: string) => t('users.defaultInvitationMessage', { lng: locale })
  const navigate=useNavigate()
  const location=useLocation()

  // Filter values are plain strings in the module-level constant; labels are
  // resolved here so they follow the active locale.
  const statusLabel=(value: string) =>
    value==='all'? t('users.filterAll'):formatStatusLabel(value,t)
  const mfaLabel=(value: string) =>
    value==='all'
      ? t('users.filterAll')
      :value==='enabled'
        ? t('users.mfaEnabled')
        :t('users.mfaOff')
  const sessionUser=useAuthStore((state) => state.user)
  const activeCompanyId=useCompanyStore((state) => state.companyId)
  const accessibleCompanies=useCompanyStore((state) => state.companies)
  const accessToken=useAuthStore(state=>state.accessToken)
  const scopedBackend=Boolean(accessToken?.startsWith('backend_'))
  const selectedGroupId=useCompanyStore(state=>state.selectedGroupId)
  const loadGeneration=useRef(0)
  const loadController=useRef<AbortController|null>(null)
  const [users,setUsers]=useState<(IdentityUser & { groupPositionName?: string | null })[]>([])
  const [readDenied, setReadDenied] = useState(false)
  const [companies,setCompanies]=useState<CompanyListItem[]>([])
  const [email,setEmail]=useState('')
  const [fullName,setFullName]=useState('')
  const [phone,setPhone]=useState('')
  const [requireMfa,setRequireMfa]=useState(false)
  const [canInvite,setCanInvite]=useState(false)
  const [language,setLanguage]=useState('en')
  const [personalMessage,setPersonalMessage]=useState(invitationMessage('en'))
  const [departmentId, setDepartmentId] = useState('')
  const [positionId, setPositionId] = useState('')
  const [assignments,setAssignments]=useState<InvitationAssignment[]>([])
  const [inviteOptions,setInviteOptions]=useState<InvitationOptions|null>(null)
  const entityId = activeCompanyId || selectedGroupId || ''
  const entityKind = activeCompanyId ? 'company' : 'group'
  const groupName = useCompanyStore(state => state.groups.find(group => group.id === selectedGroupId)?.name)
  const [invitationTargets, setInvitationTargets] = useState<Awaited<ReturnType<typeof fetchInvitationTargets>>>([])
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([])
  const [invitationPermissionDrafts, setInvitationPermissionDrafts] = useState<Record<string, InvitationPermissionDraft>>({})
  const [showPlacementErrors, setShowPlacementErrors] = useState(false)
  const [permissionEntityId, setPermissionEntityId] = useState('')
  const activePermissionEntityId = selectedTargetIds.includes(permissionEntityId)
    ? permissionEntityId : selectedTargetIds[0]
  const invitationCheckTargetSignature = (selectedTargetIds.length
    ? selectedTargetIds
    : invitationTargets.map(target => target.id)).join('\u0000')
  const canSendInvitation = scopedBackend ? invitationTargets.length > 0 : Boolean(inviteOptions?.canInvite)
  const placementAvailable = !scopedBackend || selectedTargetIds.includes(activeCompanyId)
  const [memberships,setMemberships]=useState<Omit<Awaited<ReturnType<typeof fetchMemberships>>['items'][number], 'merchantId'>[]>([])
  // Zero represents automatic sizing; numeric choices keep their explicit limit.
  const [pageSize,setPageSize]=useState(0)
  const [sort,setSort]=useState<{ key: SortKey; descending: boolean }>({ key:'employee',descending:false })
  const [autoPageSize,setAutoPageSize]=useState(10)
  const autoFitRowMeasurement=useRef({ width: 0, height: 0 })
  const [page,setPage]=useState(1)
  const [invitationDepartments,setInvitationDepartments]=useState<Awaited<ReturnType<typeof fetchInvitationOrganization>>['departments']>([])
  const [catalogLoading,setCatalogLoading]=useState(false)
  const [catalogReady,setCatalogReady]=useState(false)
  const tableRef=useRef<HTMLDivElement>(null)
  const invitePageRef=useRef<HTMLDivElement>(null)
  const mfaRequiredByPolicy = scopedBackend
    ? invitationTargets.some(target => selectedTargetIds.includes(target.id) && target.requireMfa)
    : assignments.some(a => inviteOptions?.companies.find(c => c.id===a.companyId)?.requireMfa)
  const canRequireInvitationMfa = scopedBackend
    ? selectedTargetIds.length > 0 && selectedTargetIds.every(id => invitationTargets.find(target => target.id === id)?.canRequireMfa)
    : sessionUser?.isOwner === true
  useEffect(() => { if (!canRequireInvitationMfa) setRequireMfa(false) }, [canRequireInvitationMfa])
  const isOwner=Boolean(sessionUser?.isOwner)||users.some(u => u.id===sessionUser?.id&&u.isOwner)
  const canManageUsers=isOwner||Boolean(sessionUser?.canManageUsers)||users.some(u => u.id===sessionUser?.id&&u.canManageUsers)
  const entityAccess = useCompanyEntityPermissions(scopedBackend ? entityId : activeCompanyId)
  const canAssignRoles =
    entityAccess.permissions.includes('roles.read') &&
    entityAccess.permissions.includes('roles.assign')
  const canManageUserStatus = scopedBackend ? entityAccess.permissions.includes('identity.employees.update') : isOwner
  const canBulkDelete = !scopedBackend && isOwner
  const canDeleteEmployeeAccount = isOwner || (scopedBackend && entityAccess.permissions.includes('identity.employees.delete'))
  const canRemoveUser = (user: IdentityUser) => canDeleteEmployeeAccount && user.status === 'disabled' && !user.isOwner && user.id !== sessionUser?.id
  const canEditEmployeeAccess = entityAccess.permissions.includes('identity.employees.update')
  const [query,setQuery]=useState('')
  const [employeeFilter,setEmployeeFilter]=useState('all')
  const [statusFilter,setStatusFilter]=useState('all')
  const [mfaFilter,setMfaFilter]=useState('all')
  const [placementFilter,setPlacementFilter]=useState('all')
  const [draftQuery,setDraftQuery]=useState('')
  const [draftStatusFilter,setDraftStatusFilter]=useState('all')
  const [draftMfaFilter,setDraftMfaFilter]=useState('all')
  const [showInvite,setShowInvite]=useState(false)
  const [fieldErrors,setFieldErrors]=useState<Partial<Record<InviteField,string>>>({})
  const [editingDraftId,setEditingDraftId]=useState<string|null>(null)
  useEffect(() => {
    setShellHeader(showInvite ? { titleKey: editingDraftId ? 'users.editDraft' : 'users.inviteTitle', descriptionKey: 'users.inviteDescription' } : null)
    return () => setShellHeader(null)
  }, [showInvite,editingDraftId,setShellHeader])
  const [error,setError]=useState<string|null>(null)
  const [message,setMessage]=useState<string|null>(null)
  useEffect(()=>{
    if (!location.state?.profileSaved) return
    setMessage(t('users.msgProfileSaved'))
    navigate({ pathname:location.pathname,search:location.search,hash:location.hash },{ replace:true,state:null })
  },[location,navigate,t])
  const [isLoading,setIsLoading]=useState(true)
  const [isSubmitting,setIsSubmitting]=useState(false)
  const [statusUpdatingId,setStatusUpdatingId]=useState<string|null>(null)
  const [deletingId,setDeletingId]=useState<string|null>(null)
  const [pendingDelete,setPendingDelete]=useState<IdentityUser|null>(null)
  const [deleteError,setDeleteError]=useState<string|null>(null)
  const [deleteConflict,setDeleteConflict]=useState(false)
  const [selectedUserIds,setSelectedUserIds]=useState<string[]>([])
  const [pendingBulkDeleteIds,setPendingBulkDeleteIds]=useState<string[]>([])
  useEffect(()=>setDeleteConflict(false),[pendingDelete?.id,pendingBulkDeleteIds])
  const [isBulkDeleting,setIsBulkDeleting]=useState(false)
  const selectAllUsersRef=useRef<HTMLInputElement>(null)
  const deleteInProgress=useRef(false)

  const loadUsers=useCallback(async () => {
    loadController.current?.abort()
    const controller=new AbortController()
    loadController.current=controller
    const generation=++loadGeneration.current
    setUsers([]);setMemberships([])
    setIsLoading(true)
    setReadDenied(false)
    setError(null)
    try {
      if(scopedBackend) {
        setInviteOptions(null)
        setInvitationTargets([])
        void fetchInvitationTargets(controller.signal).then(targets => {
          if (!controller.signal.aborted && generation === loadGeneration.current) setInvitationTargets(targets)
        }).catch(err => {
          if (!controller.signal.aborted && generation === loadGeneration.current) setError(err instanceof ApiError ? err.message : t('users.errLoad'))
        })
        if (!entityId) return
        const [roster, directory] = await Promise.all([
          fetchScopedEmployees(entityKind, entityId, controller.signal),
          activeCompanyId ? fetchCompanyDirectory(activeCompanyId, controller.signal).catch(() => null) : null,
        ])
        if (controller.signal.aborted || generation !== loadGeneration.current) return
        const profiles = new Map(directory?.users.map(user => [user.id, user]))
        const rosterIds = new Set(roster.items.map(user => user.id))
        setUsers(roster.items.map(member => ({
          fullName: member.displayName, phone: '', avatarUrl: '', language: '', timezone: '',
          lastActiveAt: null,
          ...profiles.get(member.id),
          id: member.id, displayName: member.displayName, email: member.email, status: member.status,
          signInMethod: member.signInMethod ?? profiles.get(member.id)?.signInMethod ?? null,
          mfaEnabled: member.mfaEnabled ?? profiles.get(member.id)?.mfaEnabled ?? false,
          createdAt: member.createdAt ?? profiles.get(member.id)?.createdAt ?? '',
          createdBy: member.createdBy ?? profiles.get(member.id)?.createdBy,
          groupPositionName: member.positionName,
        })))
        setMemberships(directory?.memberships.filter(member => rosterIds.has(member.userId)) ?? [])
        return
      }
      const [usersResult,companiesResult,optionsResult,membershipsResult]=await Promise.all([fetchUsers(controller.signal),fetchCompanies(controller.signal),fetchInvitationOptions(controller.signal),fetchMemberships(controller.signal)])
      if(generation!==loadGeneration.current||useCompanyStore.getState().companyId!==activeCompanyId) return
      setUsers(usersResult.items)
      const activeCompanies=companiesResult.items.filter((item) => item.status==='active')
      setCompanies(activeCompanies)
      setInviteOptions(optionsResult)
      setMemberships(membershipsResult.items)
    } catch(err) {
      if (!controller.signal.aborted && generation === loadGeneration.current) {
        if (scopedBackend && err instanceof ApiError && err.status === 403) setReadDenied(true)
        else setError(err instanceof ApiError ? err.message : t('users.errLoad'))
      }
    } finally {
      if(generation===loadGeneration.current) setIsLoading(false)
    }
  },[activeCompanyId,entityId,entityKind,sessionUser?.id,accessToken,scopedBackend,t])

  useEffect(() => {
    void loadUsers()
    return ()=>{loadController.current?.abort();loadGeneration.current++}
  },[loadUsers])

  useEffect(() => {
    const normalizedEmail = email.trim().toLowerCase()
    if (!showInvite || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return

    if (users.some(user => user.email.trim().toLowerCase() === normalizedEmail)) {
      setFieldErrors(current => ({ ...current, email: 'users.emailAlreadyUsed' }))
      return
    }
    if (!scopedBackend) {
      return
    }
    if (!invitationCheckTargetSignature) return

    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      void checkInvitationEmail(normalizedEmail, invitationCheckTargetSignature.split('\u0000'), controller.signal).then(result => {
        if (result.inUse && !controller.signal.aborted) {
          setFieldErrors(current => ({ ...current, email: 'users.emailAlreadyUsed' }))
        }
      }).catch(() => {})
    }, 350)

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [email, invitationCheckTargetSignature, scopedBackend, showInvite, users])

  useEffect(() => {
    if(!message) {
      return
    }
    const timeoutId=window.setTimeout(() => setMessage(null),2000)
    return () => window.clearTimeout(timeoutId)
  },[message])

  const companyNamesFor=(userId: string) => [...new Set(memberships.filter(m => m.userId===userId&&m.status!=='ended'&&(isOwner||accessibleCompanies.some(company=>company.value===m.companyId))).map(m => (scopedBackend ? accessibleCompanies.find(c=>c.value===m.companyId)?.label : companies.find(c => c.id===m.companyId)?.name)||'').filter(Boolean))]

  function sortHeading(key: SortKey,label: string) {
    return <button className="directory-design-sort" onClick={() => setSort({ key,descending:sort.key===key&&!sort.descending })}>{label}<span aria-hidden="true">{sort.key===key&&sort.descending ? '↓' : '↑'}</span></button>
  }

  function resetFilters() {
    setDraftQuery('')
    setDraftStatusFilter('all')
    setDraftMfaFilter('all')
    setQuery('')
    setStatusFilter('all')
    setMfaFilter('all')
    setPlacementFilter('all')
    setEmployeeFilter('all')
    setPage(1)
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setQuery(draftQuery)
    setStatusFilter(draftStatusFilter)
    setMfaFilter(draftMfaFilter)
    setPage(1)
  }

  function applyHeaderFilter(field: 'employee' | 'status' | 'mfa' | 'placement', value: string) {
    if (field === 'employee') setEmployeeFilter(value)
    if (field === 'status') { setDraftStatusFilter(value); setStatusFilter(value) }
    if (field === 'mfa') { setDraftMfaFilter(value); setMfaFilter(value) }
    if (field === 'placement') setPlacementFilter(value)
    setPage(1)
  }

  const availableUsers=useMemo(() => {
    const normalizedQuery=query.trim().toLowerCase()
    const uniqueUsers = [...new Map(users.map(user => [user.id, user])).values()]
    return uniqueUsers.filter((user) => {
      if(!scopedBackend){ if(!accessibleCompanies.some(company=>company.value===activeCompanyId)||!memberships.some(m=>m.userId===user.id&&m.companyId===activeCompanyId&&m.status!=='ended')) return false }
      if(!scopedBackend&&user.isOwner&&user.id!==sessionUser?.id&&!canManageUsers) return false
      if(!matchesSearch(user,normalizedQuery)) {
        return false
      }
      if(statusFilter!=='all'&&user.status!==statusFilter) {
        return false
      }
      if(placementFilter==='needsReassignment'&&!memberships.some(m=>m.userId===user.id&&m.companyId===activeCompanyId&&(m.organizationDeleted||m.positionDeleted||m.organizationInactive||m.positionInactive))) return false
      if(mfaFilter==='enabled'&&(!user.signInMethod||!user.mfaEnabled)) {
        return false
      }
      if(mfaFilter==='disabled'&&(!user.signInMethod||user.mfaEnabled)) {
        return false
      }
      return true
    }).sort((a,b) => {
      if (a.id === sessionUser?.id) return b.id === sessionUser.id ? 0 : -1
      if (b.id === sessionUser?.id) return 1
      const value=(user: IdentityUser) => {
        switch(sort.key) {
          case 'employee': return user.displayName
          case 'companies': return companyNamesFor(user.id).join(', ')
          case 'status': return formatStatusLabel(user.status,t)
          case 'mfa': return user.signInMethod ? mfaLabel(user.mfaEnabled ? 'enabled' : 'disabled') : ''
          case 'createdBy': return user.createdBy||''
          case 'created': return user.createdAt ? new Date(user.createdAt).getTime() : 0
        }
      }
      const left=value(a),right=value(b)
      const order=typeof left==='number'&&typeof right==='number' ? left-right : String(left).localeCompare(String(right),i18n.language)
      return sort.descending ? -order : order
    })
  },[users,query,statusFilter,mfaFilter,placementFilter,memberships,companies,sessionUser?.id,canManageUsers,sort,i18n.language,t,activeCompanyId,accessibleCompanies,isOwner,scopedBackend])
  const filteredUsers=useMemo(() => employeeFilter === 'all' ? availableUsers : availableUsers.filter(user => user.id === employeeFilter), [availableUsers,employeeFilter])

  function clearFieldError(field: InviteField) {
    setFieldErrors(current => ({ ...current, [field]: undefined }))
  }

  function resetInviteForm() {
    setShowPlacementErrors(false)
    setSelectedTargetIds([])
    setInvitationPermissionDrafts({})
    setPermissionEntityId('')
    setFieldErrors({})
    setEditingDraftId(null)
    setEmail('')
    setFullName(''); setPhone(''); setRequireMfa(false); setCanInvite(false)
    setDepartmentId(''); setPositionId(''); setAssignments([]); setLanguage('en'); setPersonalMessage(invitationMessage('en'))
  }

  function openDraft(user: IdentityUser) {
    if (!isOwner || user.status !== 'draft') return
    setFieldErrors({})
    const draft = user.invitationDraft
    const savedAssignments = draft?.assignments ?? memberships.filter(m => m.userId === user.id).map(m => ({
      companyId: m.companyId || '', organizationId: m.organizationId || '', positionId: m.positionId || '', roleIds: m.roleIds || [],
    }))
    setEditingDraftId(user.id)
    setEmail(draft?.email ?? user.email)
    setFullName(draft?.fullName ?? user.fullName)
    setPhone(draft?.phone ?? user.phone)
    setDepartmentId(draft?.departmentId ?? savedAssignments[0]?.organizationId ?? '')
    setPositionId(draft?.positionId ?? savedAssignments[0]?.positionId ?? '')
    setAssignments(savedAssignments.map(assignment=>({...assignment,roleIds:[...assignment.roleIds]})))
    setRequireMfa(draft?.requireMfa ?? user.requireMfa ?? false)
    setCanInvite(draft?.canInvite ?? user.canInvite ?? false)
    const settings = draft?.settings ?? user.invitationSettings
    setLanguage(settings?.language ?? 'en')
    setPersonalMessage(settings?.personalMessage ?? invitationMessage('en'))
    setError(null)
    setShowInvite(true)
  }

  useEffect(()=>{
    if(!showInvite || scopedBackend || !placementAvailable) return
    const controller=new AbortController()
    setCatalogLoading(true);setCatalogReady(false);setInvitationDepartments([])
    fetchInvitationOrganization(activeCompanyId,controller.signal).then(result=>{
      if(controller.signal.aborted) return
      setInvitationDepartments(result.departments);setCatalogReady(true)
      setDepartmentId(current=>result.departments.some(department=>department.id===current) ? current : '')
      setPositionId(current=>result.departments.find(department=>department.id===departmentId)?.positions.some(position=>position.id===current) ? current : '')
    }).catch(error=>{if(!controller.signal.aborted) setError(error instanceof ApiError ? error.message : t('users.errLoad'))}).finally(()=>{if(!controller.signal.aborted) setCatalogLoading(false)})
    return ()=>controller.abort()
  },[showInvite,activeCompanyId,accessToken,placementAvailable,scopedBackend])

  function handleToggleInvite() {
    resetInviteForm()
    if (!showInvite) {
      if (scopedBackend && invitationTargets.some(target => target.id === entityId)) {
        setSelectedTargetIds([entityId])
        setPermissionEntityId(entityId)
      } else if (!scopedBackend && inviteOptions?.canInvite && inviteOptions.companies.some(company => company.id === activeCompanyId)) {
        setAssignments([{ companyId: activeCompanyId, organizationId: '', positionId: '', roleIds: [] }])
      }
    }
    setShowInvite(!showInvite)
    setError(null)
  }

  const effectivePageSize=pageSize || autoPageSize
  const pageCount=Math.max(1,Math.ceil(filteredUsers.length/effectivePageSize))
  const currentPage=Math.min(page,pageCount)
  const visibleUsers=useMemo(() => filteredUsers.slice((currentPage-1)*effectivePageSize,currentPage*effectivePageSize), [filteredUsers,currentPage,effectivePageSize])
  const [extraEntityAccessByUser, setExtraEntityAccessByUser] = useState<
    Record<string, { id: string; name: string; kind: 'group' | 'company' }[]>
  >({})
  const entityAccessUserIds = scopedBackend
    ? visibleUsers.filter(user => user.status !== 'invited').map(user => user.id).join('\u0000')
    : ''
  useEffect(() => {
    setExtraEntityAccessByUser({})
    if (!entityId || !entityAccessUserIds) {
      setExtraEntityAccessByUser({})
      return
    }
    const controller = new AbortController()
    const userIds = entityAccessUserIds.split('\u0000')
    void fetchEmployeeAccessSummary(entityId, userIds, controller.signal).then(results => {
      if (!controller.signal.aborted) {
        setExtraEntityAccessByUser(Object.fromEntries(Object.entries(results).map(([userId, items]) => [
          userId, items.filter(item => !activeCompanyId || item.entityType === 'group')
            .map(item => ({ id: item.entityId, name: item.name, kind: item.entityType })),
        ])))
      }
    }).catch(() => { /* Access summaries are optional; keep the authorized roster visible. */ })
    return () => controller.abort()
  }, [activeCompanyId, entityId, entityAccessUserIds])
  const selectedUsers=statusFilter==='disabled'&&canBulkDelete ? filteredUsers.filter(user=>user.status==='disabled'&&user.id!==sessionUser?.id&&selectedUserIds.includes(user.id)) : []
  const selectableVisibleUsers=visibleUsers.filter(user=>user.status==='disabled'&&user.id!==sessionUser?.id)
  const allVisibleUsersSelected=selectableVisibleUsers.length>0&&selectableVisibleUsers.every(user=>selectedUserIds.includes(user.id))
  const someVisibleUsersSelected=selectableVisibleUsers.some(user=>selectedUserIds.includes(user.id))
  const pendingBulkUsers=users.filter(user=>pendingBulkDeleteIds.includes(user.id))
  useEffect(()=>{setSelectedUserIds([]);setPendingBulkDeleteIds([])},[query,employeeFilter,statusFilter,mfaFilter,placementFilter,sessionUser?.id,showInvite])
  useEffect(()=>{setPage(1);setPendingDelete(null);setSelectedUserIds([]);setPendingBulkDeleteIds([]);setShowInvite(false);setDepartmentId('');setPositionId('')},[activeCompanyId])
  useEffect(()=>{if(selectAllUsersRef.current) selectAllUsersRef.current.indeterminate=someVisibleUsersSelected&&!allVisibleUsersSelected},[someVisibleUsersSelected,allVisibleUsersSelected,statusFilter,isOwner])
  useEffect(() => { setPage(1) },[query,employeeFilter,statusFilter,mfaFilter,placementFilter,effectivePageSize,sort])
  useEffect(() => { if(tableRef.current) tableRef.current.scrollTop=0 },[currentPage,effectivePageSize])
  useEffect(() => {
    if (showInvite || isLoading || !filteredUsers.length || pageSize !== 0) return
    const container = tableRef.current
    const table = container?.querySelector('table')
    if (!container || !table) return
    let frame = 0
    function measureRows() {
      if (!container || !table) return
      const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr'))
      if (!rows.length) return
      // Measure natural row sizes before fitting them to the available area.
      table.style.height = 'auto'
      table.querySelector('thead')?.style.removeProperty('height')
      rows.forEach(row => row.style.removeProperty('height'))
      const width = container.clientWidth
      const headerHeight = table.querySelector('thead')?.getBoundingClientRect().height ?? 0
      const availableHeight = container.clientHeight - headerHeight
      if (availableHeight <= 0) return
      if (autoFitRowMeasurement.current.width !== width) {
        autoFitRowMeasurement.current = { width, height: 0 }
      }
      // Recompute the natural row height from page one after layout changes.
      if (currentPage === 1 || !autoFitRowMeasurement.current.height) {
        const naturalHeight = Math.max(1, ...rows.map(row => row.getBoundingClientRect().height))
        autoFitRowMeasurement.current.height = naturalHeight
      }
      const capacity = Math.max(1, Math.floor(availableHeight / autoFitRowMeasurement.current.height))
      setAutoPageSize(current => current === capacity ? current : capacity)
      if (rows.length <= capacity) {
        const fittedHeight = availableHeight / capacity
        const header = table.querySelector('thead')
        if (header) header.style.height = headerHeight + 'px'
        rows.forEach(row => { row.style.height = fittedHeight + 'px' })
        table.style.height = headerHeight + fittedHeight * rows.length + 'px'
      }
    }
    function scheduleMeasure() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measureRows)
    }
    const observer = new ResizeObserver(scheduleMeasure)
    observer.observe(container)
    observer.observe(table)
    scheduleMeasure()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      table.querySelector('thead')?.style.removeProperty('height')
      table.style.removeProperty('height')
      table.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach(row => row.style.removeProperty('height'))
    }
  }, [showInvite,isLoading,filteredUsers.length,pageSize,currentPage,effectivePageSize])

  useEffect(() => { if(showInvite) document.getElementById('user-email')?.focus() },[showInvite])
  useEffect(() => {
    const footer = document.querySelector<HTMLElement>('.sidebar__footer')
    const pageElement = invitePageRef.current
    if (!footer || !pageElement) return
    function alignFooter() {
      if (!footer || !pageElement) return
      const height = Math.max(0, window.innerHeight - footer.getBoundingClientRect().top)
      pageElement.style.setProperty('--invitation-footer-height', height + 'px')
      const control = footer.querySelector<HTMLElement>('.sidebar__logout')
      if (control) {
        const controlRect = control.getBoundingClientRect()
        const center = controlRect.top + controlRect.height / 2
        const footerCenter = window.innerHeight - height / 2
        pageElement.style.setProperty('--invitation-footer-offset', (center - footerCenter) + 'px')
      }
    }
    alignFooter()
    const observer = new ResizeObserver(alignFooter)
    observer.observe(footer)
    window.addEventListener('resize', alignFooter)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', alignFooter)
      pageElement.style.removeProperty('--invitation-footer-height')
      pageElement.style.removeProperty('--invitation-footer-offset')
    }
  }, [showInvite])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(isSubmitting || !canSendInvitation || (!scopedBackend && (!catalogReady || catalogLoading))) return
    const sendNow = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'draft'
    const errors: Partial<Record<InviteField,string>> = {}
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'users.invalidWorkEmail'
    if (scopedBackend
      ? !selectedTargetIds.length || selectedTargetIds.some(id => !invitationTargets.some(target => target.id === id))
      : !assignments.length) errors.company = scopedBackend ? 'users.requiredInvitationTarget' : 'users.requiredCompany'
    if (sendNow) {
      if (!fullName.trim()) errors.name = 'users.requiredFullName'
    }
    setFieldErrors(errors)
    setShowPlacementErrors(true)
    setError(null)
    const firstError = (Object.keys(errors) as InviteField[])[0]
    if (firstError) {
      const element = document.getElementById(INVITE_FIELD_IDS[firstError])
      element?.focus({ preventScroll: true })
      element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    if (scopedBackend) {
      const invalidEntityId = selectedTargetIds.find(id => !invitationPermissionDrafts[id]?.ready
        || !invitationPermissionDrafts[id]?.placementValid)
      if (invalidEntityId) {
        setPermissionEntityId(invalidEntityId)
        setError(t(invitationPermissionDrafts[invalidEntityId]?.ready ? 'org.positionRequired' : 'users.memberPermissionsLoadFailed'))
        requestAnimationFrame(() => {
          const field = document.getElementById(`invite-placement-${invalidEntityId}-position`)
          field?.focus({ preventScroll: true })
          field?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        })
        return
      }
    }
    setIsSubmitting(true)
    setError(null)
    setMessage(null)
    try {
      if (scopedBackend) {
        if (selectedTargetIds.some(id => !invitationPermissionDrafts[id]?.ready)) throw new Error(t('users.memberPermissionsLoadFailed'))
        await sendScopedInvitation({
          email: email.trim(),
          fullName: fullName.trim(),
          entityIds: selectedTargetIds,
          permissionAssignments: selectedTargetIds.map(entityId => ({
            entityId, templateId: invitationPermissionDrafts[entityId].templateId,
            permissionIds: invitationPermissionDrafts[entityId].permissionIds,
            departmentId: invitationPermissionDrafts[entityId].departmentId || undefined,
            positionId: invitationPermissionDrafts[entityId].positionId || undefined,
          })),
          requireMfa,
          language,
          personalMessage,
        })
        resetInviteForm()
        setShowInvite(false)
        await loadUsers()
        setStatusFilter('all')
        setMessage(t('users.scopedInvitationRecorded'))
        return
      }
      const payload: InvitationPayload = {
        departmentId, positionId,placementCompanyId:activeCompanyId,
        email: email.trim(),
        fullName: fullName.trim(),phone: phone.trim(),assignments: assignments.map(assignment=>({...assignment,organizationId:assignment.companyId===activeCompanyId ? departmentId : '',positionId:assignment.companyId===activeCompanyId ? positionId : '',roleIds:[] })),requireMfa,canInvite,
        settings: { expiryDays: 7,language,personalMessage,sendNow },
      }
      if (editingDraftId) await updateInvitation(editingDraftId, payload)
      else await createUser(payload)
      resetInviteForm()
      setShowInvite(false)
      setMessage(sendNow? t('users.mockInvitationRecorded'):t('users.draftSaved'))
      await loadUsers()
    } catch(err) {
      if (err instanceof ApiError && err.status === 409) {
        setFieldErrors(current => ({ ...current, email: 'users.emailAlreadyUsed' }))
        document.getElementById(INVITE_FIELD_IDS.email)?.focus({ preventScroll: true })
        document.getElementById(INVITE_FIELD_IDS.email)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else {
        setError(err instanceof ApiError ? err.message : t('users.errCreate'))
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleToggleStatus(user: IdentityUser) {
    if (!canManageUserStatus || user.isOwner || (scopedBackend && user.id===sessionUser?.id) || statusUpdatingId || deletingId || isBulkDeleting || !['active','disabled'].includes(user.status)) return
    const nextStatus: UserStatus=user.status==='disabled'? 'active':'disabled'
    setError(null)
    setMessage(null)
    setStatusUpdatingId(user.id)
    try {
      if (scopedBackend) {
        await updateScopedEmployeeStatus(entityKind, entityId, user.id, nextStatus)
        setUsers(current => current.map(item => item.id === user.id ? { ...item, status: nextStatus } : item))
        return
      }
      const updated=await updateUser(user.id,{ status: nextStatus, version: user.version })
      setUsers((current) => current.map((item) => (item.id===updated.id? { ...item,...updated }:item)))
    } catch(err) {
      setError(err instanceof ApiError? err.message:t('users.errUpdate'))
    } finally {
      setStatusUpdatingId(null)
    }
  }

  function requestDelete(user: IdentityUser) {
    if(!canRemoveUser(user)||deleteInProgress.current) return
    if(sessionUser?.id===user.id) {
      setError(t('users.deleteSelf'))
      return
    }
    setError(null)
    setDeleteError(null)
    setPendingDelete(user)
  }

  async function handleConfirmDelete() {
    if(!pendingDelete||!canRemoveUser(pendingDelete)||deleteInProgress.current||statusUpdatingId) return
    deleteInProgress.current=true
    setError(null)
    setMessage(null)
    setDeleteError(null)
    setDeletingId(pendingDelete.id)
    try {
      await deleteUser(pendingDelete.id, scopedBackend ? entityId : undefined)
      setUsers((current) => current.filter((item) => item.id!==pendingDelete.id))
      setPendingDelete(null)
      setMessage(t('users.msgAccountDeleted'))
    } catch(err) {
      setDeleteError(err instanceof ApiError? err.message:t('users.errDelete'))
      setDeleteConflict(err instanceof ApiError&&[403,404,409].includes(err.status||0))
    } finally {
      deleteInProgress.current=false
      setDeletingId(null)
    }
  }

  async function handleBulkDelete() {
    if(!canBulkDelete||deleteInProgress.current||!pendingBulkUsers.length||pendingBulkUsers.some(user=>user.status!=='disabled'||user.id===sessionUser?.id)) return
    deleteInProgress.current=true
    const actorId=sessionUser?.id
    setError(null);setDeleteError(null);setMessage(null);setIsBulkDeleting(true)
    try {
      const deletedIds=new Set(pendingBulkUsers.map(user=>user.id))
      await deleteUsers([...deletedIds])
      if(useAuthStore.getState().user?.id!==actorId) return
      setUsers(current=>current.filter(item=>!deletedIds.has(item.id)))
      setSelectedUserIds(current=>current.filter(id=>!deletedIds.has(id)))
      setPendingBulkDeleteIds([])
      setMessage(t('users.bulkDeleted',{ count:pendingBulkUsers.length }))
    } catch(err) {
      if(useAuthStore.getState().user?.id===actorId) {setDeleteError(err instanceof ApiError ? err.message : t('users.errDelete'));setDeleteConflict(err instanceof ApiError&&[403,404,409].includes(err.status||0))}
    } finally {deleteInProgress.current=false;setIsBulkDeleting(false)}
  }

  return (
    <div ref={invitePageRef} className={`identity-page identity-users-page${showInvite ? ' identity-users-page--inviting' : ''}`}>
      <FlashToasts
        error={error}
        message={message}
        onClearError={() => setError(null)}
        onClearMessage={() => setMessage(null)}
      />

      <TablePanel className="directory-log" hidden={showInvite} header={<header className="ui-table-panel__header directory-log__header">
        <TableToolbar panel className="directory-filter-panel" onSubmit={applyFilters}
          search={<SearchField value={draftQuery} onChange={(event) => { const value = event.target.value; setDraftQuery(value); setQuery(value); setPage(1) }} placeholder={t('users.directorySearch')} aria-label={t('users.directorySearchAria')} />}
          actions={<>
            {canSendInvitation ? <GlassButton disabled={Boolean(deletingId)||isBulkDeleting} onClick={handleToggleInvite}>{t('users.inviteUser')}</GlassButton> : null}
            {selectedUsers.length>1 ? <Button type="button" variant="danger" disabled={Boolean(deletingId)||isBulkDeleting||Boolean(statusUpdatingId)} onClick={()=>{setError(null);setDeleteError(null);setPendingBulkDeleteIds(selectedUsers.map(user=>user.id))}}><IconTrash aria-hidden="true" />{t('users.actionDelete')}</Button> : null}
          </>}
        />
      </header>}>
        {!isLoading&&users.length===0? <p className="identity-empty">{t(readDenied ? 'users.employeeReadDenied' : scopedBackend&&!entityId ? 'users.selectEntityFirst' : 'users.empty')}</p>:null}
        {!isLoading&&users.length>0&&filteredUsers.length===0? (
          <div className="identity-empty directory-design-empty"><p role="status">{t('users.emptyFiltered')}</p>{query||employeeFilter!=='all'||statusFilter!=='all'||mfaFilter!=='all'||placementFilter!=='all' ? <Button variant="secondary" onClick={resetFilters}>{t('users.clearFilters')}</Button> : null}</div>
        ):null}
        {isLoading||filteredUsers.length>0? (
          <DataTable className="identity-table-wrap identity-directory-scroll" scrollRef={tableRef} ariaBusy={isLoading} ariaLabel={t(isLoading ? 'users.loading' : 'users.staffDirectory')} tableClassName={`identity-table identity-table--packed directory-design-table${pageSize===0 ? ' directory-design-table--auto-fit' : ''}`}>
              <thead>
                <tr>
                  <th aria-sort={sort.key==='employee' ? sort.descending ? 'descending' : 'ascending' : 'none'}><span className="directory-design-heading">{statusFilter==='disabled'&&canBulkDelete ? <input ref={selectAllUsersRef} type="checkbox" className="directory-design-checkbox" aria-label={t('users.selectAllUsers')} disabled={!selectableVisibleUsers.length||Boolean(deletingId)||isBulkDeleting||Boolean(statusUpdatingId)} checked={allVisibleUsersSelected} onChange={event=>{const checked=event.target.checked;setSelectedUserIds(current=>checked ? [...new Set([...current,...selectableVisibleUsers.map(user=>user.id)])] : current.filter(id=>!selectableVisibleUsers.some(user=>user.id===id)))}} /> : null}{sortHeading('employee',t('users.designEmployee'))}
                    <TableHeaderWithFilterComponent
                      label={t('users.designEmployee')}
                      value={employeeFilter}
                      options={[{value:'all',label:t('users.filterAll')},...availableUsers.map(user=>({value:user.id,label:user.displayName}))]}
                      onChange={value=>applyHeaderFilter('employee',value)}
                      additionalFilters={[{
                        label:t('users.filterPlacement'),
                        value:placementFilter,
                        options:[{value:'all',label:t('users.allPlacements')},{value:'needsReassignment',label:t('users.needsReassignment')}],
                        onChange:value=>applyHeaderFilter('placement',value),
                      }]}
                    />
                  </span></th>
                  <th aria-sort={sort.key==='companies' ? sort.descending ? 'descending' : 'ascending' : 'none'}><span className="directory-design-heading">{sortHeading('companies',t('users.designCompanies'))}
                  </span></th>
                  <th className="identity-table__status" aria-sort={sort.key==='status' ? sort.descending ? 'descending' : 'ascending' : 'none'}><span className="directory-design-heading">{sortHeading('status',t('users.colStatus'))}
                    <TableHeaderWithFilterComponent label={t('users.filterStatus')} value={statusFilter} options={STATUS_FILTERS.filter(value => !scopedBackend || value !== 'draft').map(value => ({ value,label:statusLabel(value) }))} onChange={value=>applyHeaderFilter('status',value)} />
                  </span></th>
                  <th aria-sort={sort.key==='mfa' ? sort.descending ? 'descending' : 'ascending' : 'none'}><span className="directory-design-heading">{sortHeading('mfa',t('users.colMfa'))}
                    <TableHeaderWithFilterComponent label={t('users.filterMfa')} value={mfaFilter} options={MFA_FILTERS.map(value => ({ value,label:mfaLabel(value) }))} onChange={value=>applyHeaderFilter('mfa',value)} />
                  </span></th>
                  <th aria-sort={sort.key==='created' ? sort.descending ? 'descending' : 'ascending' : 'none'}>{sortHeading('created',t('users.createdAt'))}</th>
                  <th aria-sort={sort.key==='createdBy' ? sort.descending ? 'descending' : 'ascending' : 'none'}>{sortHeading('createdBy',t('users.createdBy'))}</th>
                  <th className="identity-table__actions">{t('users.colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? Array.from({length:Math.min(effectivePageSize,6)},(_,index)=><tr key={index} className="directory-design-skeleton" aria-hidden="true"><td><div className="directory-design-employee"><span className="directory-design-skeleton__avatar" /><div className="directory-design-skeleton__name"><span /><span /></div></div></td>{[0,1,2,3,4,5].map(column=><td key={column}><span className={'directory-design-skeleton__line'+(column===1 ? ' directory-design-skeleton__status' : '')} /></td>)}</tr>) : visibleUsers.map((user) => {
                  const assigned=memberships.filter(m => m.userId===user.id&&(!isOwner||m.status!=='ended'))
                  const companyNames=companyNamesFor(user.id)
                  const extraEntities = (extraEntityAccessByUser[user.id] ?? []).filter(entity => entity.id !== entityId)
                  const displayedAccess = [...companyNames, ...extraEntities.map(entity => entity.kind === 'group'
                    ? t('users.inviteGroupOption', { name: entity.name }) : entity.name)]
                  const extraAccessCount = scopedBackend
                    ? assigned.filter(member => member.status !== 'ended' && member.companyId !== activeCompanyId).length + extraEntities.length
                    : companyNames.length > 1 ? (isOwner ? companyNames.length : companyNames.length - 1) : 0
                  const accessLabel = extraEntities.some(entity => entity.kind === 'group') ? 'users.entityAccessTitle' : 'users.assignedCompanies'
                  const positionNames=[...new Set(assigned.filter(m=>m.companyId===activeCompanyId).map(m => m.positionDeleted ? t('users.removedPositionName',{name:m.positionName||''}) : m.positionName||inviteOptions?.companies.find(c => c.id===m.companyId)?.departments.find(d => d.id===m.organizationId)?.positions.find(p => p.id===m.positionId)?.name).filter(Boolean))]
                  const canEdit=user.status==='draft' ? isOwner : canManageUsers||canAssignRoles||canEditEmployeeAccess||sessionUser?.id===user.id
                  return (
                  <tr key={user.id}>
                    <td>
                      <div className="directory-design-employee">
                        {statusFilter==='disabled'&&canBulkDelete ? <input type="checkbox" className="directory-design-checkbox" aria-label={t('users.selectUser',{ name:user.displayName })} disabled={user.id===sessionUser?.id||Boolean(deletingId)||isBulkDeleting||Boolean(statusUpdatingId)} checked={selectedUserIds.includes(user.id)} onChange={event=>{const checked=event.target.checked;setSelectedUserIds(current=>checked ? [...current,user.id] : current.filter(id=>id!==user.id))}} /> : null}
                        <span className="directory-design-avatar" aria-hidden="true">{user.displayName.trim().split(/\s+/).slice(0,2).map(name => name[0]).join('').toUpperCase()}</span>
                        <div className="directory-design-identity">
                          <div className="directory-design-identity__name">
                            {scopedBackend && user.status === 'invited' ? <strong>{user.displayName}</strong> : <Link className="identity-text-link" to={'/system/core/employees/'+user.id}>{user.displayName}</Link>}
                            {memberships.some(m=>m.userId===user.id&&m.companyId===activeCompanyId&&(m.organizationDeleted||m.positionDeleted||m.organizationInactive||m.positionInactive)) ? <span className="directory-needs-reassignment">{t('users.needsReassignment')}</span> : null}
                          </div>
                          <span>{user.email}</span>
                        </div>
                        {sessionUser?.id===user.id ? <span className="directory-design-you">{t('users.designYou')}</span> : null}
                      </div>
                    </td>
                    <td>
                      <div className="directory-design-companies"><span>{(scopedBackend ? (activeCompanyId ? accessibleCompanies.find(company=>company.value===activeCompanyId)?.label : groupName) : companies.find(company=>company.id===activeCompanyId)?.name)||'—'}</span>
                        {extraAccessCount > 0 ? <Popover label={t(accessLabel)} trigger={<>+{extraAccessCount}</>}>
                          <header className="directory-company-popover__header">
                            <h2>{t(accessLabel)}</h2>
                            <span>{displayedAccess.length}</span>
                          </header>
                          <ul className="directory-company-popover__list" tabIndex={0} aria-label={t(accessLabel)}>
                            {displayedAccess.map((name,index) => <li key={index}><IconBuilding aria-hidden="true" /><span>{name}</span></li>)}
                          </ul>
                        </Popover> : null}
                      </div>
                      {user.groupPositionName || positionNames.length ? <span className="directory-design-position">{user.groupPositionName || positionNames.join(', ')}</span> : null}
                    </td>
                    <td className="identity-table__status">
                      {canManageUserStatus && !user.isOwner && (!scopedBackend || user.id!==sessionUser?.id) && ['active','disabled'].includes(user.status) ? (
                        <button type="button" className={`identity-status identity-status--${user.status} identity-status--interactive`}
                          disabled={statusUpdatingId!==null||Boolean(deletingId)||isBulkDeleting} aria-busy={statusUpdatingId===user.id}
                          aria-label={t(user.status==='active'? 'users.deactivateUser':'users.activateUser', { name: user.displayName })}
                          title={t(user.status==='active'? 'users.deactivateUser':'users.activateUser', { name: user.displayName })}
                          onClick={() => void handleToggleStatus(user)}>
                          {statusUpdatingId===user.id ? t('users.updating') : formatStatusLabel(user.status,t)}
                        </button>
                      ) : <span className={`identity-status identity-status--${user.status}`}>{formatStatusLabel(user.status,t)}</span>}
                    </td>
                    <td><span className={'directory-design-mfa'+(user.mfaEnabled ? ' directory-design-mfa--enabled' : '')}>
                      {user.signInMethod && (user.mfaEnabled ? <IconShieldCheck /> : <IconShieldOff />)}
                      {user.signInMethod ? t(user.mfaEnabled ? 'users.mfaEnabled' : 'users.designMfaNotEnabled') : '—'}
                    </span></td>
                    <td className="directory-design-date">
                      {user.createdAt ? <IconButton className="directory-design-created" variant="ghost"
                        label={new Date(user.createdAt).toLocaleTimeString(i18n.language,{ hour:'2-digit',minute:'2-digit',second:'2-digit' })}>
                        <IconClock aria-hidden="true" />
                        <time dateTime={user.createdAt}>{new Date(user.createdAt).toLocaleDateString(i18n.language,{ day:'numeric',month:'short',year:'numeric' })}</time>
                      </IconButton> : '—'}
                    </td>
                    <td>
                      {user.createdBy || '—'}
                    </td>
                    <td className="identity-table__actions">
                      <div className="identity-inline-actions identity-directory-actions">
                        {canRemoveUser(user) && <IconButton label={t('users.deleteAccount')} variant="danger" disabled={Boolean(deletingId)||isBulkDeleting||Boolean(statusUpdatingId)} onClick={()=>requestDelete(user)}><IconTrash /></IconButton>}
                        {user.status === 'disabled' || (scopedBackend && user.status === 'invited') ? null : <>
                          <span style={{ visibility:canEdit ? 'visible' : 'hidden' }}><IconButton label={t(user.status==='draft' ? 'users.continueDraft' : 'users.actionEdit')} onClick={()=>user.status==='draft' ? openDraft(user) : navigate('/system/core/employees/'+user.id+'?edit=1')}><IconPencil /></IconButton></span>
                          <IconButton label={t('users.actionView')} onClick={()=>navigate('/system/core/employees/'+user.id)}><IconEye /></IconButton>
                        </>}
                      </div>
                    </td>
                  </tr>
                )})}
              </tbody>
          </DataTable>
        ):null}
        <TablePagination id="directory-page-size" total={filteredUsers.length} pageSize={pageSize} autoPageSize={autoPageSize} effectivePageSize={effectivePageSize} currentPage={currentPage} pageCount={pageCount} pagesLabel={t('users.directoryPages')} onPageSizeChange={setPageSize} onPageChange={setPage} />
      </TablePanel>


      {showInvite? <form noValidate className="identity-invite identity-invite--page" onSubmit={e => void handleCreate(e)}>
        <div className="identity-invite-content">

        <fieldset disabled={isSubmitting} className="identity-invite-sections">
          <EmployeesInfoComponent
            idPrefix="user"
            email={email}
            fullName={fullName}
            phone={phone}
            phoneDisabled={isSubmitting || scopedBackend}
            departmentId={departmentId}
            positionId={positionId}
            departments={invitationDepartments}
            hidePlacement={scopedBackend}
            emailError={fieldErrors.email ? t(fieldErrors.email) : undefined}
            nameError={fieldErrors.name ? t(fieldErrors.name) : undefined}
            departmentError={fieldErrors.department ? t(fieldErrors.department) : undefined}
            positionError={fieldErrors.position ? t(fieldErrors.position) : undefined}
            disabled={isSubmitting}
            departmentDisabled={isSubmitting || catalogLoading || !catalogReady || !placementAvailable}
            positionDisabled={isSubmitting || catalogLoading || !catalogReady || !placementAvailable}
            companies={scopedBackend ? undefined : inviteOptions?.companies.map(company => ({ id: company.id, name: company.name }))}
            selectedCompanyIds={scopedBackend ? selectedTargetIds : assignments.map(assignment => assignment.companyId)}
            companyTitleKey={scopedBackend ? 'users.entityAccessTitle' : undefined}
            companyHintKey={scopedBackend ? 'users.invitationTargetHint' : undefined}
            companyError={fieldErrors.company ? t(fieldErrors.company) : undefined}
            canInviteValue={canInvite}
            showCanInvite={!scopedBackend}
            onToggleCompany={id => {
              clearFieldError('company')
              if (scopedBackend) {
                setSelectedTargetIds(current => current.includes(id) ? current.filter(targetId => targetId !== id) : [...current, id])
                if (id === activeCompanyId && selectedTargetIds.includes(id)) {
                  setDepartmentId('')
                  setPositionId('')
                }
                return
              }
              setAssignments(current => current.some(assignment => assignment.companyId === id)
                ? current.filter(assignment => assignment.companyId !== id)
                : [...current, { companyId: id, organizationId: '', positionId: '', roleIds: [] }])
            }}
            onCanInviteChange={setCanInvite}
            onEmailChange={value => { setEmail(value); clearFieldError('email') }}
            onNameChange={value => { setFullName(value); clearFieldError('name') }}
            onPhoneChange={setPhone}
            onDepartmentChange={id => {
              clearFieldError('department')
              clearFieldError('position')
              setDepartmentId(id)
              const positions = invitationDepartments.find(item => item.id === id)?.positions || []
              setPositionId(positions.length === 1 ? positions[0]!.id : '')
            }}
            onPositionChange={id => { setPositionId(id); clearFieldError('position') }}
          >
            <label className="identity-invite-switch">
              <input type="checkbox" role="switch" checked={requireMfa||mfaRequiredByPolicy} disabled={mfaRequiredByPolicy || !canRequireInvitationMfa} onChange={e => setRequireMfa(e.target.checked)} />{t('users.actionRequireMfa')}</label>{mfaRequiredByPolicy? <p className="identity-directory-muted">{t('users.companyPolicyMfa')}</p>:!canRequireInvitationMfa ? <p className="identity-directory-muted">{t('users.mfaRequireDenied')}</p>:null}<p className="identity-directory-muted">{t('users.mfaEnrollmentHint')}</p>
          </EmployeesInfoComponent>
          {scopedBackend && <EmployeeEntityAccessSelection
            id={INVITE_FIELD_IDS.company}
            className="identity-invite-section--wide"
            items={invitationTargets.map(target => ({
              entityId: target.id,
              entityType: target.kind,
              name: target.name,
              selected: selectedTargetIds.includes(target.id),
              employeeStatus: null,
              canUpdate: true,
            }))}
            selectedIds={selectedTargetIds}
            disabled={isSubmitting}
            error={fieldErrors.company ? t(fieldErrors.company) : undefined}
            onToggle={id => {
              clearFieldError('company')
              setSelectedTargetIds(current => current.includes(id)
                ? current.filter(targetId => targetId !== id) : [...current, id])
              if (id === activeCompanyId && selectedTargetIds.includes(id)) {
                setDepartmentId('')
                setPositionId('')
              }
            }}
          />}
          {scopedBackend && selectedTargetIds.length > 0 && (
            <section className="identity-panel identity-invite-section--wide invitation-permissions">
              <h3>{t('users.memberPermissionsTitle')}</h3>
              <div className="invitation-permissions__scopes" role="group" aria-label={t('users.invitationPermissionScopeLabel')}>
                {selectedTargetIds.map(entityId => (
                  <Button key={entityId} variant="ghost" aria-pressed={activePermissionEntityId === entityId}
                    disabled={isSubmitting} onClick={() => setPermissionEntityId(entityId)}>
                    {invitationTargets.find(target => target.id === entityId)?.name ?? entityId}
                  </Button>
                ))}
              </div>
              {selectedTargetIds.map(entityId => (
                <div key={entityId} hidden={activePermissionEntityId !== entityId}>
                  <InvitationPermissions entityId={entityId}
                    showErrors={showPlacementErrors}
                    draft={invitationPermissionDrafts[entityId]} disabled={isSubmitting}
                    onChange={draft => setInvitationPermissionDrafts(current => ({ ...current, [entityId]: draft }))} />
                </div>
              ))}
            </section>
          )}
          <section className="identity-panel identity-invite-section--wide">
            <div className="identity-delivery-heading">
              <div><h3>{t('users.invitationSettings')}</h3><p className="identity-directory-muted">{t('users.expiryPrefix')} <strong>{t('users.expiryDuration')}</strong>.</p></div>
              <div className="identity-language-toggle" data-language={language} role="group" aria-label={t('users.emailLanguage')}>
                {[{ value: 'en', label: 'English' }, { value: 'zh-CN', label: '中文' }].map(option => <button key={option.value} type="button" aria-pressed={language === option.value} disabled={isSubmitting} onClick={() => { setLanguage(option.value); if (language !== option.value) setPersonalMessage(invitationMessage(option.value)) }}>{option.label}</button>)}
              </div>
            </div>
            <FormField label={t('users.personalMessage')} htmlFor="user-message">
              <textarea id="user-message" value={personalMessage} onChange={e => setPersonalMessage(e.target.value)} maxLength={1000} />
            </FormField>
            <div className="identity-delivery-actions">
              <Button type="button" variant="ghost" onClick={() => setPersonalMessage(invitationMessage(language))}>{t('users.restoreMessage')}</Button>
              {!scopedBackend && <Button type="submit" name="invitation-action" value="draft" formNoValidate variant="secondary" disabled={isSubmitting || !canSendInvitation||catalogLoading||!catalogReady}>{t('users.saveDraft')}</Button>}
            </div>
          </section>
        </fieldset>
        </div>
        <footer className="identity-invite-page-footer">
          <Button variant="secondary" onClick={handleToggleInvite} disabled={isSubmitting}>{t('users.cancel')}</Button>
          <Button type="submit" name="invitation-action" value="send" disabled={isSubmitting || !canSendInvitation || (!scopedBackend && (catalogLoading || !catalogReady))}>{isSubmitting ? t('users.saving') : t('users.sendInvitation')}</Button>
        </footer>
      </form>:null}

      <DeleteDialog open={Boolean(pendingBulkDeleteIds.length&&isOwner)} title={t('users.bulkDeleteTitle',{ count:pendingBulkUsers.length })} items={pendingBulkUsers.map(user=>({id:user.id,name:user.displayName,details:user.email}))} description={<p>{t('users.removeEmployeeShort')}</p>} error={deleteError} confirmDisabled={deleteConflict||!pendingBulkUsers.length||pendingBulkUsers.some(user=>user.status!=='disabled'||user.isOwner||user.id===sessionUser?.id)} confirmLabel={t('users.removeEmployees')} cancelLabel={t('users.cancel')} busyLabel={t('users.removingEmployees')} busy={isBulkDeleting} onConfirm={handleBulkDelete} onCancel={()=>{if(!isBulkDeleting) setPendingBulkDeleteIds([])}} />
      <DeleteDialog
        open={Boolean(pendingDelete && canRemoveUser(pendingDelete))}
        title={t('users.deleteAccountTitle')}
        items={pendingDelete ? [{id:pendingDelete.id,name:pendingDelete.displayName,details:pendingDelete.email}] : []}
        description={<p>{t('users.deleteAccountDescription', { name: pendingDelete?.displayName, email: pendingDelete?.email })}</p>}
        error={deleteError}
        confirmDisabled={deleteConflict || !pendingDelete || !canRemoveUser(pendingDelete)}
        confirmLabel={t('users.deleteAccount')}
        cancelLabel={t('users.cancel')}
        busyLabel={t('users.bulkDeleting')}
        busy={Boolean(deletingId)}
        onConfirm={handleConfirmDelete}
        onCancel={()=>{if(!deletingId) setPendingDelete(null)}}
      />
    </div>
  )
}
