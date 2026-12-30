import { isOrcaSessionId } from '#shared/agent-session/identity/orca-session-address'
import type { Bot } from '#shared/bot-types'
import { botHomeOfSession } from '#shared/bots/chats/bot-home-of'
import { isBotGroupMemberSession } from '#shared/bots/groups/bot-group'
import { botOfHomeWorkspace } from '#shared/bots/workspaces/bot-homes'
import type { BotRpcResults } from '#shared/rpc-contract/bots-rpc-results'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { closeStructuredAgentSessionChild } from '../../runtime/agent-session/lifecycle/structured-agent-session-close'
import { createChatOrcaSessionIdResolver } from '../../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import {
  readAgentSessionRecordStore,
  resolveLineageRunningSession
} from '../../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { resolveStructuredWorkerIdentityForSession } from '../../runtime/orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import { sessionTabPlaceCheck } from '../../runtime/orchestration/mailbox/routing/structured-session-mail-address'
import { isBotBackgroundRun } from '../automations/bot-background-run-records'
import { chatPersonOf } from '../team-share/chat-tab-person'
import { isThreadLinkedChat } from './bot-finished-chat-close'
import { guardIdleBotChat } from './bot-chat-idle'
import { runtimeBotChats, withBotChatLock } from './bot-chat-session'

type Result = BotRpcResults['bots.chats.recycle']
const unavailable = { outcome: 'unavailable' } as const
const busy = { outcome: 'busy' } as const

export async function recycleBotChat(
  runtime: OrcaRuntimeService,
  {
    botId,
    chatId,
    action
  }: { botId: string; chatId: string; action: 'trash' | 'restore' | 'clear' }
): Promise<Result> {
  const { records } = runtime.parts.bots
  records.assertEnabled()
  await runtime.parts.chatHost.ensureStructuredAgentSessionHost()
  const bot = records.list().find((entry) => entry.id === botId)
  const store = readAgentSessionRecordStore()
  if (!bot || !store || !isOrcaSessionId(chatId)) {
    return unavailable
  }
  const rootOf = createChatOrcaSessionIdResolver(store)
  const root = rootOf(chatId)
  const live = resolveLineageRunningSession(store, root)
  if (live.kind !== 'here' || !botOfHomeWorkspace([bot], live.record.location.workspaceId)) {
    return unavailable
  }
  const { sessionId } = live
  if (action === 'restore') {
    return withBotChatLock(botId, root, async (): Promise<Result> => {
      const restored = await records.updateChatTrash(botId, (saved) => {
        const trash = saved.trashedChats ?? []
        const remaining = trash.filter((chat) => chat.chatId !== root)
        return store.getRecord(root) && remaining.length < trash.length ? remaining : null
      })
      return restored ? { outcome: 'ok', sessionId } : unavailable
    })
  }

  const lineage = store.listRecords().filter((record) => rootOf(record.sessionId) === root)
  if (
    !lineage.length ||
    lineage.some(
      (record) =>
        isBotGroupMemberSession(record.sessionId) ||
        !botOfHomeWorkspace([bot], record.location.workspaceId) ||
        isBotBackgroundRun(runtime.parts.bots.lookAround, record) ||
        !!resolveStructuredWorkerIdentityForSession(
          record.sessionId,
          runtime.parts.orchestration.getExistingOrchestrationDb()
        )
    )
  ) {
    return unavailable
  }
  const sessionIds = lineage.map((record) => record.sessionId)
  const eligible = (saved: Bot): boolean => {
    const current = resolveLineageRunningSession(store, root)
    const home = botHomeOfSession(saved, root, createChatOrcaSessionIdResolver(store))
    const { starter, tab } = chatPersonOf(runtime, [saved], sessionId)
    return (
      current.kind === 'here' &&
      current.sessionId === sessionId &&
      starter === 'owner' &&
      tab === 'owner' &&
      !runtime.parts.chats.chatTabPeople(sessionId).some((person) => person !== 'owner') &&
      !saved.trashedChats?.some((chat) => chat.chatId === root) &&
      (action === 'clear'
        ? home === 'owner' && saved.chatSessionId === sessionId
        : home === null && !isThreadLinkedChat(runtime, sessionIds))
    )
  }
  if (!eligible(bot)) {
    return unavailable
  }
  const idle = await guardIdleBotChat(runtime, botId, sessionIds)
  const admit = (id: string) => {
    const saved = records.list().find((entry) => entry.id === botId)
    return id === sessionId && !!saved && eligible(saved) && idle()
  }
  if (!admit(sessionId)) {
    return busy
  }
  if (action === 'clear') {
    try {
      const next = await runtimeBotChats(runtime, admit).reset(botId, 'owner')
      return { outcome: 'ok', sessionId: next }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('bot_chat_close_failed:')) {
        return busy
      }
      throw error
    }
  }

  return withBotChatLock(botId, root, async (): Promise<Result> => {
    if (!admit(sessionId)) {
      return busy
    }
    const closed = () => sessionTabPlaceCheck(store)(sessionId) === 'closed'
    if (!closed()) {
      const outcome = await closeStructuredAgentSessionChild(sessionId, {
        runtime,
        evictedBy: 'bot-chat-close-requested',
        closesHeldTab: true,
        skipBotHandover: true,
        admitClose: (work) =>
          work.state === 'idle' && work.sessionId === sessionId && admit(sessionId)
      })
      if (!outcome.stopped) {
        return busy
      }
    }
    const title =
      live.record.conversationName ??
      lineage.findLast((record) => record.conversationName)?.conversationName ??
      ''
    const saved = await records.updateChatTrash(botId, (latest, trashedAt) =>
      closed() && eligible(latest) && idle()
        ? [{ chatId: root, sessionIds, title, trashedAt }, ...(latest.trashedChats ?? [])]
        : null
    )
    return saved ? { outcome: 'ok', sessionId } : busy
  })
}
