import { normalizeAgentSessionConversationName } from '#shared/agent-session/conversation-naming/agent-session-conversation-name'
import type { AiVaultListResult, AiVaultSession } from '#shared/ai-vault/contracts/ai-vault-types'
import { isOrcaJournalSessionPath } from '#shared/ai-vault/session-display/orca-journal-session-path'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { agentRenamesShow } from '#shared/session-groups/session-names'
import { historyRowOwnershipLookup } from '../structured-sessions/history-row-ownership-lookup'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  agentTitleKey,
  agentTitleMemory,
  type SeenAgentTitle
} from '../../session-names/agent-title-memory'
import { chatRenames } from '../../session-names/chat-renames-in-flight'
import { isHandMadeTitle } from './hand-made-title'

/**
 * Names a chat after a rename made in its agent, before the scan that saw it is listed. The scan
 * goes by its start: one that began before a rename may have read the name from before it.
 */
export async function followAgentRenames(
  result: AiVaultListResult,
  startedAt: number
): Promise<AiVaultListResult> {
  try {
    await follow(result.sessions, startedAt)
  } catch (error) {
    console.warn('[session-names] could not follow the names given in agents:', error)
  }
  return result
}

async function follow(sessions: readonly AiVaultSession[], readAt: number): Promise<void> {
  const host = getStructuredAgentSessionHost()
  const ownerOf = historyRowOwnershipLookup()
  if (!host || !ownerOf) {
    return
  }
  const memory = await agentTitleMemory()
  const seen = await memory.load()
  let learned = false
  for (const session of sessions) {
    const chatId = followedChat(session, ownerOf)
    if (!chatId || chatRenames.mayPredateRename(chatId, readAt)) {
      continue
    }
    const key = agentTitleKey(chatId, session.sessionId)
    const change = agentTitleChange(seen.get(key), { title: session.title, at: readAt })
    if (change === 'none') {
      continue
    }
    await nameChatAfterAgent(host, chatId, session, change)
    seen.set(key, { title: session.title, at: readAt })
    learned = true
  }
  if (learned) {
    await memory.save()
  }
}

/** Compares a listed title with the last one seen. A listing older than that says nothing new. */
export function agentTitleChange(
  seen: SeenAgentTitle | undefined,
  listed: SeenAgentTitle
): 'none' | 'first' | 'changed' {
  if (!seen) {
    return 'first'
  }
  return listed.at <= seen.at || listed.title === seen.title ? 'none' : 'changed'
}

function followedChat(
  session: AiVaultSession,
  ownerOf: NonNullable<ReturnType<typeof historyRowOwnershipLookup>>
): string | null {
  if (
    session.executionHostId !== LOCAL_EXECUTION_HOST_ID ||
    !agentRenamesShow(session.agent) ||
    isOrcaJournalSessionPath(session.filePath)
  ) {
    return null
  }
  const owner = ownerOf(session)
  return owner?.role === 'head' ? owner.sessionId : null
}

async function nameChatAfterAgent(
  host: NonNullable<ReturnType<typeof getStructuredAgentSessionHost>>,
  chatId: string,
  session: AiVaultSession,
  change: 'first' | 'changed'
): Promise<void> {
  const record = host.deps.store.getRecord(chatId)
  const name = normalizeAgentSessionConversationName(session.title)
  if (!record || !name || showsName(name, record.conversationName)) {
    return
  }
  // A title met for the first time may be older than the name the user gave the chat.
  if (change === 'first' && record.conversationNameSource === 'user') {
    return
  }
  const handMade = await isHandMadeTitle(session)
  if (handMade === false || (change === 'first' && !handMade)) {
    return
  }
  await (handMade || record.conversationNameSource === 'user'
    ? chatRenames.adopt(chatId, name, () =>
        host.mutations.setUserConversationName(chatId, name, 'rename')
      )
    : host.deps.conversationNaming?.setProviderName(chatId, name))
}

/** History cuts a long title short, so its start is all there is to compare. */
function showsName(title: string, name: string | undefined): boolean {
  return name === title || (title.endsWith('...') && name?.startsWith(title.slice(0, -3)) === true)
}
