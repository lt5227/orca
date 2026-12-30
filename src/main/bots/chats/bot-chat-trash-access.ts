import type { Bot } from '#shared/bot-types'
import { agentSessionRefusalError } from '#shared/agent-session/failures/agent-session-wire-refusals'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'

const sessionIndex = new WeakMap<NonNullable<Bot['trashedChats']>, Set<string>>()

export function botChatInTrash(bot: Pick<Bot, 'trashedChats'>, id: string): boolean {
  const entries = bot.trashedChats
  if (!entries?.length) {
    return false
  }
  let ids = sessionIndex.get(entries)
  if (!ids) {
    ids = new Set(entries.flatMap((chat) => [chat.chatId, ...chat.sessionIds]))
    sessionIndex.set(entries, ids)
  }
  return ids.has(id)
}

export function sessionInBotTrash(runtime: OrcaRuntimeService, id: string): boolean {
  return runtime.parts?.bots?.records?.list().some((bot) => botChatInTrash(bot, id)) ?? false
}

export function requireChatOutsideTrash(runtime: OrcaRuntimeService, id: string): void {
  if (sessionInBotTrash(runtime, id)) {
    throw agentSessionRefusalError('agent_session_ownership_unknown', { reason: 'notResumable' })
  }
}
