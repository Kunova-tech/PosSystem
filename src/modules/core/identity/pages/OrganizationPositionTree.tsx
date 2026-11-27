import { organizationLevelKeys } from '../services/organizationLevels'
import { DataTable } from '@/components/ui/DataTable'
import { TablePanel } from '@/components/ui/TablePanel'
import { SearchField } from '@/components/ui/SearchField'
import { SelectField } from '@/components/ui/SelectField'
import { IconX } from '@/components/icons/Icons'
import { IconBriefcase, IconChevron, IconFolder, IconUsers } from '@/components/navigation/SidebarIcons'
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DatabaseDepartment, DatabasePosition } from '../services/organizationService'
import './OrganizationPositionTree.css'

type Node = { key: string; parent: string | null; kind: 'department' | 'position'; item: DatabaseDepartment | DatabasePosition }
type NodeType = 'department' | 'position' | 'executive'
const nodeTypeLabelKeys = {department:'org.department',position:'org.positions.title',executive:'org.treeExecutiveType'} as const
function nodeType(node: Node): NodeType {
  if (node.kind === 'department') return 'department'
  const position = node.item as DatabasePosition
  const executive = position.levelRank == null ? position.level === 'executive' : position.levelRank >= 0 && position.levelRank <= 2
  return executive ? 'executive' : 'position'
}
type CompactGroup = { nodes: Node[]; stacked: boolean; pairedSide?: 'left' | 'right' }
const COMPACT_CONNECTOR_STUB = 12
type ChartPoint = {x:number;y:number}
type ChartFrame = {left:number;top:number;width:number;height:number}
type FullChartView = {
  collapsed:Set<string>|null; selected:string|null; zoom:number; sortMode:'rank'|'name'|'people'
  anchorFrame:ChartFrame|null; layoutAnchors:Map<string,ChartPoint>|null; left:number; top:number; query:string
}
type ViewportRequest = { kind: 'fit' | 'selection'; smooth: boolean }
  | { kind: 'anchor'; x: number; y: number; clientX: number; clientY: number }
  | { kind: 'preserve-node'; key:string; screenLeft:number; screenTop:number; scrollLeft:number; scrollTop:number }
  | { kind: 'restore-scroll'; left:number; top:number; waitForInspector?:boolean }
type Props = {
  departments: DatabaseDepartment[]; positions: DatabasePosition[]; scopeName: string; query: string
  onQueryChange: (query: string) => void
  viewTabs?: ReactNode
  headerActions?: (search: ReactNode) => ReactNode
  detailActions: (kind: Node['kind'], item: DatabaseDepartment | DatabasePosition) => ReactNode
  accessDetails?: (kind: Node['kind'], item: DatabaseDepartment | DatabasePosition) => ReactNode
}

export function OrganizationPositionTree({ departments, positions, scopeName, query, onQueryChange, detailActions, accessDetails, viewTabs, headerActions }: Props) {
  const { t } = useTranslation()
  const [collapsed, setCollapsed] = useState<Set<string> | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [sortMode, setSortMode] = useState<'rank' | 'name' | 'people'>('rank')
  const [branchRootKey, setBranchRootKey] = useState<string | null>(null)
  const [zoom, setZoom] = useState(100)
  const [isDragging, setIsDragging] = useState(false)
  const canvasRef = useRef<HTMLDivElement>(null)
  const inspectorRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLDivElement>(null)
  const [searchHintDismissed, setSearchHintDismissed] = useState(false)
  const [scrollEndSpace, setScrollEndSpace] = useState(0)
  const initialFitDone = useRef(false)
  const previousSearch = useRef('')
  const [viewportRequest, setViewportRequest] = useState<ViewportRequest | null>(null)
  const [anchorFrame, setAnchorFrame] = useState<ChartFrame | null>(null)
  const [layoutAnchors, setLayoutAnchors] = useState<Map<string,ChartPoint> | null>(null)
  const dragOrigin = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null)
  const fullChartView = useRef<FullChartView | null>(null)
  const restoringFullView = useRef(false)
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || event.button !== 0 ||
      (event.target as Element).closest('button, a, input, select, textarea, [role="button"]')) return
    const canvas = event.currentTarget
    // Keep the native scrollbar available when pressing its track or thumb.
    const bounds = canvas.getBoundingClientRect()
    if (event.clientX >= bounds.left + canvas.clientLeft + canvas.clientWidth ||
      event.clientY >= bounds.top + canvas.clientTop + canvas.clientHeight) return
    dragOrigin.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: canvas.scrollLeft, top: canvas.scrollTop }
    canvas.setPointerCapture(event.pointerId)
    setIsDragging(true)
    event.preventDefault()
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const origin = dragOrigin.current
    if (!origin || origin.pointerId !== event.pointerId) return
    event.currentTarget.scrollLeft = origin.left - (event.clientX - origin.x)
    event.currentTarget.scrollTop = origin.top - (event.clientY - origin.y)
    event.preventDefault()
  }
  function stopDrag(event: PointerEvent<HTMLDivElement>) {
    if (dragOrigin.current?.pointerId !== event.pointerId) return
    dragOrigin.current = null
    setIsDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    function wheelZoom(event: WheelEvent) {
      if (!canvas || !event.deltaY) return
      // Native non-passive listener prevents page scrolling/browser zoom
      // while the pointer is over the chart, including over a node card.
      event.preventDefault()
      const stage = canvas.querySelector<HTMLElement>('.org-chart-stage')
      if (!stage) return
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1
      const delta = Math.max(-120, Math.min(120, event.deltaY * unit))
      const nextZoom = Math.max(1, Math.min(200, zoom * Math.exp(-delta * .0015)))
      if (nextZoom === zoom) return
      const bounds = stage.getBoundingClientRect()
      setViewportRequest({ kind:'anchor',x:(event.clientX-bounds.left)*100/zoom,y:(event.clientY-bounds.top)*100/zoom,clientX:event.clientX,clientY:event.clientY })
      setZoom(nextZoom)
    }
    canvas.addEventListener('wheel', wheelZoom, { passive:false })
    return () => canvas.removeEventListener('wheel', wheelZoom)
  }, [zoom])
  const nodes: Node[] = [
    ...departments.map(item => ({ key: 'd:' + item.id, parent: item.parentId ? 'd:' + item.parentId : item.managerPositionId ? 'p:' + item.managerPositionId : null, kind: 'department' as const, item })),
    ...positions.map(item => ({ key: 'p:' + item.id, parent: item.organizationId ? 'd:' + item.organizationId : item.reportsToPositionId ? 'p:' + item.reportsToPositionId : null, kind: 'position' as const, item })),
  ]
  const byKey = new Map(nodes.map(node => [node.key, node]))
  // Missing references and malformed cycles remain visible at scope level.
  for (const node of nodes) {
    const seen = new Set([node.key])
    let parent = node.parent
    while (parent) {
      if (seen.has(parent) || !byKey.has(parent)) { node.parent = null; break }
      seen.add(parent); parent = byKey.get(parent)!.parent
    }
  }
  const children = new Map<string | null, Node[]>()
  nodes.forEach(node => children.set(node.parent, [...(children.get(node.parent) ?? []), node]))
  const peopleTotals = new Map<string, number>()
  function subtreePeople(node: Node): number {
    if (peopleTotals.has(node.key)) return peopleTotals.get(node.key)!
    const count = (node.kind === 'position' ? (node.item as DatabasePosition).employeeCount : 0)
      + (children.get(node.key) ?? []).reduce((sum, child) => sum + subtreePeople(child), 0)
    peopleTotals.set(node.key, count)
    return count
  }
  children.forEach(list => list.sort((a, b) => {
    // Keep child departments together on the left, independently of position sorting.
    if (a.kind !== b.kind) return a.kind === 'department' ? -1 : 1
    if (a.kind === 'department') return a.item.name.localeCompare(b.item.name) || a.key.localeCompare(b.key)
    const rank = (node: Node) => node.kind === 'position' ? (node.item as DatabasePosition).levelRank ?? 9 : 10
    const people = (node: Node) => node.kind === 'position' ? (node.item as DatabasePosition).employeeCount : subtreePeople(node)
    const primary = sortMode === 'rank' ? rank(a) - rank(b) : sortMode === 'people' ? people(b) - people(a) : 0
    return primary || a.item.name.localeCompare(b.item.name) || a.key.localeCompare(b.key)
  }))
  const branchRoot = branchRootKey ? byKey.get(branchRootKey) : undefined
  const branchKeys = new Set<string>()
  function includeSubtree(key: string) {
    branchKeys.add(key)
    for (const child of children.get(key) ?? []) includeSubtree(child.key)
  }
  if (branchRoot) includeSubtree(branchRoot.key)
  const displayNodes = branchRoot ? nodes.filter(node => branchKeys.has(node.key)) : nodes
  const branchPath: Node[] = []
  let branchAncestor = branchRoot
  while (branchAncestor) {
    branchPath.unshift(branchAncestor)
    branchAncestor = byKey.get(branchAncestor.parent ?? '')
  }
  // Scope is the heading; show its first two levels of actual nodes initially.
  const defaultCollapsed = new Set(displayNodes.filter(node => branchRoot ? node.key !== branchRoot.key : node.parent !== null).map(node => node.key))
  const collapsedNodes = collapsed ?? defaultCollapsed
  const search = query.trim().toLocaleLowerCase()
  const matches = new Set(displayNodes.filter(node => node.item.name.toLocaleLowerCase().includes(search)).map(node => node.key))
  const visible = new Set<string>()
  function includeBranch(key: string) { visible.add(key); (children.get(key) ?? []).forEach(child => includeBranch(child.key)) }
  for (const key of matches) {
    includeBranch(key)
    let parent = byKey.get(key)?.parent
    while (parent && (!branchRoot || branchKeys.has(parent))) { visible.add(parent); parent = byKey.get(parent)?.parent }
  }
  const focused = selected ? byKey.get(selected) : undefined
  const focusedChildren = focused ? children.get(focused.key) ?? [] : []
  const focusedParent = focused ? byKey.get(focused.parent ?? '') : undefined
  const focusedActions = focused ? detailActions(focused.kind, focused.item) : null
  function effectiveStatus(node: Node): 'active' | 'inactive' {
    if (node.item.status === 'inactive') return 'inactive'
    let departmentId = node.kind === 'department' ? (node.item as DatabaseDepartment).parentId : (node.item as DatabasePosition).organizationId
    const seen = new Set<string>()
    while (departmentId && !seen.has(departmentId)) {
      seen.add(departmentId)
      const department = departments.find(item => item.id === departmentId)
      if (department?.status === 'inactive') return 'inactive'
      departmentId = department?.parentId
    }
    return 'active'
  }
  const rankLabel = (position: DatabasePosition) => position.levelRank == null ? t('org.treeRankUnset') : `L${position.levelRank} · ${t(organizationLevelKeys[position.levelRank])}`
  const expanded: Node[] = []
  function collect(parent: string | null) {
    for (const node of children.get(parent) ?? []) {
      if (!visible.has(node.key)) continue
      expanded.push(node)
      if (search || !collapsedNodes.has(node.key)) collect(node.key)
    }
  }
  if (branchRoot) {
    if (visible.has(branchRoot.key)) {
      expanded.push(branchRoot)
      if (search || !collapsedNodes.has(branchRoot.key)) collect(branchRoot.key)
    }
  } else collect(null)
  const searchResults = search ? expanded.filter(node => matches.has(node.key)) : []
  const searchResultKeys = JSON.stringify(searchResults.map(node => node.key))
  const searchResultIndex = searchResults.findIndex(node => node.key === selected)
  const shown = new Set(expanded.map(node => node.key))
  const selectedPath = new Set<string>()
  if (focused && shown.has(focused.key)) {
    let current: Node | undefined = focused
    while (current && !selectedPath.has(current.key)) {
      selectedPath.add(current.key)
      current = byKey.get(current.parent ?? '')
    }
  }
  const hasSelectedPath = selectedPath.size > 0
  const widths = new Map<string, number>()
  const compactGroups = new Map<string, CompactGroup[]>()
  const compactOrigins = new Map<string, {left:number;top:number}[]>()
  const compactAnchorOffsets = new Map<string, number>()
  function measure(node: Node): number {
    const branch = (children.get(node.key) ?? []).filter(child => shown.has(child.key))
    // Keep real branches together, followed by empty departments and then positions.
    const compactOrder = (child: Node) => child.kind === 'position' ? 2 : (children.get(child.key)?.length ? 0 : 1)
    branch.sort((a, b) => compactOrder(a) - compactOrder(b))
    const groups: CompactGroup[] = []
    for (const child of branch) {
      measure(child)
      // Collapsed departments with children still retain their own branch column.
      const leaf = !layoutAnchors?.has(child.key) && (child.kind === 'department'
        ? !(children.get(child.key)?.length)
        : !(children.get(child.key) ?? []).some(item => shown.has(item.key)))
      const previous = groups[groups.length - 1]
      if (leaf && previous?.stacked && previous.nodes[0].kind === child.kind && previous.nodes.length < 3) previous.nodes.push(child)
      else groups.push({nodes:[child],stacked:leaf})
    }
    // Pair terminal departments and positions separately around shared spines.
    if (node.kind === 'department') {
      const paired: CompactGroup[] = []
      let pending: Node[] = []
      const flush = () => {
        while (pending.length) {
          const batch = pending.splice(0, pending[0].kind === 'department' ? pending.length : 6)
          const rows = Math.ceil(batch.length / 2)
          if (batch.length === 1) paired.push({nodes:batch,stacked:true})
          else {
            // Level first reads across each row before moving down.
            const left = sortMode === 'rank' ? batch.filter((_, index) => index % 2 === 0) : batch.slice(0, rows)
            const right = sortMode === 'rank' ? batch.filter((_, index) => index % 2 === 1) : batch.slice(rows)
            paired.push({nodes:left,stacked:true,pairedSide:'left'})
            paired.push({nodes:right,stacked:true,pairedSide:'right'})
          }
        }
      }
      for (const group of groups) {
        if (group.stacked) {
          if (pending.length && pending[0].kind !== group.nodes[0].kind) flush()
          pending.push(...group.nodes)
        }
        else { flush(); paired.push(group) }
      }
      flush()
      groups.splice(0, groups.length, ...paired)
    }
    compactGroups.set(node.key, groups)
    const groupWidths=groups.map(group=>group.stacked ? 224 : widths.get(group.nodes[0].key)!)
    const groupGaps:number[]=groups.map((group,index)=>index>0 && group.nodes[0].kind!==groups[index-1].nodes[0].kind ? 32 : 0)
    const total=groupWidths.reduce((sum,width)=>sum+width,0)+groupGaps.reduce((sum,gap)=>sum+gap,0)
    let groupLeft=-total/2
    const origins=groups.map((_,index)=>{groupLeft+=groupGaps[index];const origin={left:groupLeft,top:104};groupLeft+=groupWidths[index];return origin})
    const parentAnchor=layoutAnchors?.get(node.key)
    if(parentAnchor) {
      const anchoredIndex=groups.findIndex(group=>!group.stacked && layoutAnchors?.has(group.nodes[0].key))
      if(anchoredIndex>=0) {
        const child=groups[anchoredIndex].nodes[0]
        const childAnchor=layoutAnchors!.get(child.key)!
        const offset=childAnchor.x-parentAnchor.x-compactAnchorOffsets.get(child.key)!-origins[anchoredIndex].left
        origins.forEach(origin=>{origin.left+=offset})
        origins[anchoredIndex].top=childAnchor.y-parentAnchor.y
      }
    }
    const minLeft=Math.min(-112,...origins.map(origin=>origin.left))
    const maxRight=Math.max(112,...origins.map((origin,index)=>origin.left+groupWidths[index]))
    const width=maxRight-minLeft
    compactOrigins.set(node.key,origins)
    compactAnchorOffsets.set(node.key,-minLeft)
    widths.set(node.key, width)
    return width
  }
  const rootNodes = (branchRoot ? [branchRoot] : children.get(null) ?? []).filter(node => shown.has(node.key))
  let chartWidth = Math.max(224, rootNodes.reduce((sum, node) => sum + measure(node), 0))
  const coordinates = new Map<string, { x: number; y: number }>()
  const positionSpines = new Map<string, {x:number;side:'left'|'right'}>()
  function place(node: Node, left: number, departmentTop?: number) {
    const top = departmentTop ?? 104
    const x=left+compactAnchorOffsets.get(node.key)!
    coordinates.set(node.key, {x,y:top})
    const groups = compactGroups.get(node.key) ?? []
    const origins=compactOrigins.get(node.key) ?? []
    for (const [index,group] of groups.entries()) {
      const childLeft=x+origins[index].left
      const childTop=top+origins[index].top
      if (group.stacked) {
        group.nodes.forEach((child,index)=>coordinates.set(child.key,{x:childLeft+112,y:childTop+index*104}))
        if (group.pairedSide) {
          const side = group.pairedSide
          const spineX = childLeft + (side === 'left' ? 224 : 0)
          group.nodes.forEach(child => positionSpines.set(child.key, {x:spineX,side}))
        }
      } else {
        place(group.nodes[0],childLeft,childTop)
      }
    }
    return
  }
  let rootLeft = (chartWidth - rootNodes.reduce((sum, node) => sum + widths.get(node.key)!, 0)) / 2
  if(layoutAnchors) {
    const index=rootNodes.findIndex(node=>layoutAnchors.has(node.key))
    if(index>=0) rootLeft=layoutAnchors.get(rootNodes[index].key)!.x-compactAnchorOffsets.get(rootNodes[index].key)!-rootNodes.slice(0,index).reduce((sum,node)=>sum+widths.get(node.key)!,0)
  }
  for (const node of rootNodes) { place(node, rootLeft,layoutAnchors?.get(node.key)?.y); rootLeft += widths.get(node.key)! }
  const scopePoint=layoutAnchors?.get('$scope') ?? {x:chartWidth/2,y:0}
  const chartMinLeft=Math.min(0,scopePoint.x-112,...expanded.map(node=>coordinates.get(node.key)!.x-112))
  chartWidth=Math.max(chartWidth,scopePoint.x+112,...expanded.map(node=>coordinates.get(node.key)!.x+112))
  const chartHeight = Math.max(200, ...expanded.map(node => coordinates.get(node.key)!.y + 96))
  function focusBranch(key: string | null) {
    const canvas=canvasRef.current
    if(key && !branchRootKey) {
      fullChartView.current={collapsed:collapsed ? new Set(collapsed) : null,selected,zoom,sortMode,anchorFrame:anchorFrame ? {...anchorFrame} : null,layoutAnchors:layoutAnchors ? new Map(layoutAnchors) : null,left:canvas?.scrollLeft??0,top:canvas?.scrollTop??0,query}
    }
    if(!key && fullChartView.current) {
      const saved=fullChartView.current
      const savedSelection=saved.selected && byKey.has(saved.selected) ? saved.selected : null
      fullChartView.current=null
      restoringFullView.current=true
      initialFitDone.current=true
      setBranchRootKey(null)
      setCollapsed(saved.collapsed)
      setSelected(savedSelection)
      setZoom(saved.zoom)
      setSortMode(saved.sortMode)
        setAnchorFrame(saved.anchorFrame)
      setLayoutAnchors(saved.layoutAnchors)
      onQueryChange(saved.query)
      setViewportRequest({kind:'restore-scroll',left:saved.left,top:saved.top,waitForInspector:Boolean(savedSelection)})
      return
    }
    setLayoutAnchors(null)
    setAnchorFrame(null)
    setBranchRootKey(key)
    setSelected(null)
    setCollapsed(null)
    onQueryChange('')
    setViewportRequest(null)
    initialFitDone.current = false
  }
  function changeSort(value: string) {
    if (value !== 'rank' && value !== 'name' && value !== 'people') return
    setSortMode(value)
    setLayoutAnchors(null)
    setAnchorFrame(null)
    if (focused && shown.has(focused.key)) setViewportRequest({kind:'selection',smooth:true})
    else initialFitDone.current = false
  }
  useLayoutEffect(() => {
    if (branchRootKey && !branchRoot) focusBranch(null)
  }, [branchRootKey, Boolean(branchRoot)])
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const inspector = inspectorRef.current
    if (!focused || !canvas || !inspector) { setScrollEndSpace(0); return }
    function updateScrollEndSpace() {
      if (!canvas || !inspector) return
      const canvasBounds = canvas.getBoundingClientRect()
      const inspectorBounds = inspector.getBoundingClientRect()
      const visibleWidth = Math.max(0, Math.min(canvas.clientWidth, inspectorBounds.left - canvasBounds.left - canvas.clientLeft))
      // Include half the uncovered viewport so even the rightmost card can
      // reach its centre, rather than being clamped behind the drawer.
      setScrollEndSpace(Math.ceil(canvas.clientWidth - visibleWidth / 2))
    }
    updateScrollEndSpace()
    const observer = new ResizeObserver(updateScrollEndSpace)
    observer.observe(canvas)
    observer.observe(inspector)
    return () => observer.disconnect()
  }, [focused?.key])
  function fitChart() {
    const canvas = canvasRef.current
    if (!canvas || !canvas.clientWidth || !canvas.clientHeight) return false
    setLayoutAnchors(null)
    setAnchorFrame(null)
    setViewportRequest({ kind: 'fit', smooth: false })
    return true
  }
  function revealNode(key: string) {
    const node = byKey.get(key)
    if (!node) return
    initialFitDone.current = true
    setSelected(key)
    // Reopen the selected node's ancestors if its branch was collapsed.
    const ancestors = new Set<string>()
    let parent = node.parent
    while (parent && !ancestors.has(parent)) {
      ancestors.add(parent)
      parent = byKey.get(parent)?.parent ?? null
    }
    setCollapsed(current => new Set([...(current ?? defaultCollapsed)].filter(item => item !== key && !ancestors.has(item))))
    setZoom(current => Math.max(100, current))
    setViewportRequest({ kind: 'selection', smooth: true })
  }
  function focusSelected() {
    if (focused) revealNode(focused.key)
  }
  function navigateInspector(key: string) {
    if (branchRoot && !branchKeys.has(key)) focusBranch(null)
    if (search) onQueryChange('')
    revealNode(key)
  }
  function navigateSearch(direction: -1 | 1) {
    if (!searchResults.length) return
    const index = searchResultIndex < 0 ? direction > 0 ? 0 : searchResults.length - 1 : (searchResultIndex + direction + searchResults.length) % searchResults.length
    revealNode(searchResults[index].key)
  }
  function clearSearch() {
    onQueryChange('')
    searchRef.current?.querySelector('input')?.focus({ preventScroll:true })
    setSearchHintDismissed(true)
  }
  function highlightName(name: string): ReactNode {
    if (!search) return name
    const parts: ReactNode[] = []
    const lowerName = name.toLocaleLowerCase()
    let cursor = 0
    let match = lowerName.indexOf(search)
    while (match >= 0) {
      parts.push(name.slice(cursor, match))
      parts.push(<mark className="org-chart-search-match" key={match}>{name.slice(match, match + search.length)}</mark>)
      cursor = match + search.length
      match = lowerName.indexOf(search, cursor)
    }
    parts.push(name.slice(cursor))
    return parts
  }
  function closeInspector() {
    setSelected(null)
    canvasRef.current?.querySelector<HTMLButtonElement>('.org-chart-card-main[aria-pressed="true"]')?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (initialFitDone.current || !expanded.length || search) return
    const canvas = canvasRef.current
    if (!canvas) return
    if (fitChart()) { initialFitDone.current = true; return }
    // A tree mounted behind the Directory tab gets its first fit when visible.
    const observer = new ResizeObserver(() => {
      if (!initialFitDone.current && fitChart()) { initialFitDone.current = true; observer.disconnect() }
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [chartWidth, chartHeight, expanded.length, search, branchRootKey, sortMode, layoutAnchors])
  useLayoutEffect(() => {
    if(restoringFullView.current) { previousSearch.current=search; return }
    const changed = previousSearch.current !== search
    previousSearch.current = search
    if (!search) return
    if (searchResults.length) revealNode(!changed && searchResults.some(node=>node.key===selected) ? selected! : searchResults[0].key)
    else setSelected(null)
  }, [search, searchResultKeys])
  useLayoutEffect(() => {
    restoringFullView.current=false
    if (!viewportRequest) return
    const canvas = canvasRef.current
    if (!canvas || !canvas.clientWidth || !canvas.clientHeight) return
    if (viewportRequest.kind === 'preserve-node') {
      const point = coordinates.get(viewportRequest.key)
      if (point) {
        const style = getComputedStyle(canvas)
        const paddingLeft = parseFloat(style.paddingLeft)
        const paddingTop = parseFloat(style.paddingTop)
        const nodeLeft = (point.x - 100) * zoom / 100
        const nodeTop = point.y * zoom / 100
        // Add leading/trailing canvas space when scrolling alone would clamp
        // at an edge after a branch changes width or height.
        const left = Math.max(0, -chartMinLeft * zoom / 100, viewportRequest.scrollLeft + viewportRequest.screenLeft - paddingLeft - nodeLeft)
        const top = Math.max(0, viewportRequest.scrollTop + viewportRequest.screenTop - paddingTop - nodeTop)
        const scrollLeft = Math.max(0, left + nodeLeft + paddingLeft - viewportRequest.screenLeft)
        const scrollTop = Math.max(0, top + nodeTop + paddingTop - viewportRequest.screenTop)
        setAnchorFrame({left,top,width:Math.max(left + chartWidth * zoom / 100 + 4,scrollLeft + canvas.clientWidth),height:Math.max(top + chartHeight * zoom / 100 + 4,scrollTop + canvas.clientHeight)})
        setViewportRequest({kind:'restore-scroll',left:scrollLeft,top:scrollTop})
        return
      }
    } else if (viewportRequest.kind === 'restore-scroll') {
      if(viewportRequest.waitForInspector && inspectorRef.current && !scrollEndSpace) return
      canvas.scrollTo({left:viewportRequest.left,top:viewportRequest.top,behavior:'instant'})
    } else if (viewportRequest.kind === 'fit') {
      const style=getComputedStyle(canvas)
      const paddingLeft=parseFloat(style.paddingLeft),paddingRight=parseFloat(style.paddingRight)
      const paddingTop=parseFloat(style.paddingTop),paddingBottom=parseFloat(style.paddingBottom)
      const viewport=canvas.getBoundingClientRect()
      const drawer=inspectorRef.current?.getBoundingClientRect()
      const visibleWidth=drawer ? Math.max(0,Math.min(canvas.clientWidth,drawer.left-viewport.left-canvas.clientLeft)) : canvas.clientWidth
      const width=visibleWidth-paddingLeft-paddingRight-4
      const height=canvas.clientHeight-paddingTop-paddingBottom-4
      if(width<=0 && drawer) {
        setSelected(null)
        setViewportRequest({kind:'fit',smooth:false})
        return
      }
      if(width<=0 || height<=0) return
      const nextZoom=Math.max(1,Math.min(100,Math.floor(Math.min(width/chartWidth,height/chartHeight)*100)))
      const scale=nextZoom/100
      const left=Math.max(0,(width-chartWidth*scale)/2)
      setZoom(nextZoom)
      setAnchorFrame({left,top:0,width:Math.max(left+chartWidth*scale+4,canvas.clientWidth-paddingLeft-paddingRight),height:chartHeight*scale+4})
      setViewportRequest({kind:'restore-scroll',left:0,top:0})
      return
    } else if (viewportRequest.kind === 'anchor') {
      const stage = canvas.querySelector<HTMLElement>('.org-chart-stage')
      if (stage) {
        const bounds = stage.getBoundingClientRect()
        canvas.scrollTo({
          left:canvas.scrollLeft+bounds.left+viewportRequest.x*zoom/100-viewportRequest.clientX,
          top:canvas.scrollTop+bounds.top+viewportRequest.y*zoom/100-viewportRequest.clientY,
          behavior:'instant',
        })
      }
    } else if (focused) {
      // Wait for the newly opened drawer's scroll reserve before centring.
      if (inspectorRef.current && !scrollEndSpace) return
      const point = coordinates.get(focused.key)
      const stage = canvas.querySelector<HTMLElement>('.org-chart-stage')
      if (point && stage) {
        const stageBounds = stage.getBoundingClientRect()
        const canvasBounds = canvas.getBoundingClientRect()
        const inspectorBounds = inspectorRef.current?.getBoundingClientRect()
        const visibleWidth = inspectorBounds
          ? Math.max(0, Math.min(canvas.clientWidth, inspectorBounds.left - canvasBounds.left - canvas.clientLeft))
          : canvas.clientWidth
        canvas.scrollTo({
          left: canvas.scrollLeft + stageBounds.left + point.x * zoom / 100 - canvasBounds.left - canvas.clientLeft - visibleWidth / 2,
          top: canvas.scrollTop + stageBounds.top + (point.y + 42) * zoom / 100 - canvasBounds.top - canvas.clientTop - canvas.clientHeight / 2,
          behavior: viewportRequest.smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant',
        })
      }
    }
    setViewportRequest(null)
  }, [viewportRequest, zoom, scrollEndSpace])
  function typeBadge(type: NodeType): ReactNode {
    return <span className="org-chart-node-type-label" data-node-type={type}>{type==='department' ? <IconFolder aria-hidden="true" /> : type==='executive' ? <IconBriefcase aria-hidden="true" /> : <IconUsers aria-hidden="true" />}{t(nodeTypeLabelKeys[type])}</span>
  }
  function render(node: Node): ReactNode {
    const branch = (children.get(node.key) ?? []).filter(child => visible.has(child.key))
    const open = search.length > 0 || !collapsedNodes.has(node.key)
    const interactionHint = branch.length ? t(search ? 'org.treeSearchExpanded' : selected === node.key && open ? 'org.treeClickCollapse' : 'org.treeClickExpand') : undefined
    const departmentCount = branch.filter(child=>child.kind==='department').length
    const positionCount = branch.filter(child=>child.kind==='position').length
    const branchBreakdown = t('org.treeBranchBreakdown', { departments:departmentCount,positions:positionCount })
    const branchSummary = [departmentCount ? t('org.departmentCount',{count:departmentCount}) : '',positionCount ? t('org.positionCount',{count:positionCount}) : ''].filter(Boolean).join(' · ')
    const position = node.kind === 'position' ? node.item as DatabasePosition : null
    const nodeStatus = effectiveStatus(node)
    const point = coordinates.get(node.key)!
    return <div key={node.key} data-node-type={nodeType(node)} data-level={position?.levelRank ?? undefined} className={`org-chart-card org-chart-card--${node.kind}${selected === node.key ? ' is-selected' : ''}${nodeStatus === 'inactive' ? ' is-inactive' : ''}${hasSelectedPath ? selectedPath.has(node.key) ? ' is-path' : search && matches.has(node.key) ? '' : ' is-muted' : ''}`} style={{left:point.x-100,top:point.y}}>
        <button className="org-chart-card-main" type="button" title={interactionHint} onClick={event => {
          if (branch.length && !search && (selected===node.key || !open)) {
            const anchors=new Map<string,{x:number;y:number}>([['$scope',{...scopePoint}]])
            let ancestor:Node|undefined=node
            while(ancestor && shown.has(ancestor.key)) {
              anchors.set(ancestor.key,{...coordinates.get(ancestor.key)!})
              ancestor=byKey.get(ancestor.parent ?? '')
            }
            setLayoutAnchors(anchors)
            const canvas=canvasRef.current
            const bounds=event.currentTarget.parentElement?.getBoundingClientRect()
            if (canvas && bounds) {
              const viewport=canvas.getBoundingClientRect()
              initialFitDone.current=true
              setViewportRequest({kind:'preserve-node',key:node.key,screenLeft:bounds.left-viewport.left-canvas.clientLeft,screenTop:bounds.top-viewport.top-canvas.clientTop,scrollLeft:canvas.scrollLeft,scrollTop:canvas.scrollTop})
            }
          }
          setSelected(node.key)
          if (branch.length && !search) setCollapsed(current => {
            const next = new Set(current ?? defaultCollapsed)
            if (selected === node.key && open) next.add(node.key)
            else next.delete(node.key)
            return next
          })
        }} aria-pressed={selected === node.key} aria-expanded={branch.length ? open : undefined}>
          <span className="org-chart-eyebrow org-chart-node-type">
            {typeBadge(nodeType(node))}
            {position ? <span className="org-chart-node-rank" title={rankLabel(position)}>{position.levelRank != null ? `L${position.levelRank}` : rankLabel(position)}</span> : null}
          </span>
          <strong title={interactionHint ? node.item.name+' · '+interactionHint : node.item.name}>{highlightName(node.item.name)}</strong>
          <span className="org-chart-card-meta">
            <span className={`org-chart-dot ${nodeStatus}`} aria-hidden="true" />
            <span className="org-chart-status-copy">{t(nodeStatus === 'active' ? 'org.statusActive' : 'org.statusInactive')}</span>
            {position ? <span className="org-chart-people-count">{t('org.treePeople', { count: position.employeeCount })}</span> : null}
            {branch.length ? <span className="org-chart-branch-summary" title={branchBreakdown}>{branchSummary}</span> : null}
          </span>
        </button>
      </div>
  }
  const searchControls = <div className="organization-tree-search" ref={searchRef} data-hint-dismissed={searchHintDismissed} onMouseEnter={()=>setSearchHintDismissed(false)}>
    <SearchField containerClassName="organization-search" aria-label={t('org.search')} aria-describedby="organization-tree-search-hint" placeholder={t('org.search')} value={query} onFocus={()=>setSearchHintDismissed(false)} onCompositionStart={()=>setSearchHintDismissed(true)} onChange={event=>{setSearchHintDismissed(true);onQueryChange(event.target.value)}} onKeyDown={event=>{
        if(event.nativeEvent.isComposing) return
        if(event.key==='Enter' && search) { event.preventDefault();setSearchHintDismissed(true);navigateSearch(event.shiftKey ? -1 : 1) }
        else if(event.key==='Escape') { event.preventDefault();event.stopPropagation();setSearchHintDismissed(true);if(query) clearSearch() }
      }}>
      {search ? <div className="org-chart-search-results">
        <span role="status" aria-live="polite" aria-label={searchResultIndex>=0 ? t('org.treeSearchResultPosition',{current:searchResultIndex+1,count:searchResults.length}) : t('org.treeSearchResultCount',{count:searchResults.length})}>{t('org.treeSearchResultCompact',{current:searchResultIndex+1,count:searchResults.length})}</span>
        <button type="button" className="org-chart-search-previous" disabled={searchResults.length<2} aria-label={t('org.treeSearchPrevious')} title={t('org.treeSearchPrevious')} onMouseDown={event=>event.preventDefault()} onClick={()=>navigateSearch(-1)}><IconChevron aria-hidden="true" /></button>
        <button type="button" className="org-chart-search-next" disabled={searchResults.length<2} aria-label={t('org.treeSearchNext')} title={t('org.treeSearchNext')} onMouseDown={event=>event.preventDefault()} onClick={()=>navigateSearch(1)}><IconChevron aria-hidden="true" /></button>
      </div> : null}
      {query ? <button type="button" className="org-chart-search-clear" aria-label={t('org.treeSearchClear')} title={t('org.treeSearchClear')} onMouseDown={event=>event.preventDefault()} onClick={clearSearch}><IconX aria-hidden="true" /></button> : null}
    </SearchField>
    <span className="organization-tree-search-hint" id="organization-tree-search-hint" role="tooltip" aria-label={t('org.treeSearchKeyboardHint')}>
      <span className="organization-tree-search-shortcut"><kbd>Enter</kbd><span>{t('org.treeSearchShortcutNext')}</span></span>
      <span className="organization-tree-search-shortcut"><span className="organization-tree-search-keys"><kbd>Shift</kbd><span aria-hidden="true">+</span><kbd>Enter</kbd></span><span>{t('org.treeSearchShortcutPrevious')}</span></span>
      <span className="organization-tree-search-shortcut"><kbd>Esc</kbd><span>{t('org.treeSearchShortcutClear')}</span></span>
    </span>
  </div>
  return <TablePanel className="org-chart-workspace">
    <div className="org-chart-title">{viewTabs}{headerActions ? headerActions(searchControls) : searchControls}</div>
    <div className="org-chart-legend" role="group" aria-label={t('org.treeNodeLegend')}>{(['department','position','executive'] as const).map(type=><span key={type}>{typeBadge(type)}</span>)}</div>
    {branchRoot ? <nav className="org-chart-branch-path" aria-label={t('org.treeBranchPath')}>
      <button type="button" className="org-chart-branch-back" onClick={()=>focusBranch(null)}>{t('org.treeBackToFull')}</button>
      <span>{scopeName}</span>
      {branchPath.map(node=><span className="org-chart-branch-crumb" key={node.key}><IconChevron aria-hidden="true" />{node.key===branchRoot.key ? <span aria-current="location">{node.item.name}</span> : <button type="button" onClick={()=>focusBranch(node.key)}>{node.item.name}</button>}</span>)}
    </nav> : null}
    <DataTable layout="custom" className="org-chart-content" ariaLabel={t('org.treeTitle')} beforeTable={
      <table className="ui-data-table org-chart-table-head" aria-label={t('org.treeTitle')}>
        <thead><tr><th><div className="org-chart-controls"><div className="org-chart-sort" title={sortMode==='people' ? t('org.treeSortPeopleHint') : undefined}><span>{t('org.treeSort')}</span><SelectField id="organization-tree-sort" label={t('org.treeSort')} value={sortMode} onChange={changeSort} options={[{value:'rank',label:t('org.treeSortRank')},{value:'name',label:t('org.treeSortName')},{value:'people',label:t('org.treeSortPeople')}]} /></div><div className="org-chart-toolbar"><div className="org-chart-zoom" role="group" aria-label={t('org.treeZoom')}><button type="button" aria-label={t('org.treeZoomOut')} title={t('org.treeZoomOut')} disabled={zoom <= 1} onClick={() => setZoom(current => Math.max(1, current - 10))}>−</button><button type="button" className="org-chart-zoom-reset" aria-label={t('org.treeZoomReset')} title={t('org.treeZoomReset')} onClick={() => setZoom(100)}>{Math.round(zoom)}%</button><button type="button" aria-label={t('org.treeZoomIn')} title={t('org.treeZoomIn')} disabled={zoom >= 200} onClick={() => setZoom(current => Math.min(200, current + 10))}>+</button></div><button type="button" disabled={!focused || focused.key===branchRoot?.key || !(children.get(focused.key)?.length)} onClick={()=>{if(focused) focusBranch(focused.key)}}>{t('org.treeFocusBranch')}</button><button type="button" disabled={!expanded.length} onClick={() => fitChart()}>{t('org.treeFitCanvas')}</button><button type="button" disabled={!focused || Boolean(search && !shown.has(focused.key))} onClick={focusSelected}>{t('org.treeFocusSelected')}</button><button type="button" disabled={Boolean(search)} onClick={() => setCollapsed(new Set())}>{t('org.treeExpandAll')}</button><button type="button" disabled={Boolean(search)} onClick={() => setCollapsed(new Set(displayNodes.map(node => node.key)))}>{t('org.treeCollapseAll')}</button></div></div></th></tr></thead>
      </table>
    }><div className="org-chart-body"><div ref={canvasRef} className={`org-chart-canvas${isDragging ? ' is-dragging' : ''}`} tabIndex={0} role="region" aria-label={t('org.treeTitle')} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={stopDrag} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}>
      <div className="org-chart-scaled" style={{width:Math.max(chartWidth*zoom/100+4+(anchorFrame?.left??0),anchorFrame?.width??0),height:Math.max(chartHeight*zoom/100+4+(anchorFrame?.top??0),anchorFrame?.height??0),marginInline:anchorFrame ? 0 : undefined}}>
      {scrollEndSpace > 0 ? <span className="org-chart-scroll-end" aria-hidden="true" style={{left:`calc(100% + ${scrollEndSpace}px)`}} /> : null}
      <div className="org-chart-stage" style={{width:chartWidth,height:chartHeight,left:anchorFrame?.left??0,top:anchorFrame?.top??0,transform:`scale(${zoom/100})`,transformOrigin:'top left'}}>
        <div className={'org-chart-scope'+(hasSelectedPath ? ' is-path' : '')} style={{left:scopePoint.x-100,top:scopePoint.y}}><span className="org-chart-eyebrow">{t(branchRoot ? 'org.treeBranchView' : 'org.treeScope')}</span><strong>{branchRoot ? byKey.get(branchRoot.parent ?? '')?.item.name ?? scopeName : scopeName}</strong></div>
        <svg className="org-chart-lines" width={chartWidth} height={chartHeight} aria-hidden="true">{[...expanded].sort((a,b)=>Number(selectedPath.has(a.key))-Number(selectedPath.has(b.key))).map(node=>{
          const lineClass = hasSelectedPath ? selectedPath.has(node.key) ? 'is-path' : 'is-muted' : undefined
          const point=coordinates.get(node.key)!
          const parent=coordinates.get(node.parent ?? '') ?? scopePoint
          const bottom=parent.y+84, rail=bottom+10
          const spine = positionSpines.get(node.key)
          if (spine) {
            const entryX = point.x + (spine.side === 'left' ? 100 : -100)
            return <path key={node.key} className={lineClass} d={`M ${parent.x} ${bottom} V ${rail} H ${spine.x} V ${point.y+42} H ${entryX}`} />
          }
          const aligned=Math.abs(parent.x-point.x)<.5
          const blocked=expanded.some(other=>{
            if(other.key===node.key || other.key===node.parent) return false
            const card=coordinates.get(other.key)!
            return point.x>card.x-100 && point.x<card.x+100 && card.y<point.y && card.y+84>(aligned ? bottom : rail)
          })
          if(point.y>=rail && !blocked) {
            return <path key={node.key} className={lineClass} d={aligned ? `M ${parent.x} ${bottom} V ${point.y}` : `M ${parent.x} ${bottom} V ${rail} H ${point.x} V ${point.y}`} />
          }
          const entryX=point.x-100
          const spineX=entryX-COMPACT_CONNECTOR_STUB
          return <path key={node.key} className={lineClass} d={`M ${parent.x} ${bottom} V ${rail} H ${spineX} V ${point.y+42} H ${entryX}`} />
        })}</svg>
        {expanded.map(render)}
        {!expanded.length ? <p className="org-chart-empty">{t(search ? 'org.noSearchResults' : 'org.treeEmpty')}</p> : null}
      </div>
      </div>
    </div>{focused ? <aside ref={inspectorRef} className="org-chart-inspector" aria-label={t('org.inspectorDetails')} onKeyDown={event=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();event.stopPropagation();closeInspector()}}}>
      <header className="org-chart-inspector-header">
        <div>{typeBadge(nodeType(focused))}<h3>{focused.item.name}</h3>
          <span className={`org-chart-inspector-state org-chart-inspector-state--${effectiveStatus(focused)}`}>
            <span className={`org-chart-dot ${effectiveStatus(focused)}`} aria-hidden="true" />
            {t(effectiveStatus(focused)==='active' ? 'org.statusActive' : 'org.statusInactive')}
          </span>
        </div>
        <button type="button" className="org-chart-close" onClick={closeInspector} aria-label={t('org.deleteClose')}><IconX aria-hidden="true" /></button>
      </header>
      <div className="org-chart-inspector-content">
        {accessDetails?.(focused.kind, focused.item)}
        {focused.item.status==='active'&&effectiveStatus(focused)==='inactive' && <p className="org-chart-inspector-note">{t('org.inspectorInheritedStatus')}</p>}
        <section className="org-chart-inspector-section">
          <h4>{t('org.inspectorPlacement')}</h4>
          <dl className="org-chart-inspector-facts"><div>
            <dt>{t(focusedParent?.kind==='department' ? focused.kind==='department' ? 'org.parentDepartment' : 'org.department' : focusedParent ? focused.kind==='department' ? 'org.inspectorResponsibleExecutive' : 'org.treeReportsTo' : 'org.treeScope')}</dt>
            <dd>{focusedParent ? <button type="button" className="org-chart-inspector-parent" onClick={()=>navigateInspector(focusedParent.key)}>
              <span>{focusedParent.item.name}</span><IconChevron aria-hidden="true" />
            </button> : scopeName}</dd>
          </div>{focused.kind==='position' && <div><dt>{t('org.level')}</dt><dd>{rankLabel(focused.item as DatabasePosition)}</dd></div>}</dl>
        </section>
        <section className="org-chart-inspector-section">
          <h4>{t('org.inspectorOverview')}</h4>
          <div className="org-chart-inspector-stats">
            {focused.kind==='department' ? <>
              <div><strong>{focusedChildren.filter(node=>node.kind==='department').length}</strong><span>{t('org.inspectorSubdepartments')}</span></div>
              <div><strong>{focusedChildren.filter(node=>node.kind==='position').length}</strong><span>{t('org.inspectorPositions')}</span></div>
              <div className="org-chart-inspector-stats__wide"><strong>{subtreePeople(focused)}</strong><span>{t('org.inspectorBranchEmployees')}</span></div>
            </> : <>
              <div><strong>{(focused.item as DatabasePosition).employeeCount}</strong><span>{t('org.inspectorCurrentEmployees')}</span></div>
              <div><strong>{(focused.item as DatabasePosition).assignmentCount}</strong><span>{t('org.treeAssignments')}</span></div>
            </>}
          </div>
          {focused.kind==='position' && <p className="org-chart-inspector-note">{t('org.inspectorAssignmentHistory')}</p>}
        </section>
        <section className="org-chart-inspector-section">
          <h4>{t('org.inspectorDirectItems')}<span>{focusedChildren.length}</span></h4>
          {focusedChildren.length ? <ul className="org-chart-inspector-children">{focusedChildren.map(child=><li key={child.key}>
            <button type="button" onClick={()=>navigateInspector(child.key)}>
              {child.kind==='department' ? <IconFolder aria-hidden="true" /> : <IconBriefcase aria-hidden="true" />}
              <span><strong>{child.item.name}</strong><small>{child.kind==='position' ? rankLabel(child.item as DatabasePosition) : t('org.department')}</small></span>
              <IconChevron aria-hidden="true" />
            </button>
          </li>)}</ul> : <p className="org-chart-inspector-note">{t('org.inspectorNoChildren')}</p>}
        </section>
      </div>
      {focusedActions && <footer className="org-chart-inspector-actions" aria-label={t('org.actions')}><div>{focusedActions}</div></footer>}
    </aside> : null}</div></DataTable>
  </TablePanel>
}
