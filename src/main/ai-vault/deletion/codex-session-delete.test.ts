import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type * as SessionDeleteCommand from './session-delete-command'

const { archiveCodexSessionWithCli } = vi.hoisted(() => ({
  archiveCodexSessionWithCli: vi.fn()
}))

vi.mock('./session-delete-command', async (importOriginal) => {
  const actual = await importOriginal<typeof SessionDeleteCommand>()
  return { ...actual, archiveCodexSessionWithCli }
})

const {
  codexHomeContainingFile,
  codexThreadIdFromRolloutPath,
  archiveHostCodexSession,
  wslCodexDeleteTarget
} = await import('./codex-session-delete')
const { configureAiVaultSessionSources, resetAiVaultSessionSourcesForTests } =
  await import('../discovery/ai-vault-session-sources-registry')

const THREAD_ID = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51'
const ROLLOUT = `sessions/2026/11/18/rollout-2026-11-18T10-00-00-${THREAD_ID}.jsonl`

let tempDir: string | null = null

afterEach(() => {
  archiveCodexSessionWithCli.mockReset()
  resetAiVaultSessionSourcesForTests()
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true })
    tempDir = null
  }
})

describe('codex delete target and routing', () => {
  it('reads the thread id, not the rollout id, from a reverted rollout name', () => {
    expect(codexThreadIdFromRolloutPath(`/x/${ROLLOUT}`)).toBe(THREAD_ID)
    expect(
      codexThreadIdFromRolloutPath(
        `/x/sessions/2026/11/18/rollout-2026-11-18T10-00-00-${THREAD_ID}_0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a52.jsonl`
      )
    ).toBe(THREAD_ID)
  })

  it('finds the home that owns a live or archived rollout and no other', () => {
    expect(codexHomeContainingFile(['/homes/a', '/homes/b'], `/homes/b/${ROLLOUT}`)).toBe(
      '/homes/b'
    )
    expect(
      codexHomeContainingFile(
        ['/homes/a'],
        `/homes/a/archived_sessions/rollout-2026-11-18T10-00-00-${THREAD_ID}.jsonl`
      )
    ).toBe('/homes/a')
    expect(codexHomeContainingFile(['/homes/a'], '/elsewhere/sessions/x.jsonl')).toBeNull()
  })

  it('maps a WSL rollout into a known distro home and rejects traversal or unknown distros', () => {
    const wslHomeDirs = ['\\\\wsl.localhost\\Ubuntu\\home\\me']
    expect(wslCodexDeleteTarget('Ubuntu', `/home/me/.codex/${ROLLOUT}`, wslHomeDirs)).toEqual({
      homePath: '/home/me/.codex',
      wslDistro: 'Ubuntu',
      wslHomePath: '\\\\wsl.localhost\\Ubuntu\\home\\me\\.codex'
    })
    expect(
      wslCodexDeleteTarget(
        'Ubuntu',
        `/home/me/.codex/sessions/../../etc/rollout-${THREAD_ID}.jsonl`,
        wslHomeDirs
      )
    ).toBeNull()
    expect(wslCodexDeleteTarget('Debian', `/home/me/.codex/${ROLLOUT}`, wslHomeDirs)).toBeNull()
  })

  it('rejects mismatched or flag-like session IDs before invoking the CLI', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'orca-codex-del-'))
    const filePath = join(tempDir, ROLLOUT)
    configureAiVaultSessionSources({ getAdditionalCodexHomePaths: () => [tempDir!] })

    expect(
      await archiveHostCodexSession({
        filePath,
        sessionId: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a99',
        executionHostId: LOCAL_EXECUTION_HOST_ID,
        wslHomeDirs: []
      })
    ).toEqual({ outcome: 'rejected', agent: 'codex', reason: 'invalid-path' })

    expect(
      await archiveHostCodexSession({
        filePath: join(tempDir, 'sessions/2026/11/18/rollout-2026-11-18.jsonl'),
        sessionId: '--dangerously-bypass-approvals-and-sandbox',
        executionHostId: LOCAL_EXECUTION_HOST_ID,
        wslHomeDirs: []
      })
    ).toEqual({ outcome: 'rejected', agent: 'codex', reason: 'invalid-path' })

    expect(archiveCodexSessionWithCli).not.toHaveBeenCalled()
  })

  it('returns session-in-use only when a writer lock proves the thread is still open', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'orca-codex-lock-del-'))
    const filePath = join(tempDir, ROLLOUT)
    mkdirSync(join(tempDir, 'sessions', '2026', '11', '18'), { recursive: true })
    writeFileSync(filePath, '{}\n')
    configureAiVaultSessionSources({ getAdditionalCodexHomePaths: () => [tempDir!] })

    archiveCodexSessionWithCli.mockResolvedValueOnce({
      outcome: 'failed',
      error: 'spawn codex ENOENT'
    })
    expect(
      await archiveHostCodexSession({
        filePath,
        sessionId: THREAD_ID,
        executionHostId: LOCAL_EXECUTION_HOST_ID,
        wslHomeDirs: []
      })
    ).toEqual({ outcome: 'failed', agent: 'codex', error: 'spawn codex ENOENT' })

    const locksDir = join(tempDir, 'thread-writer-locks')
    mkdirSync(locksDir, { recursive: true })
    writeFileSync(join(locksDir, `${THREAD_ID}.lock`), '')
    archiveCodexSessionWithCli.mockResolvedValueOnce({
      outcome: 'failed',
      error: 'Error: failed to archive session'
    })
    expect(
      await archiveHostCodexSession({
        filePath,
        sessionId: THREAD_ID,
        executionHostId: LOCAL_EXECUTION_HOST_ID,
        wslHomeDirs: []
      })
    ).toEqual({ outcome: 'rejected', agent: 'codex', reason: 'session-in-use' })
  })
})
