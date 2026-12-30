import { hasAppEnvironment } from '#shared/app-lifecycle/app-environment'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import type { BotChatPurgeParams } from '#shared/rpc-contract/bots-params'
import type { BotRpcResults } from '#shared/rpc-contract/bots-rpc-results'
import { teamRoomSessionId } from '#shared/session-groups/team-room-session'
import { activeSessionGroups } from '../../../../../session-groups/active-session-groups'
import type { OrcaRuntimeService } from '../../../../orca-runtime'

type Result = BotRpcResults['bots.chats.purge']

export async function purgeChats(
  runtime: OrcaRuntimeService,
  { scope, ownerId, selection }: BotChatPurgeParams
): Promise<Result> {
  runtime.parts.bots.records.assertEnabled()
  const selected = new Set(selection.map((item) => item.id))
  if (!selected.size || selected.size !== selection.length) {
    return { outcome: 'changed', deleted: [] }
  }
  const projects =
    hasAppEnvironment() && !runtime.parts.host.servesWithoutWindow()
      ? await activeSessionGroups()
      : null
  await projects?.load()
  const chats =
    scope === 'bot'
      ? runtime.parts.bots.records.list().find((bot) => bot.id === ownerId)?.trashedChats
      : undefined
  const lineage = new Map(
    chats?.filter((chat) => selected.has(chat.chatId)).map((chat) => [chat.chatId, chat.sessionIds])
  )
  const result: Result =
    scope === 'bot'
      ? await (
          await import('../../../../../bots/chats/bot-chat-purge')
        ).purgeBotChats(runtime, ownerId, selection)
      : await (
          await import('../../../../../bots/groups/bot-group-purge')
        ).purgeTeamChats(runtime, ownerId, selection)
  if (projects && result.deleted.length) {
    const ids = new Set(
      result.deleted.flatMap((id) =>
        scope === 'team'
          ? [teamRoomSessionId(LOCAL_EXECUTION_HOST_ID, ownerId, id)]
          : [id, ...(lineage.get(id) ?? [])]
      )
    )
    try {
      await projects.forgetPurged(scope, ids)
    } catch {
      // An irreversible commit must not be reported as a retryable chat deletion.
      return { ...result, linksPending: true }
    }
  }
  return result
}
