// A chat deleted in Orca is archived in Codex, so neither app lists it and Codex can still restore it.
import { archiveHostCodexSession } from '../../ai-vault/deletion/codex-session-delete'
import { getAiVaultWslHomeDirs } from '../../ai-vault/discovery/ai-vault-scan-roots'
import { waitForCodexWriterRelease } from '../../codex/app-server/codex-thread-closings'
import { CODEX_CLI_CONVERSATIONS } from '../../codex/history/journal-views/codex-cli-conversations'
import { findCodexThreadRollout } from '../../codex/history/rollouts/codex-store-rollout'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { hostCodexSessionsDirs } from '../session-file-resolver'

const ARCHIVE_TIMEOUT_MS = 30_000

type CodexThread = { threadId: string; store: string | null }

function codexThreads(records: readonly AgentSessionRecord[]): CodexThread[] {
  const threads = new Map<string, CodexThread>()
  for (const { provider, providerHandleChain, accountHome } of records) {
    if (provider !== 'codex') {
      continue
    }
    const store =
      CODEX_CLI_CONVERSATIONS.transcriptImport?.conversationStore({
        accountHome,
        launchEnv: process.env
      }) ?? null
    for (const link of providerHandleChain) {
      const threadId = CODEX_CLI_CONVERSATIONS.sessionHistory.rowSessionId(link)
      threads.set(threadId, { threadId, store })
    }
  }
  return [...threads.values()]
}

async function findRollout({ threadId, store }: CodexThread): Promise<string | null> {
  for (const dir of new Set([...(store ? [store] : []), ...hostCodexSessionsDirs()])) {
    const rollout = await findCodexThreadRollout(dir, threadId, { launchEnv: process.env })
    if (rollout) {
      return rollout
    }
  }
  return null
}

async function archiveThread(thread: CodexThread, signal: AbortSignal): Promise<boolean> {
  const { threadId } = thread
  await waitForCodexWriterRelease(threadId, signal)
  const filePath = await findRollout(thread)
  if (!filePath) {
    return true
  }
  const wslHomeDirs = await getAiVaultWslHomeDirs()
  const result = await archiveHostCodexSession({
    filePath,
    sessionId: threadId,
    executionHostId: LOCAL_EXECUTION_HOST_ID,
    wslHomeDirs,
    signal
  })
  if (result.outcome !== 'deleted') {
    console.warn('[chat-delete] Codex kept the chat unarchived', result)
  }
  return result.outcome === 'deleted'
}

/** False when Codex still lists a conversation of the deleted chat; the delete itself stands. */
export async function archiveDeletedCodexChat(
  store: { listRecords: () => readonly AgentSessionRecord[] },
  deleted: readonly AgentSessionRecord[]
): Promise<boolean> {
  const threads = codexThreads(deleted)
  if (threads.length === 0) {
    return true
  }
  // Another chat can still hold the same conversation.
  const kept = new Set(codexThreads(store.listRecords()).map(({ threadId }) => threadId))
  const signal = AbortSignal.timeout(ARCHIVE_TIMEOUT_MS)
  const archived = await Promise.all(
    threads
      .filter(({ threadId }) => !kept.has(threadId))
      .map((thread) =>
        archiveThread(thread, signal).catch((error: unknown) => {
          console.warn('[chat-delete] could not archive the chat in Codex', error)
          return false
        })
      )
  )
  return archived.every(Boolean)
}
