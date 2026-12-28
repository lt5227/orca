import { describe, expect, it } from 'vitest'

import { aiVaultSessionAt } from '../../../../../../shared/ai-vault/session-display/ai-vault-session-test-fixture'
import { composeWorktreeId } from '../../../../../../shared/worktree/id'
import { makeWorktree } from '../../../../store/slices/worktrees/worktree.test-fixture'
import {
  filterAiVaultSessions,
  groupAiVaultSessions
} from '../../../../../../shared/ai-vault/session-display/ai-vault-session-filters'
import { buildAiVaultSessionProjectById } from './ai-vault-session-projects'

describe('multi-folder sessions', () => {
  it('list in every project that owns one of their folders, keeping the first as their own', () => {
    const worktrees = ['app', 'api', 'other'].map((name) =>
      makeWorktree({
        id: composeWorktreeId(name, `/work/${name}`),
        repoId: name,
        path: `/work/${name}`
      })
    )
    const sessions = [
      { ...aiVaultSessionAt('/docs'), workspaceFolders: ['/docs', '/work/app', '/work/api/src'] },
      aiVaultSessionAt('/work/app')
    ]
    const sessionProjectById = buildAiVaultSessionProjectById({
      repos: [],
      worktrees,
      projectHostSetupProjection: { projects: [], setups: [] },
      sessions
    })
    const projectLabelByKey = new Map([['repo:app', 'App']])
    const listedIn = (activeProjectKey: string) =>
      filterAiVaultSessions(sessions, {
        query: '',
        agents: ['claude'],
        scope: 'project',
        sort: 'updated',
        activeWorktreePaths: [],
        activeProjectKey,
        sessionProjectById,
        hideEmptySessions: false
      }).map((session) => session.cwd)

    expect(listedIn('repo:app')).toEqual(['/docs', '/work/app'])
    expect(listedIn('repo:api')).toEqual(['/docs'])
    expect(listedIn('repo:other')).toEqual([])

    const groups = (scopeProjectKey: string | null) =>
      groupAiVaultSessions(sessions, 'project', {
        scopeProjectKey,
        sessionProjectById,
        projectLabelByKey
      }).map(({ label, sessions: rows }) => [label, rows.length])
    expect(groups('repo:app')).toEqual([['App', 2]])
    expect(groups(null)).toEqual([
      ['docs', 1],
      ['App', 1]
    ])
  })
})
