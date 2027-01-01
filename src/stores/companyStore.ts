import { create } from 'zustand'
import { useAuthStore } from '@/stores/authStore'
import type { CompanyGroupRecord } from '@/mocks/data/identity'

export type CompanyOption = { value: string; label: string }
export type CompanyGroupOption = CompanyGroupRecord & { hasFullAccess: boolean }

export const COMPANY_STORAGE_KEY = 'aios.companyId'
const GROUP_STORAGE_KEY = 'aios.companyGroupId'

type CompanyState = {
  /** Active companies, as returned by the identity service. */
  companies: CompanyOption[]
  /** Accessible groups, including groups with no accessible companies. */
  groups: CompanyGroupOption[]
  companyId: string
  /** Group currently shown in the persistent top-level picker. */
  selectedGroupId: string | null
  /**
   * Company whose group the top bar previews. Set while hovering a row in the
   * sidebar company panel; `null` means "follow the active company". A company
   * that belongs to no group previews as empty, which is the point: the strip
   * must not keep showing the previously previewed group.
   */
  previewCompanyId: string | null
  /**
   * Whether the sidebar GROUP COMPANIES panel is open. The top company strip is
   * a picker for that panel, so it exists only while this is true - the strip
   * must not sit there taking a row when nobody is switching company.
   * Session state only - deliberately not persisted.
   */
  panelOpen: boolean
  /**
   * Group whose companies the strip is holding open after the user clicked that
   * row in the panel. Clicking a level-2 row is a *step*, not a decision: it
   * lifts that group's companies into the strip and keeps them there until one
   * is picked. `null` = no pending choice. Session state only.
   */
  pinnedGroupId: string | null
  /**
   * True while the pointer is over the top company strip. The strip sits outside
   * the sidebar, so without this flag the panel's hover grace timer would
   * collapse the strip before the pointer ever reaches it. Can only be true
   * while `panelOpen` is true - see `setPanelOpen`.
   */
  stripHovered: boolean
  catalogReady: boolean
  setData: (companies: CompanyOption[], groups: CompanyGroupRecord[], catalogReady?: boolean) => void
  renameCompany: (companyId: string, name: string) => void
  setCompany: (companyId: string) => void
  setSelectedGroup: (groupId: string | null) => void
  setPreviewCompany: (companyId: string | null) => void
  setPanelOpen: (panelOpen: boolean) => void
  setStripHovered: (stripHovered: boolean) => void
  setPinnedGroup: (groupId: string | null) => void
}

function readStoredCompanyId(): string {
  try {
    return window.localStorage.getItem(COMPANY_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

function readStoredGroupId(): string | null {
  try {
    return window.localStorage.getItem(GROUP_STORAGE_KEY)
  } catch {
    return null
  }
}

/** Group that contains the given company, if any. */
export function findCompanyGroup(
  groups: CompanyGroupRecord[],
  companyId: string,
): CompanyGroupRecord | null {
  if (!companyId) {
    return null
  }
  return groups.find((group) => group.companyIds.includes(companyId)) ?? null
}

export const useCompanyStore = create<CompanyState>((set, get) => ({
  companies: [],
  groups: [],
  companyId: readStoredCompanyId(),
  selectedGroupId: readStoredGroupId(),
  previewCompanyId: null,
  panelOpen: false,
  pinnedGroupId: null,
  stripHovered: false,
  catalogReady: false,
  setData: (companies, groups, catalogReady = true) => {
    const current = get().companyId || readStoredCompanyId()
    const allowedIds = new Set(companies.map(item => item.value))
    const availableGroups = groups.map(group => ({
      ...group,
      hasFullAccess: group.companyIds.length > 0 && group.companyIds.every(id => allowedIds.has(id)),
      companyIds: group.companyIds.filter(id => allowedIds.has(id)),
    }))
    const savedGroupId = get().selectedGroupId ?? readStoredGroupId()
    const selectedGroupId = availableGroups.some(group => group.id === savedGroupId) ? savedGroupId : null
    const currentIsValid = current && companies.some((item) => item.value === current)
    const currentBelongsToSelectedGroup = Boolean(selectedGroupId && availableGroups.some(group => group.id === selectedGroupId && group.companyIds.includes(current)))
    const next = selectedGroupId && !currentBelongsToSelectedGroup
      ? ''
      : currentIsValid
        ? current
        : ''
    if (next && next !== current) {
      try {
        window.localStorage.setItem(COMPANY_STORAGE_KEY, next)
      } catch {
        /* storage unavailable - keep the in-memory value */
      }
    }
    const activeGroupId = selectedGroupId ?? availableGroups.find(group => group.companyIds.includes(next))?.id ?? null
    set({ companies, groups: availableGroups, companyId: next, selectedGroupId: activeGroupId, previewCompanyId: null, pinnedGroupId: null, catalogReady })
  },
  renameCompany: (companyId, name) => set(state => ({
    companies: state.companies.map(company => company.value === companyId ? { ...company, label: name } : company),
  })),
  setCompany: (companyId) => {
    if (!companyId) {
      try {
        window.localStorage.setItem(COMPANY_STORAGE_KEY, '')
      } catch {
        /* storage unavailable - keep the in-memory value */
      }
      set({ companyId: '' })
      return
    }
    if (!get().companies.some(item => item.value === companyId)) return
    try {
      window.localStorage.setItem(COMPANY_STORAGE_KEY, companyId)
    } catch {
      /* storage unavailable - keep the in-memory value */
    }
    const group = get().groups.find(item => item.companyIds.includes(companyId))
    try {
      if (group) window.localStorage.setItem(GROUP_STORAGE_KEY, group.id)
      else window.localStorage.removeItem(GROUP_STORAGE_KEY)
    } catch {
      /* storage unavailable - keep the in-memory value */
    }
    set({ companyId, selectedGroupId: group?.id ?? null })
  },
  setSelectedGroup: (selectedGroupId) => {
    if (selectedGroupId && !get().groups.some(group => group.id === selectedGroupId)) return
    try {
      if (selectedGroupId) window.localStorage.setItem(GROUP_STORAGE_KEY, selectedGroupId)
      else window.localStorage.removeItem(GROUP_STORAGE_KEY)
      window.localStorage.setItem(COMPANY_STORAGE_KEY, '')
    } catch {
      /* storage unavailable - keep the in-memory value */
    }
    set({ selectedGroupId, companyId: '' })
  },
  setPreviewCompany: (previewCompanyId) => {
    if (previewCompanyId && !get().companies.some(item => item.value === previewCompanyId)) return
    if (get().previewCompanyId !== previewCompanyId) {
      set({ previewCompanyId })
    }
  },
  setPanelOpen: (panelOpen) => {
    if (get().panelOpen === panelOpen) {
      return
    }
    // Closing the panel unmounts the strip, so its hover flag can never fire a
    // mouseleave afterwards - reset it here or the panel would stop auto-hiding.
    set(panelOpen ? { panelOpen } : { panelOpen, stripHovered: false })
  },
  setStripHovered: (stripHovered) => {
    if (get().stripHovered !== stripHovered) {
      set({ stripHovered })
    }
  },
  setPinnedGroup: (pinnedGroupId) => {
    if (get().pinnedGroupId !== pinnedGroupId) {
      set({ pinnedGroupId })
    }
  },
}))

useAuthStore.subscribe((state, previous) => {
  if (state.user?.id !== previous.user?.id || state.accessToken !== previous.accessToken) {
    useCompanyStore.getState().setData([], [], false)
  }
})
