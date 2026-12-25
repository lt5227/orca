import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { columnExists, tableExists } from '../../../opencode-usage/schema-helpers'
import type SyncDatabase from '../../../sqlite/sync-database'
import { asRecord } from '../../parsing/session-record-fields'
import { parseJsonObject } from '../../parsing/session-json-object'

// OpenClaw's own bounds for one stored event and one archive.
const MAX_EVENT_BYTES = 4 * 1024 * 1024
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024
const ARCHIVE_NAME = /^[a-f0-9]{64}\.jsonl\.zst$/

/** A session's events as JSONL lines, null for one whose stored text can't be read. */
export function* openClawTranscriptLines(
  db: SyncDatabase,
  dbPath: string,
  sessionId: string
): Generator<string | null> {
  const packed = columnExists(db, 'transcript_events', 'event_zstd') ? 'event_zstd' : 'NULL'
  const rows = db
    .prepare(
      `SELECT seq, event_json, ${packed} AS event_zstd
       FROM transcript_events WHERE session_id = ? ORDER BY seq`
    )
    .iterate(sessionId)
  let archived: Map<unknown, string> | undefined
  for (const { seq, event_json: json, event_zstd: zstd } of rows) {
    if (typeof json === 'string') {
      yield json
    } else if (zstd instanceof Uint8Array) {
      yield zstdDecompressSync(zstd, { maxOutputLength: MAX_EVENT_BYTES }).toString('utf8')
    } else {
      // An idle session keeps its rows but moves their text to an archive.
      archived ??= readArchivedEvents(db, dbPath, sessionId)
      yield archived.get(seq) ?? null
    }
  }
}

function readArchivedEvents(
  db: SyncDatabase,
  dbPath: string,
  sessionId: string
): Map<unknown, string> {
  const events = new Map<unknown, string>()
  for (const archive of archivesOf(db, dbPath, sessionId)) {
    const text = zstdDecompressSync(archive, { maxOutputLength: MAX_ARCHIVE_BYTES })
    for (const line of text.toString('utf8').split('\n')) {
      const record = parseJsonObject(line)
      const row = record?.kind === 'event' ? asRecord(record.row) : null
      if (typeof row?.event_json === 'string') {
        events.set(row.seq, row.event_json)
      }
    }
  }
  return events
}

function archivesOf(db: SyncDatabase, dbPath: string, sessionId: string): Uint8Array[] {
  const stored = (table: string, order: string): Uint8Array[] =>
    tableExists(db, table)
      ? db
          .prepare(
            `SELECT archive_name, archive_blob FROM ${table} WHERE session_id = ? ORDER BY ${order}`
          )
          .all(sessionId)
          .flatMap((row) => archiveBytes(row, dbPath) ?? [])
      : []
  const chunks = stored('session_transcript_cold_archive_chunks', 'chunk_index')
  return chunks.length > 0 ? chunks : stored('session_transcript_cold_archives', 'archive_name')
}

function archiveBytes(row: Record<string, unknown>, dbPath: string): Uint8Array | null {
  if (row.archive_blob instanceof Uint8Array) {
    return row.archive_blob
  }
  if (typeof row.archive_name !== 'string' || !ARCHIVE_NAME.test(row.archive_name)) {
    return null
  }
  try {
    // <agent>/agent/openclaw-agent.sqlite keeps its archives in <agent>/sessions/cold.
    return readFileSync(join(dirname(dirname(dbPath)), 'sessions', 'cold', row.archive_name))
  } catch {
    return null
  }
}
