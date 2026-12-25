import { Check, Folder, FolderInput, FolderOutput, FolderPlus, Plus } from 'lucide-react'
import React from 'react'
import { useAiVaultPanelWorkspace } from '@/components/right-sidebar/ai-vault/scope/use-ai-vault-panel-workspace'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { sessionGroupTakesSessions } from '../../../../shared/session-groups/session-group-operations'
import type { SessionGroup } from '../../../../shared/session-groups/session-group-types'
import { moveSessionsToGroup } from './session-group-actions'
import { useSessionGroups } from './session-group-client'
import { openSessionGroupDialog } from './session-group-dialogs'
import { SESSION_GROUP_MENU_PARTS, type SessionGroupMenuKind } from './session-group-menu-parts'
import { rowPlacement } from './session-group-session'
import { useSessionGroupProjects } from './use-session-group-projects'
import {
  sessionFitsProject,
  useSessionProjectKeys,
  type SessionGroupMoveRow
} from './use-session-project-keys'

/** Told how many sessions moved, and into which group; null when out of theirs. */
type OnMoved = (count: number, groupName: string | null) => void

export function SessionGroupMoveMenu({
  menuKind,
  rows,
  onMoved
}: {
  menuKind: SessionGroupMenuKind
  rows: readonly SessionGroupMoveRow[]
  onMoved?: OnMoved
}): React.JSX.Element {
  const t = useTranslate()
  const { Sub, SubTrigger, SubContent } = SESSION_GROUP_MENU_PARTS[menuKind]
  return (
    <Sub>
      <SubTrigger>
        <FolderInput className="size-3.5" />
        {t('sessionGroups.moveToGroup', 'Move to Group')}
      </SubTrigger>
      <SubContent className="max-h-[min(24rem,var(--radix-popper-available-height))] w-60 overflow-y-auto scrollbar-sleek">
        <SessionGroupMoveItems menuKind={menuKind} rows={rows} onMoved={onMoved} />
      </SubContent>
    </Sub>
  )
}

/** One flat list: iterations with their subgroups indented under them. */
export function SessionGroupMoveItems({
  menuKind,
  rows,
  onMoved
}: {
  menuKind: SessionGroupMenuKind
  rows: readonly SessionGroupMoveRow[]
  onMoved?: OnMoved
}): React.JSX.Element {
  const t = useTranslate()
  const { state } = useSessionGroups()
  const projects = useRowProjects(rows)
  const { Item, Separator } = SESSION_GROUP_MENU_PARTS[menuKind]
  const groupIds = new Set(rows.map(({ member }) => member?.groupId ?? null))
  const currentId = groupIds.size === 1 ? [...groupIds][0] : null
  const grouped = rows.some(({ member }) => member?.groupId)
  const moveTo = (group: SessionGroup | null, moving: readonly SessionGroupMoveRow[]): void => {
    void moveSessionsToGroup(group, moving.map(rowPlacement)).then((moved) => {
      if (moved) {
        onMoved?.(moving.length, group?.name ?? null)
      }
    })
  }
  const createIn = (
    repoId: string,
    parent: SessionGroup | null,
    moving: readonly SessionGroupMoveRow[]
  ): void =>
    openSessionGroupDialog({
      kind: 'create-group',
      repoId,
      parent,
      sessions: moving.map(rowPlacement),
      onCreated: (name) => onMoved?.(moving.length, name)
    })
  const open = state.groups.filter((group) => sessionGroupTakesSessions(state, group))

  return (
    <>
      {projects.map(({ project, projectRows }) => {
        const iterations = open
          .filter(({ parentId, repoId }) => !parentId && project.repoIds.includes(repoId))
          .sort((a, b) => b.createdAt - a.createdAt)
        return (
          <React.Fragment key={project.key}>
            {projects.length > 1 ? (
              <div className="truncate px-2 pt-1.5 pb-0.5 text-2xs text-muted-foreground">
                {project.label} · {projectRows.length}
              </div>
            ) : null}
            {iterations.map((iteration) => (
              <React.Fragment key={iteration.id}>
                <Item onSelect={() => moveTo(iteration, projectRows)}>
                  <Folder className="size-3.5" />
                  <MoveTarget name={iteration.name} current={iteration.id === currentId} strong />
                </Item>
                {open
                  .filter(({ parentId }) => parentId === iteration.id)
                  .map((subgroup) => (
                    <Item
                      key={subgroup.id}
                      className="pl-13"
                      onSelect={() => moveTo(subgroup, projectRows)}
                    >
                      <MoveTarget name={subgroup.name} current={subgroup.id === currentId} />
                    </Item>
                  ))}
                <Item
                  className="pl-8 text-muted-foreground"
                  onSelect={() => createIn(iteration.repoId, iteration, projectRows)}
                >
                  <Plus className="size-3.5" />
                  {t('sessionGroups.newSubgroup', 'New Subgroup')}
                </Item>
              </React.Fragment>
            ))}
            {iterations.length > 0 ? <Separator /> : null}
            <Item onSelect={() => createIn(project.repo.id, null, projectRows)}>
              <FolderPlus className="size-3.5" />
              {t('sessionGroups.newIteration', 'New Group')}
            </Item>
          </React.Fragment>
        )
      })}
      {projects.length === 0 ? (
        <Item disabled>
          {t('sessionGroups.noProject', 'Add this session’s folder as a project first')}
        </Item>
      ) : null}
      {grouped ? (
        <Item onSelect={() => moveTo(null, rows)}>
          <FolderOutput className="size-3.5" />
          {t('sessionGroups.removeFromGroup', 'Remove from Group')}
        </Item>
      ) : null}
    </>
  )
}

function MoveTarget({
  name,
  current,
  strong = false
}: {
  name: string
  current: boolean
  strong?: boolean
}): React.JSX.Element {
  return (
    <>
      <span className={cn('min-w-0 flex-1 truncate', strong && 'font-medium')}>{name}</span>
      {current ? <Check className="size-3.5 shrink-0" /> : null}
    </>
  )
}

/** The projects the sessions ran in; those that ran elsewhere can join the open project's groups. */
function useRowProjects(rows: readonly SessionGroupMoveRow[]) {
  const projects = useSessionGroupProjects()
  const projectKeysOf = useSessionProjectKeys()
  const { repo: activeRepo } = useAiVaultPanelWorkspace(undefined)
  const keyed = rows.map((row) => ({ row, keys: projectKeysOf(row) }))
  const own = projects.filter(({ key }) => keyed.some(({ keys }) => keys.includes(key)))
  const shown =
    own.length > 0
      ? own
      : projects.filter(({ repoIds }) => activeRepo && repoIds.includes(activeRepo.id))
  return shown.map((project) => ({
    project,
    // Sessions of several projects can be selected at once; each stays with its own.
    projectRows: keyed
      .filter(({ keys }) => sessionFitsProject(keys, project.key))
      .map(({ row }) => row)
  }))
}
