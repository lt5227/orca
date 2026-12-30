import type { z } from 'zod'
import { BotFailureError } from '../core/bot-failure-copy'
import type { BotGroupOrganize } from './bot-group-command-schemas'
import type { BotGroup } from './bot-group-record-schema'

export type BotRoomGroup = NonNullable<BotGroup['roomGroups']>[number]
export type BotRoomGroupAction = z.infer<typeof BotGroupOrganize>['action']

function requireGroup(layout: BotRoomGroup[], id: string): BotRoomGroup {
  const entry = layout.find((item) => item.id === id)
  if (!entry) {
    throw new BotFailureError('groupChanged')
  }
  return entry
}

function requireActiveGroup(layout: BotRoomGroup[], id: string): BotRoomGroup {
  const entry = requireGroup(layout, id)
  const root = entry.parentId ? requireGroup(layout, entry.parentId) : entry
  if (root.archivedAt !== undefined) {
    throw new BotFailureError('roomGroupArchived')
  }
  return entry
}

function checkName(
  layout: BotRoomGroup[],
  name: string,
  parentId?: string,
  exceptId?: string
): void {
  const key = name.normalize().toLowerCase()
  if (
    layout.some(
      (item) =>
        item.id !== exceptId &&
        item.parentId === parentId &&
        item.name.normalize().toLowerCase() === key
    )
  ) {
    throw new BotFailureError('roomGroupNameTaken')
  }
}

/** The caller supplies a room it just created or verified in this group. */
export function assignBotRoom(
  layout: BotRoomGroup[],
  roomId: string,
  targetId?: string
): BotRoomGroup[] {
  const target = targetId ? requireActiveGroup(layout, targetId) : undefined
  const source = layout.find((item) => item.roomIds.includes(roomId))
  if (source === target) {
    return layout
  }
  return layout.map((item) => {
    if (item === target) {
      return { ...item, roomIds: [...item.roomIds, roomId] }
    }
    return item === source ? { ...item, roomIds: item.roomIds.filter((id) => id !== roomId) } : item
  })
}

export function editBotRoomGroups(
  group: Pick<BotGroup, 'id' | 'threads' | 'roomGroups'>,
  action: Exclude<
    BotRoomGroupAction,
    { kind: 'trash-thread' | 'restore-thread' | 'clear-context' }
  >,
  createId: () => string,
  now: number
): BotRoomGroup[] {
  const layout = group.roomGroups ?? []
  if (action.kind === 'create') {
    const { name, parentId } = action
    if (parentId && requireActiveGroup(layout, parentId).parentId) {
      throw new BotFailureError('roomGroupDepth')
    }
    checkName(layout, name, parentId)
    return [...layout, { id: createId(), name, parentId, roomIds: [] }]
  }
  if (action.kind === 'move') {
    if (
      action.roomId !== group.id &&
      !group.threads?.some(
        (thread) => thread.id === action.roomId && thread.trashedAt === undefined
      )
    ) {
      throw new BotFailureError('groupChanged')
    }
    return assignBotRoom(layout, action.roomId, action.targetId)
  }

  const entry = requireGroup(layout, action.id)
  switch (action.kind) {
    case 'rename':
      checkName(layout, action.name, entry.parentId, entry.id)
      return layout.map((item) => (item === entry ? { ...item, name: action.name } : item))
    case 'archive':
      if (entry.parentId) {
        throw new BotFailureError('roomGroupDepth')
      }
      if (action.archived === (entry.archivedAt !== undefined)) {
        return layout
      }
      return layout.map((item) =>
        item === entry ? { ...item, archivedAt: action.archived ? now : undefined } : item
      )
    case 'delete':
      return layout.filter((item) => item !== entry && item.parentId !== entry.id)
  }
}
