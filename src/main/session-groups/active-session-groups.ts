import { readActiveProfileDirectory } from '../orca-profiles/active-profile-directory'
import { SessionGroupStore } from './session-group-store'

let store: SessionGroupStore | null = null

/** The running profile's groups; a profile switch restarts the app. */
export async function activeSessionGroups(): Promise<SessionGroupStore> {
  if (!store) {
    const directory = await readActiveProfileDirectory()
    store ??= new SessionGroupStore(directory)
  }
  return store
}

/** Tells cleanup which conversations sit in a group: those outlive their workspace. */
export async function loadGroupedSessionCheck(): Promise<{
  holdsChat: (chatId: string) => boolean
  holdsTranscript: (filePath: string) => boolean
}> {
  const { members } = await (await activeSessionGroups()).load()
  const grouped = members.filter(({ groupId }) => groupId !== null)
  const chats = new Set(grouped.map(({ chatId }) => chatId))
  const paths = new Set(grouped.map(({ snapshot }) => snapshot?.filePath))
  const sessionIds = grouped.flatMap(({ sessionId }) => (sessionId ? [sessionId] : []))
  return {
    holdsChat: (chatId) => chats.has(chatId),
    // An agent can compress or move a transcript after it was grouped; its name keeps the id.
    holdsTranscript: (filePath) =>
      paths.has(filePath) || sessionIds.some((sessionId) => filePath.includes(sessionId))
  }
}
