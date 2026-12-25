import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { settleAgentTabLaunch } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents'
import { activateAndRevealWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { reportAgentWorkspaceActivation } from '@/lib/workspace/activation/worktree-activation-outcome'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store/index'
import { subscribeAppStoreKeys } from '@/store/use-app-store-keys'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type {
  SessionGroup,
  SessionGroupConversation,
  SessionGroupMember
} from '../../../../shared/session-groups/session-group-types'
import { moveSessionsToGroup } from './session-group-actions'
import { applySessionGroups } from './session-group-client'
import { renameChat } from './session-group-rename'

const COMPOSER_CLOSE_GRACE_MS = 10_000
const WORKSPACE_WAIT_MS = 15 * 60_000

type StartedSession = SessionGroupConversation &
  Pick<SessionGroupMember, 'workspaceId' | 'launchTabId'>

async function groupStarted(
  group: SessionGroup,
  name: string,
  { agent, ...session }: StartedSession
): Promise<void> {
  const owner = { agent, executionHostId: LOCAL_EXECUTION_HOST_ID } as const
  // A chat carries its own name; a terminal session has none until its agent saves it.
  const carried = Boolean(name && session.chatId && (await renameChat(owner, session.chatId, name)))
  await moveSessionsToGroup(group, [
    {
      id: createNonSecureContextUuid(),
      agent,
      ...session,
      ...(name && !carried ? { alias: name } : {})
    }
  ])
}

export async function startSessionInGroup({
  group,
  alias,
  agent,
  worktreeId
}: {
  group: SessionGroup
  alias: string
  agent: TuiAgent
  worktreeId: string
}): Promise<void> {
  const terminalIds = (): string[] =>
    (useAppStore.getState().tabsByWorktree[worktreeId] ?? []).map(({ id }) => id)
  const before = new Set(terminalIds())
  const result = launchAgentInNewTabWithOutcome({
    requestId: createNonSecureContextUuid(),
    agent,
    worktreeId,
    workspaceExecutionHostId: LOCAL_EXECUTION_HOST_ID,
    beforeSurfaceOpen: () =>
      reportAgentWorkspaceActivation(
        activateAndRevealWorkspaceWithOutcome(worktreeId, {
          executionHostId: LOCAL_EXECUTION_HOST_ID,
          providesInitialSurface: true,
          revealInSidebar: false,
          clearSidebarFilters: false
        }),
        agent
      )
  })
  const settled = await settleAgentTabLaunch(result)
  if (settled.kind === 'structured' || settled.kind === 'visibility-unknown') {
    void groupStarted(group, alias, { agent, chatId: settled.sessionId, workspaceId: worktreeId })
    return
  }
  // A chat its host declined opens as a terminal instead.
  const launchTabId =
    result && 'surface' in result && result.surface.kind === 'local-terminal'
      ? result.surface.tabId
      : terminalIds().find((id) => !before.has(id))
  if (settled.kind !== 'cancelled' && launchTabId) {
    void groupStarted(group, alias, { agent, launchTabId, workspaceId: worktreeId })
  }
}

let stopWorkspaceWatch: (() => void) | null = null

/** The official dialog decides the branch and setup; the first session of what it creates joins the group. */
export function startSessionInNewWorkspace({
  group,
  alias,
  agent,
  repoId
}: {
  group: SessionGroup
  alias: string
  agent: TuiAgent | null
  repoId: string
}): void {
  const known = new Set(Object.keys(useAppStore.getState().pendingWorktreeCreations))
  stopWorkspaceWatch?.()
  appStoreActions.openModal('new-workspace-composer', {
    initialRepoId: repoId,
    lockProject: true,
    prefilledName: alias,
    recovery: { note: '', agent },
    telemetrySource: 'sidebar'
  })
  let creationId: string | null = null
  let worktreeId: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const stop = (): void => {
    unsubscribe()
    if (timer) {
      clearTimeout(timer)
    }
    stopWorkspaceWatch = null
  }
  const stopAfter = (delay: number): void => {
    if (timer) {
      clearTimeout(timer)
    }
    timer = setTimeout(stop, delay)
  }
  const check = (): void => {
    const state = useAppStore.getState()
    if (!creationId) {
      creationId =
        Object.values(state.pendingWorktreeCreations).find(
          (entry) => !known.has(entry.creationId) && entry.request.repoId === repoId
        )?.creationId ?? null
      if (creationId) {
        stopAfter(WORKSPACE_WAIT_MS)
      } else if (state.activeModal !== 'new-workspace-composer' && !timer) {
        stopAfter(COMPOSER_CLOSE_GRACE_MS)
      }
    }
    if (!creationId) {
      return
    }
    worktreeId ??= state.pendingWorktreeCreations[creationId]?.worktreeId ?? null
    const started = worktreeId && firstSessionIn(worktreeId)
    if (started) {
      stop()
      void groupStarted(group, alias, started)
    }
  }
  const unsubscribe = subscribeAppStoreKeys(
    ['activeModal', 'pendingWorktreeCreations', 'tabsByWorktree', 'unifiedTabsByWorktree'],
    check
  )
  stopWorkspaceWatch = stop
}

function firstSessionIn(workspaceId: string): StartedSession | null {
  const { tabsByWorktree, unifiedTabsByWorktree } = useAppStore.getState()
  const chat = unifiedTabsByWorktree[workspaceId]?.find(
    ({ contentType, agentSessionAgent }) => contentType === 'agent-session' && agentSessionAgent
  )
  if (chat?.agentSessionAgent) {
    return { agent: chat.agentSessionAgent, chatId: chat.entityId, workspaceId }
  }
  const terminal = tabsByWorktree[workspaceId]?.find(({ launchAgent }) => launchAgent)
  return terminal?.launchAgent
    ? { agent: terminal.launchAgent, launchTabId: terminal.id, workspaceId }
    : null
}

/** Terminal agents name their session only once they run; until then a member knows just its tab. */
export function linkStartedSessions(members: readonly SessionGroupMember[]): () => void {
  const waiting = new Map(
    members.flatMap((member) =>
      member.launchTabId && !member.sessionId && !member.chatId
        ? [[member.launchTabId, member] as const]
        : []
    )
  )
  if (waiting.size === 0) {
    return () => {}
  }
  const check = (): void => {
    const { agentStatusByPaneKey } = useAppStore.getState()
    for (const [tabId, member] of waiting) {
      const sessionId = Array.from(agentStatusByPaneKey.sessionKeysForTab(tabId))
        .map((paneKey) => agentStatusByPaneKey.get(paneKey))
        .find((entry) => entry?.agentType === member.agent)?.providerSession?.id
      if (sessionId) {
        waiting.delete(tabId)
        void applySessionGroups(
          { type: 'learn', sessions: [{ id: member.id, agent: member.agent, sessionId }] },
          { quiet: true }
        )
      }
    }
  }
  check()
  return subscribeAppStoreKeys(['agentStatusByPaneKey'], check)
}
