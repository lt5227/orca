import { learnUnderName } from './session-names'
import {
  SESSION_GROUP_NAME_MAX_LENGTH,
  type SessionGroup,
  type SessionGroupConversation,
  type SessionGroupMember,
  type SessionGroupOperation,
  type SessionGroupPlacement,
  type SessionGroupsState
} from './session-group-types'

export function sameSessionGroupConversation(
  a: SessionGroupConversation,
  b: SessionGroupConversation
): boolean {
  return (
    (a.chatId !== undefined && a.chatId === b.chatId) ||
    (a.sessionId !== undefined && a.sessionId === b.sessionId && a.agent === b.agent)
  )
}

export function normalizeSessionGroupName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, SESSION_GROUP_NAME_MAX_LENGTH).trim()
}

/** Open to new sessions: neither it nor its iteration is finished or archived. */
export function sessionGroupTakesSessions(state: SessionGroupsState, group: SessionGroup): boolean {
  const parent = group.parentId ? findGroup(state, group.parentId) : null
  return !group.completedAt && !group.archivedAt && !parent?.archivedAt
}

/** Applies one change. An operation that no longer fits the state returns the same state. */
export function applySessionGroupOperation(
  state: SessionGroupsState,
  operation: SessionGroupOperation,
  now: number
): SessionGroupsState {
  switch (operation.type) {
    case 'create-group':
      return createGroup(state, operation.group, now)
    case 'rename-group': {
      const name = normalizeSessionGroupName(operation.name)
      return name ? patchGroup(state, operation.groupId, () => ({ name })) : state
    }
    case 'move-subgroup': {
      const target = findGroup(state, operation.parentId)
      return patchGroup(state, operation.groupId, (group) =>
        group.parentId &&
        target &&
        !target.parentId &&
        !target.archivedAt &&
        target.repoId === group.repoId
          ? { parentId: target.id }
          : null
      )
    }
    case 'complete-subgroup':
      return patchGroup(state, operation.groupId, (group) =>
        group.parentId ? { completedAt: operation.completed ? now : undefined } : null
      )
    case 'archive-iteration':
      return patchGroup(state, operation.groupId, (group) =>
        group.parentId ? null : { archivedAt: operation.archived ? now : undefined }
      )
    case 'dissolve-group':
      return dissolveGroup(state, operation.groupId)
    case 'place':
      return placeSessions(state, operation.groupId, operation.sessions, now)
    case 'rename-session':
      return renameSession(state, operation, now)
    case 'complete-session':
      return patchMembers(state, [operation.memberId], (member) => ({
        ...member,
        completedAt: operation.completed ? now : undefined
      }))
    case 'learn':
      return operation.sessions.reduce(learnSession, state)
    case 'mark-missing':
      return patchMembers(state, operation.memberIds, (member) => ({
        ...member,
        missing: operation.missing ? true : undefined
      }))
  }
}

function findGroup(state: SessionGroupsState, groupId: string): SessionGroup | null {
  return state.groups.find((group) => group.id === groupId) ?? null
}

function createGroup(
  state: SessionGroupsState,
  {
    id,
    repoId,
    parentId,
    name: rawName
  }: Pick<SessionGroup, 'id' | 'repoId' | 'parentId' | 'name'>,
  now: number
): SessionGroupsState {
  const name = normalizeSessionGroupName(rawName)
  const parent = parentId ? findGroup(state, parentId) : null
  const fits = !parentId || (parent && !parent.parentId && !parent.archivedAt)
  if (!name || !fits || findGroup(state, id)) {
    return state
  }
  const group = { id, repoId: parent?.repoId ?? repoId, parentId, name, createdAt: now }
  return { ...state, groups: [...state.groups, group] }
}

function patchGroup(
  state: SessionGroupsState,
  groupId: string,
  patch: (group: SessionGroup) => Partial<SessionGroup> | null
): SessionGroupsState {
  const group = findGroup(state, groupId)
  const changes = group && patch(group)
  return changes
    ? {
        ...state,
        groups: state.groups.map((entry) => (entry === group ? { ...entry, ...changes } : entry))
      }
    : state
}

/** A subgroup's sessions move up to its iteration; an iteration's leave their group. */
function dissolveGroup(state: SessionGroupsState, groupId: string): SessionGroupsState {
  const group = findGroup(state, groupId)
  if (!group) {
    return state
  }
  const removed = new Set(
    state.groups
      .filter((entry) => entry === group || entry.parentId === groupId)
      .map(({ id }) => id)
  )
  return {
    groups: state.groups.filter(({ id }) => !removed.has(id)),
    members: state.members.flatMap((member) =>
      member.groupId && removed.has(member.groupId)
        ? group.parentId
          ? [{ ...member, groupId: group.parentId }]
          : ungrouped(member)
        : [member]
    )
  }
}

/** Only a name given in Orca is worth keeping of a session in no group. */
function ungrouped(member: SessionGroupMember): SessionGroupMember[] {
  return member.alias ? [{ ...member, groupId: null, completedAt: undefined }] : []
}

function placeSessions(
  state: SessionGroupsState,
  groupId: string | null,
  sessions: readonly SessionGroupPlacement[],
  now: number
): SessionGroupsState {
  if (groupId === null) {
    return {
      ...state,
      members: state.members.flatMap((member) =>
        sessions.some((session) => sameMember(member, session)) ? ungrouped(member) : [member]
      )
    }
  }
  const group = findGroup(state, groupId)
  if (!group || !sessionGroupTakesSessions(state, group)) {
    return state
  }
  return sessions.reduce<SessionGroupsState>((next, session) => {
    const { member, others } = takeMember(next, session, now)
    return { ...next, members: [...others, { ...member, groupId, placedAt: now }] }
  }, state)
}

function renameSession(
  state: SessionGroupsState,
  { session, alias: rawAlias, over }: Extract<SessionGroupOperation, { type: 'rename-session' }>,
  now: number
): SessionGroupsState {
  const alias = normalizeSessionGroupName(rawAlias) || undefined
  const { member, others } = takeMember(state, session, now)
  const renamed = {
    ...member,
    alias,
    aliasOver: alias && over,
    aliasPassed: undefined
  }
  return {
    ...state,
    members: [...others, ...(renamed.groupId ? [renamed] : ungrouped(renamed))]
  }
}

function sameMember(member: SessionGroupMember, session: SessionGroupPlacement): boolean {
  return member.id === session.id || sameSessionGroupConversation(member, session)
}

/** One conversation is one member: entries that turn out to be the same merge, a grouped one first. */
function takeMember(
  state: SessionGroupsState,
  session: SessionGroupPlacement,
  now: number
): { member: SessionGroupMember; others: SessionGroupMember[] } {
  const same = state.members.filter((member) => sameMember(member, session))
  const kept = same.find((member) => member.groupId) ?? same[0]
  const named = kept?.alias ? kept : same.find((member) => member.alias)
  const name = session.alias
    ? { alias: session.alias }
    : { alias: named?.alias, aliasOver: named?.aliasOver, aliasPassed: named?.aliasPassed }
  return {
    member: withLearned(kept ?? { ...session, groupId: null, placedAt: now }, session, name),
    others: state.members.filter((member) => !same.includes(member))
  }
}

function withLearned(
  member: SessionGroupMember,
  session: SessionGroupPlacement,
  name: Pick<SessionGroupMember, 'alias' | 'aliasOver' | 'aliasPassed'>
): SessionGroupMember {
  return {
    ...member,
    // A chat keeps its Orca id while its agent's session id can change.
    sessionId: session.sessionId ?? member.sessionId,
    chatId: session.chatId ?? member.chatId,
    workspaceId: session.workspaceId ?? member.workspaceId,
    launchTabId: session.launchTabId ?? member.launchTabId,
    snapshot: session.snapshot ?? member.snapshot,
    aliasOver: undefined,
    aliasPassed: undefined,
    ...name,
    // Anything listed or started again is not deleted.
    missing: undefined
  }
}

function learnSession(
  state: SessionGroupsState,
  session: SessionGroupPlacement
): SessionGroupsState {
  const known = state.members.filter((member) => sameMember(member, session))
  if (known.length === 0) {
    return state
  }
  const { member: found, others } = takeMember(state, { ...session, alias: undefined }, 0)
  const member = withNameChecked(found, known, session)
  // Every change is saved and sent to all windows, so learning nothing must not count as one.
  if (known.length === 1 && JSON.stringify(member) === JSON.stringify(known[0])) {
    return state
  }
  return { ...state, members: [...others, member] }
}

function withNameChecked(
  member: SessionGroupMember,
  known: readonly SessionGroupMember[],
  { snapshot }: SessionGroupPlacement
): SessionGroupMember {
  // Continued as an Orca chat, a session shows the chat's title, which renamed nothing.
  const sameTitle = known.some(({ chatId }) => chatId === member.chatId)
  const compared = sameTitle ? member : { ...member, aliasOver: undefined }
  return snapshot ? { ...compared, ...learnUnderName(compared, snapshot) } : compared
}

function patchMembers(
  state: SessionGroupsState,
  memberIds: readonly string[],
  patch: (member: SessionGroupMember) => SessionGroupMember
): SessionGroupsState {
  const ids = new Set(memberIds)
  return state.members.some((member) => ids.has(member.id))
    ? {
        ...state,
        members: state.members.map((member) => (ids.has(member.id) ? patch(member) : member))
      }
    : state
}
