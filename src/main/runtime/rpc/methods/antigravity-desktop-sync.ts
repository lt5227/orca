import { defineMethod } from '../core'
import { ANTIGRAVITY_DESKTOP_SYNC_METHOD } from '../../../../shared/agent-session/antigravity-desktop/antigravity-desktop-sync'
import { AntigravityDesktopSyncParams } from '../../../../shared/rpc-contract/antigravity-desktop-params'
import { installAntigravityDesktopSharing } from '../../../antigravity/desktop-sharing/desktop-sharing-switch'
import { syncAntigravityDesktop } from '../../../antigravity/desktop-sharing/desktop-sync'
import { requireInstalledStructuredHost } from './structured-sessions/creation/structured-agent-session-gate'

export const ANTIGRAVITY_DESKTOP_METHODS = [
  defineMethod({
    name: ANTIGRAVITY_DESKTOP_SYNC_METHOD,
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: AntigravityDesktopSyncParams,
    handler: async ({ sessionId }, ctx) => {
      // The history list asks before this process has built a chat host.
      installAntigravityDesktopSharing(() => ctx.runtime.requireStore().getSettings())
      return syncAntigravityDesktop(
        sessionId ? await requireInstalledStructuredHost(ctx, sessionId, true) : null,
        sessionId
      )
    }
  })
]
