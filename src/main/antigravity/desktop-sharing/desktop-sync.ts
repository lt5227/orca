import type { AntigravityDesktopSyncResult } from '../../../shared/agent-session/antigravity-desktop/antigravity-desktop-sync'
import { invalidateAiVaultSessionListCache } from '../../ai-vault/listing/cached-session-list'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { createAntigravityDesktopActivity } from './desktop-activity'
import { antigravityDesktopChat, readAntigravityDesktopChatState } from './desktop-chat'
import { antigravityDesktopSharingOn } from './desktop-sharing-switch'

/** Revision each shown chat last caught up to, so an unchanged one opens no files. */
const caughtUpTo = new WeakMap<StructuredAgentSessionHost, Map<string, number>>()

const activity = createAntigravityDesktopActivity(() => invalidateAiVaultSessionListCache())

/** Answers one ask from a shown chat or history list, and catches the chat up on what the desktop
 *  app added. Only reads the app's files. */
export async function syncAntigravityDesktop(
  host: StructuredAgentSessionHost | null,
  sessionId: string | undefined
): Promise<AntigravityDesktopSyncResult> {
  const enabled = antigravityDesktopSharingOn()
  if (!enabled) {
    activity.stop()
  }
  const listRevision = enabled ? activity.revision() : 0
  const chat =
    host && sessionId
      ? await antigravityDesktopChat(host.deps.store.getConversation(sessionId))
      : null
  if (!host || !sessionId || !chat) {
    return { enabled, listRevision }
  }
  const state = await readAntigravityDesktopChatState(chat, host.reads.agentRunning(sessionId))
  if (enabled && !host.reads.agentRunning(sessionId)) {
    const revisions = caughtUpTo.get(host) ?? new Map<string, number>()
    caughtUpTo.set(host, revisions)
    if (revisions.get(sessionId) !== listRevision) {
      await host.reads.refreshAtRestHistory(sessionId)
      revisions.set(sessionId, listRevision)
    }
  }
  return { enabled, listRevision, chat: state }
}
