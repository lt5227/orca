import { useCallback, useRef } from 'react'
import {
  syncAntigravityDesktop,
  useAskWhileVisible
} from '@/runtime/native-chat/antigravity-desktop/antigravity-desktop-sync'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostScope
} from '../../../../../../shared/execution-host/execution-host'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'

const LOCAL_MS = 3_000
const PAIRED_HOST_MS = 15_000
const UNSHARED_MS = 60_000

/** Lists again after the Antigravity app on the shown host saved something. */
export function useAntigravityDesktopListSync(
  hostScope: ExecutionHostScope,
  refresh: (args: { background: true; force: false; poll: true }) => Promise<void>
): void {
  const listed = useRef<{ hostScope: ExecutionHostScope; revision: number } | null>(null)
  const ask = useCallback(async (): Promise<number> => {
    const target = ipcOrRuntimeTargetForHostId(
      hostScope === 'all' ? LOCAL_EXECUTION_HOST_ID : hostScope
    )
    if (!target) {
      return UNSHARED_MS
    }
    try {
      const { enabled, listRevision } = await syncAntigravityDesktop(target)
      const previous = listed.current
      listed.current = { hostScope, revision: listRevision }
      // The first answer only says where the list just shown stands.
      if (enabled && previous?.hostScope === hostScope && previous.revision !== listRevision) {
        await refresh({ background: true, force: false, poll: true })
      }
      return enabled ? (target.kind === 'local' ? LOCAL_MS : PAIRED_HOST_MS) : UNSHARED_MS
    } catch {
      return UNSHARED_MS
    }
  }, [hostScope, refresh])
  useAskWhileVisible(ask)
}
