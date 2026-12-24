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

describe('buildAiVaultSessionProjectById task folder root', () => {
  it('attributes a session started at the task folder root to the workspace project', () => {
    const projects = buildAiVaultSessionProjectById({
      repos: [],
      worktrees: [
        makeWorktree({
          id: composeWorktreeId('repo-1', '/work/task/repo'),
          repoId: 'repo-1',
          path: '/work/task/repo',
          taskFolderRoot: '/work/task'
        })
      ],
      projectHostSetupProjection: { projects: [], setups: [] },
      sessions: [aiVaultSessionAt('/work/task')]
    })

    expect(projects.get('/work/task')).toMatchObject({ kind: 'repo', key: 'repo:repo-1' })
  })
})

describe('buildAiVaultSessionProjectById after a folder move', () => {
  const movedWorktree = makeWorktree({
    id: composeWorktreeId('repo-1', '/new/app'),
    repoId: 'repo-1',
    path: '/new/app',
    priorWorktreeIds: [composeWorktreeId('repo-1', '/old/app')]
  })

  it('keeps sessions from the old path with the project unless a live workspace lives there', () => {
    // The last session ran in the old folder and the host also reaches it through /hm/app.
    const sessions = [
      ...['/new/app', '/old/app', '/old/app/sub'].map(aiVaultSessionAt),
      { ...aiVaultSessionAt('/old/app/sub'), id: 'aliased', cwdAliases: ['/hm/app/sub'] }
    ]
    const projectKeys = (live?: { repoId: string; path: string }) => {
      const worktrees = live
        ? [movedWorktree, makeWorktree({ ...live, id: composeWorktreeId(live.repoId, live.path) })]
        : [movedWorktree]
      const projects = buildAiVaultSessionProjectById({
        repos: [],
        worktrees,
        projectHostSetupProjection: { projects: [], setups: [] },
        sessions
      })
      return sessions.map((session) => projects.get(session.id)?.key)
    }

    expect(projectKeys()).toEqual(['repo:repo-1', 'repo:repo-1', 'repo:repo-1', 'repo:repo-1'])
    expect(projectKeys({ repoId: 'repo-2', path: '/old/app' })).toEqual([
      'repo:repo-1',
      'repo:repo-2',
      'repo:repo-2',
      'repo:repo-2'
    ])
    expect(projectKeys({ repoId: 'repo-2', path: '/hm/app' })).toEqual([
      'repo:repo-1',
      'repo:repo-1',
      'repo:repo-1',
      'repo:repo-2'
    ])
  })

  it('lets a project setup at the old path keep its sessions', () => {
    const projects = buildAiVaultSessionProjectById({
      repos: [],
      worktrees: [movedWorktree],
      projectHostSetupProjection: {
        projects: [],
        setups: [
          {
            id: 'setup-2',
            projectId: 'project-2',
            hostId: 'local',
            repoId: 'repo-2',
            path: '/old/app',
            displayName: 'b',
            setupState: 'ready',
            setupMethod: 'imported-existing-folder',
            createdAt: 0,
            updatedAt: 0
          }
        ]
      },
      sessions: [aiVaultSessionAt('/old/app')]
    })

    expect(projects.get('/old/app')).toMatchObject({ key: 'project:project-2' })
  })
})
