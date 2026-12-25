import { describe, expect, it } from 'vitest'

import { aiVaultSessionAt } from './ai-vault-session-test-fixture'
import { composeWorktreeId } from '../../worktree/id'
import {
  canJumpToAiVaultSessionWorktree,
  resolveAiVaultSessionWorktreeDisplay
} from './ai-vault-session-worktree'

describe('resolveAiVaultSessionWorktreeDisplay task folder root', () => {
  it('resolves a session started at the task folder root to its workspace', () => {
    const worktreeId = composeWorktreeId('repo-1', '/work/task/repo')
    const info = resolveAiVaultSessionWorktreeDisplay({
      session: aiVaultSessionAt('/work/task'),
      worktrees: [
        {
          id: worktreeId,
          path: '/work/task/repo',
          repoId: 'repo-1',
          displayName: 'task',
          taskFolderRoot: '/work/task'
        }
      ],
      activeWorktreeId: null
    })
    expect(info).toMatchObject({ status: 'active', worktreeId })
    expect(canJumpToAiVaultSessionWorktree(info)).toBe(true)
  })
})

describe('multi-folder session worktree', () => {
  const workspace = (name: string, isArchived = false) => ({
    id: composeWorktreeId(name, `/work/${name}`),
    path: `/work/${name}`,
    repoId: name,
    displayName: name,
    isArchived
  })
  const shown = (
    cwd: string,
    activeName: string | null,
    worktrees = [workspace('app'), workspace('api'), workspace('other')]
  ) => {
    const info = resolveAiVaultSessionWorktreeDisplay({
      session: { ...aiVaultSessionAt(cwd), workspaceFolders: [cwd, '/work/app', '/work/api/src'] },
      worktrees,
      activeWorktreeId: activeName && workspace(activeName).id
    })
    return [info?.status, info?.label]
  }

  it('belongs to the open workspace when that owns any folder', () => {
    expect(shown('/docs/notes', 'app')).toEqual(['current', 'app'])
    expect(shown('/docs/notes', 'api')).toEqual(['current', 'api'])
    expect(shown('/work/other', 'api')).toEqual(['current', 'api'])
  })

  it('otherwise keeps its own workspace while live, then another folder’s', () => {
    expect(shown('/work/other', null)).toEqual(['active', 'other'])
    expect(shown('/docs/notes', 'other')).toEqual(['active', 'app'])
    expect(shown('/work/old', null, [workspace('old', true), workspace('api')])).toEqual([
      'active',
      'api'
    ])
    expect(shown('/docs/notes', 'app', [workspace('app', true)])).toEqual([
      'unavailable',
      'docs/notes'
    ])
  })
})
