import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { agentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import * as foreignReads from '../../../foreign-sqlite-readers/foreign-sqlite-reader-spawn'
import { readCodexGoneRunRollout } from '../../../foreign-sqlite-readers/readers/codex-gone-run-rollout'
import { readTestJournalItems } from '../../../native-chat/agent-session-journal/chat-reads/journal-observation.test-support'
import { createAtRestHistorySink } from '../../../native-chat/agent-session-wire/acquisition/structured-agent-session-at-rest-history-sink'
import { openStructuredAgentSessionConversationJournal } from '../../../native-chat/agent-session-wire/host/structured-agent-session-conversation-open'
import { recordingStructuredAgentSessionLogger } from '../../../native-chat/agent-session-wire/host/testing/structured-agent-session-logger.test-fixture'
import {
  NOW,
  record
} from '../../../native-chat/agent-session-wire/recovery/testing/structured-agent-session-restart-resume.test-fixture'
import {
  closeTestAgentSessionDatabase,
  openTestAgentSessionDatabase
} from '../../../runtime/agent-session/records/agent-session-record-store-test-harness'
import SyncDatabase from '../../../sqlite/sync-database'
import { codexProviderHandleLink } from '../acquisition/codex-structured-owner-identity'
import type { runCodexProviderAppServer } from '../session-lifecycle/codex-provider-session-rename'
import { createCodexAtRestThreadSync, lastEndedCodexTurn } from './codex-at-rest-thread-sync'
import { catchUpCodexThread } from './codex-structured-thread-catch-up'
import { codexWith, turn } from './codex-thread-catch-up-contract-test-fixture'

const THREAD_ID = '01a00000-0000-7000-8000-000000000001'
const SUFFIX = `2026/01/02/rollout-2026-01-02T03-04-05-${THREAD_ID}.jsonl`
const event = (type: string, index: number) =>
  `${JSON.stringify({ type: 'event_msg', payload: { type, turn_id: `turn-${index}` } })}\n`
const ended = (index: number) => event('task_started', index) + event('task_complete', index)

let root: string
let close: () => Promise<void>

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'orca-codex-at-rest-'))
  vi.stubEnv('CODEX_SQLITE_HOME', '')
  vi.spyOn(foreignReads, 'readCodexGoneRunRolloutFromWorker').mockImplementation(
    (codexHomePath, sqliteHomeEnv, threadId) =>
      readCodexGoneRunRollout({ codexHomePath, sqliteHomeEnv, threadId })
  )
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await close()
  await closeTestAgentSessionDatabase(join(root, 'journal'))
  rmSync(root, { recursive: true, force: true })
})

/** A chat at rest that saved turn 0, and the Codex home the outside app writes to. */
async function chatAtRest() {
  const home = join(root, 'codex-home')
  const rollout = join(home, 'sessions', SUFFIX)
  mkdirSync(dirname(rollout), { recursive: true })
  writeFileSync(rollout, ended(0))
  const db = new SyncDatabase(join(home, 'state_5.sqlite'))
  db.exec('CREATE TABLE threads (id TEXT, rollout_path TEXT, PRIMARY KEY(id))')
  db.prepare('INSERT INTO threads VALUES (?, ?)').run(THREAD_ID, rollout)
  db.close()

  const { logger } = recordingStructuredAgentSessionLogger()
  const link = codexProviderHandleLink({
    threadId: THREAD_ID,
    fence: 1,
    resumed: false,
    observedAt: NOW
  })
  const view = agentSessionConversationView({
    ...record({ chain: [link] }),
    accountHome: { variable: 'CODEX_HOME', path: home }
  })
  const { journal } = (
    await openStructuredAgentSessionConversationJournal(
      { journalDatabase: await openTestAgentSessionDatabase(join(root, 'journal')), logger },
      view,
      { acquisition: true }
    )
  ).session
  close = () => journal.close()
  await catchUpCodexThread({
    connection: codexWith([turn(0)]),
    threadId: THREAD_ID,
    sessionId: view.sessionId,
    sink: createAtRestHistorySink({ journal, record: view })
  })

  const codex = { turns: [turn(0)], reads: 0, beforeRead: () => {} }
  const runReader: typeof runCodexProviderAppServer = async (_record, _deps, _options, body) => {
    codex.reads += 1
    codex.beforeRead()
    return body({ ...codexWith(codex.turns), notify: () => {} }, home)
  }
  const sync = createCodexAtRestThreadSync(
    { resolveLaunchArgs: () => [], resolveWorkspacePath: async () => root },
    runReader
  )
  return {
    codex,
    rollout,
    comeBack: () => sync.reconcileAtRestHistory({ record: view, journal, logger }),
    texts: async () =>
      (await readTestJournalItems(journal)).flatMap(({ body }) =>
        body.kind === 'message'
          ? body.blocks.flatMap((block) => (block.type === 'text' ? [block.text] : []))
          : []
      )
  }
}

it('adds a finished outside turn once, and starts no reader while nothing changed', async () => {
  const chat = await chatAtRest()
  await chat.comeBack()
  expect(chat.codex.reads).toBe(0)

  appendFileSync(chat.rollout, ended(1))
  chat.codex.turns.push(turn(1))
  await chat.comeBack()
  await chat.comeBack()

  expect(await chat.texts()).toEqual(['ask 0', 'answer 0', 'ask 1', 'answer 1'])
  expect(chat.codex.reads).toBe(1)
})

it('leaves a turn still running outside alone until it ends', async () => {
  const chat = await chatAtRest()
  appendFileSync(chat.rollout, event('task_started', 1))
  chat.codex.turns.push(turn(1))
  await chat.comeBack()
  expect(await chat.texts()).toEqual(['ask 0', 'answer 0'])
  expect(chat.codex.reads).toBe(0)

  appendFileSync(chat.rollout, event('turn_aborted', 1))
  await chat.comeBack()
  expect(await chat.texts()).toEqual(['ask 0', 'answer 0', 'ask 1', 'answer 1'])
})

it('writes nothing when the outside app moves on mid-read, then catches up next time', async () => {
  const chat = await chatAtRest()
  appendFileSync(chat.rollout, ended(1))
  chat.codex.turns.push(turn(1))
  chat.codex.beforeRead = () => appendFileSync(chat.rollout, event('task_started', 2))
  await chat.comeBack()
  expect(await chat.texts()).toEqual(['ask 0', 'answer 0'])

  chat.codex.beforeRead = () => {}
  appendFileSync(chat.rollout, event('task_complete', 2))
  chat.codex.turns.push(turn(2))
  await chat.comeBack()
  expect(await chat.texts()).toEqual([
    'ask 0',
    'answer 0',
    'ask 1',
    'answer 1',
    'ask 2',
    'answer 2'
  ])
})

it('reads the last turn boundary past later records and a half-written line', () => {
  const settings = '{"type":"event_msg","payload":{"type":"thread_settings_applied"}}\n'
  expect(lastEndedCodexTurn(`${ended(3)}${settings}{"type":"event_msg","payl`)).toBe('turn-3')
  expect(lastEndedCodexTurn(ended(3) + event('task_started', 4) + settings)).toBeUndefined()
  expect(lastEndedCodexTurn(settings)).toBeUndefined()
})
