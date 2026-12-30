import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'orca.sidebar.sessionGroups.v1'

type ViewState = {
  /** The sidebar shows groups instead of workspaces. */
  shown: boolean
  /** Sessions sit under a row per agent. */
  byAgent: boolean
  /** Rows folded or unfolded by hand; the rest keep their default. */
  folded: Readonly<Record<string, boolean>>
}

let view: ViewState = readSaved()
const listeners = new Set<() => void>()

function readSaved(): ViewState {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (saved && typeof saved === 'object') {
      const shown = 'shown' in saved && saved.shown === true
      const folded = 'folded' in saved && saved.folded ? Object.entries(saved.folded) : []
      return {
        shown,
        byAgent: 'byAgent' in saved && saved.byAgent === true,
        folded: Object.fromEntries(folded.filter(([, value]) => typeof value === 'boolean'))
      }
    }
  } catch {
    // Unreadable or blocked storage: start on workspaces.
  }
  return { shown: false, byAgent: false, folded: {} }
}

function update(next: ViewState): void {
  view = next
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // The choice lasts until the window closes.
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSessionGroupView(): ViewState {
  return useSyncExternalStore(subscribe, () => view)
}

export function showSessionGroups(shown: boolean): void {
  update({ ...view, shown })
}

export function groupSessionsByAgent(byAgent: boolean): void {
  update({ ...view, byAgent })
}

export function foldSessionGroupRow(key: string, folded: boolean): void {
  update({ ...view, folded: { ...view.folded, [key]: folded } })
}
