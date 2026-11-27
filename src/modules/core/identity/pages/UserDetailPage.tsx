import { fetchEmployeeMfaRequirement, enableEmployeeMfaRequirement, type EmployeeMfaRequirement } from '../services/identityService'
import { useCallback, useContext, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FlashToasts } from '@/components/ui/FlashToasts'
import { Button } from '@/components/ui/Button'
import { IconAlertTriangle, IconCircleCheck, IconClock } from '@/components/icons/Icons'
import { AppShellHeaderContext } from '@/layouts/AppShell'
import { ApiError, apiRequest } from '@/services/httpClient'
import { useAuthStore } from '@/stores/authStore'
import { useCompanyStore } from '@/stores/companyStore'
import { isIdentityProfileComplete, type IdentityUser, type InvitationOptions } from '@/modules/core/identity/types/identity'
import {
  fetchUser, fetchUsers, fetchInvitationOptions, updateUser, type MembershipWithLabels, fetchEntityRoleTemplates, fetchUserMemberPermissions, previewMemberPermissionUpdate, saveMemberPermissionUpdate, type MemberPermissionPreview, type MemberPermissionUpdate, type EntityRoleTemplate, type MemberPermissionAccess,
  fetchGroupEmployeeProfile, updateGroupEmployeeProfile,
  updateCompanyEmployeeAssignment,
  fetchEmployeeEntityAccess, updateEmployeeEntityAccess, type EmployeeEntityAccess,
} from '@/modules/core/identity/services/identityService'
import { useCompanyEntityPermissions } from '../hooks/useCompanyEntityPermissions'
import { fetchEmployeePlacementOrganization, type PlacementCatalog } from '@/modules/core/identity/services/organizationService'
import { EntityAccessPlacement, type AccessPlacementDraft } from '../components/EntityAccessPlacement'
import { MemberPermissionSelection, type PermissionCatalogItem } from '../components/MemberPermissionSelection'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { SelectField } from '@/components/ui/SelectField'
import { EmployeesInfoComponent } from '../components/EmployeesInfoComponent'
import { EmployeeEntityAccessSelection } from '../components/EmployeeEntityAccessSelection'
import './IdentityPage.css'
import './UserDetailPage.css'
import './EmployeeFormDesign.css'

type ProfileSnapshot = {
  email: string
  fullName: string
  phone: string
  departmentId: string
  positionId: string
  companyIds: string[]
  requireMfa: boolean
  canInvite: boolean
}

type SavePart = 'mfa' | 'profile' | 'assignment' | 'permissions' | 'access' | 'invitation'
type SaveReport = { saved: SavePart[]; failed: SavePart[]; pending: SavePart[]; reason: string }

const GROUP_LEVEL_PLACEMENT = 'group-level'
const COMPANY_LEVEL_PLACEMENT = 'company-level'

function companyPlacementDepartments(catalog: PlacementCatalog, executiveLabel: string) {
  return catalog.companyPositions.length
    ? [{ id: COMPANY_LEVEL_PLACEMENT, name: executiveLabel, positions: catalog.companyPositions }, ...catalog.departments]
    : catalog.departments
}

export function UserDetailPage() {
  const { userId = '' } = useParams()
  const companyId = useCompanyStore(state => state.companyId)
  const groupId = useCompanyStore(state => state.selectedGroupId)
  const accessToken = useAuthStore(state => state.accessToken)
  return <UserDetailEditor key={JSON.stringify([userId, companyId, groupId, accessToken])} />
}

function UserDetailEditor() {
  const { t } = useTranslation()
  const { userId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const setShellHeader = useContext(AppShellHeaderContext)
  const sessionUser = useAuthStore(state => state.user)
  const companyId = useCompanyStore(state => state.companyId)
  const groupId = useCompanyStore(state => state.selectedGroupId)
  const accessToken = useAuthStore(state => state.accessToken)
  const backendSession = Boolean(accessToken?.startsWith('backend_'))

  const entityAccess = useCompanyEntityPermissions(companyId || groupId || '')
  const entityId = entityAccess.entityId

  const canReadPermissions = entityAccess.permissions.includes('roles.read') &&
    entityAccess.permissions.includes('identity.employees.read')
  const canEditPermissions = backendSession && sessionUser?.id !== userId && canReadPermissions &&
    entityAccess.permissions.includes('roles.assign')
  const loadGeneration = useRef(0)
  const loadController = useRef<AbortController | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const [user, setUser] = useState<IdentityUser | null>(null)
  const [memberships, setMemberships] = useState<MembershipWithLabels[]>([])
  const [options, setOptions] = useState<InvitationOptions | null>(null)
  const [isOwner, setIsOwner] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const isEditing = searchParams.get('edit') === '1'
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [nameError, setNameError] = useState(false)
  const [emailError, setEmailError] = useState(false)
  const [phone, setPhone] = useState('')
  const [departmentId, setDepartmentId] = useState('')
  const [positionId, setPositionId] = useState('')
  const [placementError, setPlacementError] = useState<string | null>(null)
  const [placementCatalogError, setPlacementCatalogError] = useState<string | null>(null)
  const [placementCatalogLoading, setPlacementCatalogLoading] = useState(false)
  const [accessPlacements, setAccessPlacements] = useState<Record<string, AccessPlacementDraft>>({})
  const [showAccessPlacementErrors, setShowAccessPlacementErrors] = useState(false)
  const [companyIds, setCompanyIds] = useState<string[]>([])
  const [requireMfa, setRequireMfa] = useState(false)
  const [mfaRequirement, setMfaRequirement] = useState<EmployeeMfaRequirement | null>(null)
  const [mfaRequirementError, setMfaRequirementError] = useState(false)
  useEffect(() => {
    if (!backendSession || !entityId || !userId) return
    const controller = new AbortController()
    setMfaRequirement(null); setMfaRequirementError(false)
    fetchEmployeeMfaRequirement(entityId, userId, controller.signal).then(result => {
      if (!controller.signal.aborted) setMfaRequirement(result)
    }).catch(() => { if (!controller.signal.aborted) setMfaRequirementError(true) })
    return () => controller.abort()
  }, [backendSession, entityId, userId])
  const mfaChanged = backendSession && mfaRequirement?.canRequire === true
    && !mfaRequirement.required && !mfaRequirement.policyRequired && requireMfa

  const [canInvite, setCanInvite] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const saveInFlight = useRef(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveReport, setSaveReport] = useState<SaveReport | null>(null)
  const [savedProfile, setSavedProfile] = useState<ProfileSnapshot | null>(null)
  const [employeeAccess, setEmployeeAccess] = useState<EmployeeEntityAccess | null>(null)
  const [selectedEntityIds, setSelectedEntityIds] = useState<string[]>([])
  const [accessLoadError, setAccessLoadError] = useState(false)
  const canManage = isOwner || isAdmin
  const legacyCompanySelection = !backendSession || user?.status === 'invited'
  const profileGroupId = backendSession && !companyId ? groupId : null
  const [groupProfileEditable, setGroupProfileEditable] = useState(false)
  const [groupPlacementDepartments, setGroupPlacementDepartments] = useState<
    { id: string; name: string; positions: { id: string; name: string; levelRank?: number | null }[] }[]
  >([])
  const [companyProfileEditable, setCompanyProfileEditable] = useState(false)
  const selfProfile = sessionUser?.id === userId
  const canEditProfile = Boolean(user) && (profileGroupId ? groupProfileEditable
    : backendSession ? selfProfile || companyProfileEditable : canManage || selfProfile)
  const canEditCompanyAssignment = backendSession && Boolean(companyId) && companyProfileEditable
    && !selfProfile && !user?.isOwner
  const canEditAccess = Boolean(employeeAccess?.items.some(item => item.canUpdate))
  const canEdit = canEditProfile || canEditPermissions || canEditAccess || mfaRequirement?.canRequire === true
  const department = options?.departments.find(item => item.id === departmentId)
  const currentPlacement = memberships.find(item => item.companyId === companyId)
  const departmentInactive = currentPlacement?.organizationId === departmentId && currentPlacement.organizationInactive && !currentPlacement.organizationDeleted
  const positionInactive = currentPlacement?.positionId === positionId && currentPlacement.positionInactive && !currentPlacement.positionDeleted
  const policyMfa = companyIds.some(id => options?.companies.find(company => company.id === id)?.requireMfa)
  const [templates, setTemplates] = useState<EntityRoleTemplate[]>([])
  const [permissionCatalog, setPermissionCatalog] = useState<PermissionCatalogItem[]>([])
  const [membershipId, setMembershipId] = useState('')
  const [permissionPosition, setPermissionPosition] = useState<{ name: string | null; rank: number | null }>({ name: null, rank: null })
  const [templateLink, setTemplateLink] = useState<MemberPermissionAccess['template']>(null)
  const [applyTemplateId, setApplyTemplateId] = useState('')
  const [permissionPreview, setPermissionPreview] = useState<{ update: MemberPermissionUpdate; preview: MemberPermissionPreview }>()
  const applyOpen = Boolean(permissionPreview)
  const [selectedPermissionIds, setSelectedPermissionIds] = useState<string[]>([])
  const [savedPermissionIds, setSavedPermissionIds] = useState<string[]>([])
  const [isPermissionsLoading, setIsPermissionsLoading] = useState(true)
  const [permissionsError, setPermissionsError] = useState<string | null>(null)
  const permissionsChanged = Boolean(applyTemplateId) ||
    selectedPermissionIds.length !== savedPermissionIds.length ||
    selectedPermissionIds.some(id => !savedPermissionIds.includes(id))
  const addedPermissions = selectedPermissionIds.filter(id => !savedPermissionIds.includes(id)).length
  const removedPermissions = savedPermissionIds.filter(id => !selectedPermissionIds.includes(id)).length
  const addedCompanies = companyIds.filter(id => !savedProfile?.companyIds.includes(id)).length
  const removedCompanies = savedProfile?.companyIds.filter(id => !companyIds.includes(id)).length ?? 0
  const companiesChanged = legacyCompanySelection && canManage && (addedCompanies > 0 || removedCompanies > 0)
  const savedEntityIds = employeeAccess?.items.filter(item => item.selected).map(item => item.entityId) ?? []
  const addedEntityIds = selectedEntityIds.filter(id => !savedEntityIds.includes(id))
  const removedEntityIds = savedEntityIds.filter(id => !selectedEntityIds.includes(id))
  const accessChanged = canEditAccess && (addedEntityIds.length > 0 || removedEntityIds.length > 0)
  const inviteChanged = canManage && savedProfile !== null && canInvite !== savedProfile.canInvite
  const profileChanged = canEditProfile && savedProfile !== null && (
    email.trim().toLowerCase() !== savedProfile.email ||
    fullName.trim() !== savedProfile.fullName ||
    phone.trim() !== savedProfile.phone ||
    (!profileGroupId && canManage && (
      (!backendSession && (departmentId !== savedProfile.departmentId || positionId !== savedProfile.positionId)) ||
      (!backendSession && requireMfa !== savedProfile.requireMfa)
    ))
  )
  const groupPlacementChanged = Boolean(profileGroupId && canEditProfile && savedProfile &&
    (departmentId !== savedProfile.departmentId || positionId !== savedProfile.positionId))
  const placementChanged = Boolean(savedProfile && (departmentId !== savedProfile.departmentId || positionId !== savedProfile.positionId))
  const companyPlacementChanged = canEditCompanyAssignment && placementChanged
  const hasChanges = mfaChanged || profileChanged || groupPlacementChanged || companyPlacementChanged || companiesChanged || accessChanged || inviteChanged || (canEditPermissions && permissionsChanged)
  const permissionSaveBlocked =
    canEditPermissions &&
    permissionsChanged &&
    (isPermissionsLoading || !!permissionsError)
  const changesSummary = [
    mfaChanged ? t('users.savePart.mfa') : '',
    canEditPermissions && permissionsChanged ? t('users.memberPermissionChanges', { added: addedPermissions, removed: removedPermissions }) : '',
    companiesChanged ? t('users.editCompanyChanges', { added: addedCompanies, removed: removedCompanies }) : '',
    accessChanged ? t('users.editEntityAccessChanges', { added: addedEntityIds.length, removed: removedEntityIds.length }) : '',
    inviteChanged ? t('users.editInviteChanged') : '',
    profileChanged || companyPlacementChanged || groupPlacementChanged ? t('users.editProfileChanged') : '',
  ].filter(Boolean).join(' · ')

  useEffect(() => {
    const controller = new AbortController()

    setPermissionCatalog([])
    setSelectedPermissionIds([])
    setSavedPermissionIds([])
    setPermissionsError(null)

    if (
      !entityId ||
      !canReadPermissions ||
      !accessToken?.startsWith('backend_') ||
      !userId
    ) {
      setIsPermissionsLoading(false)
      return () => controller.abort()
    }

    async function loadPermissions(selectedEntityId: string) {
      setIsPermissionsLoading(true)

      try {
        const [member, catalog, templates] = await Promise.all([
          fetchUserMemberPermissions(selectedEntityId, userId, controller.signal),
          apiRequest<PermissionCatalogItem[]>(`/api/identity/permissions?entityId=${encodeURIComponent(selectedEntityId)}`, {
            auth: true, cache: 'no-store', signal: controller.signal,
          }),
          fetchEntityRoleTemplates(selectedEntityId, controller.signal),
        ])
        if (controller.signal.aborted) return
        setMembershipId(member.membershipId)
        setPermissionPosition({ name: member.positionName, rank: member.levelRank })
        setTemplateLink(member.access.template)
        setPermissionCatalog(catalog)
        setTemplates(templates)
        setSelectedPermissionIds([...member.access.permissionIds])
        setSavedPermissionIds([...member.access.permissionIds])
      } catch {
        if (controller.signal.aborted) return
        setPermissionsError('users.memberPermissionsLoadFailed')
      } finally {
        if (!controller.signal.aborted) {
          setIsPermissionsLoading(false)
        }
      }
    }

    void loadPermissions(entityId)

    return () => controller.abort()
  }, [entityId, canReadPermissions, accessToken, userId])

  function applyProfileForm(nextUser: IdentityUser, assignments: MembershipWithLabels[], groupPlacement?: { departmentId: string; positionId: string }) {
    setPlacementError(null)
    const companyMembership = assignments.find(item => item.companyId === companyId)
    const nextDepartmentId = groupPlacement?.departmentId ?? (companyMembership
      ? companyMembership.organizationId || (backendSession && companyMembership.positionId ? COMPANY_LEVEL_PLACEMENT : '')
      : nextUser.departmentId || '')
    const nextPositionId = groupPlacement?.positionId ?? (assignments.some(item => item.companyId === companyId) ? assignments.find(item => item.companyId === companyId)?.positionId || '' : nextUser.positionId || '')
    const nextCompanyIds = assignments.map(item => item.companyId).filter((id): id is string => Boolean(id))
    setEmail(nextUser.email)
    setFullName(nextUser.fullName || nextUser.displayName)
    setPhone(nextUser.phone)
    setDepartmentId(nextDepartmentId)
    setPositionId(nextPositionId)
    setCompanyIds(nextCompanyIds)
    setRequireMfa(Boolean(nextUser.requireMfa))
    setCanInvite(Boolean(nextUser.canInvite))
    setSavedProfile({
      email: nextUser.email.trim().toLowerCase(),
      fullName: (nextUser.fullName || nextUser.displayName).trim(),
      phone: nextUser.phone.trim(),
      departmentId: nextDepartmentId,
      positionId: nextPositionId,
      companyIds: nextCompanyIds,
      requireMfa: Boolean(nextUser.requireMfa),
      canInvite: Boolean(nextUser.canInvite),
    })
  }

  const loadUser = useCallback(async () => {
    loadController.current?.abort()
    const controller = new AbortController()
    loadController.current = controller
    const generation = ++loadGeneration.current
    setIsLoading(true)
    setError(null)
    setSaveError(null)
    setSaveReport(null)
    setAccessLoadError(false)
    setPlacementCatalogError(null)
    setIsOwner(Boolean(sessionUser?.isOwner))
    setIsAdmin(Boolean(sessionUser?.canManageUsers))
    try {
      const [accessResult, profileResult, groupProfileResult] = await Promise.allSettled([
        backendSession ? fetchEmployeeEntityAccess(userId, controller.signal) : Promise.resolve(null),
        backendSession && !companyId ? Promise.resolve(null) : Promise.all([
          fetchUser(userId, controller.signal),
          // Company profiles come from the directory API. The mock invitation
          // catalog is only needed by the legacy form.
          backendSession
            ? Promise.resolve<InvitationOptions>({ canInvite: false, companies: [], departments: [], roles: [] })
            : fetchInvitationOptions(controller.signal),
          backendSession ? Promise.resolve({ items: [] as IdentityUser[] }) : fetchUsers(controller.signal),
        ]),
        profileGroupId ? fetchGroupEmployeeProfile(profileGroupId, userId, controller.signal) : Promise.resolve(null),
      ])
      if (controller.signal.aborted || generation !== loadGeneration.current) return
      const loadedAccess = accessResult.status === 'fulfilled' ? accessResult.value : null
      if (loadedAccess && loadedAccess.userId !== userId) throw new Error('Unexpected employee access response')
      setEmployeeAccess(loadedAccess)
      setAccessPlacements({})
      setShowAccessPlacementErrors(false)
      setSelectedEntityIds(loadedAccess?.items.filter(item => item.selected).map(item => item.entityId) ?? [])
      if (profileGroupId && groupProfileResult.status === 'fulfilled' && groupProfileResult.value) {
        const profile = groupProfileResult.value
        setGroupProfileEditable(profile.canEditProfile)
        setUser(profile.user)
        setAccessLoadError(!loadedAccess)
        const placement = profile.placement
        const departmentId = placement.departmentId ?? (placement.positionId ? GROUP_LEVEL_PLACEMENT : '')
        const departments = [...(profile.placementOptions?.departments ?? [])]
          .map(department => ({ ...department, positions: [...department.positions] }))
        if (profile.placementOptions?.groupPositions.length || departmentId === GROUP_LEVEL_PLACEMENT) {
          departments.unshift({ id: GROUP_LEVEL_PLACEMENT, name: t('org.groupLevelPlacement'),
            positions: [...(profile.placementOptions?.groupPositions ?? [])] })
        }
        if (placement.departmentId && !departments.some(item => item.id === placement.departmentId)) {
          departments.push({ id: placement.departmentId, name: placement.departmentName ?? placement.departmentId, positions: [] })
        }
        const selected = departments.find(item => item.id === departmentId)
        if (selected && placement.positionId && !selected.positions.some(item => item.id === placement.positionId)) {
          selected.positions.push({ id: placement.positionId, name: placement.positionName ?? placement.positionId, levelRank: null })
        }
        setGroupPlacementDepartments(departments)
        applyProfileForm(profile.user, [], { departmentId, positionId: placement.positionId ?? '' })
        return
      }
      const loadedProfile = profileResult.status === 'fulfilled' ? profileResult.value : null
      setAccessLoadError(backendSession && !loadedAccess && loadedProfile?.[0].user.status !== 'invited')
      if (!loadedProfile) {
        setUser(null)
        setSavedProfile(null)
        if (!loadedAccess) setError(t('users.errLoadUser'))
        return
      }
      const [result, invitationOptions, directory] = loadedProfile
      if (backendSession && (result.canEditProfile || sessionUser?.isOwner || sessionUser?.canManageUsers)) {
        try {
          const catalog = await fetchEmployeePlacementOrganization(companyId, controller.signal)
          invitationOptions.departments = companyPlacementDepartments(catalog, t('users.executivePlacement'))
        } catch (failure) {
          if (controller.signal.aborted) return
          setPlacementCatalogError(failure instanceof ApiError && failure.status
            ? t('users.placementOptionsHttpError', { status: failure.status }) : t('users.placementLoadFailed'))
          invitationOptions.departments = []
        }
      }
      if (accessToken?.startsWith('backend_')) {
        const currentMembership = result.memberships.find(item => item.companyId === companyId)
        const currentDepartmentId = currentMembership
          ? currentMembership.organizationId || (currentMembership.positionId ? COMPANY_LEVEL_PLACEMENT : '')
          : result.user.departmentId
        const currentPositionId = currentMembership ? currentMembership.positionId : result.user.positionId
        const assignment = result.memberships.find(item => item.organizationId === currentDepartmentId)
        if (currentDepartmentId && !invitationOptions.departments.some(item => item.id === currentDepartmentId)) invitationOptions.departments = [...invitationOptions.departments, { id: currentDepartmentId, name: currentDepartmentId === COMPANY_LEVEL_PLACEMENT ? t('org.companyWidePlacement') : assignment?.organizationName || currentDepartmentId, positions: [] }]
        const currentDepartment = invitationOptions.departments.find(item => item.id === currentDepartmentId)
        if (currentDepartment && currentPositionId && !currentDepartment.positions.some(item => item.id === currentPositionId)) currentDepartment.positions = [...currentDepartment.positions, { id: currentPositionId, name: assignment?.positionName || currentPositionId }]
      }
      if (generation !== loadGeneration.current || useCompanyStore.getState().companyId !== companyId) return
      setUser(result.user)
      setCompanyProfileEditable(result.canEditProfile === true)
      setMemberships(result.memberships)
      setOptions(invitationOptions)
      setIsOwner(Boolean(sessionUser?.isOwner) || directory.items.some(item => item.id === sessionUser?.id && item.isOwner))
      setIsAdmin(Boolean(sessionUser?.canManageUsers) || directory.items.some(item => item.id === sessionUser?.id && item.canManageUsers))
      applyProfileForm(result.user, result.memberships)
    } catch (err) {
      if (!controller.signal.aborted && generation === loadGeneration.current) { setError(err instanceof ApiError ? err.message : t('users.errLoadUser')); setUser(null) }
    } finally { if (generation === loadGeneration.current) setIsLoading(false) }
  }, [userId, sessionUser?.id, sessionUser?.isOwner, sessionUser?.canManageUsers, companyId, profileGroupId, accessToken, backendSession, t])

  async function retryPlacementCatalog() {
    const generation = loadGeneration.current
    setPlacementCatalogLoading(true)
    try {
      const catalog = await fetchEmployeePlacementOrganization(companyId)
      if (generation !== loadGeneration.current) return
      setOptions(current => current && ({ ...current,
        departments: companyPlacementDepartments(catalog, t('users.executivePlacement')) }))
      setPlacementCatalogError(null)
    } catch (failure) {
      if (generation === loadGeneration.current) setPlacementCatalogError(failure instanceof ApiError && failure.status
        ? t('users.placementOptionsHttpError', { status: failure.status }) : t('users.placementLoadFailed'))
    } finally {
      if (generation === loadGeneration.current) setPlacementCatalogLoading(false)
    }
  }
  useEffect(() => { void loadUser(); return () => { loadController.current?.abort(); loadGeneration.current++ } }, [loadUser])
  useEffect(() => {
    setShellHeader({ titleKey: isEditing ? 'users.editUserTitle' : 'users.viewUserTitle', descriptionKey: 'users.profileDescription' })
    return () => setShellHeader(null)
  }, [isEditing, setShellHeader])
  useEffect(() => {
    const footer = document.querySelector<HTMLElement>('.sidebar__footer')
    const page = pageRef.current
    if (!footer || !page) return
    const align = () => {
      const height = window.innerHeight - footer.getBoundingClientRect().top
      page.style.setProperty('--invitation-footer-height', height + 'px')
      const control = footer.querySelector<HTMLElement>('.sidebar__logout')?.getBoundingClientRect()
      if (control) page.style.setProperty('--invitation-footer-offset', (control.top + control.height / 2 - (window.innerHeight - height / 2)) + 'px')
    }
    const observer = new ResizeObserver(align)
    observer.observe(footer)
    window.addEventListener('resize', align)
    align()
    return () => { observer.disconnect(); window.removeEventListener('resize', align) }
  }, [])

  useEffect(() => {
    if (!isEditing || !hasChanges) return
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      if (saveInFlight.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [isEditing, hasChanges])

  async function handleSaveProfile(event?: FormEvent<HTMLFormElement>, confirmed = false) {
    event?.preventDefault()
    const saveProfile = profileChanged || groupPlacementChanged || inviteChanged || companiesChanged
    const savePermissions = canEditPermissions && permissionsChanged
    const nextPosition = (profileGroupId ? groupPlacementDepartments : options?.departments ?? [])
      .flatMap(item => item.positions).find(item => item.id === positionId)
    const nextPermissionPosition = { name: nextPosition?.name ?? null, rank: nextPosition?.levelRank ?? null }
    const invalidEmail = !profileGroupId && (!backendSession || canManage || selfProfile) && saveProfile && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    const invalidName = (profileGroupId ? profileChanged : saveProfile) && !fullName.trim()
    setEmailError(invalidEmail)
    setNameError(invalidName)
    if (invalidEmail || invalidName) return
    if (backendSession && !user?.isOwner && placementChanged) {
      const selected = (profileGroupId ? groupPlacementDepartments : options?.departments ?? [])
        .find(item => item.id === departmentId)?.positions.find(item => item.id === positionId)
      const reason = !positionId ? 'org.positionRequired' : !selected || selected.levelRank == null
        ? 'org.invalidPlacement' : null
      setPlacementError(reason)
      if (reason) {
        document.getElementById('profile-position')?.focus()
        return
      }
    }
    if (accessChanged && addedEntityIds.length) {
      setShowAccessPlacementErrors(true)
      const invalidId = addedEntityIds.find(id => !accessPlacements[id]?.ready || !accessPlacements[id]?.valid)
      if (invalidId) {
        const field = document.getElementById(`access-placement-${invalidId}-position`)
        field?.focus({ preventScroll: true })
        field?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        return
      }
    }
    if (
      !canEdit ||
      !isEditing ||
      !hasChanges ||
      isSaving ||
      saveInFlight.current ||
      permissionSaveBlocked
    ) return

    if (companiesChanged && !companyIds.length) {
      setSaveError(t('users.requiredCompany'))
      return
    }

    if (savePermissions && !confirmed) {
      if (!entityId || !membershipId) return
      saveInFlight.current = true
      setIsSaving(true)
      setSaveError(null)
      try {
        const update = { templateId: applyTemplateId || null, permissionIds: [...selectedPermissionIds] }
        const preview = await previewMemberPermissionUpdate(entityId, membershipId, update)
        setPermissionPreview({ update, preview })
      } catch (failure) {
        setSaveError(failure instanceof Error ? failure.message : t('access.syncPreviewFailed'))
      } finally {
        saveInFlight.current = false
        setIsSaving(false)
      }
      return
    }
    saveInFlight.current = true
    setIsSaving(true)
    setError(null)
    setSaveError(null)
    const profileParts: SavePart[] = []
    if (profileChanged) profileParts.push('profile')
    if (groupPlacementChanged) profileParts.push('assignment')
    if (inviteChanged) profileParts.push('invitation')
    if (companiesChanged) profileParts.push('access')
    if (!backendSession && savePermissions) profileParts.push('permissions')
    const steps = [
      ...(user && (saveProfile || (!backendSession && savePermissions)) ? [{ id: 'profile', parts: profileParts }] : []),
      ...(companyPlacementChanged && user ? [{ id: 'assignment', parts: ['assignment'] as SavePart[] }] : []),
      ...(backendSession && savePermissions ? [{ id: 'permissions', parts: ['permissions'] as SavePart[] }] : []),
      ...(accessChanged ? [{ id: 'access', parts: ['access'] as SavePart[] }] : []),
      ...(mfaChanged ? [{ id: 'mfa', parts: ['mfa'] as SavePart[] }] : []),
    ]
    const completed = new Set<string>()
    let activeStep = ''
    setSaveReport(null)
    let latestVersion = user?.version
    try {
      if (user && (saveProfile || (!backendSession && savePermissions))) {
        activeStep = 'profile'
        const updated = profileGroupId ? await updateGroupEmployeeProfile(profileGroupId, user.id, {
          ...(profileChanged ? { fullName: fullName.trim(), phone: phone.trim() } : {}),
          ...(groupPlacementChanged ? { placement: {
            departmentId: departmentId === GROUP_LEVEL_PLACEMENT ? null : departmentId || null,
            positionId: positionId || null,
          } } : {}),
          version: user.version,
        }) : await updateUser(user.id, {
          version: user.version,
          ...(!backendSession && savePermissions ? { roleIds: [...selectedPermissionIds] } : {}),
          ...(profileChanged ? {
            ...(!backendSession || canManage || selfProfile ? { email: email.trim() } : {}),
            fullName: fullName.trim(), displayName: fullName.trim(), phone: phone.trim(),
          } : {}),
          ...(canManage && profileChanged ? { ...(!backendSession ? { requireMfa } : {}),
            ...(!backendSession ? { departmentId, positionId } : {}),
          } : {}),
          ...(inviteChanged ? { canInvite } : {}),
          ...(companiesChanged ? {
            assignments: companyIds.map(id => {
              const existing = memberships.find(item => item.companyId === id)
              return { companyId: id, organizationId: existing?.organizationId ?? '',
                positionId: existing?.positionId ?? '', roleIds: existing?.roleIds ?? [] }
            }),
          } : {}),
        }, backendSession ? companyId : undefined)
        completed.add('profile')
        latestVersion = updated.version
        setUser(updated)
        if (groupPlacementChanged) setPermissionPosition(nextPermissionPosition)
        setSavedProfile(current => current && ({ ...current, email: updated.email.trim().toLowerCase(),
          fullName: (updated.fullName || updated.displayName).trim(), phone: updated.phone.trim(),
          ...(profileChanged && canManage && !backendSession ? { requireMfa: Boolean(updated.requireMfa) } : {}),
          ...(inviteChanged ? { canInvite: Boolean(updated.canInvite) } : {}),
          ...(groupPlacementChanged || (!backendSession && profileChanged) ? { departmentId, positionId } : {}),
          ...(companiesChanged ? { companyIds: [...companyIds] } : {}),
        }))
        if (profileChanged) {
          setEmail(updated.email)
          setFullName(updated.fullName || updated.displayName)
          setPhone(updated.phone)
          if (canManage && !backendSession) setRequireMfa(Boolean(updated.requireMfa))
        }
        if (inviteChanged) setCanInvite(Boolean(updated.canInvite))
        if (sessionUser?.id === updated.id) useAuthStore.getState().setUser({ ...sessionUser, email: updated.email, name: updated.displayName, mfaEnabled: updated.mfaEnabled, profileComplete: isIdentityProfileComplete(updated), isOwner: updated.isOwner, canManageUsers: updated.canManageUsers })
        if (!backendSession && savePermissions) setSavedPermissionIds([...selectedPermissionIds])
      }
      if (companyPlacementChanged && user) {
        activeStep = 'assignment'
        const updated = await updateCompanyEmployeeAssignment(user.id, companyId, {
          version: latestVersion,
          departmentId: departmentId === COMPANY_LEVEL_PLACEMENT ? '' : departmentId,
          positionId,
        })
        completed.add('assignment')
        latestVersion = updated.version
        setUser(updated)
        setPermissionPosition(nextPermissionPosition)
        setSavedProfile(current => current && ({ ...current, departmentId, positionId }))
        setMemberships(current => current.map(item => item.companyId === companyId ? {
          ...item, organizationId: departmentId === COMPANY_LEVEL_PLACEMENT ? null : departmentId,
          positionId, organizationName: department?.name ?? null,
          positionName: department?.positions.find(position => position.id === positionId)?.name ?? null,
          organizationDeleted: false, positionDeleted: false, organizationInactive: false, positionInactive: false,
        } : item))
      }
      if (backendSession && savePermissions) {
        activeStep = 'permissions'
        if (!entityId || !membershipId) throw new Error(t('users.memberPermissionsLoadFailed'))
        if (!permissionPreview) throw new Error(t('access.syncPreviewExpired'))
        await saveMemberPermissionUpdate(entityId, membershipId, permissionPreview.update, permissionPreview.preview)
        completed.add('permissions')
        if (applyTemplateId) setTemplateLink({ id: applyTemplateId,
          name: templates.find(template => template.id === applyTemplateId)?.name ?? applyTemplateId })
        setPermissionPreview(undefined)
        setApplyTemplateId('')
        setSavedPermissionIds([...selectedPermissionIds])
      }
      if (accessChanged) {
        activeStep = 'access'
        await updateEmployeeEntityAccess(userId, addedEntityIds, removedEntityIds,
          addedEntityIds.map(entityId => ({ entityId, departmentId: accessPlacements[entityId].departmentId || null,
            positionId: accessPlacements[entityId].positionId || null })))
        completed.add('access')
        setEmployeeAccess(current => current && ({
          ...current,
          items: current.items.map(item => ({ ...item, selected: selectedEntityIds.includes(item.entityId) })),
        }))
      }
      if (mfaChanged && entityId) {
        activeStep = 'mfa'
        const requirement = await enableEmployeeMfaRequirement(entityId, userId)
        setMfaRequirement(requirement); setRequireMfa(true)
        completed.add('mfa')
      }
      navigate('/system/core/employees', { state: { profileSaved: true } })
    } catch (err) {
      const reason = err instanceof Error ? err.message : t('users.errSaveProfile')
      const translatedReason = /^(org|users)\./.test(reason) ? t(reason) : reason
      const report = {
        reason: translatedReason,
        saved: steps.filter(step => completed.has(step.id)).flatMap(step => step.parts),
        failed: steps.filter(step => step.id === activeStep && !completed.has(step.id)).flatMap(step => step.parts),
        pending: steps.filter(step => step.id !== activeStep && !completed.has(step.id)).flatMap(step => step.parts),
      }
      setSaveReport(report)
      const failure = completed.size ? t('users.partialSaveError', { message: translatedReason }) : translatedReason
      setError(failure)
      setSaveError(failure)
      setPermissionPreview(undefined)
    }
    finally { saveInFlight.current = false; setIsSaving(false) }
  }

  return <div ref={pageRef} className={`identity-page identity-users-page identity-users-page--inviting identity-user-detail-page${!isEditing ? ' identity-user-detail-page--view' : ''}`}>
    <ConfirmDialog open={Boolean(permissionPreview)}
      variant="info"
      title={t('users.memberReviewChanges')}
      busy={isSaving}
      error={saveError}
      confirmLabel={t('access.save')}
      cancelLabel={t('access.syncBack')}
      confirmDisabled={Boolean(permissionPreview?.preview.change.reason)}
      onCancel={() => setPermissionPreview(undefined)}
      onConfirm={() => handleSaveProfile(undefined, true)}
      description={permissionPreview && <div>
        <p>{applyTemplateId ? t('users.memberPendingTemplate', {
          name: templates.find(template => template.id === applyTemplateId)?.name ?? applyTemplateId,
        }) : t('users.memberTemplate', { name: templateLink?.name ?? t('access.assignmentNoTemplate') })}</p>
        <p>{t('access.syncAdded', { permissions: permissionPreview.preview.change.added.map(id =>
          permissionCatalog.find(item => item.id === id)?.permissionName ?? id).join(', ') || '—' })}</p>
        <p>{t('access.syncRemoved', { permissions: permissionPreview.preview.change.removed.map(id =>
          permissionCatalog.find(item => item.id === id)?.permissionName ?? id).join(', ') || '—' })}</p>
        {permissionPreview.preview.change.reason && <p role="alert">{t('access.syncReason.' + permissionPreview.preview.change.reason.split(':')[0], {
          defaultValue: permissionPreview.preview.change.reason,
          permission: permissionCatalog.find(item => item.id === permissionPreview.preview.change.reason?.split(':')[1])?.permissionName ?? '',
        })}</p>}
      </div>}
    />
    <FlashToasts error={error} message={message} onClearError={() => setError(null)} onClearMessage={() => setMessage(null)} />
    {isLoading ? <div className="identity-invite identity-invite--page identity-profile-skeleton" role="status" aria-label={t('users.loading')} aria-busy="true">
      <div className="identity-invite-content" aria-hidden="true"><div className="identity-invite-sections">
        <section className="identity-panel"><div className="identity-profile-skeleton__heading" /><div className="identity-invite-fields">{[0, 1, 2, 3, 4].map(index => <div className="identity-profile-skeleton__field" key={index}><span /><div /></div>)}</div></section>
        <section className="identity-panel"><div className="identity-profile-skeleton__heading" /><div className="identity-profile-skeleton__hint" /><div className="identity-company-buttons">{[0, 1, 2].map(index => <div className="identity-profile-skeleton__company" key={index} />)}</div></section>
      </div></div><footer className="identity-invite-page-footer" aria-hidden="true"><div className="identity-profile-skeleton__button" /></footer>
    </div> : !user && !employeeAccess ? <Button variant="secondary" onClick={() => navigate('/system/core/employees')}>{t('users.backToUsers')}</Button> :
      <form className="identity-invite identity-invite--page" noValidate onSubmit={event => void handleSaveProfile(event)}>
        <div className="identity-invite-content">
          {saveReport && <section id="profile-save-results" className="identity-panel user-save-report" aria-live="polite" aria-labelledby="profile-save-results-title">
            <header className="user-save-report__header">
              <span className="user-save-report__symbol"><IconAlertTriangle /></span>
              <div><h3 id="profile-save-results-title">{t('users.saveResults')}</h3>
                <p>{t('users.saveRetryHint')}</p></div>
            </header>
            <div className="user-save-report__items">
              {(['saved', 'failed', 'pending'] as const).map(status => {
                if (!saveReport[status].length) return null
                const StatusIcon = status === 'saved' ? IconCircleCheck : status === 'failed' ? IconAlertTriangle : IconClock
                return <div key={status} className={`user-save-report__item user-save-report__item--${status}`}>
                  <div className="user-save-report__status"><StatusIcon /><span>{t(`users.saveResult.${status}`)}</span></div>
                  <p>{saveReport[status].map(part => t(`users.savePart.${part}`)).join(' · ')}</p>
                  {status === 'failed' && <small>{saveReport.reason}</small>}
                </div>
              })}
            </div>
            {[...saveReport.failed, ...saveReport.pending].includes('permissions') &&
              <p className="user-save-report__hint">{t('users.savePreviewRetryHint')}</p>}
          </section>}
          {user && isEditing && !canEditProfile && (
            <p className="identity-directory-muted" role="status">{t('users.profileEditDenied')}</p>
          )}
          {user && <fieldset className="identity-invite-sections" disabled={!isEditing || isSaving}>
            <EmployeesInfoComponent
              idPrefix="profile"
              email={email}
              fullName={fullName}
              phone={phone}
              departmentId={departmentId}
              positionId={positionId}
              requiredPlacement={backendSession && !user.isOwner}
              positionError={placementError ? t(placementError) : undefined}
              departments={profileGroupId ? groupPlacementDepartments : options?.departments ?? []}
              companies={legacyCompanySelection ? options?.companies ?? [] : undefined}
              selectedCompanyIds={companyIds}
              companySelectionMode="profile"
              companyHintKey={isEditing && canManage ? 'users.editCompanySelectionHint' : 'users.viewCompanySelectionHint'}
              companyError={legacyCompanySelection && isEditing && canManage && !companyIds.length ? t('users.requiredCompany') : undefined}
              canInviteValue={canInvite}
              showCanInvite={canManage && !profileGroupId}
              companyDisabled={!canEditProfile || !canManage || isSaving || !isEditing}
              disabled={!canEditProfile || isSaving || !isEditing}
              emailDisabled={!canEditProfile || Boolean(profileGroupId) || (backendSession && !canManage && !selfProfile) || isSaving || !isEditing}
              onToggleCompany={id => setCompanyIds(current => current.includes(id) ? current.filter(companyId => companyId !== id) : [...current, id])}
              onCanInviteChange={setCanInvite}
              emailError={emailError ? t('users.invalidWorkEmail') : undefined}
              nameError={nameError ? t('users.requiredFullName') : undefined}
              departmentDisabled={!canEditProfile || (profileGroupId ? !canEditProfile : backendSession ? !canEditCompanyAssignment : !canManage) || Boolean(placementCatalogError) || placementCatalogLoading}
              positionDisabled={!canEditProfile || (profileGroupId ? !canEditProfile : backendSession ? !canEditCompanyAssignment : !canManage) || Boolean(placementCatalogError) || placementCatalogLoading}
              phoneDisplay={phone && !canEditProfile ? '••••••••' : undefined}
              departmentInactive={departmentInactive}
              positionInactive={positionInactive}
              departmentHint={memberships.some(item => item.organizationId === departmentId && item.organizationDeleted) ? t('users.removedDepartment') : undefined}
              positionHint={memberships.some(item => item.positionId === positionId && item.positionDeleted) ? t('users.removedPosition') : undefined}
              departmentTitle={department?.name}
              positionTitle={department?.positions.find(item => item.id === positionId)?.name}
              onEmailChange={value => { setEmail(value); setEmailError(false) }}
              onNameChange={value => { setFullName(value); setNameError(false) }}
              onPhoneChange={setPhone}
              onDepartmentChange={id => { setDepartmentId(id); setPlacementError(null); setPositionId('') }}
              onPositionChange={id => { setPositionId(id); setPlacementError(null) }}
            >
              {placementCatalogError && isEditing && <p role="alert" className="identity-field-error">
                {placementCatalogError}{' '}
                <Button variant="ghost" disabled={isSaving || placementCatalogLoading} onClick={() => void retryPlacementCatalog()}>
                  {t('access.assignmentRetry')}
                </Button>
              </p>}
              {!backendSession && canManage && !profileGroupId ? <>
                <label className="identity-invite-switch"><input type="checkbox" role="switch" checked={requireMfa || policyMfa} disabled={policyMfa || !canEditProfile} onChange={event => setRequireMfa(event.target.checked)} />{t('users.actionRequireMfa')}</label>
                {policyMfa ? <p className="identity-directory-muted">{t('users.companyPolicyMfa')}</p> : null}
                <p className="identity-directory-muted">{t('users.profileMfaHint')}</p>
              </> : null}
          {backendSession && user && user.status !== 'invited' && <div className="user-mfa-requirement">
            <label className="identity-invite-switch"><input type="checkbox" role="switch"
              checked={Boolean(requireMfa || mfaRequirement?.required || mfaRequirement?.policyRequired || user.isOwner)}
              disabled={!isEditing || isSaving || !mfaRequirement?.canRequire || mfaRequirement.required || mfaRequirement.policyRequired || user.isOwner}
              onChange={event => setRequireMfa(event.target.checked)} />{t('users.actionRequireMfa')}</label>
            <p className="identity-directory-muted">{t(mfaRequirementError ? 'users.mfaRequirementLoadFailed'
              : user.isOwner ? 'users.ownerMfaRequired'
              : !mfaRequirement ? 'users.mfaRequirementLoading'
              : mfaRequirement.policyRequired ? 'users.companyPolicyMfa'
              : mfaRequirement?.required ? 'users.mfaCannotDisable'
              : !mfaRequirement?.canRequire ? 'users.mfaRequireDenied' : 'users.profileMfaHint')}</p>
          </div>}
            </EmployeesInfoComponent>
          </fieldset>}
          {!user && employeeAccess && <p className="identity-directory-muted">{t('users.entityAccessProfileUnavailable')}</p>}
          {employeeAccess && <EmployeeEntityAccessSelection
            items={employeeAccess.items}
            selectedIds={selectedEntityIds}
            disabled={!isEditing || isSaving}
            onToggle={id => {
              if (!isEditing || isSaving || !employeeAccess.items.find(item => item.entityId === id)?.canUpdate) return
              setSelectedEntityIds(current => current.includes(id)
                ? current.filter(value => value !== id) : [...current, id])
            }}
          />}
          {addedEntityIds.map(entityId => <EntityAccessPlacement key={entityId} entityId={entityId}
            name={employeeAccess?.items.find(item => item.entityId === entityId)?.name ?? entityId}
            value={accessPlacements[entityId]} disabled={!isEditing || isSaving} showErrors={showAccessPlacementErrors}
            onChange={value => setAccessPlacements(current => ({ ...current, [entityId]: value }))} />)}
          {accessLoadError && <div role="alert">
            <p>{t('users.entityAccessLoadFailed')}</p>
            <Button variant="secondary" disabled={isSaving} onClick={() => void loadUser()}>{t('users.entityAccessRetry')}</Button>
          </div>}
          {entityAccess.error ? (
            <p role="alert">
              {t('users.rolesLoadFailed')}
            </p>
          ) : null}
          {canReadPermissions && backendSession ? (
            <section className="identity-panel user-access-roles" aria-busy={isPermissionsLoading}>
              <h3>{t('users.memberPermissionsTitle')}</h3>
              {!isPermissionsLoading && !permissionsError && <p className="identity-directory-muted">
                {permissionPosition.name ?? t('users.memberNoPosition')} · {permissionPosition.rank == null ? t('access.levelUnset') : `L${permissionPosition.rank}`}
              </p>}
              {isPermissionsLoading ? <p role="status">{t('access.loading')}</p> : permissionsError ? (
                <p role="alert">{t(permissionsError)}</p>
              ) : <>
                <p>{applyTemplateId ? t('users.memberPendingTemplate', { name: templates.find(template => template.id === applyTemplateId)?.name ?? applyTemplateId }) : t('users.memberTemplate', { name: templateLink?.name ?? t('access.assignmentNoTemplate') })}</p>
                {isEditing && canEditPermissions && !user?.isOwner && (
                  <div className="user-access-roles__template">
                    <SelectField id="member-role-template" label={t('users.memberApplyTemplate')} value={applyTemplateId}
                      disabled={isSaving || applyOpen}
                      onChange={templateId => {
                        setApplyTemplateId(templateId)
                        const template = templates.find(item => item.id === templateId)
                        setSelectedPermissionIds(template ? [...template.permissionIds] : [...savedPermissionIds])
                      }}
                      options={[{ value: '', label: t('users.memberTemplatePlaceholder') }, ...templates.filter(template => template.status === 'enabled').map(template => ({
                        value: template.id, label: template.name,
                      }))]} />
                    <Button variant="ghost" disabled={isSaving || applyOpen || !permissionsChanged}
                      onClick={() => {
                        setApplyTemplateId('')
                        setSelectedPermissionIds([...savedPermissionIds])
                      }}>{t('access.discard')}</Button>
                  </div>
                )}
                <MemberPermissionSelection catalog={permissionCatalog} selectedIds={selectedPermissionIds}
                  disabled={!isEditing || !canEditPermissions || Boolean(user?.isOwner) || isSaving || applyOpen}
                  onChange={setSelectedPermissionIds} />

              </>}
            </section>
          ) : null}

        </div>
        <footer className="identity-invite-page-footer user-edit-footer">
          {isEditing && canEdit && <div className="user-edit-footer__summary" aria-live="polite" aria-atomic="true">
            <strong>{t(isSaving ? 'users.editSavingAll' : hasChanges ? 'users.editPendingChanges' : 'users.editNoChanges')}</strong>
            {changesSummary && <span>{changesSummary}</span>}
            {saveError && (saveReport ? <button type="button" className="user-save-report__link"
              onClick={() => document.getElementById('profile-save-results')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
              {t('users.saveReviewResults')}
            </button> : <span className="user-edit-footer__error" role="alert">{saveError}</span>)}
          </div>}
          <div className="user-edit-footer__actions">
            {isEditing && canEdit ? <>
              <Button variant="secondary" disabled={isSaving} onClick={() => navigate('/system/core/employees')}>{t('users.cancel')}</Button>
              <Button type="submit" aria-busy={isSaving} disabled={isSaving || !hasChanges || (companiesChanged && !companyIds.length) || permissionSaveBlocked}>
                {isSaving && <span className="user-edit-footer__spinner" aria-hidden="true" />}
                {t(isSaving ? 'users.saving' : 'users.saveChanges')}
              </Button>
            </> : <Button variant="secondary" onClick={() => navigate('/system/core/employees')}>{t('users.backToUsers')}</Button>}
          </div>
        </footer>
      </form>}
  </div>
}
