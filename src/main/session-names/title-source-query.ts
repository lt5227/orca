import { readOpenCodeDatabase } from '../ai-vault/scanners/opencode/sqlite/session-scanner-opencode-sqlite-open'

/** Where ZCode or Hermes says a session's title came from; null without that session. */
export function readTitleSource(args: {
  dbPath: string
  sessionId: string
  agent?: 'zcode'
}): string | null {
  return readOpenCodeDatabase({
    dbPath: args.dbPath,
    read: (db) => {
      const table = args.agent === 'zcode' ? 'session' : 'sessions'
      const row = db.prepare(`SELECT title_source FROM ${table} WHERE id = ?`).get(args.sessionId)
      return row ? String(row.title_source ?? '') : null
    }
  })
}
