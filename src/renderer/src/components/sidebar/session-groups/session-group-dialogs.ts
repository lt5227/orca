import { useEffect, useState, useSyncExternalStore } from 'react'
import type {
  SessionGroup,
  SessionGroupPlacement
} from '#shared/session-groups/session-group-types'
import type { SessionToRename } from './session-group-rename'

export type SessionGroupDialog =
  | {
      kind: 'create-group'
      repoId: string
      /** The iteration to make a subgroup in. */
      parent: SessionGroup | null
      /** Sessions to move into the new group. */
      sessions?: SessionGroupPlacement[]
      onCreated?: (name: string) => void
    }
  | { kind: 'rename-group'; group: SessionGroup }
  | { kind: 'rename-session'; row: SessionToRename; name: string }
  | { kind: 'new-session'; group: SessionGroup }
  | { kind: 'new-team-chat'; group: SessionGroup }

let dialog: SessionGroupDialog | null = null
const hosts: symbol[] = []
const listeners = new Set<() => void>()

function notify(): void {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function openSessionGroupDialog(next: SessionGroupDialog): void {
  dialog = next
  notify()
}

export function closeSessionGroupDialog(): void {
  dialog = null
  notify()
}

/** The sidebar and each history panel can show the dialog; only the newest of them does. */
export function useHostedSessionGroupDialog(): SessionGroupDialog | null {
  const [host] = useState(() => Symbol('session-group-dialogs'))
  useEffect(() => {
    hosts.push(host)
    notify()
    return () => {
      hosts.splice(hosts.indexOf(host), 1)
      notify()
    }
  }, [host])
  return useSyncExternalStore(subscribe, () => (hosts.at(-1) === host ? dialog : null))
}
