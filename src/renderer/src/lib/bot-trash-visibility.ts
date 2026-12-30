import { useMemo } from 'react'
import type { AiVaultSession } from '#shared/ai-vault/contracts/ai-vault-types'
import { botGroupSessionIds, type BotGroup } from '#shared/bots/groups/bot-group'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import { TEAM_ROOM_AGENT, teamRoomSessionId } from '#shared/session-groups/team-room-session'
import type { SessionGroupMember } from '#shared/session-groups/session-group-types'
import { useBots } from './bot-catalog'

/** Hide only the owning host's native chats. A provider transcript can share the same ID. */
export function useBotTrashVisibility(teams: readonly BotGroup[]) {
  const bots = useBots(true, 'roster')
  return useMemo(() => {
    const rooms = new Set<string>()
    const byHost = new Map<ExecutionHostId, Set<string>>()
    const collect = (host: ExecutionHostId, ids: readonly string[]) => {
      const known = byHost.get(host) ?? new Set<string>()
      for (const id of ids) {
        known.add(id)
      }
      byHost.set(host, known)
    }
    for (const bot of bots) {
      for (const item of bot.trashedChats ?? []) {
        collect(bot.hostId, item.sessionIds)
      }
    }
    for (const group of teams) {
      for (const thread of group.threads ?? []) {
        if (thread.trashedAt !== undefined) {
          rooms.add(teamRoomSessionId(group.hostId, group.id, thread.id))
          collect(group.hostId, botGroupSessionIds([thread]))
        }
      }
    }
    const listed = (row: AiVaultSession) =>
      !row.structuredSession ||
      !byHost.get(row.executionHostId)?.has(row.structuredSession.sessionId)
    const memberListed = (member: SessionGroupMember) => {
      if (member.agent === TEAM_ROOM_AGENT) {
        return !member.sessionId || !rooms.has(member.sessionId)
      }
      const chatId = member.chatId ?? member.snapshot?.structuredSession?.sessionId
      return !chatId || !byHost.get(LOCAL_EXECUTION_HOST_ID)?.has(chatId)
    }
    return {
      rows: (rows: readonly AiVaultSession[]) => (byHost.size ? rows.filter(listed) : rows),
      members: (members: SessionGroupMember[]) =>
        byHost.size || rooms.size ? members.filter(memberListed) : members
    }
  }, [bots, teams])
}
