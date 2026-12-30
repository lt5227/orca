import { useMemo } from 'react'
import { toast } from 'sonner'
import type { BotGroup } from '#shared/bots/groups/bot-group'
import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId
} from '#shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import { pickerRepos } from '#shared/project/catalog/hidden-projects'
import { sessionGroupTakesSessions } from '#shared/session-groups/session-group-operations'
import type { SessionGroup } from '#shared/session-groups/session-group-types'
import { TEAM_ROOM_AGENT, teamRoomSessionId } from '#shared/session-groups/team-room-session'
import { translate } from '@/i18n/i18n'
import { useRepos } from '@/store/repos/use-repository-catalog'
import {
  applySessionGroups,
  readSessionGroups,
  sessionGroupsAvailable,
  useSessionGroups
} from './session-group-client'
import { readBotGroups } from './bot-group-catalog-snapshot'

export type ProjectTeamRoom = { team: BotGroup; roomId: string; title: string }

export function indexTeamRooms(teams: readonly BotGroup[], untitled: string) {
  const rooms = new Map<string, ProjectTeamRoom>()
  for (const team of teams) {
    if (team.hostId !== LOCAL_EXECUTION_HOST_ID) {
      continue
    }
    rooms.set(teamRoomSessionId(team.hostId, team.id, team.id), {
      team,
      roomId: team.id,
      title: team.name
    })
    for (const thread of team.threads ?? []) {
      if (thread.trashedAt !== undefined) {
        continue
      }
      rooms.set(teamRoomSessionId(team.hostId, team.id, thread.id), {
        team,
        roomId: thread.id,
        title: thread.title ?? untitled
      })
    }
  }
  return rooms
}

export function useTeamRoomProjects({ hostId, id }: BotGroup) {
  const { state } = useSessionGroups()
  const repos = useRepos()
  return useMemo(() => {
    type Target = { group: SessionGroup; path: string }
    const targets: Target[] = []
    const byId = new Map<string, Target>()
    const byRoom = new Map<string, Target>()
    if (hostId === LOCAL_EXECUTION_HOST_ID && sessionGroupsAvailable()) {
      const names = new Map(
        pickerRepos(repos)
          .filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
          .map((repo) => [repo.id, repo.displayName])
      )
      const groups = new Map(state.groups.map((group) => [group.id, group]))
      for (const group of state.groups) {
        const repo = names.get(group.repoId)
        if (!repo) {
          continue
        }
        const parent = group.parentId && groups.get(group.parentId)?.name
        const path = [repo, parent, group.name].filter(Boolean).join(' / ')
        const target = { group, path }
        byId.set(group.id, target)
        if (sessionGroupTakesSessions(state, group)) {
          targets.push(target)
        }
      }
      for (const member of state.members) {
        const target = member.groupId && byId.get(member.groupId)
        if (member.agent === TEAM_ROOM_AGENT && member.sessionId && target) {
          byRoom.set(member.sessionId, target)
        }
      }
    }
    return {
      targets,
      current: (roomId: string) => byRoom.get(teamRoomSessionId(hostId, id, roomId))
    }
  }, [repos, state, hostId, id])
}

export function teamTargetAvailable(group: SessionGroup): boolean {
  const { state } = readSessionGroups()
  const current = state.groups.find((row) => row.id === group.id && row.repoId === group.repoId)
  return !!current && sessionGroupTakesSessions(state, current)
}

export function warnTeamLinkFailed(): void {
  toast.error(
    translate(
      'sessionGroups.teamLinkFailed',
      'The chat is still in the team. Drag it to an active project group to try again.'
    )
  )
}

export async function placeTeamRoom(
  team: BotGroup,
  roomId: string,
  target: SessionGroup | null
): Promise<boolean> {
  if (
    team.hostId !== LOCAL_EXECUTION_HOST_ID ||
    (roomId !== team.id &&
      !team.threads?.some((t) => t.id === roomId && t.trashedAt === undefined)) ||
    (target && !teamTargetAvailable(target))
  ) {
    warnTeamLinkFailed()
    return false
  }
  const sessionId = teamRoomSessionId(team.hostId, team.id, roomId)
  const state = await applySessionGroups(
    {
      type: 'place',
      groupId: target?.id ?? null,
      sessions: [{ id: createNonSecureContextUuid(), agent: TEAM_ROOM_AGENT, sessionId }]
    },
    { quiet: true }
  )
  const member = state?.members.find(
    (m) => m.agent === TEAM_ROOM_AGENT && m.sessionId === sessionId
  )
  if (!state || (member?.groupId ?? null) !== (target?.id ?? null)) {
    warnTeamLinkFailed()
    return false
  }
  return true
}

const PROJECT_ROOM_DRAG = 'application/x-orca-project-team-room'
let dragged: { teamId: string; roomId: string; token: string } | null = null

export function startTeamRoomDrag(data: DataTransfer, team: BotGroup, roomId: string): void {
  if (team.hostId !== LOCAL_EXECUTION_HOST_ID) {
    return
  }
  dragged = { teamId: team.id, roomId, token: createNonSecureContextUuid() }
  data.effectAllowed = 'move'
  data.setData(PROJECT_ROOM_DRAG, dragged.token)
}

export function endTeamRoomDrag(): void {
  dragged = null
}

export function isTeamRoomDrag(data: DataTransfer): boolean {
  return !!dragged && data.types.includes(PROJECT_ROOM_DRAG)
}

export function readTeamRoomDrop(data: DataTransfer) {
  const source = dragged
  if (!source || data.getData(PROJECT_ROOM_DRAG) !== source.token) {
    return null
  }
  endTeamRoomDrag()
  const team = readBotGroups().find(
    (g) => g.id === source.teamId && g.hostId === LOCAL_EXECUTION_HOST_ID
  )
  return team ? { team, roomId: source.roomId } : null
}
