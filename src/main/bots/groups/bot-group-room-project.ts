import { hasAppEnvironment } from '#shared/app-lifecycle/app-environment'
import type { BotGroupMessage } from '#shared/bots/groups/bot-group'
import { isRepoOnCatalogHost, LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import type { Repo } from '#shared/repository/repo-types'
import { TEAM_ROOM_AGENT, teamRoomSessionId } from '#shared/session-groups/team-room-session'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { activeSessionGroups } from '../../session-groups/active-session-groups'

/** Follow the current placement without changing a member's Home, cwd or permissions. */
export async function botGroupRoomProject(
  runtime: OrcaRuntimeService,
  { groupId, threadId }: Pick<BotGroupMessage, 'groupId' | 'threadId'>
): Promise<Pick<Repo, 'displayName' | 'path'> | undefined> {
  if (!hasAppEnvironment() || runtime.parts.host.servesWithoutWindow()) {
    return
  }
  const { groups, members } = await (await activeSessionGroups()).load()
  const id = teamRoomSessionId(LOCAL_EXECUTION_HOST_ID, groupId, threadId ?? groupId)
  const placement = members.find(
    (member) => member.agent === TEAM_ROOM_AGENT && member.sessionId === id && !member.missing
  )
  if (!placement?.groupId) {
    return
  }
  const repoId = groups.find((group) => group.id === placement.groupId)?.repoId
  const repo = runtime.parts.catalog.listRepos().find((entry) => entry.id === repoId)
  if (!repo || !isRepoOnCatalogHost(repo)) {
    return
  }
  return { displayName: repo.displayName, path: repo.path }
}
