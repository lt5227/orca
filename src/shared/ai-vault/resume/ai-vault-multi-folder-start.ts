import { isAntigravityReferenceSession } from '../../agent-session/lifecycle/provider-handles/antigravity-session-origin'
import {
  createNormalizedPathInsideOrEqualMatcher,
  normalizeRuntimePathForComparison
} from '../../file-access/cross-platform-path'
import { parseWslUncPath } from '../../file-access/wsl-paths'
import type { AiVaultSession } from '../contracts/ai-vault-types'

type MultiFolderSession = Pick<AiVaultSession, 'cwd'> &
  Partial<Pick<AiVaultSession, 'workspaceFolders'>>

/** Where a new conversation about this session starts: its folder inside the target workspace, else its cwd. */
export function aiVaultSessionStartFolder(
  session: MultiFolderSession,
  workspacePath: string | null | undefined
): string | null {
  const root = workspacePath?.trim()
  if (!root || !session.workspaceFolders?.length) {
    return session.cwd
  }
  const inWorkspace = createNormalizedPathInsideOrEqualMatcher(
    parseWslUncPath(root)?.linuxPath ?? root
  )
  return (
    [session.cwd, ...session.workspaceFolders].find(
      (folder) => folder && inWorkspace(normalizeRuntimePathForComparison(folder))
    ) ?? session.cwd
  )
}

/** Only references start a new conversation; a real resume keeps the folder its conversation is saved under. */
export function withAiVaultResumeStartFolder<
  T extends MultiFolderSession & { agent: string; filePath?: string }
>(session: T, workspacePath: string | null | undefined): T {
  return session.workspaceFolders?.length && isAntigravityReferenceSession(session)
    ? { ...session, cwd: aiVaultSessionStartFolder(session, workspacePath) }
    : session
}

export function aiVaultFoldersBesideStart(session: MultiFolderSession): string[] {
  const inStart = session.cwd ? createNormalizedPathInsideOrEqualMatcher(session.cwd) : () => false
  return (session.workspaceFolders ?? []).filter(
    (folder) => !inStart(normalizeRuntimePathForComparison(folder))
  )
}
