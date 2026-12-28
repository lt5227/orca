// The chats that continue a desktop conversation, and what their pane needs to know about it.

import { activeProviderContext } from '../../../shared/agent-session/conversation-context/agent-session-provider-context'
import { agentSessionAccountHomePath } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionConversationView } from '../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { AntigravityDesktopSyncResult } from '../../../shared/agent-session/antigravity-desktop/antigravity-desktop-sync'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { isAntigravityHostAccountHome } from '../acp/antigravity-host-acp'
import {
  antigravityCanonicalAppDataDir,
  resolveAntigravitySessionSlot
} from '../sessions/antigravity-session-store'
import {
  antigravityDesktopHasOpen,
  antigravityDesktopHold,
  antigravityDesktopStartedAt,
  noteOrcaWroteDesktopConversation
} from './desktop-hold'
import { antigravityDesktopSharingOn } from './desktop-sharing-switch'
import { isAntigravityDesktopConversation } from './desktop-store'

export type AntigravityDesktopChat = { geminiDir: string; conversationId: string }

export async function antigravityDesktopChat(
  record: AgentSessionConversationView | null | undefined,
  dataDirectory = getProfileUserDataPath()
): Promise<AntigravityDesktopChat | null> {
  if (record?.provider !== 'antigravity' || !isAntigravityHostAccountHome(record.accountHome)) {
    return null
  }
  const geminiDir = agentSessionAccountHomePath(record.accountHome)
  const conversationId = activeProviderContext(record).head?.handle.nativeId
  if (!geminiDir || !conversationId) {
    return null
  }
  const ownStores = [
    resolveAntigravitySessionSlot(dataDirectory, record.sessionId, geminiDir).slotDir,
    antigravityCanonicalAppDataDir(geminiDir, false)
  ]
  return (await isAntigravityDesktopConversation({ geminiDir, conversationId, ownStores }))
    ? { geminiDir, conversationId }
    : null
}

export async function readAntigravityDesktopChatState(
  chat: AntigravityDesktopChat,
  agentRunning: boolean
): Promise<NonNullable<AntigravityDesktopSyncResult['chat']>> {
  const appRunning = (await antigravityDesktopStartedAt(chat.geminiDir)) !== null
  if (!antigravityDesktopSharingOn()) {
    return { hold: 'off', appRunning }
  }
  if (agentRunning) {
    // The unfinished answer is this chat's own; agy never takes the app's lock, so a held one isn't.
    noteOrcaWroteDesktopConversation(chat.conversationId)
    const open = await antigravityDesktopHasOpen(chat.geminiDir, chat.conversationId)
    return { hold: open ? 'open' : null, appRunning }
  }
  return { hold: await antigravityDesktopHold(chat.geminiDir, chat.conversationId), appRunning }
}
