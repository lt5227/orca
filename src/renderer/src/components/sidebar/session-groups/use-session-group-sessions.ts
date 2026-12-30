import { useEffect, useMemo, useRef, useState } from 'react'
import { useAiVaultSessionRefresh } from '@/components/right-sidebar/ai-vault/scanning/ai-vault-session-refresh'
import { createAiVaultSessionProjectResolver } from '@/components/right-sidebar/ai-vault/scope/ai-vault-session-projects'
import { useProjectHostSetupProjection } from '@/store/projects/use-project-host-setup-projection'
import { useRepos } from '@/store/repos/use-repository-catalog'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import type { AiVaultSession } from '#shared/ai-vault/contracts/ai-vault-types'
import { deriveAiVaultScopeSessionPaths } from '#shared/ai-vault/scanning/ai-vault-scope-paths'
import { toAiVaultProjectKey } from '#shared/ai-vault/scanning/ai-vault-project-key'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import type {
  SessionGroupMember,
  SessionGroupsState
} from '#shared/session-groups/session-group-types'
import { TEAM_ROOM_AGENT } from '#shared/session-groups/team-room-session'
import { applySessionGroups } from '@/lib/session-group-client'
import { onGroupedHistoryEvent } from './session-group-history-events'
import { sessionsByMember, sessionsToLearn } from './session-group-learning'
import { nameStartedSessions } from './session-group-rename'
import { sessionMemberLookup } from './session-group-session'

const SESSION_LIMIT = 250
const MISSING_CHECK_INTERVAL_MS = 60_000
const NO_SESSIONS: readonly AiVaultSession[] = []

/** The history the groups draw on, which also keeps what they remember of their sessions current. */
export function useSessionGroupSessions(state: SessionGroupsState, ready: boolean) {
  const repos = useRepos()
  const worktrees = useAllWorktrees()
  const projectHostSetupProjection = useProjectHostSetupProjection()
  const activeWorktree = useActiveWorktree() ?? null
  const scopePaths = useMemo(
    () =>
      deriveAiVaultScopeSessionPaths(activeWorktree, worktrees, {
        scope: 'project',
        activeProjectKey: activeWorktree
          ? toAiVaultProjectKey(activeWorktree.projectId ?? null, activeWorktree.repoId)
          : null,
        projectHostSetupProjection
      }),
    [activeWorktree, projectHostSetupProjection, worktrees]
  )
  const history = useAiVaultSessionRefresh(scopePaths, LOCAL_EXECUTION_HOST_ID, SESSION_LIMIT)
  const { listed, deletedAt } = useWithoutDeleted(history)
  const older = useOlderMembers(
    state,
    listed,
    ready && !history.loading && !history.scopePending
      ? (history.scanResult?.scannedAt ?? null)
      : null
  )
  const sessions = useMemo(() => {
    const listedIds = new Set(listed.map(({ id }) => id))
    // An older one that comes back has just been used, so the newest list has it.
    return [...listed, ...older.filter(({ id }) => !listedIds.has(id) && !deletedAt.has(id))]
  }, [deletedAt, listed, older])

  const [taught] = useState(() => new Map<string, string>())
  useEffect(() => {
    if (ready) {
      nameStartedSessions(sessionsByMember(state, sessions).values())
    }
    const learned = ready ? sessionsToLearn(state, sessions, taught) : []
    if (learned.length > 0) {
      void applySessionGroups({ type: 'learn', sessions: learned }, { quiet: true })
    }
  }, [ready, sessions, state, taught])

  const resolver = useMemo(
    () => createAiVaultSessionProjectResolver({ repos, worktrees, projectHostSetupProjection }),
    [projectHostSetupProjection, repos, worktrees]
  )
  const projectOf = useMemo(() => resolver.buildMap(sessions), [resolver, sessions])
  return {
    sessions,
    projectOf,
    error: history.error,
    loading: history.loading && !history.scanResult,
    refresh: history.refresh,
    scannedAt: history.scanResult?.scannedAt ?? null
  }
}

/** Leaves out sessions deleted since the list was read, which would else count as found again. */
function useWithoutDeleted({
  sessions,
  scanResult,
  refresh
}: ReturnType<typeof useAiVaultSessionRefresh>): {
  listed: readonly AiVaultSession[]
  deletedAt: ReadonlyMap<string, number>
} {
  const [deletedAt, setDeletedAt] = useState<ReadonlyMap<string, number>>(new Map())
  useEffect(
    () =>
      onGroupedHistoryEvent((event) => {
        if (event.kind === 'deleted') {
          setDeletedAt((current) => new Map(current).set(event.sessionId, Date.now()))
        }
        // A deletion or rename already emptied the scan cache; only an asked-for refresh forces a scan.
        void refresh({ background: true, force: event.kind === 'refresh' })
      }),
    [refresh]
  )
  const scannedAt = scanResult ? Date.parse(scanResult.scannedAt) : 0
  const listed = useMemo(
    () =>
      deletedAt.size === 0
        ? sessions
        : sessions.filter(({ id }) => (deletedAt.get(id) ?? 0) <= scannedAt),
    [deletedAt, scannedAt, sessions]
  )
  return { listed, deletedAt }
}

/** Looks up grouped sessions the newest ones left out, and hides those that were deleted. */
function useOlderMembers(
  state: SessionGroupsState,
  listed: readonly AiVaultSession[],
  scannedAt: string | null
): readonly AiVaultSession[] {
  const [older, setOlder] = useState(NO_SESSIONS)
  const checked = useRef({ ids: '', at: 0 })
  useEffect(() => {
    if (!scannedAt) {
      return
    }
    const memberOf = sessionMemberLookup(state)
    const found = new Set(listed.map((session) => memberOf(session)?.id))
    const unlisted = state.members.filter(
      ({ agent, id, groupId }) => agent !== TEAM_ROOM_AGENT && groupId !== null && !found.has(id)
    )
    const ids = unlisted
      .map(({ id }) => id)
      .sort()
      .join()
    const { current } = checked
    if (
      unlisted.length === 0 ||
      (current.ids === ids && Date.now() - current.at < MISSING_CHECK_INTERVAL_MS)
    ) {
      return
    }
    checked.current = { ids, at: Date.now() }
    void findOlderSessions(unlisted)
      .then(async (sessions) => {
        const foundOlder = new Set(sessions.map((session) => memberOf(session)?.id))
        // The others are listed, and kept here they would outlive their deletion.
        const wanted = new Set<string | undefined>(unlisted.map(({ id }) => id))
        setOlder(sessions.filter((session) => wanted.has(memberOf(session)?.id)))
        const absent = unlisted.filter(({ id, missing }) => !missing && !foundOlder.has(id))
        if (absent.length > 0) {
          await window.api.sessionGroups?.checkMissing(absent.map(({ id }) => id))
        }
      })
      .catch((error: unknown) => console.warn('[session-groups] older sessions unread', error))
  }, [listed, scannedAt, state])
  return older
}

async function findOlderSessions(
  members: readonly SessionGroupMember[]
): Promise<readonly AiVaultSession[]> {
  const folders = [...new Set(members.flatMap(({ snapshot }) => snapshot?.cwd ?? []))]
  if (folders.length === 0) {
    return NO_SESSIONS
  }
  const result = await window.api.aiVault.listSessions({
    scopePaths: folders,
    scopeOnly: true,
    unlimited: true,
    executionHostScope: LOCAL_EXECUTION_HOST_ID,
    includeAntigravityIdeSessions: true,
    background: true
  })
  if (result.cancelled) {
    throw new Error('superseded')
  }
  return result.sessions
}
