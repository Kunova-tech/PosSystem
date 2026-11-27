import { SearchField } from '@/components/ui/SearchField'
import { DeleteDialog } from '@/components/ui/DeleteDialog'
import { DataTable } from '@/components/ui/DataTable'
import { organizationLevelKeys } from '../services/organizationLevels'
import { useContext, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { FlashToasts } from '@/components/ui/FlashToasts'
import { TablePanel } from '@/components/ui/TablePanel'
import { TablePagination } from '@/components/ui/TablePagination'
import { TableToolbar } from '@/components/ui/TableToolbar'
import { Button } from '@/components/ui/Button'
import { GlassButton } from '@/components/ui/GlassButton'
import { RowMenu } from '@/components/ui/RowMenu'
import { IconButton } from '@/components/ui/IconButton'
import { IconPencil, IconTrash } from '@/components/icons/Icons'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { FormField } from '@/components/ui/FormField'
import { TextField } from '@/components/ui/TextField'
import { TagInput } from '@/components/ui/TagInput'
import { SelectField } from '@/components/ui/SelectField'
import { TableHeaderWithFilterComponent } from '@/components/ui/TableHeaderWithFilterComponent'
import { IconBuilding, IconUsers } from '@/components/navigation/SidebarIcons'
import { AppShellHeaderContext } from '@/layouts/AppShell'
import { ApiError } from '@/services/httpClient'
import { useCompanyStore } from '@/stores/companyStore'
import { useAuthStore } from '@/stores/authStore'
import type { DatabaseDepartment as OrganizationNode, DatabasePosition as PositionRecord } from '@/modules/core/identity/services/organizationService'
import { emptyOrganizationCapabilities, fetchOrganizationStructure, fetchGroupOrganizationStructure, fetchGroupRemovalImpact, deleteGroupOrganizationItem, createOrganizationBatch, fetchDepartmentRemovalImpact, removeDepartmentWithEmployees, updateOrganization, deletePosition, deletePositions, updatePosition } from '@/modules/core/identity/services/organizationService'
import './IdentityPage.css'
import { DepartmentRemovalEmployees, type EmployeeRemovalPlan } from './DepartmentRemovalEmployees'
import { fetchDepartmentDeactivationImpact, deactivateDepartmentWithEmployees } from '../services/organizationService'
import './OrganizationPage.css'
import '@/layouts/TopTabs.css'
import { OrganizationPositionTree } from './OrganizationPositionTree'
import { OrganizationTreeSkeleton } from './OrganizationTreeSkeleton'
import { OrganizationTicks } from './OrganizationTicks'
import './UsersDirectoryDesign.css'

type PositionSortKey = 'name' | 'department' | 'level' | 'employees' | 'status'
type OrganizationViewTab = 'departments' | 'positions'

type Editor = { kind:'department' | 'position'; organizationId?:string; parentId?:string; item?:OrganizationNode | PositionRecord }
type Draft = { id:number; name:string; status:OrganizationNode['status']; managedIds:string[]; positionId?:string }



export function OrganizationPage() {
  const companyId = useCompanyStore(state => state.companyId)
  const groupId = useCompanyStore(state => state.selectedGroupId)
  const token = useAuthStore(state => state.accessToken)
  return <OrganizationDirectory key={JSON.stringify([companyId, groupId, token])} />
}

function OrganizationDirectory() {
  const { t, i18n } = useTranslation()
  const setShellHeader=useContext(AppShellHeaderContext)
  const companyId=useCompanyStore(state => state.companyId)
  const companies=useCompanyStore(state => state.companies)
  const sessionUser=useAuthStore(state => state.user)
  const accessToken=useAuthStore(state => state.accessToken)
  const group = useCompanyStore(state => state.groups.find(item => item.id === state.selectedGroupId))
  const activeGroup = companyId ? undefined : group
  const activeGroupId = activeGroup?.id
  const [databaseCompanyId,setDatabaseCompanyId]=useState('')
  const [capabilities,setCapabilities]=useState(emptyOrganizationCapabilities)
  const [items,setItems]=useState<OrganizationNode[]>([])
  const [positions,setPositions]=useState<PositionRecord[]>([])
  const [positionRank,setPositionRank]=useState(6)
  const [reportsTo,setReportsTo]=useState('')
  const [{active:tab,previous:previousTab},setViewTabState]=useState<{active:OrganizationViewTab;previous:OrganizationViewTab}>({active:'departments',previous:'departments'})
  const viewTabsRef=useRef<HTMLDivElement>(null)
  function setTab(next:OrganizationViewTab) {
    setViewTabState(current=>current.active===next ? current : {active:next,previous:current.active})
  }
  const [search,setSearch]=useState('')
  const [departmentFilter,setDepartmentFilter]=useState('all')
  const [levelFilter,setLevelFilter]=useState('all')
  const [statusFilter,setStatusFilter]=useState('active')
  const [positionSort,setPositionSort]=useState<{ key:PositionSortKey; descending:boolean }>({ key:'name',descending:false })
  const [positionLevel,setPositionLevel]=useState<NonNullable<PositionRecord['level']>>('staff')
  const [pageSize,setPageSize]=useState(0)
  const [autoPageSize,setAutoPageSize]=useState(10)
  const autoFitRowMeasurement=useRef({ width:0,height:0 })
  const [page,setPage]=useState(1)
  const tableRef=useRef<HTMLDivElement>(null)
  const selectAllPositionsRef=useRef<HTMLInputElement>(null)
  const [pendingDelete,setPendingDelete]=useState<{ kind:Editor['kind']; item:OrganizationNode | PositionRecord }|null>(null)
  const [selectedPositionIds,setSelectedPositionIds]=useState<string[]>([])
  const [pendingBulkDeleteIds,setPendingBulkDeleteIds]=useState<string[]>([])
  const [isDeleting,setIsDeleting]=useState(false)
  const [removalImpact,setRemovalImpact]=useState<Awaited<ReturnType<typeof fetchDepartmentRemovalImpact>>|null>(null)
  const [impactLoading,setImpactLoading]=useState(false)
  const [removalMode,setRemovalMode]=useState<'retain'|'reassign'>('retain')
  const [employeeRemovalPlans,setEmployeeRemovalPlans]=useState<Record<string,EmployeeRemovalPlan>>({})
  useEffect(()=>{
    setRemovalImpact(null);setEmployeeRemovalPlans({});setRemovalMode('retain')
    if(pendingDelete?.kind!=='department') {setImpactLoading(false);return}
    const controller=new AbortController()
    setImpactLoading(true)
    fetchDepartmentRemovalImpact(pendingDelete.item as OrganizationNode,controller.signal,activeGroupId).then(result=>{
      if(controller.signal.aborted)return
      setRemovalImpact(result);setRemovalMode(result.employeeCount&&result.canReassign ? 'reassign' : 'retain')
    }).catch(err=>{if(!controller.signal.aborted)setDeleteError(err instanceof ApiError ? err.message : t('org.errLoadOrganizations'))})
      .finally(()=>{if(!controller.signal.aborted)setImpactLoading(false)})
    return()=>controller.abort()
  },[pendingDelete?.item.id,companyId,activeGroupId])

  const [groupImpact, setGroupImpact] = useState<Awaited<ReturnType<typeof fetchGroupRemovalImpact>>[] | null>(null)
  useEffect(() => {
    setGroupImpact(null)
    if (!activeGroupId || pendingDelete?.kind === 'department' || (!pendingDelete && !pendingBulkDeleteIds.length)) return
    const controller = new AbortController()
    const targets = pendingDelete ? [{ id: pendingDelete.item.id, kind: pendingDelete.kind }]
      : pendingBulkDeleteIds.map(id => ({ id, kind: 'position' as const }))
    void Promise.all(targets.map(target => fetchGroupRemovalImpact(activeGroupId, target.kind, target.id, controller.signal)))
      .then(result => { if (!controller.signal.aborted) setGroupImpact(result) })
      .catch(error => { if (!controller.signal.aborted) setDeleteError(error instanceof Error ? error.message : t('org.errLoadOrganizations')) })
    return () => controller.abort()
  }, [activeGroupId, pendingDelete, pendingBulkDeleteIds, t])
  const groupDeleteBlocked = Boolean(activeGroupId && pendingDelete?.kind !== 'department' && (!groupImpact || groupImpact.some(impact =>
    !impact.inactive || impact.departments > 0 || impact.positions > 0 || impact.employees > 0)))
  const groupImpactSummary = groupImpact?.reduce((total, item) => ({
    departments: total.departments + item.departments, positions: total.positions + item.positions,
    employees: total.employees + item.employees,
  }), { departments: 0, positions: 0, employees: 0 })

  const [editor,setEditor]=useState<Editor|null>(null)
  const [pendingDeactivate,setPendingDeactivate]=useState<{ department:OrganizationNode; source:'toggle' | 'editor' }|null>(null)
  const [deactivationImpact,setDeactivationImpact]=useState<Awaited<ReturnType<typeof fetchDepartmentDeactivationImpact>>|null>(null)
  const [deactivationLoading,setDeactivationLoading]=useState(false)
  const [deactivationError,setDeactivationError]=useState<string|null>(null)
  const [deactivationPlans,setDeactivationPlans]=useState<Record<string,EmployeeRemovalPlan>>({})
  const [deactivationRetry,setDeactivationRetry]=useState(0)
  useEffect(()=>{
    setDeactivationImpact(null);setDeactivationPlans({});setDeactivationError(null)
    if(!pendingDeactivate){setDeactivationLoading(false);return}
    const controller=new AbortController()
    setDeactivationLoading(true)
    fetchDepartmentDeactivationImpact(pendingDeactivate.department,controller.signal,activeGroupId).then(result=>{
      if(!controller.signal.aborted)setDeactivationImpact(result)
    }).catch(failure=>{if(!controller.signal.aborted)setDeactivationError(failure instanceof Error ? failure.message : t('org.errLoadOrganizations'))})
      .finally(()=>{if(!controller.signal.aborted)setDeactivationLoading(false)})
    return()=>controller.abort()
  },[pendingDeactivate?.department.id,companyId,activeGroupId,deactivationRetry,t])
  const [drafts,setDrafts]=useState<Draft[]>([])
  const [inputName,setInputName]=useState('')
  const [nameError,setNameError]=useState<string|null>(null)
  const [pendingManagedIds,setPendingManagedIds]=useState<string[]>([])
  const draftId=useRef(0)
  const [placement,setPlacement]=useState('')
  const [managerId,setManagerId]=useState('')
  const [departmentPlacementTab,setDepartmentPlacementTab]=useState<'parent'|'manager'>('parent')
  const [error,setError]=useState<string|null>(null)
  const [loadError,setLoadError]=useState<{ message:string; retryable:boolean }|null>(null)
  const [reloadKey,setReloadKey]=useState(0)
  const [refreshError,setRefreshError]=useState<string|null>(null)
  const [isRefreshing,setIsRefreshing]=useState(false)
  const batchRequestRef=useRef<{ requestId:string; fingerprint:string }|null>(null)
  const managedDepartmentVersionsRef=useRef<Record<string,number>>({})
  const [deleteError,setDeleteError]=useState<string|null>(null)
  const [deleteConflict,setDeleteConflict]=useState(false)
  useEffect(()=>setDeleteConflict(false),[pendingDelete?.item.id,pendingBulkDeleteIds])
  const [updatingStatusId,setUpdatingStatusId]=useState<string|null>(null)
  const [editorError,setEditorError]=useState<string|null>(null)
  const [successMessage,setSuccessMessage]=useState('')
  const [isLoading,setIsLoading]=useState(true)
  const [isSubmitting,setIsSubmitting]=useState(false)
  const submittingRef=useRef(false)
  const createDialogRef=useRef<HTMLDialogElement>(null)
  const company = companies.find(item => item.value === companyId)
  const isCurrentScope = () => {
    const current = useCompanyStore.getState()
    return current.companyId === companyId
      && (companyId || current.selectedGroupId === activeGroupId)
      && useAuthStore.getState().accessToken === accessToken
  }
  const scopeName = company?.label ?? activeGroup?.name
  const ready=Boolean(!isLoading&&!loadError&&(company||activeGroup)&&capabilities.canRead)
  const canCreate=ready&&capabilities.canCreate
  const canUpdate=ready&&capabilities.canUpdate
  const canDelete=ready&&capabilities.canDelete
  const canShowActions=canUpdate||canDelete
  const canSaveEditor=Boolean(editor&&(editor.item ? canUpdate : canCreate))
  const isEditorOpen=Boolean(editor&&canSaveEditor&&!pendingDeactivate)
  const departments=items.filter(item => item.type==='department')
  const departmentIds=new Set(departments.map(item => item.id))
  const roots=departments.filter(item => !item.parentId||!departmentIds.has(item.parentId))
  const leaders=positions.filter(item => !item.organizationId||!departmentIds.has(item.organizationId))
  const query=search.trim().toLocaleLowerCase()
  const busy=isSubmitting||isDeleting||isRefreshing||Boolean(refreshError)
  const totalToAdd=drafts.length+(!editor?.item&&inputName.trim() ? 1 : 0)
  const editorRows=!editor?.item&&editor?.kind==='position'&&inputName.trim() ? [...drafts,{ id:-1,name:inputName.trim(),status:'active' as const,managedIds:pendingManagedIds }] : drafts

  useEffect(() => {
    if (!isEditorOpen) return
    const previous=document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog=createDialogRef.current
    dialog?.showModal()
    return () => { dialog?.close(); previous?.focus() }
  },[isEditorOpen])

  useLayoutEffect(() => {
    setShellHeader({ titleKey:'org.organization.title',titleAside:scopeName ? <span className="organization-company-badge"><IconBuilding aria-hidden="true" /><span>{scopeName}</span></span> : undefined })
    return () => setShellHeader(null)
  },[scopeName,setShellHeader])

  useEffect(() => {
    let current=true
    const controller=new AbortController()
    batchRequestRef.current=null; setRefreshError(null); setIsRefreshing(false); setEditor(null); setPendingDelete(null); setPendingDeactivate(null); setItems([]); setPositions([]); setDatabaseCompanyId(''); setCapabilities(emptyOrganizationCapabilities); setError(null); setLoadError(null); setDeleteError(null); setSuccessMessage('')
    if (!company && !activeGroup) { setIsLoading(false); return }
    setIsLoading(true)
    const structure = activeGroup
      ? fetchGroupOrganizationStructure(activeGroup.id, controller.signal)
      : fetchOrganizationStructure(companyId, controller.signal)
    void structure.then(result => {
      if (!current) return
      setItems(result.departments)
      setPositions(result.positions)
      setDatabaseCompanyId('companyId' in result && typeof result.companyId === 'string' ? result.companyId : '')
      setCapabilities(result)
    }).catch(err => {
      if (!current) return
      const status=err instanceof ApiError ? err.status : undefined
      setLoadError({ message:status===401 ? t('org.sessionExpired') : status===403 ? t('org.permissionDenied') : err instanceof ApiError ? err.message : t('org.errLoadOrganizations'),retryable:status!==401&&status!==403 })
    }).finally(() => { if (current) setIsLoading(false) })
    return () => { current=false;controller.abort() }
  },[companyId,company,activeGroup,sessionUser?.id,accessToken,t,reloadKey])

  useEffect(() => {  setSearch(''); setDepartmentFilter('all'); setLevelFilter('all'); setStatusFilter('active'); setPositionSort({ key:'name',descending:false }); setPage(1) },[companyId,sessionUser?.id])

  async function refreshStructure() {
    const actorId=useAuthStore.getState().user?.id
    const current=()=>isCurrentScope()&&useAuthStore.getState().user?.id===actorId
    setIsRefreshing(true)
    try {
      const result=await (activeGroupId ? fetchGroupOrganizationStructure(activeGroupId) : fetchOrganizationStructure(companyId))
      if (!current()) return
      setItems(result.departments); setPositions(result.positions); setCapabilities(result); setRefreshError(null)
    } catch(err) {
      if (!current()) return
      if (err instanceof ApiError&&(err.status===401||err.status===403)) {
        setItems([]); setPositions([]); setCapabilities(emptyOrganizationCapabilities)
        setLoadError({ message:err.status===401 ? t('org.sessionExpired') : err.message,retryable:false })
      } else setRefreshError(t('org.savedRefreshFailed'))
    } finally { if (current()) setIsRefreshing(false) }
  }

  function openEditor(next:Editor) {
    if (next.item ? !canUpdate : !canCreate) return
    batchRequestRef.current=null
    managedDepartmentVersionsRef.current=Object.fromEntries(departments.map(department=>[department.id,department.version]))
    const organization=next.kind==='department' ? next.item as OrganizationNode|undefined : undefined
    const position=next.kind==='position' ? next.item as PositionRecord|undefined : undefined
    setEditorError(null)
    setInputName(''); setNameError(null); setPendingManagedIds([])
    setPlacement(next.kind==='department' ? organization?.parentId&&departmentIds.has(organization.parentId) ? organization.parentId : next.parentId||'' : position ? departmentIds.has(position.organizationId||'') ? position.organizationId! : 'company' : next.organizationId||'')
    setManagerId(organization?.managerPositionId||'')
    setDepartmentPlacementTab(organization?.managerPositionId ? 'manager' : 'parent')
    setPositionLevel(position&&(!position.organizationId||!departmentIds.has(position.organizationId)) ? 'executive' : position?.level==='manager' ? 'manager' : 'staff')
    setDrafts(!next.item ? [] : [{ id:++draftId.current,name:next.item?.name||'',status:next.item?.status||'active',managedIds:position ? roots.filter(d=>d.managerPositionId===position.id).map(d=>d.id) : [] }])
    setPositionRank(position?.levelRank ?? (position?.level==='executive' ? 0 : position?.level==='manager' ? 4 : 6))
    setReportsTo(position?.reportsToPositionId ?? '')
    setEditor(next)
  }

  function updateDraft(id:number,patch:Partial<Draft>) {
    if (id===-1) { if (patch.managedIds) setPendingManagedIds(patch.managedIds); return }
    setDrafts(current => current.map(row => row.id===id ? { ...row,...patch } : row))
  }

  function validateName(name:string) {
    return !name ? t(editor?.kind==='department' ? 'org.departmentNameRequired' : 'org.positionNameRequired') : drafts.some(row=>row.name.trim().toLocaleLowerCase()===name.toLocaleLowerCase()) ? t(editor?.kind==='department' ? 'org.departmentAlreadyQueued' : 'org.positionAlreadyQueued') : null
  }

  async function save(event?:FormEvent) {
    event?.preventDefault()
    if (!editor||!canSaveEditor||submittingRef.current||isRefreshing||refreshError) return
    if (editor.kind==='department'&&editor.item?.status==='active'&&drafts[0]?.status==='inactive') {
      setPendingDeactivate({ department:editor.item as OrganizationNode,source:'editor' }); return
    }
    let rows=drafts
    if (!editor.item&&inputName.trim()) {
      const name=inputName.trim()
      const message=validateName(name)
      setNameError(message)
      if (message) return
      rows=[...drafts,{ id:++draftId.current,name,status:'active',managedIds:pendingManagedIds }]
      setDrafts(rows); setInputName(''); setPendingManagedIds([])
    }
    if (!rows.length) return
    submittingRef.current=true
    const created:string[]=[]
    let refreshAfterSave=false
    setIsSubmitting(true); setEditorError(null); setError(null)
    try {
      if (!editor.item) {
        const payload:Parameters<typeof createOrganizationBatch>[1]=editor.kind==='department' ? {
          departments:rows.map(row=>({ name:row.name,status:row.status,parentId:placement||null,managerPositionId:placement ? null : managerId||null }))
        } : {
          positions:rows.map(row=>({ name:row.name,organizationId:placement==='company' ? null : placement,levelRank:positionRank,reportsToPositionId:placement==='company' ? reportsTo||null : null,managedDepartmentIds:placement==='company' ? row.managedIds : [],managedDepartmentVersions:managedDepartmentVersionsRef.current }))
        }
        const fingerprint=JSON.stringify({ companyId:databaseCompanyId,payload })
        if (batchRequestRef.current?.fingerprint!==fingerprint) batchRequestRef.current={ requestId:crypto.randomUUID(),fingerprint }
        const result=await createOrganizationBatch(databaseCompanyId,payload,batchRequestRef.current.requestId,activeGroupId)
        if (!isCurrentScope()) return
        setItems(result.departments); setPositions(result.positions); setDrafts([]); batchRequestRef.current=null
        created.push(...(editor.kind==='department' ? result.departmentIds : result.positionIds))
      } else if (editor.kind==='department') {
        const row=rows[0]
        const result=await updateOrganization(editor.item as OrganizationNode,{ name:row.name,status:row.status,parentId:placement||null,managerPositionId:placement ? null : managerId||null },activeGroupId)
        if (!isCurrentScope()) return
        setItems(current=>current.map(item=>item.id===result.id ? result : item)); created.push(result.id)
      } else {
        const row=rows[0]
        const updated=await updatePosition(editor.item as PositionRecord,{ name:row.name,organizationId:placement==='company' ? null : placement,...(!sessionUser?.isOwner && (editor.item as PositionRecord).levelRank==null && placement==='company' ? {} : {levelRank:positionRank}),reportsToPositionId:placement==='company' ? reportsTo||null : null,managedDepartmentIds:placement==='company' ? row.managedIds : [],managedDepartmentVersions:managedDepartmentVersionsRef.current },activeGroupId)
        if (!isCurrentScope()) return
        setPositions(current=>current.map(item=>item.id===updated.id ? updated : item)); created.push(updated.id); refreshAfterSave=true
      }
      if (!isCurrentScope()) return
      setSearch(''); setTab('departments');  setSuccessMessage(t(editor.item ? 'org.saved' : 'org.addedItems',{ count:created.length })); setEditor(null)
    } catch(err) {
      if (isCurrentScope()) setEditorError(err instanceof ApiError ? err.message : t('org.errUpdateOrganization'))
    } finally { submittingRef.current=false; setIsSubmitting(false) }
    if (refreshAfterSave&&isCurrentScope()) void refreshStructure()
  }

  const deletingDepartmentIds=new Set<string>()
  if(pendingDelete?.kind==='department') {
    deletingDepartmentIds.add(pendingDelete.item.id)
    let expanded=true
    while(expanded) {
      expanded=false
      for(const department of departments) if(department.parentId&&deletingDepartmentIds.has(department.parentId)&&!deletingDepartmentIds.has(department.id)) { deletingDepartmentIds.add(department.id); expanded=true }
    }
  }
  const deletingPositions=pendingDelete ? positions.filter(position=>pendingDelete.kind==='department' ? deletingDepartmentIds.has(position.organizationId||'') : position.id===pendingDelete.item.id) : []
  const dependentPositions=pendingDelete?.kind==='department' ? deletingPositions.length : 0
  const childDepartments=Math.max(0,deletingDepartmentIds.size-1)
  const cascadeDepartments=childDepartments ? t('org.deleteCascadeDepartments',{ count:childDepartments }) : ''
  const cascadePositions=dependentPositions ? t('org.deleteCascadePositions',{ count:dependentPositions }) : ''
  const cascadeItems=cascadeDepartments&&cascadePositions ? t('org.deleteCascadeBoth',{ departments:cascadeDepartments,positions:cascadePositions }) : cascadeDepartments||cascadePositions
  const managedDepartments=departments.filter(d=>deletingPositions.some(position=>position.id===d.managerPositionId)).length
  const deleteBlocked=Boolean(managedDepartments)||groupDeleteBlocked

  const removalIncomplete=pendingDelete?.kind==='department'&&(impactLoading||!removalImpact)
  const removalEmployeeControls=pendingDelete?.kind==='department' ? <div className="organization-removal-placement">
    {impactLoading ? <p role="status">{t('org.loadingRemovalImpact')}</p> : removalImpact?.employeeCount ?
      <DepartmentRemovalEmployees key={pendingDelete.item.id} impact={removalImpact} groupScope={Boolean(activeGroupId)} departments={departments.filter(department=>!deletingDepartmentIds.has(department.id)&&departmentActive(department))} positions={positions} mode={removalMode} plans={employeeRemovalPlans} busy={isDeleting} onModeChange={setRemovalMode} onPlansChange={setEmployeeRemovalPlans} /> : null}
  </div> : null

  async function remove() {
    if (!canDelete||!pendingDelete||pendingDelete.item.status!=='inactive'||deleteBlocked||submittingRef.current) return
    submittingRef.current=true
    const { kind,item:{ id } }=pendingDelete
    setError(null); setDeleteError(null); setIsDeleting(true)
    try {
      if (kind==='department') {
        if(!removalImpact)return
        await removeDepartmentWithEmployees(pendingDelete.item as OrganizationNode,{mode:removalMode,employeeMappings:removalMode==='reassign' ? Object.entries(employeeRemovalPlans).map(([userId,plan])=>({userId,...plan})) : [],snapshot:removalImpact.snapshot},activeGroupId)
      }
      else if (activeGroupId) await deleteGroupOrganizationItem(activeGroupId, kind, pendingDelete.item as PositionRecord)
      else await deletePosition(pendingDelete.item as PositionRecord)
      if (!isCurrentScope()) return
      if (kind==='department') { setItems(current => current.filter(item => !deletingDepartmentIds.has(item.id))); setPositions(current => current.filter(position => !deletingDepartmentIds.has(position.organizationId||''))) }
      else setPositions(current => current.filter(item => item.id!==id))
      if (editor?.item&&(editor.item.id===id||deletingDepartmentIds.has(editor.item.id)||deletingPositions.some(position=>position.id===editor.item?.id))) setEditor(null)
      setPendingDelete(null)
      void refreshStructure()
    } catch(err) { if (isCurrentScope()) {setDeleteError(err instanceof ApiError ? err.message : t('org.errDeleteOrganization'));setDeleteConflict(err instanceof ApiError&&[403,404,409].includes(err.status||0))} }
    finally { submittingRef.current=false; setIsDeleting(false) }
  }

  async function toggleStatus(item:OrganizationNode | PositionRecord,kind:Editor['kind']='department') {
    if (!canUpdate||busy||submittingRef.current) return
    submittingRef.current=true
    setError(null); setIsSubmitting(true); setUpdatingStatusId(item.id)
    try {
      const nextStatus=item.status==='active' ? 'inactive' : 'active'
      if (kind==='department') {
        const updated=await updateOrganization(item as OrganizationNode,{ status:nextStatus },activeGroupId)
        if (isCurrentScope()) setItems(current=>current.map(d=>d.id===updated.id ? updated : d))
      } else {
        const updated=await updatePosition(item as PositionRecord,{ status:nextStatus },activeGroupId)
        if (isCurrentScope()) setPositions(current=>current.map(p=>p.id===updated.id ? updated : p))
      }
    }
    catch(err) { if (isCurrentScope()) setError(err instanceof ApiError ? err.message : t('org.errUpdateOrganization')) }
    finally { submittingRef.current=false; setIsSubmitting(false); setUpdatingStatusId(null); setPendingDeactivate(null) }
  }

  async function confirmDeactivation() {
    if(!pendingDeactivate||!deactivationImpact||deactivationLoading||!canUpdate||submittingRef.current)return
    if(deactivationImpact.employeeCount && (!deactivationImpact.canReassign
      ||deactivationImpact.employees.some(employee=>!deactivationPlans[employee.userId]?.positionId)))return
    submittingRef.current=true;setIsSubmitting(true);setDeactivationError(null)
    try {
      const changes=pendingDeactivate.source==='editor' ? {
        name:drafts[0].name,parentId:placement||null,managerPositionId:placement ? null : managerId||null,
      } : undefined
      await deactivateDepartmentWithEmployees(pendingDeactivate.department,{
        snapshot:deactivationImpact.snapshot,
        employeeMappings:Object.entries(deactivationPlans).map(([userId,plan])=>({userId,...plan})),changes,
      },activeGroupId)
      if(!isCurrentScope())return
      if(pendingDeactivate.source==='editor')setEditor(null)
      setPendingDeactivate(null);setSuccessMessage(t('org.departmentDeactivated'))
      await refreshStructure()
    } catch(failure) {
      if(isCurrentScope())setDeactivationError(failure instanceof Error ? failure.message : t('org.errUpdateOrganization'))
    } finally {submittingRef.current=false;setIsSubmitting(false)}
  }

  function inactiveParent(department:OrganizationNode) {
    let parentId=department.parentId
    const visited=new Set<string>()
    while (parentId) {
      if (visited.has(parentId)) return department
      visited.add(parentId)
      const parent=departments.find(item=>item.id===parentId)
      if (!parent) return null
      if (parent.status==='inactive') return parent
      parentId=parent.parentId
    }
    return null
  }
  function departmentActive(department:OrganizationNode) { return department.status==='active'&&!inactiveParent(department) }
  function inactivePositionDepartment(position:PositionRecord) {
    const department=departments.find(item=>item.id===position.organizationId)
    return department ? department.status==='inactive' ? department : inactiveParent(department) : null
  }
  function effectivePositionStatus(position:PositionRecord) {
    return position.status==='inactive'||inactivePositionDepartment(position) ? 'inactive' : 'active'
  }
  function requestStatusChange(item:OrganizationNode | PositionRecord,kind:Editor['kind']) {
    if (kind==='department'&&item.status==='active') {
      setError(null); setPendingDeactivate({ department:item as OrganizationNode,source:'toggle' })
    } else void toggleStatus(item,kind)
  }

  function actions(kind:Editor['kind'],item:OrganizationNode | PositionRecord,panel=false) {
    if (!canCreate&&!canUpdate&&!canDelete) return <span className="organization-menu-spacer" />
    if (panel) return <div className="identity-inline-actions identity-directory-actions">{canUpdate&&item.status==='active' ? <IconButton label={t('users.actionEdit')} disabled={busy} onClick={()=>openEditor({ kind,item })}><IconPencil /></IconButton> : null}{canDelete&&item.status==='inactive' ? <IconButton label={t('org.removeAction')} variant="danger" disabled={busy} onClick={()=>{setDeleteError(null);setPendingDelete({ kind,item })}}><IconTrash /></IconButton> : null}</div>
    return <RowMenu label={t('org.itemActions',{ name:item.name })} disabled={busy} items={[
      ...(canCreate&&kind==='department' ? [
        { id:'add-subdepartment',label:t('org.addSubdepartment'),onSelect:() => openEditor({ kind:'department',parentId:item.id }) },
      ] : []),
      ...(canUpdate ? [{ id:'edit',label:t('users.actionEdit'),onSelect:() => openEditor({ kind,item }) }] : []),
      ...(!canDelete||item.status!=='inactive' ? [] : [{ id:'delete',label:t('org.removeAction'),destructive:true,onSelect:() => { setDeleteError(null); setPendingDelete({ kind,item }) } }]),
    ]} />
  }

  function status(value:OrganizationNode['status'],item:OrganizationNode | PositionRecord,kind:Editor['kind']='department') {
    const inherited=kind==='department' ? inactiveParent(item as OrganizationNode) : inactivePositionDepartment(item as PositionRecord)
    if (inherited) return <span className="organization-status organization-status--inactive">{t('org.statusInactive')}</span>
    const className='organization-status organization-status--'+value
    const label=t(updatingStatusId===item.id ? 'org.updatingStatus' : value==='active' ? 'org.statusActive' : 'org.statusInactive')
    return canUpdate ? <button type="button" className={className} role="switch" aria-checked={value==='active'} aria-label={t('org.itemStatus',{ name:item.name })} title={t(value==='active' ? 'org.setInactive' : 'org.setActive')} disabled={busy} onClick={()=>requestStatusChange(item,kind)}>{label}</button> : <span className={className}>{label}</span>
  }
  function isDescendant(node:OrganizationNode,id:string):boolean {
    if (node.parentId===id) return true
    const parent=departments.find(d=>d.id===node.parentId)
    return Boolean(parent&&isDescendant(parent,id))
  }

  function detailActions(kind:Editor['kind'],item:OrganizationNode | PositionRecord) {
    const inherited=kind==='department' ? inactiveParent(item as OrganizationNode) : inactivePositionDepartment(item as PositionRecord)
    const canAdd=canCreate&&kind==='department'&&departmentActive(item as OrganizationNode)
    const canRemove=canDelete&&item.status==='inactive'
    if(!canUpdate&&!canAdd&&!canRemove)return null
    return <>
      {canUpdate && <Button variant="secondary" className="org-detail-action org-detail-action--edit" disabled={busy} onClick={()=>openEditor({kind,item})}><IconPencil aria-hidden="true" />{t('users.actionEdit')}</Button>}
      {canUpdate && <Button variant="secondary" className={`org-detail-action org-detail-action--${item.status==='active' ? 'deactivate' : 'activate'}`} disabled={busy||Boolean(inherited)} title={inherited ? t('org.inspectorInheritedStatus') : undefined}
        onClick={()=>requestStatusChange(item,kind)}>{t(item.status==='active' ? 'org.setInactive' : 'org.setActive')}</Button>}
      {canAdd && <div className="org-detail-add-group" role="group" aria-label={t('org.actions')}>
        <Button variant="secondary" className="org-detail-action org-detail-action--add" disabled={busy} onClick={()=>openEditor({kind:'position',organizationId:item.id})}>{t('org.addPosition')}</Button>
        <Button variant="secondary" className="org-detail-action org-detail-action--add" disabled={busy} onClick={()=>openEditor({kind:'department',parentId:item.id})}>{t('org.addSubdepartment')}</Button>
      </div>}
      {canRemove && <Button variant="danger" className="org-detail-action org-detail-action--remove" disabled={busy} onClick={()=>{setDeleteError(null);setPendingDelete({kind,item})}}><IconTrash aria-hidden="true" />{t('org.removeAction')}</Button>}
    </>
  }

  function renderPositionDepartment(position:PositionRecord) {
    const department=departments.find(d=>d.id===position.organizationId)
    if (department) return department.name
    const managed=departments.filter(d=>d.managerPositionId===position.id).map(d=>d.name)
    return <span className="organization-position-placement"><span className="organization-position-placement__badge">{t(activeGroup ? 'org.groupLevelPlacement' : 'org.companyWidePlacement')}</span>{managed.length ? <span className="organization-position-placement__managed">{t('org.managedDepartmentNames',{ names:new Intl.ListFormat(i18n.language,{ style:'short',type:'conjunction' }).formatToParts(managed).map(part=>part.type==='literal' ? part.value.replace(/,\s*&/g,' &') : part.value).join('') })}</span> : null}</span>
  }
  function displayedLevel(position:PositionRecord) {
    return !departmentIds.has(position.organizationId||'') ? 'executive' : position.level
  }
  const filteredPositions=positions.filter(position=>(!query||position.name.toLocaleLowerCase().includes(query))
    &&(departmentFilter==='all'||position.organizationId===departmentFilter)
    &&(levelFilter==='all'||String(position.levelRank)===levelFilter)
    &&(statusFilter==='all'||effectivePositionStatus(position)===statusFilter)).sort((a,b)=>{
      const value=(position:PositionRecord)=>{
        switch(positionSort.key) {
          case 'name': return position.name
          case 'department': return departments.find(d=>d.id===position.organizationId)?.name||t(activeGroup ? 'org.groupLevelPlacement' : 'org.companyWidePlacement')
          case 'level': return position.levelRank != null ? `L${position.levelRank} · ${t(organizationLevelKeys[position.levelRank])}` : displayedLevel(position) ? t(displayedLevel(position)==='executive' ? 'org.levelExecutive' : displayedLevel(position)==='manager' ? 'org.levelManager' : 'org.levelStaff') : t(position.level===null ? 'org.levelNotApplicable' : 'org.levelNotSet')
          case 'employees': return employeeCount(position.id)
          case 'status': return t(effectivePositionStatus(position)==='active' ? 'org.statusActive' : 'org.statusInactive')
        }
      }
      const left=value(a),right=value(b)
      const order=typeof left==='number'&&typeof right==='number' ? left-right : String(left).localeCompare(String(right),i18n.language)
      return positionSort.descending ? -order : order
    })
  const selectedPositions=statusFilter==='inactive'&&canDelete ? filteredPositions.filter(position=>position.status==='inactive'&&selectedPositionIds.includes(position.id)) : []
  const bulkPositions=positions.filter(position=>pendingBulkDeleteIds.includes(position.id))
  const bulkManaged=departments.filter(department=>pendingBulkDeleteIds.includes(department.managerPositionId||'')).length
  const bulkDeleteBlocked=Boolean(bulkManaged)||groupDeleteBlocked
  useEffect(()=>{setSelectedPositionIds([]);setPendingBulkDeleteIds([])},[companyId,sessionUser?.id,tab,search,departmentFilter,levelFilter,statusFilter])
  async function removeSelectedPositions() {
    if (!canDelete||bulkDeleteBlocked||!bulkPositions.length||submittingRef.current||bulkPositions.some(position=>position.status!=='inactive')) return
    submittingRef.current=true
    setDeleteError(null);setIsDeleting(true)
    try {
      await deletePositions(databaseCompanyId,bulkPositions,activeGroupId)
      if (!isCurrentScope()) return
      const deleted=new Set(bulkPositions.map(position=>position.id))
      setPositions(current=>current.filter(item=>!deleted.has(item.id)))
      setSelectedPositionIds([]); setPendingBulkDeleteIds([])
      setSuccessMessage(t('org.deletedPositions',{ count:bulkPositions.length }))
    } catch(err) {
      if (isCurrentScope()) {setDeleteError(err instanceof ApiError ? err.message : t('org.errDeleteOrganization'));setDeleteConflict(err instanceof ApiError&&[403,404,409].includes(err.status||0))}
    } finally {submittingRef.current=false;setIsDeleting(false)}
  }
  const effectivePageSize=pageSize||autoPageSize
  const pageCount=Math.max(1,Math.ceil(filteredPositions.length/effectivePageSize))
  const currentPage=Math.min(page,pageCount)
  const visiblePositions=filteredPositions.slice((currentPage-1)*effectivePageSize,currentPage*effectivePageSize)
  const selectableVisiblePositions=visiblePositions.filter(position=>position.status==='inactive')
  const allVisiblePositionsSelected=selectableVisiblePositions.length>0&&selectableVisiblePositions.every(position=>selectedPositionIds.includes(position.id))
  const someVisiblePositionsSelected=selectableVisiblePositions.some(position=>selectedPositionIds.includes(position.id))
  useEffect(()=>{
    if (selectAllPositionsRef.current) selectAllPositionsRef.current.indeterminate=someVisiblePositionsSelected&&!allVisiblePositionsSelected
  },[someVisiblePositionsSelected,allVisiblePositionsSelected,statusFilter,canDelete])
  function employeeCount(positionId:string) {
    return positions.find(position=>position.id===positionId)?.employeeCount||0
  }
  useEffect(()=>{setPage(1)},[query,departmentFilter,levelFilter,statusFilter,effectivePageSize,positionSort])
  useEffect(()=>{if(tableRef.current) tableRef.current.scrollTop=0},[currentPage,effectivePageSize])
  useEffect(() => {
    if (tab!=='positions' || isLoading || !filteredPositions.length || pageSize !== 0) return
    const container = tableRef.current
    const table = container?.querySelector('table')
    if (!container || !table) return
    let frame = 0
    function measureRows() {
      if (!container || !table) return
      const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr'))
      if (!rows.length) return
      // Read natural row sizes before distributing spare space. Otherwise padded
      // rows would feed back into the next capacity calculation.
      rows.forEach(row => row.style.removeProperty('height'))
      const width = container.clientWidth
      const headerHeight = table.querySelector('thead')?.getBoundingClientRect().height ?? 0
      const availableHeight = container.clientHeight - headerHeight
      if (availableHeight <= 0) return
      if (autoFitRowMeasurement.current.width !== width) {
        autoFitRowMeasurement.current = { width, height: 0 }
      }
      // Use a stable natural row height instead of recalculating from each page.
      if (currentPage === 1 || !autoFitRowMeasurement.current.height) {
        const naturalHeight = Math.max(1, ...rows.map(row => row.getBoundingClientRect().height))
        autoFitRowMeasurement.current.height = Math.max(autoFitRowMeasurement.current.height, naturalHeight)
      }
      const limit = Math.max(1, Math.floor(availableHeight / autoFitRowMeasurement.current.height))
      setAutoPageSize(current => current === limit ? current : limit)
      const uniformHeight = availableHeight / limit
      rows.forEach(row => { row.style.height = uniformHeight + 'px' })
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
      table.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach(row => row.style.removeProperty('height'))
    }
  }, [tab,isLoading,filteredPositions.length,pageSize,currentPage,effectivePageSize])

  const hasPositionFilters=Boolean(query||departmentFilter!=='all'||levelFilter!=='all'||statusFilter!=='all')
  function clearPositionFilters() {
    setSearch(''); setDepartmentFilter('all'); setLevelFilter('all'); setStatusFilter('all')
  }

  function renderQueuedNames() {
    if (!editor||editor.item) return null
    const input=<TagInput id="organization-department-entry" hint={t(editor.kind==='department' ? 'org.departmentQueueHint' : 'org.positionQueueHint')} autoFocus disabled={isSubmitting} value={inputName} onValueChange={setInputName} error={nameError} onErrorChange={setNameError} validate={validateName} items={drafts} placeholder={t(editor.kind==='department' ? 'org.departmentQueuePlaceholder' : positionLevel==='executive' ? 'org.executiveQueuePlaceholder' : 'org.positionQueuePlaceholder')} onAdd={name=>{const id=++draftId.current;setDrafts(current=>[...current,{ id,name,status:'active',managedIds:pendingManagedIds }]);setPendingManagedIds([])}} onRemove={id=>setDrafts(current=>current.filter(row=>row.id!==id))} removeLabel={name=>t(editor.kind==='department' ? 'org.removeDepartment' : 'org.removePosition',{ name })} />
    return editor.kind==='department' ? <FormField label={t('org.departmentName')} htmlFor="organization-department-entry">{input}</FormField> : <div className="organization-editor-fields"><h3 className="organization-flow-heading organization-flow-heading--placement"><label htmlFor="organization-department-entry">{t('org.positionNamesStep')}</label></h3>{input}</div>
  }

  useLayoutEffect(()=>{
    const tabs=viewTabsRef.current
    if(!tabs) return
    const updateIndicator=()=>{
      const from=tabs.querySelector<HTMLElement>('#organization-tab-'+previousTab)
      const to=tabs.querySelector<HTMLElement>('#organization-tab-'+tab)
      if(!from||!to) return
      tabs.style.setProperty('--tab-line-from-left',from.offsetLeft+'px')
      tabs.style.setProperty('--tab-line-from-width',from.offsetWidth+'px')
      tabs.style.setProperty('--tab-line-left',to.offsetLeft+'px')
      tabs.style.setProperty('--tab-line-width',to.offsetWidth+'px')
    }
    updateIndicator()
    const observer=new ResizeObserver(updateIndicator)
    observer.observe(tabs)
    return ()=>observer.disconnect()
  },[tab,previousTab,i18n.resolvedLanguage,isLoading,loadError,company,activeGroup])

  const viewTabs = <div className="organization-view-tabs" ref={viewTabsRef} role="tablist" aria-label={t('org.views')}>
        {(['departments','positions'] as const).map((value,index)=><button key={value} className={'top-tabs__tab'+(tab===value ? ' top-tabs__tab--active' : '')} id={'organization-tab-'+value} type="button" role="tab" aria-selected={tab===value} aria-controls={'organization-panel-'+value} tabIndex={tab===value ? 0 : -1} onClick={()=>setTab(value)} onKeyDown={event=>{if (['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) {event.preventDefault();const next=event.key==='Home' ? 'departments' : event.key==='End' ? 'positions' : index ? 'departments' : 'positions';setTab(next);requestAnimationFrame(()=>document.getElementById('organization-tab-'+next)?.focus())}}}>{t(value==='departments' ? 'org.treeTitle' : 'org.treeDirectory')}</button>)}
        <span key={tab} className="organization-view-tabs__indicator" aria-hidden="true" />
      </div>

  const organizationControls = (treeSearch?:ReactNode) => <div className="organization-toolbar organization-header-actions">{tab==='departments' ? treeSearch ?? <SearchField containerClassName="organization-search" disabled={isLoading||Boolean(loadError)||!(company||activeGroup)} aria-label={t('org.search')} placeholder={t('org.search')} value={search} onChange={event=>setSearch(event.target.value)} /> : null}{tab==='departments'&&canCreate&&(companyId||activeGroupId) ? <GlassButton disabled={isLoading||busy} onClick={()=>openEditor({ kind:'department' })}>{t('org.addDepartment')}</GlassButton> : null}{tab==='departments'&&canCreate ? <GlassButton disabled={busy} onClick={()=>openEditor({ kind:'position' })}>{t('org.addPosition')}</GlassButton> : null}</div>

  return <div className="identity-page organization-page">
    <FlashToasts error={error} message={successMessage} onClearError={()=>setError(null)} onClearMessage={()=>setSuccessMessage('')} />
    {refreshError ? <div className="organization-refresh-notice" role="alert"><span>{refreshError}</span><Button variant="secondary" disabled={isRefreshing} onClick={()=>void refreshStructure()}>{t(isRefreshing ? 'org.refreshing' : 'org.retry')}</Button></div> : null}
    <section className="organization-panel" aria-busy={isLoading}>

      {!isLoading&&(loadError||(!company&&!activeGroup)) ? viewTabs : null}
      {isLoading ? <TablePanel className={'organization-loading-panel'+(tab==='positions' ? ' organization-position-directory' : '')}>
        <div className="org-chart-title">{viewTabs}
          {tab==='departments' ? <div className="organization-toolbar organization-header-actions"><div className="organization-tree-search"><SearchField containerClassName="organization-search" disabled aria-label={t('org.search')} placeholder={t('org.search')} /></div><GlassButton disabled>{t('org.addDepartment')}</GlassButton><GlassButton disabled>{t('org.addPosition')}</GlassButton></div> : <TableToolbar className="organization-directory-header-actions" search={<SearchField disabled aria-label={t('org.searchPositions')} placeholder={t('org.searchPositions')} />} actions={<GlassButton disabled>{t('org.addPosition')}</GlassButton>} />}
        </div>
        {tab==='departments' ? <>
          <div className="org-chart-legend" aria-hidden="true">{[0,1,2].map(index=><span className="organization-loading-legend-item organization-loading-bar" key={index} />)}</div>
          <DataTable className="organization-loading-head" ariaLabel={t('org.treeTitle')}><thead><tr><th><div className="org-chart-controls"><div className="org-chart-sort"><span>{t('org.treeSort')}</span><SelectField id="organization-loading-sort" label={t('org.treeSort')} value="rank" disabled onChange={()=>{}} options={[{value:'rank',label:t('org.treeSortRank')}]} /></div><div className="org-chart-toolbar"><div className="org-chart-zoom"><button type="button" disabled aria-label={t('org.treeZoomOut')}>−</button><button type="button" className="org-chart-zoom-reset" disabled>100%</button><button type="button" disabled aria-label={t('org.treeZoomIn')}>+</button></div><button type="button" disabled>{t('org.treeFocusBranch')}</button><button type="button" disabled>{t('org.treeFitCanvas')}</button><button type="button" disabled>{t('org.treeFocusSelected')}</button><button type="button" disabled>{t('org.treeExpandAll')}</button><button type="button" disabled>{t('org.treeCollapseAll')}</button></div></div></th></tr></thead></DataTable>
          <div className="organization-loading-content"><p className="organization-loading-copy" role="status">{t('org.loadingStructure')}</p><OrganizationTreeSkeleton /></div>
        </> : <>
          <p className="organization-loading-copy" role="status">{t('org.loadingStructure')}</p>
          <DataTable className="identity-directory-scroll organization-loading-content" tableClassName="identity-table identity-table--packed directory-design-table" ariaLabel={t('org.positionsTab')} ariaBusy>
            <thead><tr>{['org.positionName','org.department','org.level','org.employees','org.status','org.actions'].map(key=><th key={key} scope="col">{t(key)}</th>)}</tr></thead>
            <tbody aria-hidden="true">{[0,1,2,3,4].map(index=><tr key={index}>{[0,1,2,3,4,5].map(column=><td key={column}><span className={'organization-loading-bar'+(column===4 ? ' organization-loading-status' : column===5 ? ' organization-loading-action' : '')} /></td>)}</tr>)}</tbody>
          </DataTable>
          <div className="organization-loading-footer" aria-hidden="true"><span className="organization-loading-bar" /><span className="organization-loading-bar" /></div>
        </>}
      </TablePanel> : loadError ? <div className="organization-load-state organization-load-state--error" role="alert"><h2>{t('org.loadFailed')}</h2><p>{loadError.message}</p>{loadError.retryable ? <Button variant="secondary" onClick={()=>{setIsLoading(true);setReloadKey(current=>current+1)}}>{t('org.retry')}</Button> : null}</div> : !company&&!activeGroup ? <p className="identity-empty">{t('org.selectOrganizationScope')}</p> : <>
        <div id="organization-panel-departments" role="tabpanel" aria-labelledby="organization-tab-departments" hidden={tab!=='departments'}>
          <OrganizationPositionTree departments={departments} positions={positions} scopeName={scopeName || ''} query={search} onQueryChange={setSearch} detailActions={detailActions} accessDetails={(kind,item)=>sessionUser?.isOwner && (activeGroupId || databaseCompanyId) && (kind==='department' || ((item as PositionRecord).levelRank!=null && (item as PositionRecord).levelRank!<=2)) ? <OrganizationTicks key={kind+item.id} entityId={activeGroupId || databaseCompanyId} id={item.id} kind={kind} active={item.status==='active'} onSaved={refreshStructure} /> : null} viewTabs={tab==='departments' ? viewTabs : null} headerActions={organizationControls} />
        </div>
        <div id="organization-panel-positions" className="organization-position-panel" role="tabpanel" aria-labelledby="organization-tab-positions" hidden={tab!=='positions'}>
          <TablePanel className="organization-position-directory">
          <div className="org-chart-title">{tab==='positions' ? viewTabs : null}
          <TableToolbar className="organization-directory-header-actions"
            search={<SearchField aria-label={t('org.searchPositions')} placeholder={t('org.searchPositions')} value={search} onChange={event=>setSearch(event.target.value)} />}

            actions={(canCreate||canDelete)&&(companyId||activeGroupId) ? <>{selectedPositions.length>1 ? <Button variant="danger" disabled={busy} onClick={()=>{setDeleteError(null);setPendingBulkDeleteIds(selectedPositions.map(position=>position.id))}}><IconTrash aria-hidden="true" />{t('org.removeAction')}</Button> : null}{canCreate ? <GlassButton disabled={isLoading||busy} onClick={()=>openEditor({ kind:'position' })}>{t('org.addPosition')}</GlassButton> : null}</> : null}
          />
          </div>
            <DataTable className="identity-table-wrap identity-directory-scroll" scrollRef={tableRef} ariaLabel={t('org.positionsTab')} tableClassName={'identity-table identity-table--packed directory-design-table'+(pageSize===0 ? ' directory-design-table--auto-fit' : '')} afterTable={!filteredPositions.length ? <div className="organization-position-empty" role="status"><p className="identity-empty">{t(hasPositionFilters ? 'org.noSearchResults' : 'org.noPositions')}</p>{hasPositionFilters ? <Button variant="secondary" onClick={clearPositionFilters}>{t('org.clearFilters')}</Button> : null}</div> : null}>
              
                <thead><tr>{([['name','org.positionName'],['department','org.department'],['level','org.level'],['employees','org.employees'],['status','org.status']] as const).map(([key,label])=><th key={key} scope="col" aria-sort={positionSort.key===key ? positionSort.descending ? 'descending' : 'ascending' : 'none'}><span className="organization-position-name organization-position-heading">{key==='name'&&statusFilter==='inactive'&&canDelete ? <input ref={selectAllPositionsRef} type="checkbox" className="organization-position-checkbox" aria-label={t('org.selectAllPositions')} disabled={busy||!selectableVisiblePositions.length} checked={allVisiblePositionsSelected} onChange={event=>{const checked=event.target.checked;setSelectedPositionIds(current=>checked ? [...new Set([...current,...selectableVisiblePositions.map(position=>position.id)])] : current.filter(id=>!selectableVisiblePositions.some(position=>position.id===id)))}} /> : null}<button type="button" className="directory-design-sort" onClick={()=>setPositionSort({ key,descending:positionSort.key===key&&!positionSort.descending })}>{t(label)}<span aria-hidden="true">{positionSort.key===key&&positionSort.descending ? '↓' : '↑'}</span></button>
                  {key==='department' ? <TableHeaderWithFilterComponent label={t('org.department')} value={departmentFilter} onChange={setDepartmentFilter} options={[{value:'all',label:t('org.allDepartments')},...departments.map(d=>({value:d.id,label:d.name}))]} /> : null}
                  {key==='level' ? <TableHeaderWithFilterComponent label={t('org.level')} value={levelFilter} onChange={setLevelFilter} options={[{value:'all',label:t('org.allLevels')},...organizationLevelKeys.map((levelKey,rank)=>({value:String(rank),label:`L${rank} · ${t(levelKey)}`}))]} /> : null}
                  {key==='status' ? <TableHeaderWithFilterComponent label={t('org.status')} value={statusFilter} onChange={setStatusFilter} options={[{value:'all',label:t('org.allStatus')},{value:'active',label:t('org.statusActive')},{value:'inactive',label:t('org.statusInactive')}]} /> : null}
                </span></th>)}{canShowActions ? <th scope="col">{t('org.actions')}</th> : null}</tr></thead>
                <tbody>{visiblePositions.map(position=><tr key={position.id}><td><span className="organization-position-name">{statusFilter==='inactive'&&canDelete ? <input type="checkbox" className="organization-position-checkbox" aria-label={t(position.status==='inactive' ? 'org.selectPosition' : 'org.inheritedPositionSelection',{ name:position.name })} title={position.status==='inactive' ? undefined : t('org.inheritedPositionSelection',{ name:position.name })} disabled={busy||position.status!=='inactive'} checked={selectedPositionIds.includes(position.id)} onChange={event=>setSelectedPositionIds(current=>event.target.checked ? [...current,position.id] : current.filter(id=>id!==position.id))} /> : null}<span>{position.name}</span></span></td><td>{renderPositionDepartment(position)}</td><td>{position.levelRank != null ? `L${position.levelRank} · ${t(organizationLevelKeys[position.levelRank])}` : displayedLevel(position) ? t(displayedLevel(position)==='executive' ? 'org.levelExecutive' : displayedLevel(position)==='manager' ? 'org.levelManager' : 'org.levelStaff') : t(position.level===null ? 'org.levelNotApplicable' : 'org.levelNotSet')}</td><td><span className="organization-employee-count"><IconUsers aria-hidden="true" /><span>{employeeCount(position.id).toLocaleString(i18n.language)}</span></span></td><td>{status(position.status,position,'position')}</td>{canShowActions ? <td className="identity-table__actions">{actions('position',position,true)}</td> : null}</tr>)}</tbody>
              </DataTable>
        <TablePagination id="organization-page-size" total={filteredPositions.length} pageSize={pageSize} autoPageSize={autoPageSize} effectivePageSize={effectivePageSize} currentPage={currentPage} pageCount={pageCount} pagesLabel={t('org.positionPages')} onPageSizeChange={setPageSize} onPageChange={setPage} />
          </TablePanel>
        </div>
      </>}
    </section>
    {isEditorOpen&&editor ? <dialog ref={createDialogRef} data-editor-mode={editor.item ? 'edit' : 'create'} className={'organization-create-dialog'+(editor.item ? ' organization-create-dialog--editing' : '')+(editor.kind==='position'&&!editor.item ? ' organization-create-dialog--position-flow' : '')} aria-labelledby="create-department-title" aria-describedby="create-department-description" onCancel={event=>{event.preventDefault();if (!busy) setEditor(null)}}><form aria-busy={isSubmitting} onSubmit={event=>void save(event)}>
      <h2 id="create-department-title">{t(editor.item ? editor.kind==='position' ? 'org.editPosition' : 'org.editDepartment' : editor.kind==='position' ? 'org.addPositions' : 'org.addDepartments')}</h2><p id="create-department-description">{t(editor.item ? editor.kind==='position' ? 'org.editPositionHint' : 'org.editDepartmentHint' : editor.kind==='position' ? positionLevel==='executive' ? 'org.executiveCreationHint' : 'org.positionCreationHint' : 'org.departmentCreationHint')}</p>
      <fieldset disabled={isSubmitting} className="organization-editor-fields">
        {editor.kind==='position'&&!editor.item ? <h3 className="organization-flow-heading">{t('org.positionDetails')}</h3> : null}
        {editor.kind==='position'&&editor.item ? <fieldset className="organization-scope"><legend>{t(editor.item ? 'org.positionBelongsTo' : 'org.positionType')}</legend><label><input type="radio" name="position-scope" checked={placement!=='company'} onChange={()=>{setPlacement('');setPositionLevel('staff');setPositionRank(6);setReportsTo('')}} />{t(editor.item ? 'org.departmentScope' : 'org.departmentPosition')}</label><label><input type="radio" name="position-scope" checked={placement==='company'} onChange={()=>{setPlacement('company');setPositionLevel('executive');setPositionRank(0)}} />{t(editor.item ? 'org.companyWide' : 'org.executivePosition')}</label></fieldset> : null}
        {editor.kind==='department' ? <div className="organization-tabs organization-placement-tabs" data-active-tab={departmentPlacementTab} role="tablist" aria-label={t('org.departmentPlacement')}>
          {(['parent','manager'] as const).map(mode=><button key={mode} type="button" role="tab" id={'department-placement-tab-'+mode} aria-controls="department-placement-panel" aria-selected={departmentPlacementTab===mode} tabIndex={departmentPlacementTab===mode ? 0 : -1} onClick={()=>{setDepartmentPlacementTab(mode);if(mode==='parent') setManagerId('');else setPlacement('')}} onKeyDown={event=>{
            if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return
            event.preventDefault()
            const next=event.key==='Home' ? 'parent' : event.key==='End' ? 'manager' : mode==='parent' ? 'manager' : 'parent'
            setDepartmentPlacementTab(next);if(next==='parent') setManagerId('');else setPlacement('')
            document.getElementById('department-placement-tab-'+next)?.focus()
          }}>{t(mode==='parent' ? 'org.hierarchy' : 'org.leadership')}</button>)}
        </div> : null}
        <div key={editor.kind==='department' ? departmentPlacementTab : 'position'} className="organization-editor-fields" id={editor.kind==='department' ? 'department-placement-panel' : undefined} role={editor.kind==='department' ? 'tabpanel' : undefined} aria-labelledby={editor.kind==='department' ? 'department-placement-tab-'+departmentPlacementTab : undefined}>
        {editor.kind==='position' ? <>
          <FormField label={t('org.level')} htmlFor="organization-position-rank"><SelectField id="organization-position-rank" label={t('org.level')} value={String(positionRank)} disabled={isSubmitting || (!sessionUser?.isOwner && (placement==='company' || Boolean(editor.item && (editor.item as PositionRecord).level==='executive')))} onChange={value=>{const rank=Number(value);setPositionRank(rank);setPositionLevel(rank<=2 ? 'executive' : rank<=4 ? 'manager' : 'staff');setReportsTo('');if(rank<=2)setPlacement('company');else if(placement==='company')setPlacement('')}} options={Array.from({length:7},(_,rank)=>({value:String(rank),label:`L${rank} · ${t(organizationLevelKeys[rank])}`,disabled:rank<=2&&!sessionUser?.isOwner}))} /></FormField>
          {placement==='company' ? <FormField label={t('org.treeReportsTo')} htmlFor="organization-reports-to"><SelectField id="organization-reports-to" label={t('org.treeReportsTo')} value={reportsTo} disabled={!sessionUser?.isOwner || isSubmitting} onChange={setReportsTo} options={[{value:'',label:t('org.treeNoParent')},...leaders.filter(position=>position.id!==editor.item?.id && position.levelRank!=null && position.levelRank<positionRank && position.status==='active').map(position=>({value:position.id,label:`${position.name} · L${position.levelRank}`}))]} /></FormField> : null}
        </> : null}
        {placement!=='company'&&(editor.kind!=='department'||departmentPlacementTab==='parent') ? <FormField label={t(editor.kind==='department' ? 'org.parentDepartment' : editor.item ? 'org.departmentForAll' : 'org.department')} htmlFor="organization-placement" hint={editor.kind==='position'&&!editor.item ? t('org.positionPlacementHint') : undefined}><SelectField id="organization-placement" label={t(editor.kind==='department' ? 'org.parentDepartment' : editor.item ? 'org.departmentForAll' : 'org.assignPositionsTo')} value={placement} disabled={isSubmitting} onChange={setPlacement} picker={editor.kind==='department' ? { tree:true,searchLabel:t('org.searchDepartments'),clearLabel:t('org.clearPickerSearch'),emptyLabel:t('org.pickerNoResults'),expandLabel:t('org.expandDepartment'),collapseLabel:t('org.collapseDepartment') } : undefined} options={[{ value:'',label:t(editor.kind==='department' ? 'org.noneCompanyLevel' : 'org.chooseDepartment') },...departments.filter(d=>!editor.item||d.id!==editor.item.id&&!isDescendant(d,editor.item.id)).map(d=>({ value:d.id,parentValue:d.parentId,label:d.name+(!departmentActive(d) ? ' ('+t(inactiveParent(d)&&d.status==='active' ? 'org.inactiveParent' : 'org.statusInactive',{ name:inactiveParent(d)?.name })+')' : ''),disabled:editor.kind==='position'&&!departmentActive(d) }))]} /></FormField> : null}
        {editor.kind==='department'&&departmentPlacementTab==='manager' ? <FormField label={t('org.managedByPosition')} htmlFor="organization-manager" hint={placement ? t('org.inheritsManagement') : undefined}><SelectField id="organization-manager" label={t('org.managedByPosition')} value={managerId} disabled={Boolean(placement)||isSubmitting} onChange={setManagerId} picker={{ hideGroupHeadings:true,searchLabel:t('org.searchManagingPositions'),clearLabel:t('org.clearPickerSearch'),emptyLabel:t('org.pickerNoResults'),expandLabel:t('org.expandDepartment'),collapseLabel:t('org.collapseDepartment') }} options={[{ value:'',label:t('org.pickerNoManagingPosition') },...leaders.map(p=>({ value:p.id,label:p.name,groups:roots.some(d=>d.managerPositionId===p.id) ? roots.filter(d=>d.managerPositionId===p.id).map(d=>d.name) : [t('org.companyLevel')] }))]} /></FormField> : null}
        </div>
        {editor.kind!=='position'||editor.item ? <p className="organization-batch-context">{placement==='company' ? t('org.companyWide') : departments.find(d=>d.id===placement)?.name||t('org.companyLevel')}</p> : null}
        {editor.kind==='department' ? renderQueuedNames() : null}
        {editor.kind==='position'&&!editor.item ? renderQueuedNames() : null}
        {editorRows.map((row,index)=>!editor.item&&(editor.kind==='department'||placement!=='company') ? null : <div className="organization-batch-row" key={row.id}><div className={'organization-batch-fields'+(editor.kind==='position' ? ' organization-batch-fields--position' : '')}>{editor.item ? <><FormField label={t(editor.kind==='position' ? 'org.positionName' : 'org.departmentName')} htmlFor={'organization-name-'+row.id}><TextField id={'organization-name-'+row.id} autoFocus={index===0&&(editor.kind!=='department'||Boolean(editor.item))} value={row.name} placeholder={t(editor.kind==='position' ? 'org.positionNamePlaceholder' : 'org.departmentNamePlaceholder')} onChange={event=>updateDraft(row.id,{ name:event.target.value })} required /></FormField>{editor.kind==='department' ? <FormField label={t('org.status')} htmlFor={'organization-status-'+row.id}><SelectField id={'organization-status-'+row.id} label={t('org.status')} value={row.status} onChange={value=>updateDraft(row.id,{ status:value as Draft['status'] })} options={[{value:'active',label:t('org.statusActive')},{value:'inactive',label:t('org.statusInactive')}]} /></FormField> : null}{!editor.item ? <Button variant="ghost" className="organization-remove-row" aria-label={t('org.removeRow',{ count:index+1 })} disabled={editor.kind!=='department'&&drafts.length===1} onClick={()=>setDrafts(current=>current.filter(d=>d.id!==row.id))}>×</Button> : null}</> : <h3 className="organization-queued-position-name">{row.name}</h3>}</div>
          {editor.kind==='position'&&placement==='company' ? <fieldset className="organization-managed-choices"><legend>{t('org.managesDepartments')}</legend>{roots.map(d=><label key={d.id}><input type="checkbox" checked={row.managedIds.includes(d.id)} disabled={editorRows.some(other=>other.id!==row.id&&other.managedIds.includes(d.id))} onChange={()=>updateDraft(row.id,{ managedIds:row.managedIds.includes(d.id) ? row.managedIds.filter(id=>id!==d.id) : [...row.managedIds,d.id] })} /><span>{d.name}</span>{d.managerPositionId&&d.managerPositionId!==editor.item?.id ? <small>{t('org.reassignFrom',{ name:positions.find(p=>p.id===d.managerPositionId)?.name||'' })}</small> : null}</label>)}</fieldset> : null}
        </div>)}
      </fieldset>
      {editorError ? <p className="organization-create-dialog__error" role="alert">{editorError}</p> : null}
      <div className="organization-create-dialog__actions">{editor.kind==='position'&&!editor.item&&totalToAdd ? <span className="organization-placement-summary">{t('org.positionCount',{ count:totalToAdd })} · {placement==='company' ? t('org.companyWide') : departments.find(d=>d.id===placement)?.name||t('org.chooseDepartment')}</span> : null}<Button variant="secondary" onClick={()=>setEditor(null)} disabled={isSubmitting}>{t('users.cancel')}</Button><Button type="submit" disabled={isSubmitting||!totalToAdd||drafts.some(row=>!row.name.trim())||editor.kind==='position'&&!placement}>{t(isSubmitting ? 'users.saving' : editor.item ? 'users.saveChanges' : editor.kind==='position' ? 'org.addPositionBatch' : 'org.addDepartmentBatch',{ count:totalToAdd })}</Button></div>
    </form></dialog> : null}
    <ConfirmDialog className={deactivationImpact?.employeeCount ? 'organization-removal-dialog organization-transfer-dialog' : 'organization-deactivate-dialog'}
      open={Boolean(pendingDeactivate&&canUpdate)} variant="info"
      title={t('org.deactivateDepartmentTitle',{name:pendingDeactivate?.department.name})}
      description={<>
        <p>{t('org.deactivateDepartmentAvailability')}</p>
        {deactivationLoading ? <p role="status">{t('org.loadingRemovalImpact')}</p> : deactivationImpact?.employeeCount ?
          <DepartmentRemovalEmployees key={pendingDeactivate?.department.id} impact={deactivationImpact}
            operation="deactivate" groupScope={Boolean(activeGroupId)}
            departments={departments.filter(department=>pendingDeactivate&&department.id!==pendingDeactivate.department.id
              &&!isDescendant(department,pendingDeactivate.department.id)&&departmentActive(department))}
            positions={positions} mode="reassign" plans={deactivationPlans} busy={isSubmitting}
            onModeChange={()=>{}} onPlansChange={setDeactivationPlans} /> : null}
        {deactivationError && <Button variant="ghost" disabled={isSubmitting||deactivationLoading}
          onClick={()=>setDeactivationRetry(value=>value+1)}>{t('org.retry')}</Button>}
      </>}
      warning={t('org.deactivateDepartmentRestore')} error={deactivationError}
      confirmLabel={t(deactivationImpact?.employeeCount ? 'org.reassignAndDeactivate' : 'org.setInactive')}
      confirmDisabled={deactivationLoading||!deactivationImpact||Boolean(deactivationImpact.employeeCount
        &&(!deactivationImpact.canReassign||deactivationImpact.employees.some(employee=>!deactivationPlans[employee.userId]?.positionId)))}
      cancelLabel={t('users.cancel')} busyLabel={t('org.updatingStatus')} busy={isSubmitting}
      onConfirm={()=>void confirmDeactivation()} onCancel={()=>{if(!isSubmitting)setPendingDeactivate(null)}} />
    <DeleteDialog open={Boolean(pendingBulkDeleteIds.length&&canDelete)} title={t('org.deletePositionsTitle',{ count:bulkPositions.length })} items={bulkPositions.map(position=>({id:position.id,name:position.name,details:departments.find(department=>department.id===position.organizationId)?.name||t('org.companyLevel')}))} description={activeGroupId ? <p>{groupImpactSummary ? t('org.groupRemovalImpact', groupImpactSummary) : deleteError ? null : t('org.loadingRemovalImpact')}</p> : <><p>{t('org.deletePositionsShort')}</p>{bulkManaged ? <p>{t('org.managedDepartmentDependency',{ count:bulkManaged })}</p> : null}</>} error={deleteError} warning={bulkDeleteBlocked||deleteConflict ? t('org.deleteBlocked') : undefined} confirmDisabled={deleteConflict||bulkDeleteBlocked||!bulkPositions.length} confirmLabel={t('org.deletePositionsAction')} cancelLabel={t('users.cancel')} busyLabel={t('org.deleting')} busy={isDeleting} onConfirm={removeSelectedPositions} onCancel={()=>setPendingBulkDeleteIds([])} />
    <DeleteDialog expanded={Boolean(pendingDelete?.kind==='department'&&removalImpact?.employeeCount&&removalImpact.canReassign)} open={Boolean(pendingDelete&&canDelete)} title={t(deleteBlocked||deleteConflict||Boolean(pendingDelete&&pendingDelete.item.status!=='inactive') ? pendingDelete?.kind==='department' ? 'org.cannotDeleteDepartment' : 'org.cannotDeletePosition' : pendingDelete?.kind==='department' ? 'org.deleteDepartmentTitle' : 'org.deletePositionTitle')} items={pendingDelete ? [{id:pendingDelete.item.id,name:pendingDelete.item.name}] : []} description={activeGroupId && pendingDelete?.kind === 'position' ? <p>{groupImpactSummary ? t('org.groupRemovalImpact', groupImpactSummary) : deleteError ? null : t('org.loadingRemovalImpact')}</p> : <><p>{t(deleteConflict ? 'org.deleteRefreshShort' : managedDepartments ? 'org.deleteManagerShort' : Boolean(pendingDelete&&pendingDelete.item.status!=='inactive') ? 'org.deleteInactiveFirst' : pendingDelete?.kind==='department' ? 'org.deleteDepartmentQuestion' : 'org.deletePositionShort',{ departments:childDepartments,positions:dependentPositions })}</p>{removalEmployeeControls}</>} warningTitle={pendingDelete?.kind==='department'&&Boolean(cascadeItems)&&!deleteBlocked&&!deleteConflict ? t('org.deleteWarningHeading') : undefined} warning={pendingDelete?.kind==='department'&&cascadeItems&&!deleteBlocked&&!deleteConflict ? t('org.deleteDepartmentCascadeWarning',{ items:cascadeItems }) : undefined} error={deleteError} hideConfirm={deleteConflict||deleteBlocked||Boolean(pendingDelete&&pendingDelete.item.status!=='inactive')} confirmDisabled={Boolean(removalIncomplete)||deleteConflict||deleteBlocked||Boolean(pendingDelete&&pendingDelete.item.status!=='inactive')} confirmLabel={t(pendingDelete?.kind==='department' ? 'org.deleteDepartmentAction' : 'org.deletePositionAction')} cancelLabel={t(deleteConflict||deleteBlocked||Boolean(pendingDelete&&pendingDelete.item.status!=='inactive') ? 'org.deleteClose' : 'users.cancel')} busyLabel={t('org.deleting')} busy={isDeleting} onConfirm={remove} onCancel={()=>setPendingDelete(null)} />
  </div>
}
