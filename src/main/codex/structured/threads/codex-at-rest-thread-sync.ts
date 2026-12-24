// Adds turns finished outside Orca (the Codex app or CLI) to a chat at rest when it is shown again.

import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isLegacyAgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { pendingAgentSessionRewindFork } from '../../../../shared/agent-session/lifecycle/rewind/agent-session-rewind'
import { activeProviderContext } from '../../../../shared/agent-session/conversation-context/agent-session-provider-context'
import { BoundedMap } from '../../../../shared/collections/bounded-map'
import { waitForPromiseWithSignal } from '../../../../shared/concurrency/abort-signal-reason'
import { PrioritySemaphore } from '../../../../shared/concurrency/priority-semaphore'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { isNativeLocalLocation as supportsCodexStructuredLocation } from '../../../../shared/execution-host/execution-host'
import { readCodexGoneRunRolloutFromWorker } from '../../../foreign-sqlite-readers/foreign-sqlite-reader-spawn'
import { createAtRestHistorySink } from '../../../native-chat/agent-session-wire/acquisition/structured-agent-session-at-rest-history-sink'
import type { StructuredAgentSessionGoneRun } from '../../../native-chat/agent-session-wire/host/structured-agent-session-conversation-open'
import { readCodexJournalRecord } from '../journal/codex-structured-journal-translation-values'
import {
  runCodexProviderAppServer,
  type CodexProviderInvocationDeps
} from '../session-lifecycle/codex-provider-session-rename'
import {
  canonicalCodexGoneRunThreadId,
  readCodexGoneRunRolloutTail
} from './codex-gone-run-rollout'
import { catchUpCodexThread } from './codex-structured-thread-catch-up'

const READ_TIMEOUT_MS = 30_000
const MAX_TRACKED_CHATS = 256
const READERS = new PrioritySemaphore(1)

/** The id of a rollout's last turn once it ended; undefined while one is still running. */
export function lastEndedCodexTurn(rolloutTail: string): string | undefined {
  for (const line of rolloutTail.split('\n').toReversed()) {
    if (!line.includes('"event_msg"')) {
      continue
    }
    let row: Record<string, unknown>
    try {
      row = readCodexJournalRecord(JSON.parse(line))
    } catch {
      continue
    }
    const { type, turn_id: turnId } = readCodexJournalRecord(row.payload)
    if (row.type !== 'event_msg' || type === undefined) {
      continue
    }
    if (type === 'task_started' || type === 'turn_started') {
      return undefined
    }
    if (type === 'task_complete' || type === 'turn_complete' || type === 'turn_aborted') {
      return typeof turnId === 'string' && turnId ? turnId : undefined
    }
  }
  return undefined
}

/** Undefined when absent: Codex only compresses a rollout nothing has written to for long. */
async function fileVersion(path: string): Promise<string | undefined> {
  try {
    const { ino, size, mtimeNs } = await stat(path, { bigint: true })
    return `${ino}:${size}:${mtimeNs}`
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return undefined
    }
    throw error
  }
}

export function createCodexAtRestThreadSync(
  invocation: CodexProviderInvocationDeps,
  runReader: typeof runCodexProviderAppServer = runCodexProviderAppServer
) {
  /** The rollout version each chat was last brought up to. */
  const synced = new BoundedMap<string, string>({ maxEntries: MAX_TRACKED_CHATS })

  const reconcileAtRestHistory = async (input: StructuredAgentSessionGoneRun): Promise<void> => {
    const { record, journal, logger } = input
    const { sessionId, currentFence } = record
    const head = activeProviderContext(record).head?.handle
    const threadId =
      head?.agent === 'codex' ? canonicalCodexGoneRunThreadId(head.nativeId) : undefined
    if (
      !threadId ||
      record.provider !== 'codex' ||
      !supportsCodexStructuredLocation(record.location) ||
      !isLegacyAgentSessionAccountHome(record.accountHome) ||
      pendingAgentSessionRewindFork(record.rewind, head?.nativeId)
    ) {
      return
    }
    const home = record.accountHome.path
    const signal = input.signal ?? new AbortController().signal
    const step = async <T>(work: Promise<T>): Promise<T> => {
      const value = await waitForPromiseWithSignal(work, signal)
      signal.throwIfAborted()
      input.assertCurrent?.()
      return value
    }
    // Codex's index, not a remembered path: a revert moves the thread to a new rollout.
    const indexed = await step(
      readCodexGoneRunRolloutFromWorker(
        home,
        process.env.CODEX_SQLITE_HOME?.trim() || null,
        threadId
      )
    )
    if (indexed.status !== 'found') {
      return
    }
    const file = join(home, 'sessions', ...indexed.suffix.split('/'))
    const version = await step(fileVersion(file))
    const key = JSON.stringify([threadId, currentFence, journal.cursor().epoch, file, version])
    if (!version || synced.get(sessionId) === key) {
      return
    }
    const tail = await step(readCodexGoneRunRolloutTail(home, indexed.suffix, signal))
    const turnId = tail === null ? undefined : lastEndedCodexTurn(tail)
    if (!turnId) {
      return
    }
    const saved = await step(
      journal.reads.codexHistory({ threadId, helper: false, helperCards: false }, signal)
    )
    if (saved.known.has(turnId) || saved.covered?.has(turnId)) {
      synced.set(sessionId, key)
      return
    }
    const release = await READERS.acquire(0, signal)
    try {
      input.assertCurrent?.()
      // Marked first: a read that fails waits for the rollout's next change.
      synced.set(sessionId, key)
      // Never resumes the thread: Codex allows one writer, and the outside app may still be it.
      await runReader(
        record,
        invocation,
        { timeoutMs: READ_TIMEOUT_MS, signal, experimentalApi: true },
        (connection) =>
          catchUpCodexThread({
            connection,
            threadId,
            sessionId,
            sink: createAtRestHistorySink(
              journal,
              currentFence,
              async () => (await fileVersion(file)) === version
            ),
            signal,
            timeoutMs: READ_TIMEOUT_MS,
            logger,
            ...(input.assertCurrent ? { assertCurrent: input.assertCurrent } : {})
          })
      )
    } catch (error) {
      if (signal.aborted) {
        synced.delete(sessionId)
      }
      throw error
    } finally {
      release()
    }
  }

  return {
    reconcileAtRestHistory,
    forgetAtRestHistory: (sessionId: string): void => void synced.delete(sessionId)
  }
}
