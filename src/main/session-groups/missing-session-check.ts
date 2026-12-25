import { access } from 'node:fs/promises'
import { historyRowOfDeletedChat } from '../ai-vault/structured-sessions/history-row-ownership-lookup'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { splitOrcaJournalSessionPath } from '../../shared/ai-vault/session-display/orca-journal-session-path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import type { SessionGroupMember } from '../../shared/session-groups/session-group-types'

/** Members that are provably deleted; one that merely isn't listed or can't be read stays. */
export async function findMissingSessionGroupMembers(
  members: readonly SessionGroupMember[]
): Promise<string[]> {
  const ofDeletedChat = historyRowOfDeletedChat()
  const deletedChats = getStructuredAgentSessionHost()?.deps.store.deletedChats
  const checked = await Promise.all(
    members.map(async ({ id, chatId, snapshot }) => {
      const deleted =
        (chatId !== undefined && deletedChats?.hasSession(chatId) === true) ||
        (snapshot !== undefined &&
          (ofDeletedChat?.(snapshot) === true || (await fileIsGone(snapshot.filePath))))
      return deleted ? [id] : []
    })
  )
  return checked.flat()
}

async function fileIsGone(filePath: string): Promise<boolean> {
  if (!filePath || splitOrcaJournalSessionPath(filePath)) {
    return false
  }
  try {
    await access(filePath)
    return false
  } catch (error) {
    return isDefinitiveAbsence(error)
  }
}
