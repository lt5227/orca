import { useEffect } from 'react'
import {
  aiVaultForcedRescanDelay,
  claimAiVaultForcedRescan
} from '@/components/right-sidebar/ai-vault/scanning/ai-vault-forced-rescan-budget'
import { ownWorkspaceValues } from '@/lib/workspace/ownership/own-workspace-entries'
import { useAppStore } from '@/store/index'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { refreshOpenLists } from './session-group-history-events'

// Focus also moves between parts of the window, which is no trip to another app.
const AWAY_MS = 2_000
const CHAT_LIMIT = 100

/** Coming back to Orca looks once for sessions renamed in their agents meanwhile. */
export function useSessionNameCheck(): void {
  useEffect(() => {
    let leftAt = Infinity
    let pending: ReturnType<typeof setTimeout> | null = null
    const check = (): void => {
      pending = null
      if (claimAiVaultForcedRescan()) {
        lookForNewNames()
      } else {
        pending = setTimeout(check, aiVaultForcedRescanDelay())
      }
    }
    const leave = (): void => {
      leftAt = Date.now()
    }
    const comeBack = (): void => {
      if (Date.now() - leftAt >= AWAY_MS && !pending) {
        check()
      }
    }
    window.addEventListener('blur', leave)
    window.addEventListener('focus', comeBack)
    return () => {
      window.removeEventListener('blur', leave)
      window.removeEventListener('focus', comeBack)
      if (pending) {
        clearTimeout(pending)
      }
    }
  }, [])
}

function lookForNewNames(): void {
  if (refreshOpenLists() || !hasOpenChats()) {
    return
  }
  // Listing is what makes the desktop compare the chats' names; the result isn't needed.
  void window.api.aiVault
    .listSessions({
      limit: CHAT_LIMIT,
      force: true,
      background: true,
      executionHostScope: LOCAL_EXECUTION_HOST_ID
    })
    .catch((error: unknown) => console.warn('[session-groups] names not checked', error))
}

function hasOpenChats(): boolean {
  return ownWorkspaceValues(useAppStore.getState().unifiedTabsByWorktree).some((tabs) =>
    tabs.some(({ contentType }) => contentType === 'agent-session')
  )
}
