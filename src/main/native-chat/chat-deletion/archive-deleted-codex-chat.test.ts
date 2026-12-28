import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  configureAiVaultSessionSources,
  resetAiVaultSessionSourcesForTests
} from '../../ai-vault/discovery/ai-vault-session-sources-registry'
import type * as SessionDeleteCommand from '../../ai-vault/deletion/session-delete-command'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { codexProviderHandle } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'

function codexChatHolding(sessionId: string, threadIds: string[]): AgentSessionRecord {
  const lease = { ...agentSessionLeaseFixture(), sessionId }
  const fixture = agentSessionRecordFixture(lease)
  return {
    ...fixture,
    sessionId,
    provider: 'codex',
    providerHandleChain: threadIds.map((threadId, index) => ({
      ...fixture.providerHandleChain[0]!,
      linkId: `${sessionId}-${index}`,
      handle: codexProviderHandle(threadId)
    })),
    lease
  }
}

const { archiveCodexSessionWithCli, deleteCodexSessionWithCli } = vi.hoisted(() => ({
  archiveCodexSessionWithCli: vi.fn(async () => ({ outcome: 'deleted' })),
  deleteCodexSessionWithCli: vi.fn()
}))
vi.mock('../../ai-vault/deletion/session-delete-command', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionDeleteCommand>()),
  archiveCodexSessionWithCli,
  deleteCodexSessionWithCli
}))

const { archiveDeletedCodexChat } = await import('./archive-deleted-codex-chat')

const OWN = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51'
const SHARED = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a52'
let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'orca-chat-archive-'))
  const day = join(home, 'sessions', '2026', '12', '24')
  mkdirSync(day, { recursive: true })
  for (const id of [OWN, SHARED]) {
    writeFileSync(join(day, `rollout-2026-12-24T10-00-00-${id}.jsonl`), '{}\n')
  }
  vi.stubEnv('CODEX_HOME', home)
  configureAiVaultSessionSources({ getAdditionalCodexHomePaths: () => [home] })
})
afterEach(() => {
  vi.unstubAllEnvs()
  resetAiVaultSessionSourcesForTests()
  rmSync(home, { recursive: true, force: true })
})

it('archives a deleted chat’s own Codex threads, never one another chat still holds', async () => {
  const deleted = codexChatHolding('deleted', [OWN, SHARED])
  const store = { listRecords: () => [codexChatHolding('living', [SHARED])] }
  expect(await archiveDeletedCodexChat(store, [deleted])).toBe(true)
  expect(archiveCodexSessionWithCli.mock.calls).toEqual([
    [expect.objectContaining({ homePath: home, sessionId: OWN })]
  ])
  expect(deleteCodexSessionWithCli).not.toHaveBeenCalled()
})
