import { isOrcaSessionId } from '#shared/agent-session/identity/orca-session-address'
import { botHomeRoots } from '#shared/bots/chats/bot-home-of'
import { isBotGroupMemberSession } from '#shared/bots/groups/bot-group'
import { botOfHomeWorkspace } from '#shared/bots/workspaces/bot-homes'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { purgeIdleOrcaChats } from '../../native-chat/chat-deletion/orca-chat-delete'
import { keptRunningProviderRelayPid } from '../../provider-relay/app-provider-relays'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { createChatOrcaSessionIdResolver } from '../../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import {
  readAgentSessionRecordStore,
  resolveLineageRunningSession
} from '../../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { resolveStructuredWorkerIdentityForSession } from '../../runtime/orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import { sessionTabPlaceCheck } from '../../runtime/orchestration/mailbox/routing/structured-session-mail-address'
import { isBotBackgroundRun } from '../automations/bot-background-run-records'
import { chatPersonOf } from '../team-share/chat-tab-person'
import { guardIdleBotChat } from './bot-chat-idle'
import { isThreadLinkedChat } from './bot-finished-chat-close'

export type PurgeOutcome = 'ok' | 'busy' | 'unavailable' | 'changed'

/** A room owns its member roots. A single bot owns exactly the sessions snapshotted at trash time. */
export async function purgeRecycledNativeChats(
  runtime: OrcaRuntimeService,
  sessionIds: readonly string[],
  admit: () => boolean,
  owner?: { botId: string; roots: ReadonlyMap<string, string> }
): Promise<PurgeOutcome> {
  await runtime.parts.chatHost.ensureStructuredAgentSessionHost()
  const host = getStructuredAgentSessionHost()
  const store = readAgentSessionRecordStore()
  if (!host || !store || host.deps.store.readOnly || !sessionIds.length) {
    return 'unavailable'
  }
  const room = owner === undefined
  const requested = new Set(sessionIds)
  const rootOf = createChatOrcaSessionIdResolver(store)
  const roots = new Set<string>()
  for (const id of requested) {
    if (!isOrcaSessionId(id) || isBotGroupMemberSession(id) !== room) {
      return 'unavailable'
    }
    // The native commit can survive a crash before the bot's own metadata was saved.
    if (host.deps.store.deletedChats.hasSession(id)) {
      continue
    }
    const root = rootOf(id)
    if (
      !requested.has(root) ||
      (owner ? owner.roots.get(id) !== root : id !== root) ||
      !store.getRecord(id) ||
      resolveLineageRunningSession(store, root).kind !== 'here'
    ) {
      return 'unavailable'
    }
    roots.add(root)
  }
  if (!admit()) {
    return 'changed'
  }
  if (!roots.size) {
    return 'ok'
  }
  const bots = runtime.parts.bots.records.list()
  const workspaces = new Map<string, string>()
  const byBot = new Map<string, string[]>()
  const targets = [...roots]
  const revision = store.lineageRevision?.()
  for (const record of store.listRecords()) {
    const id = record.sessionId
    const root = rootOf(id)
    if (!roots.has(root)) {
      continue
    }
    const workspaceId = record.location.workspaceId
    const bot = botOfHomeWorkspace(bots, workspaceId)
    if (
      !isOrcaSessionId(id) ||
      (owner && (!requested.has(id) || bot?.id !== owner.botId)) ||
      (room && isBotGroupMemberSession(id) && !requested.has(id)) ||
      !workspaceId ||
      store.getRecord(root)?.location.workspaceId !== workspaceId ||
      isBotBackgroundRun(runtime.parts.bots.lookAround, record)
    ) {
      return 'changed'
    }
    if (!roots.has(id)) {
      targets.push(id)
    }
    workspaces.set(id, workspaceId)
    // A former room member may outlive its bot. The session still owes its own mail and turns.
    const memberBotId = bot?.id ?? ''
    const ids = byBot.get(memberBotId) ?? []
    ids.push(id)
    byBot.set(memberBotId, ids)
  }
  if ([...roots].some((root) => !workspaces.has(root))) {
    return 'unavailable'
  }
  const unchanged = () => {
    if (
      getStructuredAgentSessionHost() !== host ||
      store.lineageRevision?.() !== revision ||
      !admit()
    ) {
      return false
    }
    const current = runtime.parts.bots.records.list()
    if (current.some((bot) => [...botHomeRoots(bot, rootOf).keys()].some((id) => roots.has(id)))) {
      return false
    }
    return targets.every((id) => {
      const workspace = store.getRecord(id)?.location.workspaceId
      if (!workspace || workspace !== workspaces.get(id)) {
        return false
      }
      if (room) {
        return true
      }
      const { starter, tab } = chatPersonOf(runtime, current, id)
      return (
        botOfHomeWorkspace(current, workspace)?.id === owner.botId &&
        starter === 'owner' &&
        tab === 'owner'
      )
    })
  }
  if (!unchanged()) {
    return 'changed'
  }
  const idle: (() => boolean)[] = []
  for (const [memberBotId, ids] of byBot) {
    idle.push(await guardIdleBotChat(runtime, memberBotId, ids))
  }
  const canCommit = () => {
    const place = sessionTabPlaceCheck(store)
    const db = runtime.parts.orchestration.getExistingOrchestrationDb()
    return (
      unchanged() &&
      idle.every((check) => check()) &&
      !isThreadLinkedChat(runtime, targets) &&
      targets.every(
        (id) =>
          (room ? place(id) !== 'tab' : place(id) === 'closed') &&
          !runtime.parts.chats.chatTabPeople(id).some((person) => person !== 'owner') &&
          !keptRunningProviderRelayPid(id) &&
          !resolveStructuredWorkerIdentityForSession(id, db)
      )
    )
  }
  const result = await purgeIdleOrcaChats(runtime, host, targets, canCommit)
  return result !== 'ok' && !unchanged() ? 'changed' : result
}
