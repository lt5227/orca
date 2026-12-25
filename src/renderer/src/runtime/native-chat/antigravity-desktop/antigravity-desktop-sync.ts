// Asks a chat host about the conversations it shares with Antigravity's desktop app.

import { useEffect, useSyncExternalStore } from 'react'
import {
  ANTIGRAVITY_DESKTOP_SYNC_METHOD,
  type AntigravityDesktopSyncResult
} from '../../../../../shared/agent-session/antigravity-desktop/antigravity-desktop-sync'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callStructuredAgentSession } from '../requests/structured-agent-session-call'

const sharingHosts = new Set<string>()
const listeners = new Set<() => void>()
let version = 0

const hostKey = (target: RuntimeClientTarget): string =>
  target.kind === 'local' ? 'local' : target.environmentId

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** As the host last answered: older hosts, other platforms and a turned-off setting all say no. */
export function antigravityDesktopSharedOn(target: RuntimeClientTarget): boolean {
  return sharingHosts.has(hostKey(target))
}

/** Changes when any host's answer does, for callers that read `antigravityDesktopSharedOn`. */
export function useAntigravityDesktopSharingVersion(): number {
  return useSyncExternalStore(subscribe, () => version)
}

export async function syncAntigravityDesktop(
  target: RuntimeClientTarget,
  sessionId?: string
): Promise<AntigravityDesktopSyncResult> {
  const result = await callStructuredAgentSession<AntigravityDesktopSyncResult>(
    target,
    ANTIGRAVITY_DESKTOP_SYNC_METHOD,
    sessionId ? { sessionId } : {}
  )
  const key = hostKey(target)
  if (sharingHosts.has(key) !== result.enabled) {
    if (result.enabled) {
      sharingHosts.add(key)
    } else {
      sharingHosts.delete(key)
    }
    version++
    listeners.forEach((listener) => listener())
  }
  return result
}

/** Runs `ask` while this window shows, waiting what it returns before the next, until stopped. */
function askWhileVisible(ask: () => Promise<number>): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let ended = false
  let asking = false
  const run = async (): Promise<void> => {
    if (ended || asking || document.visibilityState !== 'visible') {
      return
    }
    asking = true
    try {
      const wait = await ask()
      if (!ended) {
        timer = setTimeout(() => void run(), wait)
      }
    } finally {
      asking = false
    }
  }
  const onVisibility = (): void => {
    clearTimeout(timer)
    void run()
  }
  document.addEventListener('visibilitychange', onVisibility)
  void run()
  return () => {
    ended = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

/** `ask` never rejects; null stops asking. */
export function useAskWhileVisible(ask: (() => Promise<number>) | null): void {
  useEffect(() => (ask ? askWhileVisible(ask) : undefined), [ask])
}
