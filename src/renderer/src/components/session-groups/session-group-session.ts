import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import {
  isAiVaultSessionResumableContent,
  type AiVaultAgent,
  type AiVaultSession
} from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type {
  SessionGroupMember,
  SessionGroupPlacement,
  SessionGroupsState,
  SessionGroupSnapshot
} from '../../../../shared/session-groups/session-group-types'

/** Only sessions on this computer can be grouped for now. */
export function canGroupSession(session: Pick<AiVaultSession, 'executionHostId' | 'subagent'>) {
  return session.executionHostId === LOCAL_EXECUTION_HOST_ID && !session.subagent
}

export function sessionPlacement(session: AiVaultSession, alias?: string): SessionGroupPlacement {
  return {
    id: createNonSecureContextUuid(),
    agent: session.agent,
    ...(session.sessionId ? { sessionId: session.sessionId } : {}),
    ...(session.structuredSession
      ? {
          chatId: session.structuredSession.sessionId,
          workspaceId: session.structuredSession.workspaceId
        }
      : {}),
    ...(alias === undefined ? {} : { alias }),
    snapshot: sessionSnapshot(session)
  }
}

/** A member goes by what already names it: its session here may be a stand-in. */
export function rowPlacement(row: {
  session: AiVaultSession
  member: SessionGroupMember | null
}): SessionGroupPlacement {
  if (!row.member) {
    return sessionPlacement(row.session)
  }
  const { id, agent, sessionId, chatId } = row.member
  return { id, agent, sessionId, chatId }
}

function sessionSnapshot(session: AiVaultSession): SessionGroupSnapshot {
  const {
    firstUserPrompt: _first,
    lastUserPrompt: _last,
    hostPairingRevision: _pairing,
    ...kept
  } = session
  return {
    ...kept,
    // The conversation's text stays out of the file; the count alone keeps the session resumable.
    messageCount: Math.max(kept.messageCount, isAiVaultSessionResumableContent(session) ? 1 : 0),
    previewMessages: []
  }
}

/** What to show and open for a member history did not list. */
export function memberSession(member: SessionGroupMember, title: string): AiVaultSession {
  const chat =
    member.chatId && member.workspaceId
      ? { structuredSession: { sessionId: member.chatId, workspaceId: member.workspaceId } }
      : {}
  if (member.snapshot) {
    return { ...member.snapshot, ...chat }
  }
  return {
    id: member.id,
    executionHostId: LOCAL_EXECUTION_HOST_ID,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: set from the launched agent; history lists every agent a group can start.
    agent: member.agent as AiVaultAgent,
    sessionId: member.sessionId ?? '',
    title,
    titleKind: 'fallback',
    cwd: null,
    branch: null,
    model: null,
    filePath: '',
    codexHome: null,
    createdAt: null,
    updatedAt: new Date(member.placedAt).toISOString(),
    modifiedAt: new Date(member.placedAt).toISOString(),
    messageCount: 0,
    totalTokens: 0,
    previewMessages: [],
    queuedMessageCount: 0,
    subagentTranscriptCount: 0,
    resumeCommand: '',
    subagent: null,
    ...chat
  }
}

/** Finds a session's member by its chat or its agent's own id. */
export function sessionMemberLookup(
  state: SessionGroupsState
): (session: AiVaultSession) => SessionGroupMember | null {
  const byChat = new Map<string, SessionGroupMember>()
  const bySession = new Map<string, SessionGroupMember>()
  for (const member of state.members) {
    if (member.chatId) {
      byChat.set(member.chatId, member)
    }
    if (member.sessionId) {
      bySession.set(`${member.agent}\0${member.sessionId}`, member)
    }
  }
  return (session) =>
    (session.structuredSession && byChat.get(session.structuredSession.sessionId)) ??
    bySession.get(`${session.agent}\0${session.sessionId}`) ??
    null
}
