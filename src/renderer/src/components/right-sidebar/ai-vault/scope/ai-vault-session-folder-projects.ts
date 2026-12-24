import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { AiVaultSessionProject } from '../../../../../../shared/ai-vault/session-display/ai-vault-session-filters'

/** The session's own project, plus the projects that own its other workspace folders. */
export function resolveAiVaultSessionProjects(
  session: AiVaultSession,
  projectForCwd: (session: AiVaultSession) => AiVaultSessionProject
): AiVaultSessionProject {
  const own = projectForCwd(session)
  const otherFolderProjectKeys = session.workspaceFolders
    ?.map((cwd) => projectForCwd({ ...session, cwd, cwdAliases: undefined }))
    .filter((project) => project.kind === 'repo' && project.key !== own.key)
    .map((project) => project.key)
  return otherFolderProjectKeys?.length ? { ...own, otherFolderProjectKeys } : { ...own }
}
