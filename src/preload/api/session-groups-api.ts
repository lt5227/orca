import type { AiVaultSession } from '../../shared/ai-vault/contracts/ai-vault-types'
import type { AgentSessionRenameOutcome } from '../../shared/session-groups/session-names'
import type {
  SessionGroupOperation,
  SessionGroupsState
} from '../../shared/session-groups/session-group-types'

/** The user's session groups, kept by this desktop. */
export type SessionGroupsApi = {
  get: () => Promise<SessionGroupsState>
  apply: (operation: SessionGroupOperation) => Promise<SessionGroupsState>
  /** Hides those of these members whose session was deleted. */
  checkMissing: (memberIds: string[]) => Promise<void>
  /** Gives a session that is no Orca chat its name in the agent. */
  renameInAgent: (
    session: Pick<AiVaultSession, 'agent' | 'sessionId' | 'filePath' | 'executionHostId'>,
    name: string
  ) => Promise<AgentSessionRenameOutcome>
  /** What the agent did with a chat's last new name; null when it was sent none. */
  chatRenameOutcome: (chatId: string) => Promise<AgentSessionRenameOutcome | null>
  onChanged: (callback: (state: SessionGroupsState) => void) => () => void
}
