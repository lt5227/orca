import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it } from 'vitest'
import SyncDatabase from '../../../sqlite/sync-database'
import { splitOpenCodeSqliteCandidate } from '../../../../shared/agent-session/lifecycle/provider-handles/opencode-sqlite-session-path'
import {
  captureOpenClawSqliteSession,
  listOpenClawSqliteSessions,
  parseOpenClawSqliteSession
} from './session-scanner-openclaw-sqlite'

const ARCHIVE = `${'a'.repeat(64)}.jsonl.zst`
let directory: string
let dbPath: string
let db: SyncDatabase

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'orca-openclaw-'))
  dbPath = join(directory, 'agents', 'main', 'agent', 'openclaw-agent.sqlite')
  await mkdir(dirname(dbPath), { recursive: true })
  db = new SyncDatabase(dbPath)
  db.exec(`
    CREATE TABLE session_nodes (session_key TEXT PRIMARY KEY, current_session_id TEXT, entry_json TEXT,
      updated_at INTEGER, label TEXT, display_name TEXT, archived_at INTEGER);
    CREATE TABLE session_windows (session_id TEXT PRIMARY KEY, transcript_updated_at INTEGER);
    CREATE TABLE transcript_events (session_id TEXT, seq INTEGER, event_json TEXT, event_zstd BLOB,
      PRIMARY KEY (session_id, seq));
    CREATE TABLE session_transcript_cold_archives (session_id TEXT, archive_name TEXT, archive_blob BLOB);`)
})

afterEach(async () => {
  db.close()
  await rm(directory, { recursive: true, force: true })
})

const header = (id: string, cwd: string) => JSON.stringify({ type: 'session', id, cwd })
const says = (role: 'user' | 'assistant', text: string) =>
  JSON.stringify({ type: 'message', message: { role, content: [{ type: 'text', text }] } })

function addSession(id: string, events: (string | Uint8Array | null)[], updatedAt = 1_000): void {
  db.prepare(
    'INSERT INTO session_nodes (session_key, current_session_id, entry_json, updated_at) VALUES (?, ?, ?, ?)'
  ).run(`agent:main:${id}`, id, '{}', updatedAt)
  events.forEach((event, seq) =>
    db
      .prepare('INSERT INTO transcript_events VALUES (?, ?, ?, ?)')
      .run(
        id,
        seq,
        typeof event === 'string' ? event : null,
        event instanceof Uint8Array ? event : null
      )
  )
}

const list = (scopePaths?: string[]) =>
  listOpenClawSqliteSessions({ dbPaths: [dbPath], limit: 10, issues: [], scopePaths })
const parse = (sessionId: string) =>
  parseOpenClawSqliteSession({ dbPath, sessionId, platform: 'linux' })

it('reads text kept in the row, packed in the row, and moved to an archive', async () => {
  addSession('s1', [
    header('s1', '/repo'),
    zstdCompressSync(Buffer.from(says('user', 'packed question'))),
    null,
    says('user', 'plain follow-up')
  ])
  db.prepare('INSERT INTO session_transcript_cold_archives VALUES (?, ?, NULL)').run('s1', ARCHIVE)
  const archive = join(directory, 'agents', 'main', 'sessions', 'cold', ARCHIVE)
  await mkdir(dirname(archive), { recursive: true })
  await writeFile(
    archive,
    zstdCompressSync(
      Buffer.from(
        [
          { kind: 'header', version: 1, sessionId: 's1' },
          { kind: 'event', row: { seq: 2, event_json: says('assistant', 'archived answer') } },
          { kind: 'identity', row: { seq: 2, event_id: 'e2' } }
        ]
          .map((record) => JSON.stringify(record))
          .join('\n')
      )
    )
  )

  const capture = () => captureOpenClawSqliteSession({ dbPath, sessionId: 's1', platform: 'linux' })
  const whole = await capture()
  expect(whole.messages.map(({ role, text }) => [role, text])).toEqual([
    ['user', 'packed question'],
    ['assistant', 'archived answer'],
    ['user', 'plain follow-up']
  ])
  expect(whole.incomplete).toBeUndefined()
  expect(whole.session).toMatchObject({
    sessionId: 's1',
    cwd: '/repo',
    title: 'packed question',
    openclawSessionKey: 'agent:main:s1',
    resumeCommand: "cd '/repo' && openclaw tui --session 'agent:main:s1'"
  })

  await rm(archive)
  expect((await capture()).incomplete).toBe(true)
})

it('lists what OpenClaw lists and notices a rename that moved no time', async () => {
  addSession('old', [header('old', '/repo'), says('user', 'first')], 1_000)
  addSession('new', [header('new', '/other'), says('user', 'second')], 2_000)
  addSession('archived', [header('archived', '/repo'), says('user', 'gone')], 3_000)
  addSession('empty', [], 4_000)
  db.exec("UPDATE session_nodes SET archived_at = 1 WHERE current_session_id = 'archived'")

  const ids = async (scopePaths?: string[]) =>
    (await list(scopePaths)).map(
      ({ file }) => splitOpenCodeSqliteCandidate(file.path, 'openclaw')?.sessionId
    )
  expect(await ids()).toEqual(['new', 'old'])
  expect(await ids(['/repo'])).toEqual(['old'])

  const [before] = await list(['/repo'])
  db.exec(
    `UPDATE session_nodes SET display_name = 'Chosen by OpenClaw' WHERE current_session_id = 'old'`
  )
  expect(await parse('old')).toMatchObject({ title: 'Chosen by OpenClaw' })
  expect((await parse('old'))?.titleKind).toBeUndefined()
  db.exec(`UPDATE session_nodes SET label = 'Refunds' WHERE current_session_id = 'old'`)
  expect(await parse('old')).toMatchObject({ title: 'Refunds', titleKind: 'named' })
  const [after] = await list(['/repo'])
  expect(after?.file.mtimeMs).toBe(before?.file.mtimeMs)
  expect(after?.file.revision).not.toBe(before?.file.revision)
})

it('leaves a database from before sessions moved into it alone', async () => {
  db.exec('DROP TABLE session_nodes')
  const issues: never[] = []
  expect(await listOpenClawSqliteSessions({ dbPaths: [dbPath], limit: 10, issues })).toEqual([])
  expect(issues).toEqual([])
})
