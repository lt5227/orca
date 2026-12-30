import {
  botGroupSessionIds,
  isBotGroupMemberSession,
  type BotGroup
} from '#shared/bots/groups/bot-group'
import { runKeyedSerializedOperation } from '#shared/concurrency/keyed-serialized-operations'
import type { BotRpcResults } from '#shared/rpc-contract/bots-rpc-results'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { purgeRecycledNativeChats } from '../chats/bot-native-chat-purge'
import type { BotGroupRuntime } from './bot-group-runtime'
import { discoverStoredBotGroups } from './bot-group-runtime-registry'

type Result = BotRpcResults['bots.chats.purge']
type Refusal = Exclude<Result['outcome'], 'ok'>
const refused = (outcome: Refusal): Result => ({ outcome, deleted: [] })

function withoutThreads(group: BotGroup, selected: ReadonlyMap<string, number>): BotGroup {
  const threads = group.threads?.filter(({ id }) => !selected.has(id))
  return {
    ...group,
    revision: group.revision + 1,
    threads: threads?.length ? threads : undefined,
    roomGroups: group.roomGroups?.map((room) => ({
      ...room,
      roomIds: room.roomIds.filter((id) => !selected.has(id))
    }))
  }
}

/** Refuse a corrupt roster before another room's native history could be deleted. */
function exclusiveSessions(
  groups: BotGroupRuntime,
  groupId: string,
  selected: ReadonlyMap<string, number>,
  sessionIds: readonly string[]
): boolean {
  const ids = new Set(sessionIds)
  if (ids.size !== sessionIds.length || !sessionIds.every(isBotGroupMemberSession)) {
    return false
  }
  for (const group of groups.db.botGroups.records.readBotGroupsIncludingLegacy()) {
    const kept = group.threads?.filter(({ id }) => group.id !== groupId || !selected.has(id))
    if (botGroupSessionIds([group, ...(kept ?? [])]).some((id) => ids.has(id))) {
      return false
    }
  }
  return true
}

async function purgeRooms(
  groups: BotGroupRuntime,
  groupId: string,
  selected: ReadonlyMap<string, number>
): Promise<Result> {
  const { records, messages } = groups.db.botGroups
  const saved = records.readBotGroupRecord(groupId)
  if (typeof saved === 'string') {
    return refused(saved === 'missing' ? 'changed' : 'unavailable')
  }
  const selectionOf = (group: BotGroup) => group.threads?.filter(({ id }) => selected.has(id)) ?? []
  const rooms = selectionOf(saved)
  if (
    rooms.length !== selected.size ||
    new Set(rooms.map(({ id }) => id)).size !== selected.size ||
    rooms.some(({ id, trashedAt }) => trashedAt === undefined || selected.get(id) !== trashedAt)
  ) {
    return refused('changed')
  }
  const sessionIds = botGroupSessionIds(rooms)
  if (!exclusiveSessions(groups, groupId, selected, sessionIds)) {
    return refused('unavailable')
  }
  const ids = [...selected.keys()]
  const snapshot = JSON.stringify(rooms)
  const sequences = ids.map((id) => messages.latestThreadSequence(groupId, id))
  let verified: string | undefined
  const check = (): Refusal | null => {
    if (!groups.ownsDatabase()) {
      return 'unavailable'
    }
    for (const operationId of groups.deliveries) {
      const message = groups.store.operationMessage(operationId)
      if (message?.groupId === groupId && message.threadId && selected.has(message.threadId)) {
        return 'busy'
      }
    }
    const stamp = messages.changeStamp()
    if (stamp && verified === stamp) {
      return null
    }
    const current = records.readBotGroupRecord(groupId)
    if (
      typeof current === 'string' ||
      current.revision !== saved.revision ||
      JSON.stringify(selectionOf(current)) !== snapshot
    ) {
      return 'changed'
    }
    for (const [index, id] of ids.entries()) {
      if (
        messages.latestThreadSequence(groupId, id) !== sequences[index] ||
        messages.roomHasOutstandingWork(groupId, id)
      ) {
        return 'busy'
      }
    }
    verified = stamp
    return null
  }
  let blocked = check()
  if (blocked) {
    return refused(blocked)
  }
  if (sessionIds.length) {
    const outcome = await purgeRecycledNativeChats(groups.runtime, sessionIds, () => {
      blocked = check()
      return !blocked
    })
    if (outcome !== 'ok') {
      return refused(blocked ?? outcome)
    }
  }
  // Native deletion is retryable by tombstone if the room transaction cannot commit.
  const incomplete = (): Result => ({
    outcome: 'unavailable',
    deleted: rooms
      .filter((room) => room.members.length || room.formerSessionIds?.length)
      .map(({ id }) => id)
  })
  try {
    groups.store.transaction(() => {
      blocked = check()
      if (!blocked) {
        records.deleteThreadHistory(groupId, ids)
        groups.store.put(withoutThreads(groups.store.get(groupId), selected))
      }
    })
  } catch (error) {
    console.warn('[bot-groups] could not finish purging room metadata', error)
    return incomplete()
  }
  if (blocked) {
    return sessionIds.length ? incomplete() : refused(blocked)
  }
  try {
    groups.changed()
  } catch (error) {
    console.warn('[bot-groups] could not refresh purged rooms', error)
  }
  return { outcome: 'ok', deleted: ids }
}

export async function purgeTeamChats(
  runtime: OrcaRuntimeService,
  groupId: string,
  selection: readonly { id: string; trashedAt: number }[]
): Promise<Result> {
  const selected = new Map(selection.map(({ id, trashedAt }) => [id, trashedAt]))
  if (
    !selected.size ||
    selected.size !== selection.length ||
    selected.has(groupId) ||
    selected.has('')
  ) {
    return refused('changed')
  }
  try {
    runtime.parts.bots.records.assertEnabled()
    const groups = await discoverStoredBotGroups(runtime)
    if (!groups) {
      return refused('unavailable')
    }
    return await runKeyedSerializedOperation(groups.queues, groupId, () =>
      purgeRooms(groups, groupId, selected)
    )
  } catch (error) {
    console.warn('[bot-groups] could not purge selected rooms', error)
    return refused('unavailable')
  }
}
