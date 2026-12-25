import type { AiVaultSession } from '../contracts/ai-vault-types'
import {
  matchAiVaultSessionCwdCandidates,
  type AiVaultCwdCandidate
} from '../scanning/ai-vault-session-cwd-candidates'
import type { AiVaultSessionWorktreeInfo } from './ai-vault-session-worktree'

/** Live workspaces that own another folder of a multi-folder session; several can share one path. */
export function otherFolderOwners<T extends AiVaultCwdCandidate & { status: string }>(
  session: Pick<AiVaultSession, 'cwd' | 'filePath' | 'workspaceFolders'>,
  candidates: readonly T[],
  compare: (left: T, right: T) => number
): T[] {
  return (session.workspaceFolders ?? [])
    .filter((folder) => folder !== session.cwd)
    .flatMap((folder) => {
      const matched = matchAiVaultSessionCwdCandidates(
        { filePath: session.filePath },
        folder,
        candidates,
        compare
      )
      return matched.filter(
        ({ status, normalizedPath }) =>
          status === 'active' && normalizedPath === matched[0].normalizedPath
      )
    })
}

/** The cwd's own workspace stays first while it is live. */
export function withOtherFolderWorktrees(
  own: AiVaultSessionWorktreeInfo,
  otherFolderWorktrees: readonly AiVaultSessionWorktreeInfo[]
): AiVaultSessionWorktreeInfo {
  return otherFolderWorktrees.length === 0
    ? own
    : { ...(own.status === 'active' ? own : otherFolderWorktrees[0]), otherFolderWorktrees }
}

export function currentOtherFolderWorktree(
  worktreeInfo: AiVaultSessionWorktreeInfo | null,
  activeWorktreeId: string | null
): AiVaultSessionWorktreeInfo | null {
  const other = worktreeInfo?.otherFolderWorktrees?.find(
    ({ worktreeId }) => worktreeId === activeWorktreeId
  )
  return other ? { ...other, status: 'current' } : null
}
