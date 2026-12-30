export const TEAM_ROOM_AGENT = 'orca-team'

/** A project stores only a reference. The team owns the title and chat history. */
export function teamRoomSessionId(hostId: string, groupId: string, roomId: string): string {
  return JSON.stringify([hostId, groupId, roomId])
}
