// Whether Antigravity's desktop app may still write a conversation. Two processes that hold the
// same conversation overwrite each other's turns without an error, so Orca asks before it starts.

import { constants } from 'node:fs'
import { lstat, open, readlink, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { AntigravityDesktopHold } from '../../../shared/agent-session/antigravity-desktop/antigravity-desktop-sync'
import { isProcessAlive } from '../../daemon/endpoint/identity/daemon-process-inspection'
import { antigravityDesktopStore, antigravityDesktopTranscriptLogs } from './desktop-store'

/** BSD open(2)'s O_SHLOCK, which Node doesn't export: a shared flock taken with the open. */
const O_SHLOCK = 0x10
const TAIL_BYTES = 256 * 1024
/** An answer cut off halfway never gets its last step, so it can't hold the chat for good. */
const ANSWER_SILENCE_MS = 10 * 60_000
/** The app retries most errors within seconds; one it gave up on is the last step. */
const ERROR_SILENCE_MS = 60_000

const errorCode = (error: unknown): unknown =>
  error instanceof Error && 'code' in error ? error.code : undefined

/** Reads the app's own per-conversation lock without creating, writing or keeping it. */
export async function antigravityDesktopHasOpen(
  geminiDir: string,
  conversationId: string
): Promise<boolean> {
  const lock = join(antigravityDesktopStore(geminiDir), 'presence', `${conversationId}.lock`)
  try {
    await (await open(lock, constants.O_RDONLY | constants.O_NONBLOCK | O_SHLOCK)).close()
    return false
  } catch (error) {
    // Never opened there; anything else, a held lock included, counts as open.
    return errorCode(error) !== 'ENOENT'
  }
}

/** When the running desktop app started, from its single-instance lock; null when it isn't running. */
export async function antigravityDesktopStartedAt(geminiDir: string): Promise<number | null> {
  const lock = join(
    dirname(geminiDir),
    'Library',
    'Application Support',
    'antigravity',
    'SingletonLock'
  )
  try {
    const [target, info] = await Promise.all([readlink(lock), lstat(lock)])
    const pid = Number(/-(\d+)$/.exec(target)?.[1])
    return pid > 0 && isProcessAlive(pid) ? info.mtimeMs : null
  } catch {
    return null
  }
}

async function lastTranscriptRow(file: string): Promise<Record<string, unknown> | null> {
  const handle = await open(file, 'r')
  try {
    const { size } = await handle.stat()
    const length = Math.min(size, TAIL_BYTES)
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, size - length)
    const line = buffer.toString('utf8', 0, bytesRead).trimEnd().split('\n').at(-1)
    const row: unknown = line ? JSON.parse(line) : null
    return row && typeof row === 'object' ? { ...row } : null
  } finally {
    await handle.close()
  }
}

/** The app writes an answer's closing text as its last step, with no tool call left to run. */
function endsAnswer(row: Record<string, unknown>, silentMs: number): boolean {
  return (
    row.status === 'CANCELED' ||
    (row.type === 'ERROR_MESSAGE' && silentMs > ERROR_SILENCE_MS) ||
    (row.type === 'PLANNER_RESPONSE' &&
      row.status === 'DONE' &&
      typeof row.content === 'string' &&
      !(Array.isArray(row.tool_calls) && row.tool_calls.length > 0))
  )
}

/** The app drops its lock when another conversation is shown, even while this one still answers. */
async function antigravityDesktopStillAnswers(
  geminiDir: string,
  conversationId: string,
  orcaWroteAt: number,
  now: number
): Promise<boolean> {
  const startedAt = await antigravityDesktopStartedAt(geminiDir)
  if (startedAt === null) {
    return false
  }
  const file = join(antigravityDesktopTranscriptLogs(geminiDir, conversationId), 'transcript.jsonl')
  try {
    const { mtimeMs } = await stat(file)
    if (mtimeMs < startedAt || mtimeMs <= orcaWroteAt || now - mtimeMs > ANSWER_SILENCE_MS) {
      return false
    }
    const row = await lastTranscriptRow(file)
    return row !== null && !endsAnswer(row, now - mtimeMs)
  } catch (error) {
    // A half-written last line is an answer being written.
    return error instanceof SyntaxError
  }
}

/** Conversations Orca's own agent last wrote, so its cut-off answer isn't taken for the app's. */
const orcaWroteAt = new Map<string, number>()

export function noteOrcaWroteDesktopConversation(conversationId: string, at = Date.now()): void {
  orcaWroteAt.set(conversationId, at)
}

export async function antigravityDesktopHold(
  geminiDir: string,
  conversationId: string,
  now = Date.now()
): Promise<Exclude<AntigravityDesktopHold, 'off'> | null> {
  if (await antigravityDesktopHasOpen(geminiDir, conversationId)) {
    return 'open'
  }
  const wroteAt = orcaWroteAt.get(conversationId) ?? 0
  return (await antigravityDesktopStillAnswers(geminiDir, conversationId, wroteAt, now))
    ? 'answering'
    : null
}
