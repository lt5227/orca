import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import {
  EMPTY_SESSION_GROUPS,
  type SessionGroupOperation,
  type SessionGroupsState
} from '../../../../shared/session-groups/session-group-types'

export type SessionGroupsSnapshot =
  | { status: 'loading' | 'failed'; state: SessionGroupsState }
  | { status: 'ready'; state: SessionGroupsState }

let snapshot: SessionGroupsSnapshot = { status: 'loading', state: EMPTY_SESSION_GROUPS }
let started = false
const listeners = new Set<() => void>()

function publish(next: SessionGroupsSnapshot): void {
  snapshot = next
  listeners.forEach((listener) => listener())
}

/** Groups live on the desktop, so the web client has none. */
export function sessionGroupsAvailable(): boolean {
  return window.api?.sessionGroups !== undefined
}

export function loadSessionGroups(): void {
  const api = window.api?.sessionGroups
  if (!api) {
    return
  }
  if (!started) {
    started = true
    api.onChanged((state) => publish({ status: 'ready', state }))
  }
  if (snapshot.status === 'ready') {
    return
  }
  void api.get().then(
    (state) => publish({ status: 'ready', state }),
    (error: unknown) => {
      console.error('[session-groups] load failed', error)
      publish({ status: 'failed', state: EMPTY_SESSION_GROUPS })
    }
  )
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  loadSessionGroups()
  return () => listeners.delete(listener)
}

export function readSessionGroups(): SessionGroupsSnapshot {
  return snapshot
}

export function useSessionGroups(): SessionGroupsSnapshot {
  return useSyncExternalStore(subscribe, readSessionGroups, readSessionGroups)
}

/** Null when it could not be saved, which the user is told unless `quiet`. */
export async function applySessionGroups(
  operation: SessionGroupOperation,
  { quiet = false }: { quiet?: boolean } = {}
): Promise<SessionGroupsState | null> {
  try {
    const state = await window.api.sessionGroups?.apply(operation)
    if (!state) {
      return null
    }
    publish({ status: 'ready', state })
    return state
  } catch (error) {
    console.error('[session-groups] save failed', error)
    if (!quiet) {
      toast.error(translate('sessionGroups.saveFailed', 'Could not save the session groups.'))
    }
    return null
  }
}
