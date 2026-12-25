import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { applySessionGroups, readSessionGroups } from './session-group-client'
import { sessionMemberLookup } from './session-group-session'

export type GroupedHistoryEvent =
  | { kind: 'refresh' }
  | { kind: 'renamed' }
  | { kind: 'deleted'; sessionId: string }

const listeners = new Set<(event: GroupedHistoryEvent) => void>()

export function onGroupedHistoryEvent(listener: (event: GroupedHistoryEvent) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The history panel's Refresh also covers the groups, which read their own list. */
export function refreshGroupedHistory(): void {
  listeners.forEach((listener) => listener({ kind: 'refresh' }))
}

type RefreshPanel = (args: { background: true; force: boolean; poll?: true }) => Promise<void>
const panels = new Set<RefreshPanel>()

export function onHistoryPanelRefresh(refresh: RefreshPanel): () => void {
  panels.add(refresh)
  return () => panels.delete(refresh)
}

/** Reads the lists again after a rename, which already emptied the scan cache. */
export function refreshRenamedSessions(): void {
  listeners.forEach((listener) => listener({ kind: 'renamed' }))
  panels.forEach((refresh) => void refresh({ background: true, force: false }))
}

/** Looks for names given in agents. False when no list is open to read them. */
export function refreshOpenLists(): boolean {
  refreshGroupedHistory()
  panels.forEach((refresh) => void refresh({ background: true, force: true, poll: true }))
  return listeners.size + panels.size > 0
}

const panelListeners = new Set<(session: AiVaultSession) => void>()

export function onSessionDeletedInGroups(listener: (session: AiVaultSession) => void): () => void {
  panelListeners.add(listener)
  return () => panelListeners.delete(listener)
}

/** The other way round: an open history panel drops what was deleted from the groups. */
export function noteSessionDeletedInGroups(session: AiVaultSession): void {
  panelListeners.forEach((listener) => listener(session))
}

/** Hides a deleted session at once; its group keeps its place should it come back. */
export function noteGroupedSessionDeleted(session: AiVaultSession): void {
  listeners.forEach((listener) => listener({ kind: 'deleted', sessionId: session.id }))
  const member = sessionMemberLookup(readSessionGroups().state)(session)
  if (member?.groupId) {
    void applySessionGroups(
      { type: 'mark-missing', memberIds: [member.id], missing: true },
      { quiet: true }
    )
  }
}
