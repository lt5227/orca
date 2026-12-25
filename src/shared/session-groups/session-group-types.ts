import type { AiVaultSession } from '../ai-vault/contracts/ai-vault-types'

export const SESSION_GROUP_NAME_MAX_LENGTH = 80

/** An iteration, or a subgroup inside one. Groups nest no deeper than that. */
export type SessionGroup = {
  id: string
  /** The repo it was made in: a project's own key changes once its remote is known. */
  repoId: string
  /** The iteration a subgroup sits in; null for an iteration. */
  parentId: string | null
  name: string
  createdAt: number
  /** Subgroups only. */
  completedAt?: number
  /** Iterations only; their subgroups are archived with them. */
  archivedAt?: number
}

/** What names one conversation: its Orca chat, its agent's own session id, or both. */
export type SessionGroupConversation = {
  agent: string
  sessionId?: string
  chatId?: string
}

/** The listed session, kept so one older than the history list still shows and opens. */
export type SessionGroupSnapshot = Omit<
  AiVaultSession,
  'firstUserPrompt' | 'lastUserPrompt' | 'hostPairingRevision'
>

export type SessionGroupMember = SessionGroupConversation & {
  id: string
  /** Null keeps the name of a session that left its group. */
  groupId: string | null
  /** The name given in Orca. A chat keeps its own instead. */
  alias?: string
  /** The session's own title when that name was given; another one later replaces the name. */
  aliasOver?: string
  /** The session was renamed in its agent since. */
  aliasPassed?: true
  completedAt?: number
  placedAt: number
  /** Where a session started from a group runs, until history lists it. */
  workspaceId?: string
  /** The terminal it was started in, until its agent reports a session id. */
  launchTabId?: string
  /** Deleted, but kept so it returns to its group if it comes back. */
  missing?: true
  snapshot?: SessionGroupSnapshot
}

export type SessionGroupsState = {
  groups: SessionGroup[]
  members: SessionGroupMember[]
}

/** A session to put somewhere, with what history knows of it. */
export type SessionGroupPlacement = SessionGroupConversation &
  Pick<SessionGroupMember, 'id' | 'alias' | 'workspaceId' | 'launchTabId' | 'snapshot'>

export type SessionGroupOperation =
  | { type: 'create-group'; group: Pick<SessionGroup, 'id' | 'repoId' | 'parentId' | 'name'> }
  | { type: 'rename-group'; groupId: string; name: string }
  | { type: 'move-subgroup'; groupId: string; parentId: string }
  | { type: 'complete-subgroup'; groupId: string; completed: boolean }
  | { type: 'archive-iteration'; groupId: string; archived: boolean }
  | { type: 'dissolve-group'; groupId: string }
  /** A null group takes the sessions out of theirs. */
  | { type: 'place'; groupId: string | null; sessions: SessionGroupPlacement[] }
  /** `over` is the title shown until now, unless it only stands in for one. */
  | { type: 'rename-session'; session: SessionGroupPlacement; alias: string; over?: string }
  | { type: 'complete-session'; memberId: string; completed: boolean }
  /** What a listing or a launch learned about members; never moves them. */
  | { type: 'learn'; sessions: SessionGroupPlacement[] }
  | { type: 'mark-missing'; memberIds: string[]; missing: boolean }

export const EMPTY_SESSION_GROUPS: SessionGroupsState = { groups: [], members: [] }
