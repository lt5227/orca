import { BotFailureError } from '#shared/bots/core/bot-failure-copy'
import type { BotGroup } from '#shared/bots/groups/bot-group'
import { guardIdleBotChat } from '../chats/bot-chat-idle'
import { requireStructuredHost } from '../hosts/bot-structured-host'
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
  if (!trash && (thread.members.length || thread.formerSessionIds?.length)) {
    const { store } = (await requireStructuredHost(groups.runtime)).deps
    // A crash after native deletion leaves a retryable purge, never a usable room.
    const deleted = (id: string) => store.deletedChats.hasSession(id)
    if (
      thread.members.length
        ? thread.members.some(({ sessionId }) => deleted(sessionId))
        : thread.formerSessionIds?.every(deleted)
    ) {
      throw new BotFailureError('groupChanged')
    }
  }
  const guard = trash ? await guardIdleRoom(groups, group, threadId) : undefined
  // Restoring also seeds the clock for chats trashed before it was recorded.
  const last = Math.max(group.lastThreadTrashAt ?? 0, thread.trashedAt ?? 0)
  const lastThreadTrashAt = trash ? Math.max(Date.now(), last + 1) : last
  const updated = {
    ...group,
    revision: group.revision + 1,
    lastThreadTrashAt,
    threads: group.threads?.map((entry) =>
      entry === thread ? { ...entry, trashedAt: trash ? lastThreadTrashAt : undefined } : entry
    )
  }
  groups.store.transaction(() => {
    if (
      !guard &&
      (!groups.ownsDatabase() || groups.store.get(group.id).revision !== group.revision)
    ) {
      throw new BotFailureError('groupChanged')
    }
    guard?.assertIdle()
    groups.store.put(updated)
  })
  if (trash) {
    publishMembershipRevocation(thread.members)
  }
  groups.changed()
  return trash ? updated : groups.named(updated)
}
