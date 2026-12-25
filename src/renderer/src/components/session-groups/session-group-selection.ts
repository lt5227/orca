import { useSyncExternalStore } from 'react'
import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { canGroupSession } from './session-group-session'

/** Null while history rows are not being selected. */
let selection: ReadonlyMap<string, AiVaultSession> | null = null
const NONE: readonly AiVaultSession[] = []
let selected: readonly AiVaultSession[] = NONE
const listeners = new Set<() => void>()

function update(next: ReadonlyMap<string, AiVaultSession> | null): void {
  selection = next
  selected = next ? [...next.values()] : NONE
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function toggleHistorySelection(session: AiVaultSession): void {
  if (!canGroupSession(session)) {
    return
  }
  const next = new Map(selection)
  if (!next.delete(session.id)) {
    next.set(session.id, session)
  }
  update(next)
}

export function clearHistorySelection(): void {
  update(null)
}

export function selectedHistorySessions(): readonly AiVaultSession[] {
  return selected
}

export function useSelectedHistorySessions(): readonly AiVaultSession[] {
  return useSyncExternalStore(subscribe, selectedHistorySessions)
}

/** Null while history rows are not being selected. */
export function useHistoryRowSelected(sessionId: string): boolean | null {
  return useSyncExternalStore(subscribe, () => selection && selection.has(sessionId))
}

export function useSelectingHistory(): boolean {
  return useSyncExternalStore(subscribe, () => selection !== null)
}
