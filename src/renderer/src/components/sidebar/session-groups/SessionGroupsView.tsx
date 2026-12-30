import { FolderPlus } from 'lucide-react'
import React, { useMemo } from 'react'
import { useAiVaultSessionDeleteAction } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-session-delete-action'
import { RepoMark } from '@/components/repo/RepoMark'
import { Button } from '@/components/ui/button'
import { DelayedLoadingStatus } from '@/components/ui/DelayedLoadingStatus'
import { useTranslate } from '@/i18n/use-translate'
import { useWorktreeMap } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import type { AiVaultSession } from '#shared/ai-vault/contracts/ai-vault-types'
import { useBotGroups } from '@/lib/bot-group-list'
import { useBotTrashVisibility } from '@/lib/bot-trash-visibility'
import { indexTeamRooms } from '@/lib/team-room-projects'
import { GroupedTeamChat } from './GroupedTeamChat'
import { GroupedSessionItem } from './GroupedSessionItem'
import { loadSessionGroups, useSessionGroups } from '@/lib/session-group-client'
import { openSessionGroupDialog } from './session-group-dialogs'
import { noteSessionDeletedInGroups } from './session-group-history-events'
import { buildSessionGroupTree, type SessionListRow, type ProjectNode } from './session-group-tree'
import { foldSessionGroupRow, useSessionGroupView } from './session-group-view-state'
import { SessionGroupDropArea } from './SessionGroupDropArea'
import { IterationItem, type SessionGroupItemContext } from './SessionGroupItems'
import { SessionGroupRows } from './SessionGroupRows'
import { SessionGroupRowShell } from './SessionGroupRowShell'
import { useOpenGroupedSession } from './use-open-grouped-session'
import { useSessionGroupProjects } from './use-session-group-projects'
import { useSessionGroupSessions } from './use-session-group-sessions'
import { sessionFitsProject, useSessionProjectKeys } from './use-session-project-keys'

const UNGROUPED_SHOWN = 8

export function SessionGroupsView(): React.JSX.Element {
  const t = useTranslate()
  const { status, state } = useSessionGroups()
  const { folded } = useSessionGroupView()
  const projects = useSessionGroupProjects()
  const projectKeysOf = useSessionProjectKeys()
  const activeRepoId = useActiveWorktree()?.repoId ?? null
  const history = useSessionGroupSessions(state, status === 'ready')
  const teams = useBotGroups()
  const visible = useBotTrashVisibility(teams)
  const { projectOf, scannedAt } = history
  const sessions = useMemo(() => visible.rows(history.sessions), [history.sessions, visible])
  const roomTitle = t('bots.groups.newThreadTab', 'New thread')
  const rooms = useMemo(() => indexTeamRooms(teams, roomTitle), [teams, roomTitle])
  const untitled = t('sessionGroups.untitledSession', 'New session')
  const tree = useMemo(
    () =>
      buildSessionGroupTree({
        projects,
        state: { ...state, members: visible.members(state.members) },
        sessions,
        projectOf,
        untitled,
        now: scannedAt ? Date.parse(scannedAt) : 0
      }),
    [projectOf, projects, scannedAt, sessions, state, untitled, visible]
  )
  const rowSessions = useMemo(() => listedSessions(tree), [tree])
  const renderSession = useGroupedSessionRenderer(rowSessions, history.refresh, rooms)
  const isFolded = (key: string, byDefault: boolean): boolean => folded[key] ?? byDefault

  if (status === 'failed') {
    return (
      <div className="flex flex-1 flex-col items-center gap-2 px-4 py-6 text-center text-xs text-muted-foreground">
        {t('sessionGroups.loadFailed', 'Could not load the session groups.')}
        <Button type="button" variant="outline" size="xs" onClick={loadSessionGroups}>
          {t('sessionGroups.retry', 'Retry')}
        </Button>
      </div>
    )
  }
  return (
    <div className="worktree-sidebar-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-1 pb-2">
      {history.loading || status === 'loading' ? (
        <DelayedLoadingStatus
          label={t('sessionGroups.loading', 'Loading sessions…')}
          delayMs={350}
          className="mx-2 mb-2 empty:mb-0"
        />
      ) : null}
      {history.error ? (
        <p className="px-2 py-1 text-xs wrap-anywhere text-destructive">{history.error}</p>
      ) : null}
      {tree.map((node) => (
        <ProjectItem
          key={node.project.key}
          node={node}
          active={activeRepoId !== null && node.project.repoIds.includes(activeRepoId)}
          context={{
            iterations: node.iterations.map(({ group }) => group),
            sessions,
            accepts: (row) => sessionFitsProject(projectKeysOf(row), node.project.key),
            isFolded,
            renderSession
          }}
        />
      ))}
      {tree.length === 0 ? (
        <p className="px-3 py-6 text-center text-xs text-muted-foreground">
          {t('sessionGroups.noProjects', 'Add a project on this computer to group its sessions.')}
        </p>
      ) : null}
    </div>
  )
}

function ProjectItem({
  node,
  active,
  context
}: {
  node: ProjectNode
  active: boolean
  context: SessionGroupItemContext
}): React.JSX.Element {
  const t = useTranslate()
  const { project, iterations, archived } = node
  const folded = context.isFolded(project.key, !active && iterations.length === 0)
  const archivedKey = `${project.key}:archived`
  const archivedFolded = context.isFolded(archivedKey, true)
  const newIteration = (): void =>
    openSessionGroupDialog({ kind: 'create-group', repoId: project.repo.id, parent: null })
  return (
    <section>
      <SessionGroupRowShell
        depth={0}
        folded={folded}
        leading={<RepoMark repo={project.repo} size="md" />}
        label={project.label}
        title={project.repo.path}
        action={{
          label: t('sessionGroups.newIteration', 'New Group'),
          icon: <FolderPlus className="size-3.5" />,
          onClick: newIteration
        }}
        onClick={() => foldSessionGroupRow(project.key, !folded)}
      />
      {folded ? null : (
        <>
          {iterations.map((iteration) => (
            <IterationItem key={iteration.group.id} node={iteration} context={context} />
          ))}
          {iterations.length === 0 ? (
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              className="ml-4.5"
              onClick={newIteration}
            >
              <FolderPlus className="size-3.5" />
              {t('sessionGroups.newIteration', 'New Group')}
            </Button>
          ) : null}
          <UngroupedItems node={node} context={context} />
          {archived.length > 0 ? (
            <SessionGroupRowShell
              depth={1}
              folded={archivedFolded}
              label={t('sessionGroups.archivedGroups', 'Archived Groups')}
              muted
              trailing={archived.length}
              onClick={() => foldSessionGroupRow(archivedKey, !archivedFolded)}
            />
          ) : null}
          {archivedFolded
            ? null
            : archived.map((iteration) => (
                <IterationItem key={iteration.group.id} node={iteration} context={context} />
              ))}
        </>
      )}
    </section>
  )
}

function UngroupedItems({
  node,
  context
}: {
  node: ProjectNode
  context: SessionGroupItemContext
}): React.JSX.Element | null {
  const t = useTranslate()
  const { ungrouped, project } = node
  const key = `${project.key}:ungrouped`
  const folded = context.isFolded(key, false)
  // Kept while empty: dropping a session here takes it out of its group.
  return (
    <SessionGroupDropArea group={null} sessions={context.sessions} accepts={context.accepts}>
      {(dropTarget) => (
        <>
          <SessionGroupRowShell
            depth={1}
            folded={folded}
            label={t('sessionGroups.ungrouped', 'Ungrouped · Last 7 Days')}
            muted
            dropTarget={dropTarget}
            trailing={ungrouped.length}
            onClick={() => foldSessionGroupRow(key, !folded)}
          />
          {folded ? null : (
            <SessionGroupRows
              listKey={key}
              rows={ungrouped}
              depth={2}
              limit={UNGROUPED_SHOWN}
              context={context}
            />
          )}
        </>
      )}
    </SessionGroupDropArea>
  )
}

function useGroupedSessionRenderer(
  sessions: readonly AiVaultSession[],
  refresh: (options: { force: boolean }) => Promise<void>,
  rooms: ReturnType<typeof indexTeamRooms>
): SessionGroupItemContext['renderSession'] {
  const requestDelete = useAiVaultSessionDeleteAction({
    refresh,
    onDeleted: noteSessionDeletedInGroups
  })
  const opener = useOpenGroupedSession(sessions)
  const worktrees = useWorktreeMap()
  const frontTab = useAppStoreFields(
    [
      'activeView',
      'activeWorkspaceKey',
      'activeWorktreeId',
      'activeGroupIdByWorktree',
      'groupsByWorktree',
      'unifiedTabsByWorktree'
    ],
    selectFrontTab
  )
  return (row, depth) => {
    if ('team' in row) {
      const room = rooms.get(row.member.sessionId ?? '')
      return (
        <GroupedTeamChat
          key={row.key}
          depth={depth}
          room={room}
          member={row.member}
          current={!!room && frontTab?.contentType === 'room' && room.roomId === frontTab.entityId}
        />
      )
    }
    const { session } = row
    const originalPane = opener.getOriginalPaneTarget(session)
    const workspaceId =
      session.structuredSession?.workspaceId ??
      opener.getSessionWorktreeInfo(session)?.worktreeId ??
      row.member?.workspaceId
    const workspace = workspaceId ? worktrees.get(workspaceId) : undefined
    return (
      <GroupedSessionItem
        key={row.key}
        row={row}
        depth={depth}
        state={{
          liveState: opener.getSessionLiveState(session),
          originalPane,
          current: Boolean(
            frontTab &&
            frontTab.entityId ===
              (session.structuredSession?.sessionId ??
                originalPane?.tabId ??
                row.member?.launchTabId)
          ),
          workspaceName: workspace && !workspace.isMainWorktree ? workspace.displayName : null
        }}
        onOpen={() => opener.open(row)}
        onDelete={(target) => void requestDelete(target)}
      />
    )
  }
}

function listedSessions(tree: readonly ProjectNode[]): AiVaultSession[] {
  const rows = (nodes: ProjectNode['iterations']): SessionListRow[] =>
    nodes.flatMap(({ open, finished, subgroups, finishedSubgroups }) => [
      ...open,
      ...finished,
      ...subgroups.flatMap((node) => node.open),
      ...finishedSubgroups.flatMap((node) => node.open)
    ])
  return tree.flatMap(({ iterations, archived, ungrouped }) =>
    [...rows(iterations), ...rows(archived), ...ungrouped].flatMap((row) =>
      'team' in row ? [] : [row.session]
    )
  )
}
