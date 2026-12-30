import { useMemo } from 'react'
import { createAiVaultSessionProjectResolver } from '@/components/right-sidebar/ai-vault/scope/ai-vault-session-projects'
import { useProjectHostSetupProjection } from '@/store/projects/use-project-host-setup-projection'
import { useRepos } from '@/store/repos/use-repository-catalog'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useSessionGroups } from '@/lib/session-group-client'
import type { GroupedSessionRow } from './session-group-tree'
import { useSessionGroupProjects } from './use-session-group-projects'

export type SessionGroupMoveRow = Pick<GroupedSessionRow, 'session' | 'member'>

/** Finds the projects a session ran in or is grouped under; none when it ran outside all of them. */
export function useSessionProjectKeys(): (row: SessionGroupMoveRow) => string[] {
  const projects = useSessionGroupProjects()
  const { state } = useSessionGroups()
  const repos = useRepos()
  const worktrees = useAllWorktrees()
  const projectHostSetupProjection = useProjectHostSetupProjection()
  const resolver = useMemo(
    () => createAiVaultSessionProjectResolver({ repos, worktrees, projectHostSetupProjection }),
    [projectHostSetupProjection, repos, worktrees]
  )
  return ({ session, member }) => {
    const group = state.groups.find(({ id }) => id === member?.groupId)
    const owner = resolver.buildMap([session]).get(session.id)
    return projects
      .filter(
        ({ key, repoIds }) =>
          (group && repoIds.includes(group.repoId)) ||
          owner?.key === key ||
          owner?.otherFolderProjectKeys?.includes(key)
      )
      .map(({ key }) => key)
  }
}

/** A session that ran outside every project may join any of them. */
export function sessionFitsProject(keys: readonly string[], projectKey: string): boolean {
  return keys.length === 0 || keys.includes(projectKey)
}
