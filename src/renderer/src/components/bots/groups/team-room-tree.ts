import type { BotGroup, BotRoomGroup } from '#shared/bots/groups/bot-group'
import { roomGroupPaths } from '#shared/bots/groups/bot-room-group-paths'
import { translate } from '@/i18n/i18n'

export type TeamRoom = { id: string; label: string; original: boolean }

export type RoomSection = {
  folder: BotRoomGroup
  rooms: TeamRoom[]
  children: RoomSection[]
}

export function teamRoomTree(group: BotGroup) {
  const trash: (TeamRoom & { detail?: string; trashedAt: number })[] = []
  const paths = roomGroupPaths(group.roomGroups ?? [])
  const rooms = new Map<string, TeamRoom>()
  rooms.set(group.id, { id: group.id, label: group.name, original: true })
  for (const thread of group.threads ?? []) {
    const room = {
      id: thread.id,
      label: thread.title ?? translate('bots.groups.newThreadTab', 'New thread'),
      original: false
    }
    if (thread.trashedAt !== undefined) {
      trash.push({ ...room, trashedAt: thread.trashedAt, detail: paths.get(room.id) })
    } else {
      rooms.set(thread.id, room)
    }
  }
  const sections = new Map<string, RoomSection>()
  const active: RoomSection[] = []
  const archived: RoomSection[] = []
  for (const folder of group.roomGroups ?? []) {
    if (folder.parentId || sections.has(folder.id)) {
      continue
    }
    const section = { folder, rooms: [], children: [] }
    sections.set(folder.id, section)
    const target = folder.archivedAt === undefined ? active : archived
    target.push(section)
  }
  for (const folder of group.roomGroups ?? []) {
    const parent = folder.parentId ? sections.get(folder.parentId) : undefined
    if (!parent || parent.folder.parentId || sections.has(folder.id)) {
      continue
    }
    const child = { folder, rooms: [], children: [] }
    sections.set(folder.id, child)
    parent.children.push(child)
  }
  // A stale id or missing parent must never hide another conversation.
  for (const section of sections.values()) {
    for (const id of section.folder.roomIds) {
      const room = rooms.get(id)
      if (room) {
        section.rooms.push(room)
        rooms.delete(id)
      }
    }
  }
  return { active, archived, trash, ungrouped: Array.from(rooms.values()) }
}
