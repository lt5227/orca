import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { writeOpenCodeSqliteDatabase } from '../ai-vault/scanners/opencode/sqlite/session-scanner-opencode-sqlite-fixture'
import { listOpenCodeSqliteSessions } from '../ai-vault/scanners/opencode/sqlite/session-scanner-opencode-sqlite-list'
import SyncDatabase from '../sqlite/sync-database'

// The parse cache keeps the old title while mtimeMs stays the same.
it('moves the change time on a ZCode rename, which leaves time_updated as it was', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'orca-zcode-rename-'))
  try {
    const dbPath = join(directory, 'db.sqlite')
    writeOpenCodeSqliteDatabase(dbPath, [
      { id: 'sess_a', turns: [{ role: 'user', parts: ['hi'] }] }
    ])
    const changedAt = async () => {
      const [candidate] = await listOpenCodeSqliteSessions({
        dbPaths: [dbPath],
        limit: 10,
        issues: [],
        agent: 'zcode'
      })
      return candidate?.file.mtimeMs
    }
    const db = new SyncDatabase(dbPath)
    db.exec('UPDATE session SET time_updated = 5000')
    expect(await changedAt()).toBe(5000)
    db.exec('ALTER TABLE session ADD COLUMN time_title_updated INTEGER')
    expect(await changedAt()).toBe(5000)
    db.exec("UPDATE session SET title = 'Refunds', time_title_updated = 7000")
    expect(await changedAt()).toBe(7000)
    db.exec('UPDATE session SET time_updated = 9000')
    expect(await changedAt()).toBe(9000)
    db.close()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
