import { isOrcaSessionId } from '#shared/agent-session/identity/orca-session-address'
import { journalSqlReads } from '../../native-chat/agent-session-journal/journal-sql-reads'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { readStructuredAgentSessionDetachedJobs } from '../../native-chat/agent-session-wire/termination/structured-agent-session-detached-jobs'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { sideChatBoundAutomations } from '../runs/bot-side-chat-active-runs'
import { sideChatOwesNothingSync } from './bot-finished-chat-close'
import { hasQueuedRecoverableSubmission } from './bot-finished-chat-eligibility'

const unavailable = () => false

/** Recheck the returned guard synchronously at the close or room update, after all async reads. */
export async function guardIdleBotChat(
  runtime: OrcaRuntimeService,
  botId: string,
  sessionIds: readonly string[]
): Promise<() => boolean> {
  const host = getStructuredAgentSessionHost()
  const ids = sessionIds.filter(isOrcaSessionId)
  if (!host || host.deps.store.readOnly || !ids.length || ids.length !== sessionIds.length) {
    return unavailable
  }
  const matchIds = new Set<string>(ids)
  const revision = runtime.parts.bots.botItems?.itemWrites?.value
  const idle = (): boolean =>
    getStructuredAgentSessionHost() === host &&
    !host.deps.store.readOnly &&
    runtime.parts.bots.botItems?.itemWrites?.value === revision &&
    ids.every((id) => {
      const record = host.deps.store.getRecord(id)
      const status = host.readStatusSummary(id)
      const work = host.publishedWork(id)
      return (
        !!record &&
        !host.deps.hasOpenDispatch?.(record) &&
        !host.reads.agentStarting(id) &&
        !host.reads.startWindingDown(id) &&
        !host.hasPendingChatInput(id) &&
        !host.hasChildWorkOpen(id) &&
        !work?.working &&
        !work?.actionablePrompts.length &&
        status?.status !== 'working' &&
        status?.status !== 'attention' &&
        !status?.awaitsAnswer &&
        !status?.usageLimitContinue
      )
    }) &&
    sideChatBoundAutomations(runtime.listAutomations?.() ?? [], botId, matchIds).length === 0 &&
    sideChatOwesNothingSync(runtime, botId, ids, matchIds)
  try {
    if (!idle()) {
      return unavailable
    }
    const items = await runtime.parts.bots.botItems?.existingStore?.()
    if (items && (await items.openInChats(botId, ids, 1)).total > 0) {
      return unavailable
    }
    for (const id of ids) {
      const reads = journalSqlReads(host.deps.journalDatabase.readers, id)
      const [work, pending, queue] = await Promise.all([
        host.currentWork(id),
        reads.pendingSubmissions(),
        reads.queue({ kind: 'list', facts: { reopenFloor: null } })
      ])
      if (
        work?.working() ||
        work?.hasActionablePrompt() ||
        pending.length ||
        queue.kind !== 'list' ||
        queue.cards.length ||
        (await hasQueuedRecoverableSubmission(host, id)) ||
        (await readStructuredAgentSessionDetachedJobs(host.deps, id)) !== 'none'
      ) {
        return unavailable
      }
    }
    return idle
  } catch {
    return unavailable
  }
}
