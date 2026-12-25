import {
  aiVaultSessionRecoverableSignalCount,
  isAiVaultSessionResumableContent,
  type AiVaultSession
} from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type { AiVaultSessionProject } from '../../../../shared/ai-vault/session-display/ai-vault-session-filters'
import type { Repo } from '../../../../shared/repository/repo-types'
import type {
  SessionGroup,
  SessionGroupMember,
  SessionGroupsState
} from '../../../../shared/session-groups/session-group-types'
import { sessionsByMember } from './session-group-learning'
import { canGroupSession, memberSession, sessionMemberLookup } from './session-group-session'

const UNGROUPED_DAYS_MS = 7 * 24 * 60 * 60 * 1000

export type SessionGroupProject = {
  key: string
  label: string
  /** Its first repo: what the row shows, and where new groups and sessions go. */
  repo: Repo
  repoIds: readonly string[]
}

export type GroupedSessionRow = {
  key: string
  session: AiVaultSession
  member: SessionGroupMember | null
}

export type SubgroupNode = { group: SessionGroup; open: GroupedSessionRow[]; total: number }

export type IterationNode = {
  group: SessionGroup
  /** Sessions directly in the iteration. */
  open: GroupedSessionRow[]
  subgroups: SubgroupNode[]
  finishedSubgroups: SubgroupNode[]
  /** Finished sessions, those of open subgroups included. */
  finished: GroupedSessionRow[]
  openCount: number
}

export type ProjectNode = {
  project: SessionGroupProject
  iterations: IterationNode[]
  archived: IterationNode[]
  ungrouped: GroupedSessionRow[]
}

export function buildSessionGroupTree(args: {
  projects: readonly SessionGroupProject[]
  state: SessionGroupsState
  sessions: readonly AiVaultSession[]
  projectOf: ReadonlyMap<string, AiVaultSessionProject>
  untitled: string
  now: number
}): ProjectNode[] {
  const { projects, state, sessions, projectOf, untitled, now } = args
  const memberOf = sessionMemberLookup(state)
  const listed = sessionsByMember(state, sessions)
  const loose: GroupedSessionRow[] = []
  for (const session of sessions) {
    const member = memberOf(session)
    if (!member?.groupId && listsUngrouped(session, now)) {
      loose.push({ key: session.id, session, member })
    }
  }
  const rowsByGroup = Map.groupBy(
    state.members
      .filter(({ groupId, missing }) => groupId !== null && !missing)
      .map((member) => ({
        key: member.id,
        session: listed.get(member.id)?.session ?? memberSession(member, untitled),
        member
      }))
      .sort(byRecency),
    ({ member }) => member.groupId
  )
  loose.sort(byRecency)

  const iterationNode = (group: SessionGroup): IterationNode => {
    const direct = rowsByGroup.get(group.id) ?? []
    const nodes = state.groups
      .filter(({ parentId }) => parentId === group.id)
      .map((subgroup) => {
        const rows = rowsByGroup.get(subgroup.id) ?? []
        return { group: subgroup, rows, open: rows.filter(isOpen), total: rows.length }
      })
    const subgroups = nodes.filter((node) => !node.group.completedAt)
    return {
      group,
      open: direct.filter(isOpen),
      subgroups,
      finishedSubgroups: nodes
        .filter((node) => node.group.completedAt)
        .map((node) => ({ ...node, open: node.rows })),
      finished: [...direct, ...subgroups.flatMap(({ rows }) => rows)]
        .filter((row) => !isOpen(row))
        .sort(byRecency),
      openCount: subgroups.reduce(
        (count, { open }) => count + open.length,
        direct.filter(isOpen).length
      )
    }
  }

  return projects.map((project) => {
    const iterations = state.groups
      .filter(({ parentId, repoId }) => !parentId && project.repoIds.includes(repoId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(iterationNode)
    return {
      project,
      iterations: iterations.filter(({ group }) => !group.archivedAt),
      archived: iterations.filter(({ group }) => group.archivedAt),
      ungrouped: loose.filter(({ session }) => {
        const owner = projectOf.get(session.id)
        return owner?.key === project.key || owner?.otherFolderProjectKeys?.includes(project.key)
      })
    }
  })
}

function isOpen({ member }: GroupedSessionRow): boolean {
  return !member?.completedAt
}

export function sessionUsedAt(session: AiVaultSession): number {
  return Date.parse(session.updatedAt ?? session.modifiedAt) || 0
}

function byRecency(a: GroupedSessionRow, b: GroupedSessionRow): number {
  return sessionUsedAt(b.session) - sessionUsedAt(a.session)
}

function listsUngrouped(session: AiVaultSession, now: number): boolean {
  return (
    canGroupSession(session) &&
    now - sessionUsedAt(session) <= UNGROUPED_DAYS_MS &&
    (isAiVaultSessionResumableContent(session) || aiVaultSessionRecoverableSignalCount(session) > 0)
  )
}
