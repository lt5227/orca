import type { BotRoomGroup } from './bot-room-groups'

export function roomGroupPaths(groups: readonly BotRoomGroup[]): Map<string, string> {
  const names = new Map(groups.map((entry) => [entry.id, entry.name]))
  const paths = new Map<string, string>()
  for (const entry of groups) {
    const parent = entry.parentId && names.get(entry.parentId)
    const path = parent ? `${parent} / ${entry.name}` : entry.name
    for (const roomId of entry.roomIds) {
      paths.set(roomId, path)
    }
  }
  return paths
}
