// The user's Delete chat: stop the chat, then one locked store commit forgets every session of its
// /clear lineage and writes its tombstone. From then on nothing opens, sends to, lists or adopts it,
// until its agent uses the conversation again; its journal rows page out in the background. Workers it
// started, memory, items, connector threads and the agent's own transcript stay, archived in Codex.
import { dropMcpAppModelContext } from '../mcp-apps/mcp-app-model-context'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { isOrcaSessionId } from '../../../shared/agent-session/identity/orca-session-address'
import { botOfHomeWorkspace } from '#shared/bots/workspaces/bot-homes'
import { isBotGroupMemberSession } from '../../../shared/bots/groups/bot-group'
import type { OrcaChatDeleteResult } from '../../../shared/agent-session/chat-deletion/orca-chat-delete'
import { createCanonicalOrcaSessionResolver } from '../../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import { readAgentSessionRecordStore } from '../../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { closeStructuredAgentSessionChild } from '../../runtime/agent-session/lifecycle/structured-agent-session-close'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { archiveDeletedCodexChat } from './archive-deleted-codex-chat'
import type { DeletedChatConversation } from './deleted-chats'
import { structuredAgentRuntimeMetadata } from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { getStructuredAgentSessionHost } from '../agent-session-wire/host/structured-agent-session-registry'
import { historyRowOwners } from '../../ai-vault/structured-sessions/history-row-ownership-lookup'
import {
  chatConversations,
  historyOwnershipKeys,
  ownershipKey
} from '../agent-session-wire/host/structured-provider-session-ownership'
import { forgetHostChatFiles } from '../chat-files/chat-file-cleanup'
import { withdrawClientAsksOf } from '../../runtime/orchestration/federation/client-asks/client-ask-queue'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../../shared/agent-session/identity/orca-session-address-prefix'
import { retireChatRuns } from '../../runtime/orchestration/db/runs/retired-coordinator-runs'
import {
  dropListedProviderRelay,
  keptProviderRelay
} from '../../provider-relay/app-provider-relays'
import { providerRelayPlacedRun } from '../../provider-relay/provider-relay-placed-records'
import {
  codexRootThreadIds,
  stopKeptAgent
} from '../agent-session-wire/termination/structured-agent-session-kept-agent-stop'
import { holdClosedStructuredAgentSessionSends } from '../agent-session-wire/delivery/structured-agent-session-queued-pause'
import { withdrawUnsettledQueuedMessages } from '../agent-session-wire/delivery/structured-agent-session-queued-stop'
import { queuedByPersonInOrca } from '../agent-session-journal/queued-messages/queued-message-table'
import type { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'

type ChatHost = NonNullable<ReturnType<typeof getStructuredAgentSessionHost>>

// A send that reopens the chat between its stop and the commit is stopped again, this many times.
const STOP_ATTEMPTS = 3

/** The chat a session belongs to: every record its /clear lineage shares, keyed by its first. */
function chatLineage(
  host: ChatHost,
  sessionId: string
): { root: string; records: AgentSessionRecord[] } | null {
  const { store } = host.deps
  if (!store.getRecord(sessionId)) {
    return null
  }
  const resolve = createCanonicalOrcaSessionResolver(readAgentSessionRecordStore())
  const rootOf = (id: string) => (isOrcaSessionId(id) ? resolve(id) : id)
  const root = rootOf(sessionId)
  return {
    root,
    records: store.listRecords().filter((record) => rootOf(record.sessionId) === root)
  }
}

/** Every conversation the leaving chats hold, active or past, except any another saved chat still holds. */
function conversationsHeldOnlyBy(
  store: ChatHost['deps']['store'],
  leavingIds: readonly string[]
): DeletedChatConversation[] {
  const selected = new Set(leavingIds)
  const leaving = new Map(
    leavingIds.flatMap((id) => {
      const chat = store.getConversation(id)
      return chat ? chatConversations(chat).map((held) => [ownershipKey(held), held] as const) : []
    })
  )
  const heldElsewhere = ({ provider, providerSessionId }: DeletedChatConversation) => {
    // Providers listed under one row agent name the same conversation.
    const rowAgents = structuredAgentRuntimeMetadata(provider)?.sessionHistory.rowAgents ?? []
    return [provider, ...rowAgents.flatMap(historyRowOwners)].some((owner) =>
      store
        .conversationIdsKeyedBy(
          historyOwnershipKeys,
          ownershipKey({ provider: owner, providerSessionId })
        )
        .some((id) => !selected.has(id))
    )
  }
  return [...leaving.values()].filter((held) => !heldElsewhere(held))
}

/** A worker chat an orchestration still waits on settles through its record. */
const ownsOpenDispatch = (host: ChatHost, records: readonly AgentSessionRecord[]): boolean =>
  records.some((record) => host.deps.hasOpenDispatch?.(record) === true)

/** Holds every session's conversation lane, in a fixed order so two deletes never deadlock. */
function inLanes<T>(
  host: ChatHost,
  sessionIds: readonly string[],
  work: () => Promise<T>
): Promise<T> {
  const sorted = [...sessionIds].sort()
  const lock = (index: number): Promise<T> => {
    const id = sorted[index]
    return id === undefined ? work() : host.serialize(id, () => lock(index + 1))
  }
  return lock(0)
}

type Commit = { forgotten: AgentSessionRecord[] } | 'reopened' | 'refused' | 'worker'

/** Inside every lane nothing can load the chat or start a turn: forget the lineage in one commit. */
function commitChatDeletion(
  host: ChatHost,
  chatId: string,
  records: readonly AgentSessionRecord[],
  admit?: () => boolean
): Promise<Commit> {
  const sessionIds = records.map((record) => record.sessionId)
  return inLanes(host, sessionIds, async (): Promise<Commit> => {
    if (sessionIds.some(host.hasSession)) {
      return 'reopened'
    }
    // Read again in the lanes: a send since the first read may have added a provider conversation.
    const current = sessionIds.flatMap((id) => host.deps.store.getRecord(id) ?? [])
    if (ownsOpenDispatch(host, current)) {
      return 'worker'
    }
    const forgotten = await host.deps.store
      .forgetChat({
        chatId,
        sessionIds,
        admit,
        conversations: () => conversationsHeldOnlyBy(host.deps.store, sessionIds),
        deletedAt: Date.now()
      })
      .catch((error: unknown) => {
        console.warn('[chat-delete] the chat store refused the delete', error)
        return false
      })
    if (!forgotten) {
      return 'refused'
    }
    // Lists, usage-limit stops and phones read the status feed, which would keep the rows.
    try {
      host.mutations.removeStatus(
        records.map(({ sessionId, provider }) => ({ sessionId, agent: provider }))
      )
    } catch (error) {
      console.warn('[chat-delete] failed to retire status after deletion', error)
    }
    return { forgotten: current }
  })
}

/** Pauses the queue before stopping the provider so stopping a turn cannot dispatch it. Mail, automation
 *  and connector cards are withdrawn, which settles their senders; a person's text has no other copy,
 *  so it stays, paused, until the delete commits. */
async function holdQueuedFollowUpsForDelete(host: ChatHost, sessionId: string): Promise<void> {
  await withdrawUnsettledQueuedMessages(host, sessionId, {
    before: (journal) =>
      holdClosedStructuredAgentSessionSends(host.deps, sessionId, journal, { mark: 'always' }),
    matches: (card) => !queuedByPersonInOrca(card) || card.body.connectorDelivery !== undefined
  })
}

/** Stops each session of the chat, holding queued follow-ups first and covering unopened kept Codex runs,
 *  and closes its tab in every person's list on every client: a deleted chat can't stay open anywhere. */
async function stopChat(
  runtime: OrcaRuntimeService,
  host: ChatHost,
  records: readonly AgentSessionRecord[]
): Promise<boolean> {
  for (const { sessionId } of records) {
    if (host.hasSession(sessionId)) {
      await holdQueuedFollowUpsForDelete(host, sessionId)
    }
  }
  for (const record of records) {
    const { sessionId } = record
    if (
      host.hasSession(sessionId) ||
      host.tabs.isSessionTabVisible(sessionId) ||
      runtime.parts.chats.chatTabPeople(sessionId).length > 1
    ) {
      if (record.provider === 'codex') {
        const rootThreadIds = codexRootThreadIds(host.deps.store.getRecord(sessionId) ?? record)
        await host.serialize(sessionId, async () => {
          await host.deps.adapter.prepareChatDelete?.(sessionId, rootThreadIds)
        })
      }
      const closed = await closeStructuredAgentSessionChild(sessionId, {
        evictedBy: 'chat-delete',
        runtime,
        chatGone: true,
        skipBotHandover: true
      })
      if (!closed.stopped) {
        console.warn('[chat-delete] could not stop the chat', closed.reason)
        return false
      }
    }
    if (record.provider === 'codex') {
      const current = host.deps.store.getRecord(sessionId) ?? record
      if (
        (providerRelayPlacedRun(current) || keptProviderRelay(sessionId)) &&
        !(await stopKeptAgent(current))
      ) {
        console.warn('[chat-delete] could not stop a kept Codex chat', sessionId)
        return false
      }
    }
  }
  return true
}

/** Deletes the chat `sessionId` belongs to, stopping it first when it runs. */
export async function deleteOrcaChat(
  runtime: OrcaRuntimeService,
  sessionId: string
): Promise<OrcaChatDeleteResult> {
  await runtime.parts.chatHost.ensureStructuredAgentSessionHost()
  const host = getStructuredAgentSessionHost()
  if (!host || host.deps.store.readOnly) {
    return { outcome: 'refused', reason: 'unavailable' }
  }
  const chat = chatLineage(host, sessionId)
  if (!chat) {
    return { outcome: 'refused', reason: 'not-found' }
  }
  // A group room routes its messages to each member's session, so a member's chat isn't one to delete.
  if (chat.records.some((record) => isBotGroupMemberSession(record.sessionId))) {
    return { outcome: 'refused', reason: 'group' }
  }
  // Never allow old clients or a shared workspace to bypass the Recycle Bin.
  const bots = runtime.parts.bots.records.list()
  for (const record of chat.records) {
    const bot = botOfHomeWorkspace(bots, record.location.workspaceId)
    if (bot) {
      const home = chat.records.some((entry) => entry.sessionId === bot.chatSessionId)
      return { outcome: 'refused', reason: home ? 'home' : 'unavailable' }
    }
  }
  // Before any stop, so a refused delete never interrupts a worker's turn.
  if (ownsOpenDispatch(host, chat.records)) {
    return { outcome: 'refused', reason: 'workers' }
  }
  let committed: Commit = 'reopened'
  for (let attempt = 0; attempt < STOP_ATTEMPTS && committed === 'reopened'; attempt++) {
    if (!(await stopChat(runtime, host, chat.records))) {
      return { outcome: 'refused', reason: 'unavailable' }
    }
    committed = await commitChatDeletion(host, chat.root, chat.records)
  }
  if (typeof committed === 'string') {
    return { outcome: 'refused', reason: committed === 'worker' ? 'workers' : 'unavailable' }
  }
  // Ordinary deletes can stop work. Recycled chats refuse pending paired asks before commit.
  withdrawClientAsksOf(
    runtime.parts.orchestration,
    committed.forgotten.map((record) => `${ORCA_SESSION_ADDRESS_PREFIX}${record.sessionId}`)
  )
  finishDeletedNativeChats(runtime, host, committed.forgotten)
  const archived = await archiveDeletedCodexChat(host.deps.store, committed.forgotten)
  return archived ? { outcome: 'deleted' } : { outcome: 'deleted', notArchived: true }
}

function finishDeletedNativeChats(
  runtime: OrcaRuntimeService,
  host: ChatHost,
  records: readonly AgentSessionRecord[]
): void {
  for (const record of records) {
    runtime.parts.events.mobileNotifications.reconcileStructuredQuestionAttention(
      record.location,
      record.sessionId,
      null
    )
  }
  let db: OrchestrationDb | null | undefined
  const cleanup = {
    getExistingOrchestrationDb: () => {
      if (db === undefined) {
        db = runtime.parts.orchestration.getExistingOrchestrationDb()
      }
      return db
    }
  }
  for (const record of records) {
    // It never reads for its Runs again: their open worker asks are told now.
    retireChatRuns(cleanup, record.sessionId)
    // An agent the terminal host still keeps for it (or its kept output) goes with it.
    dropListedProviderRelay(record.sessionId)
    dropMcpAppModelContext(record.sessionId)
  }
  // Remove Orca-owned per-chat files sequentially in the background to bound filesystem concurrency.
  void (async () => {
    for (const record of records) {
      await forgetHostChatFiles(host, record).catch(() => {})
    }
  })()
}

/** Recycled sessions may only be retired idle. Their external agent histories stay untouched. */
export async function purgeIdleOrcaChats(
  runtime: OrcaRuntimeService,
  host: ChatHost,
  sessionIds: readonly string[],
  admit: () => boolean
): Promise<'ok' | 'busy' | 'unavailable'> {
  const records: AgentSessionRecord[] = []
  for (const sessionId of sessionIds) {
    const record = host.deps.store.getRecord(sessionId)
    if (!record) {
      return 'unavailable'
    }
    records.push(record)
  }
  const first = records[0]
  if (!first || ownsOpenDispatch(host, records) || !admit()) {
    return 'busy'
  }
  for (const { sessionId } of records) {
    if (host.hasSession(sessionId)) {
      const closed = await closeStructuredAgentSessionChild(sessionId, {
        runtime,
        evictedBy: 'bot-chat-close-requested',
        // A loaded history record can be neither in the background nor in a tab. The guard checks tabs.
        closesHeldTab: true,
        skipBotHandover: true,
        admitClose: (work) => work.sessionId === sessionId && work.state === 'idle' && admit()
      })
      if (!closed.stopped) {
        return 'busy'
      }
    }
  }
  // One tombstone covers the whole batch, so even a restart cannot expose a partially deleted room.
  const committed = await commitChatDeletion(host, first.sessionId, records, admit)
  if (typeof committed === 'string') {
    return committed === 'refused' && admit() ? 'unavailable' : 'busy'
  }
  try {
    finishDeletedNativeChats(runtime, host, committed.forgotten)
  } catch (error) {
    console.warn('[chat-delete] failed to retire a deleted chat surface', error)
  }
  return 'ok'
}
