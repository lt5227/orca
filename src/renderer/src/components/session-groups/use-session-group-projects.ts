import { useMemo } from 'react'
import { useProjectHostSetupProjection } from '@/store/projects/use-project-host-setup-projection'
import { useRepos } from '@/store/repos/use-repository-catalog'
import { toAiVaultProjectKey } from '../../../../shared/ai-vault/scanning/ai-vault-project-key'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import { pickerRepos } from '../../../../shared/project/catalog/hidden-projects'
import type { SessionGroupProject } from './session-group-tree'

/** This computer's projects, each with every repo it has here. */
export function useSessionGroupProjects(): SessionGroupProject[] {
  const repos = useRepos()
  const projection = useProjectHostSetupProjection()
  return useMemo(() => {
    const projectIdByRepo = new Map(
      projection.setups.map((setup) => [setup.repoId, setup.projectId])
    )
    const nameById = new Map(projection.projects.map(({ id, displayName }) => [id, displayName]))
    const projects = new Map<string, SessionGroupProject>()
    for (const repo of pickerRepos(repos)) {
      const projectId = projectIdByRepo.get(repo.id)
      const key = toAiVaultProjectKey(projectId ?? null, repo.id)
      if (!key || getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
        continue
      }
      const known = projects.get(key)
      projects.set(
        key,
        known
          ? { ...known, repoIds: [...known.repoIds, repo.id] }
          : {
              key,
              label: (projectId && nameById.get(projectId)) || repo.displayName,
              repo,
              repoIds: [repo.id]
            }
      )
    }
    return [...projects.values()]
  }, [projection, repos])
}
