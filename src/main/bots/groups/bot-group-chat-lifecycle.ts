import { BotFailureError } from '#shared/bots/core/bot-failure-copy'
import type { BotGroup } from '#shared/bots/groups/bot-group'
import { guardIdleBotChat } from '../chats/bot-chat-idle'
import { publishMembershipRevocation } from './bot-group-membership-revocation'
import type { BotGroupRuntime } from './bot-group-runtime'

/** The group queue serializes posts, but native turns and peer mail can change while we await. */
export async function guardIdleRoom(groups: BotGroupRuntime, group: BotGroup, threadId?: string) {
  const room = groups.store.room(group.id, threadId)
  const lastPost = () => groups.store.roomMessages(group.id, threadId, 1)[0]?.sequence ?? 0
  const sequence = lastPost()
  const idle: (() => boolean)[] = []
  const assertIdle = () => {
    if (!groups.ownsDatabase() || groups.store.get(group.id).revision !== group.revision) {
      throw new BotFailureError('groupChanged')
    }
    if (lastPost() !== sequence || groups.store.roomHasOutstandingWork(group.id, threadId)) {
      throw new BotFailureError('roomBusy')
    }
    for (const operationId of groups.deliveries) {
      const post = groups.store.operationMessage(operationId)
      if (post?.groupId === group.id && post.threadId === threadId) {
        throw new BotFailureError('roomBusy')
      }
    }
    if (!idle.every((check) => check())) {
      throw new BotFailureError('roomBusy')
    }
  }
  assertIdle()
  try {
    await groups.runtime.parts.chatHost.ensureStructuredAgentSessionHost()
    for (const { botId, sessionId } of room.members) {
      idle.push(await guardIdleBotChat(groups.runtime, botId, [sessionId]))
    }
  } catch {
    throw new BotFailureError('roomBusy')
  }
  assertIdle()
  return { sequence, assertIdle }
}

export async function setThreadTrashed(
  groups: BotGroupRuntime,
  group: BotGroup,
  threadId: string,
  trash: boolean
): Promise<BotGroup> {
  const thread = group.threads?.find((entry) => entry.id === threadId)
  if (!thread) {
    throw new BotFailureError('groupChanged')
  }
  if (trash === (thread.trashedAt !== undefined)) {
    return group
  }
  const guard = trash ? await guardIdleRoom(groups, group, threadId) : undefined
  const updated = {
    ...group,
    revision: group.revision + 1,
    threads: group.threads?.map((entry) =>
      entry === thread ? { ...entry, trashedAt: trash ? Date.now() : undefined } : entry
    )
  }
  groups.store.transaction(() => {
    guard?.assertIdle()
    groups.store.put(updated)
  })
  if (trash) {
    publishMembershipRevocation(thread.members)
  }
  groups.changed()
  return trash ? updated : groups.named(updated)
}
