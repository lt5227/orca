import { createHash } from 'node:crypto'
import type {
  AiVaultScanIssue,
  AiVaultSession
} from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { buildOpenCodeSqliteCandidatePath } from '../../../../shared/agent-session/lifecycle/provider-handles/opencode-sqlite-session-path'
import { buildAiVaultResumeCommand } from '../../../../shared/ai-vault/resume/ai-vault-resume-command'
import { extractString } from '../../../../shared/text/trimmed-string'
import { tableExists } from '../../../opencode-usage/schema-helpers'
import { normalizeTitleText } from '../../parsing/session-scanner-text-normalization'
import { numberValue } from '../../parsing/session-scanner-token-values'
import { shouldCaptureFullFirstUserPrompt } from '../../prompts/session-scanner-first-user-prompt'
import type { FileWithMtime, SessionFileCandidate } from '../../session-scanner-types'
import type { TranscriptMessageSink } from '../../transcripts/session-transcript-consumers'
import { captureWithTextBudget } from '../opencode/sqlite/opencode-transcript-capture-limits'
import {
  openCodeDatabaseScanIssue,
  readOpenCodeDatabase
} from '../opencode/sqlite/session-scanner-opencode-sqlite-open'
import { createMessageGraphSessionResumeState } from '../session-scanner-graph-parsers'
import { scopedSessionRows } from '../session-scanner-sqlite-scope-rows'
import { openClawTranscriptLines } from './openclaw-transcript-lines'

type Row = Record<string, unknown>

// The sessions OpenClaw lists: what each key holds now, without archived ones.
const LISTED = `
  SELECT node.current_session_id AS id, node.session_key, node.label, node.display_name,
    CASE WHEN json_valid(node.entry_json)
      THEN json_extract(node.entry_json, '$.autoLabel') END AS auto_label,
    COALESCE(run.transcript_updated_at, node.updated_at) AS active_at,
    CASE WHEN json_valid(header.event_json)
      THEN json_extract(header.event_json, '$.cwd') END AS directory,
    (SELECT MAX(seq) FROM transcript_events WHERE session_id = node.current_session_id) AS last_seq
  FROM session_nodes AS node
  LEFT JOIN session_windows AS run ON run.session_id = node.current_session_id
  LEFT JOIN transcript_events AS header
    ON header.session_id = node.current_session_id AND header.seq = 0
  WHERE node.archived_at IS NULL AND last_seq IS NOT NULL`

function sessionFile(dbPath: string, row: Row): FileWithMtime {
  const mtimeMs = numberValue(row.active_at)
  return {
    path: buildOpenCodeSqliteCandidatePath(dbPath, String(row.id)),
    mtimeMs,
    modifiedAt: new Date(mtimeMs).toISOString(),
    // A rename leaves the activity time alone.
    revision: createHash('sha256').update(JSON.stringify(row)).digest().readUIntBE(0, 6)
  }
}

export async function listOpenClawSqliteSessions(args: {
  dbPaths: readonly string[]
  limit: number
  issues: AiVaultScanIssue[]
  scopePaths?: readonly string[]
}): Promise<SessionFileCandidate[]> {
  const candidates: SessionFileCandidate[] = []
  const scopePaths = args.scopePaths ?? []
  for (const dbPath of args.dbPaths) {
    try {
      readOpenCodeDatabase({
        dbPath,
        read: (db) => {
          // Older versions keep other data in this file and their sessions in .jsonl files.
          if (!tableExists(db, 'session_nodes')) {
            return
          }
          const rows = db
            .prepare(`${LISTED} ORDER BY active_at DESC, id LIMIT ?`)
            .iterate(scopePaths.length || !Number.isFinite(args.limit) ? -1 : args.limit)
          const seen = new Set<string>()
          for (const row of scopePaths.length
            ? scopedSessionRows(rows, scopePaths, args.limit, dbPath)
            : rows) {
            const id = extractString(row.id)
            if (id && !id.includes('#') && !seen.has(id)) {
              seen.add(id)
              candidates.push({
                agent: 'openclaw',
                file: sessionFile(dbPath, row),
                codexHome: null
              })
            }
          }
        }
      })
    } catch (error) {
      args.issues.push(openCodeDatabaseScanIssue(dbPath, error, 'openclaw'))
    }
  }
  return candidates
}

export async function parseOpenClawSqliteSession(args: {
  dbPath: string
  sessionId: string
  platform: NodeJS.Platform
  messages?: TranscriptMessageSink
}): Promise<AiVaultSession | null> {
  const { dbPath, sessionId, platform, messages } = args
  const read = readOpenCodeDatabase({
    dbPath,
    read: (db) => {
      // The row and its events must come from one moment.
      db.exec('BEGIN')
      const row = db.prepare(`${LISTED} AND node.current_session_id = ?`).get(sessionId)
      if (!row) {
        return null
      }
      const state = createMessageGraphSessionResumeState(
        'openclaw',
        sessionFile(dbPath, row),
        messages
      )
      let incomplete = false
      for (const line of openClawTranscriptLines(db, dbPath, sessionId)) {
        if (line === null) {
          incomplete = true
        } else {
          state.consumeLine(line)
        }
      }
      if (incomplete) {
        if (shouldCaptureFullFirstUserPrompt()) {
          return null
        }
        messages?.markIncomplete?.()
      }
      return { state, row }
    }
  })
  const session = read && (await read.state.finalize(platform))
  return (
    session && {
      ...session,
      ...sessionTitle(read.row),
      ...sessionResume(session, read.row, platform)
    }
  )
}

/** OpenClaw shows the user's label first, then its own names, then the first prompt. */
function sessionTitle(row: Row): Partial<Pick<AiVaultSession, 'title' | 'titleKind'>> {
  const label = normalizeTitleText(extractString(row.label) ?? '')
  if (label) {
    return { title: label, titleKind: 'named' }
  }
  const title = normalizeTitleText(
    extractString(row.display_name) ?? extractString(row.auto_label) ?? ''
  )
  return title ? { title } : {}
}

function sessionResume(
  { agent, sessionId, cwd, filePath }: AiVaultSession,
  row: Row,
  platform: NodeJS.Platform
): Partial<Pick<AiVaultSession, 'openclawSessionKey' | 'resumeCommand'>> {
  const openclawSessionKey = extractString(row.session_key)
  return openclawSessionKey
    ? {
        openclawSessionKey,
        resumeCommand: buildAiVaultResumeCommand({
          agent,
          sessionId,
          cwd,
          platform,
          resumeFilePath: filePath,
          openclawSessionKey
        })
      }
    : {}
}

export async function captureOpenClawSqliteSession(
  args: Omit<Parameters<typeof parseOpenClawSqliteSession>[0], 'messages'>
) {
  let incomplete: true | undefined
  const { result, messages } = captureWithTextBudget('OpenClaw', (sink) =>
    parseOpenClawSqliteSession({
      ...args,
      messages: {
        ...sink,
        markIncomplete: () => {
          incomplete = true
        }
      }
    })
  )
  return { session: await result, messages, ...(incomplete ? { incomplete } : {}) }
}
