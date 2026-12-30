import type { SessionGroupsState } from '#shared/session-groups/session-group-types'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { chatConversations } from '../native-chat/agent-session-wire/host/structured-provider-session-ownership'
import { readActiveProfileDirectory } from '../orca-profiles/active-profile-directory'
import { SessionGroupStore } from './session-group-store'

let store: SessionGroupStore | null = null
let notify: ((state: SessionGroupsState) => void) | undefined

export function onSessionGroupsChanged(listener: (state: SessionGroupsState) => void): void {
  notify = listener
}

/** The running profile's groups; a profile switch restarts the app. */
export async function activeSessionGroups(): Promise<SessionGroupStore> {
  if (!store) {
    const directory = await readActiveProfileDirectory()
    store ??= new SessionGroupStore(directory, (state) => notify?.(state))
  }
  return store
}

/** Tells cleanup which conversations sit in a group: those outlive their workspace. */
export async function loadGroupedSessionCheck(
  profile: Pick<RuntimeStore, 'getBotsIncludingPending'>
): Promise<{
  holdsChat: (chatId: string) => boolean
  holdsTranscript: (filePath: string) => boolean
}> {
  const { members } = await (await activeSessionGroups()).load()
  const grouped = members.filter(({ groupId }) => groupId !== null)
  const chats = new Set(grouped.map(({ chatId }) => chatId))
  const paths = new Set(grouped.map(({ snapshot }) => snapshot?.filePath))
  const sessionIds = grouped.flatMap(({ sessionId }) => (sessionId ? [sessionId] : []))
  // A recycled chat keeps every /clear segment and each underlying provider transcript.
  const records = getStructuredAgentSessionHost()?.deps.store
  for (const bot of profile.getBotsIncludingPending()) {
    for (const chat of bot.trashedChats ?? []) {
      chats.add(chat.chatId)
      for (const id of chat.sessionIds) {
        chats.add(id)
        const record = records?.getRecord(id)
        if (record) {
          for (const held of chatConversations(record)) {
            if (held.providerSessionId) {
              sessionIds.push(held.providerSessionId)
            }
          }
        }
      }
    }
  }
  return {
    holdsChat: (chatId) => chats.has(chatId),
    // An agent can compress or move a transcript after it was grouped; its name keeps the id.
    holdsTranscript: (filePath) =>
      paths.has(filePath) || sessionIds.some((sessionId) => filePath.includes(sessionId))
  }
}
