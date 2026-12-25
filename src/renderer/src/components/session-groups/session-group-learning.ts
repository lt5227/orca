import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type {
  SessionGroupMember,
  SessionGroupPlacement,
  SessionGroupsState
} from '../../../../shared/session-groups/session-group-types'
import { learnUnderName } from '../../../../shared/session-groups/session-names'
import { sessionMemberLookup, sessionPlacement } from './session-group-session'

const HOUR_MS = 60 * 60 * 1000

export type MemberSession = { member: SessionGroupMember; session: AiVaultSession }

/** Each member's one session, by member id: copies of a conversation share its agent's id. */
export function sessionsByMember(
  state: SessionGroupsState,
  sessions: readonly AiVaultSession[]
): Map<string, MemberSession> {
  const memberOf = sessionMemberLookup(state)
  const found = new Map<string, MemberSession>()
  for (const session of sessions) {
    const member = memberOf(session)
    if (!member) {
      continue
    }
    const known = found.get(member.id)
    if (!known || (!isMemberChat(known) && isMemberChat({ member, session }))) {
      found.set(member.id, { member, session })
    }
  }
  return found
}

function isMemberChat({ member, session }: MemberSession): boolean {
  return member.chatId !== undefined && session.structuredSession?.sessionId === member.chatId
}

/**
 * What the groups don't know yet of their sessions. `taught` remembers what each member was last
 * told: every save brings the state back here, so repeating one that didn't take would never end.
 */
export function sessionsToLearn(
  state: SessionGroupsState,
  sessions: readonly AiVaultSession[],
  taught: Map<string, string>
): SessionGroupPlacement[] {
  return [...sessionsByMember(state, sessions).values()].flatMap(({ member, session }) => {
    if (!knowsLess(member, session)) {
      taught.delete(member.id)
      return []
    }
    const lesson = JSON.stringify([
      session.id,
      session.sessionId,
      session.structuredSession,
      session.title,
      session.cwd,
      usedAt(session)
    ])
    if (taught.get(member.id) === lesson) {
      return []
    }
    taught.set(member.id, lesson)
    return [sessionPlacement(session)]
  })
}

function knowsLess(member: SessionGroupMember, session: AiVaultSession): boolean {
  const { snapshot } = member
  const chat = session.structuredSession
  return (
    member.missing === true ||
    snapshot === undefined ||
    (session.sessionId !== '' && member.sessionId !== session.sessionId) ||
    (chat !== undefined &&
      (member.chatId !== chat.sessionId || member.workspaceId !== chat.workspaceId)) ||
    snapshot.title !== session.title ||
    learnUnderName(member, session) !== null ||
    snapshot.filePath !== session.filePath ||
    snapshot.cwd !== session.cwd ||
    // The time only sorts sessions that history no longer lists, so it need not follow every turn.
    usedAt(session) - usedAt(snapshot) > HOUR_MS
  )
}

function usedAt(entry: { updatedAt: string | null; modifiedAt: string }): number {
  return Date.parse(entry.updatedAt ?? entry.modifiedAt) || 0
}
