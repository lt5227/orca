import {
  Archive,
  ArchiveRestore,
  CircleCheck,
  FolderInput,
  FolderPlus,
  MessageSquarePlus,
  PencilLine,
  Plus,
  RotateCcw,
  Users,
  Ungroup
} from 'lucide-react'
import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { AiVaultSession } from '#shared/ai-vault/contracts/ai-vault-types'
import type { SessionGroup } from '#shared/session-groups/session-group-types'
import { useDissolveSessionGroup } from './session-group-actions'
import { applySessionGroups } from '@/lib/session-group-client'
import { openSessionGroupDialog } from './session-group-dialogs'
import { SESSION_GROUP_MENU_PARTS, type SessionGroupMenuKind } from './session-group-menu-parts'
import type { IterationNode, SubgroupNode } from './session-group-tree'
import { foldSessionGroupRow } from './session-group-view-state'
import { SessionGroupDropArea } from './SessionGroupDropArea'
import { SessionGroupRows, type SessionGroupRowsContext } from './SessionGroupRows'
import { SessionGroupRowShell } from './SessionGroupRowShell'
import type { SessionGroupMoveRow } from './use-session-project-keys'

export type SessionGroupItemContext = SessionGroupRowsContext & {
  /** The project's iterations a subgroup can move to. */
  iterations: readonly SessionGroup[]
  sessions: readonly AiVaultSession[]
  accepts: (row: SessionGroupMoveRow) => boolean
}

export function IterationItem({
  node,
  context
}: {
  node: IterationNode
  context: SessionGroupItemContext
}): React.JSX.Element {
  const t = useTranslate()
  const dissolve = useDissolveSessionGroup()
  const { group } = node
  const archived = group.archivedAt !== undefined
  const folded = context.isFolded(group.id, archived)
  const newSession = (): void => openSessionGroupDialog({ kind: 'new-session', group })
  const items = (kind: SessionGroupMenuKind): React.ReactNode => {
    const { Item, Separator } = SESSION_GROUP_MENU_PARTS[kind]
    return (
      <>
        {archived ? null : (
          <>
            <Item onSelect={newSession}>
              <MessageSquarePlus className="size-3.5" />
              {t('sessionGroups.newSession', 'New Session')}
            </Item>
            <NewTeamChatItem kind={kind} group={group} />
            <Item
              onSelect={() =>
                openSessionGroupDialog({
                  kind: 'create-group',
                  repoId: group.repoId,
                  parent: group
                })
              }
            >
              <FolderPlus className="size-3.5" />
              {t('sessionGroups.newSubgroup', 'New Subgroup')}
            </Item>
          </>
        )}
        <RenameItem kind={kind} group={group} />
        <Separator />
        <Item
          onSelect={() =>
            void applySessionGroups({
              type: 'archive-iteration',
              groupId: group.id,
              archived: !archived
            })
          }
        >
          {archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
          {archived
            ? t('sessionGroups.unarchive', 'Restore from Archive')
            : t('sessionGroups.archive', 'Archive')}
        </Item>
        <Item onSelect={() => void dissolve(group, null)}>
          <Ungroup className="size-3.5" />
          {t('sessionGroups.dissolveAction', 'Dissolve…')}
        </Item>
      </>
    )
  }
  const header = (dropTarget: boolean): React.JSX.Element => (
    <SessionGroupRowShell
      depth={1}
      folded={folded}
      label={group.name}
      title={group.name}
      strong
      muted={archived}
      dropTarget={dropTarget}
      trailing={t('sessionGroups.openCount', '{{value}} in progress', { value: node.openCount })}
      action={
        archived
          ? undefined
          : {
              label: t('sessionGroups.newSession', 'New Session'),
              icon: <Plus className="size-3.5" />,
              onClick: newSession
            }
      }
      menu={{ label: t('sessionGroups.iterationActions', 'Group actions'), items }}
      onClick={() => foldSessionGroupRow(group.id, !folded)}
    />
  )
  const body = folded ? null : <IterationBody node={node} context={context} />
  if (archived) {
    return (
      <div>
        {header(false)}
        {body}
      </div>
    )
  }
  return (
    <SessionGroupDropArea group={group} sessions={context.sessions} accepts={context.accepts}>
      {(dropTarget) => (
        <>
          {header(dropTarget)}
          {body}
        </>
      )}
    </SessionGroupDropArea>
  )
}

function IterationBody({
  node,
  context
}: {
  node: IterationNode
  context: SessionGroupItemContext
}): React.JSX.Element {
  const t = useTranslate()
  const finishedKey = `${node.group.id}:finished`
  const finishedFolded = context.isFolded(finishedKey, true)
  const finishedCount = node.finished.length + node.finishedSubgroups.length
  const empty = node.open.length + node.subgroups.length + finishedCount === 0
  return (
    <>
      {node.subgroups.map((subgroup) => (
        <SubgroupItem
          key={subgroup.group.id}
          node={subgroup}
          iteration={node.group}
          context={context}
        />
      ))}
      <SessionGroupRows listKey={node.group.id} rows={node.open} depth={2} context={context} />
      {empty ? (
        <p className="py-1 pr-2 pl-9 text-xs text-muted-foreground">
          {t('sessionGroups.emptyIteration', 'No sessions yet. Drag one here, or start a new one.')}
        </p>
      ) : null}
      {finishedCount > 0 ? (
        <SessionGroupRowShell
          depth={2}
          folded={finishedFolded}
          label={t('sessionGroups.finished', 'Completed {{value}}', { value: finishedCount })}
          muted
          onClick={() => foldSessionGroupRow(finishedKey, !finishedFolded)}
        />
      ) : null}
      {finishedCount > 0 && !finishedFolded ? (
        <>
          {node.finishedSubgroups.map((subgroup) => (
            <SubgroupItem
              key={subgroup.group.id}
              node={subgroup}
              iteration={node.group}
              context={context}
            />
          ))}
          <SessionGroupRows
            listKey={finishedKey}
            rows={node.finished}
            depth={3}
            context={context}
          />
        </>
      ) : null}
    </>
  )
}

function SubgroupItem({
  node,
  iteration,
  context
}: {
  node: SubgroupNode
  iteration: SessionGroup
  context: SessionGroupItemContext
}): React.JSX.Element {
  const t = useTranslate()
  const dissolve = useDissolveSessionGroup()
  const { group } = node
  const completed = group.completedAt !== undefined
  const takesSessions = !completed && iteration.archivedAt === undefined
  const depth = completed ? 3 : 2
  const folded = context.isFolded(group.id, completed)
  const others = context.iterations.filter(({ id }) => id !== iteration.id)
  const newSession = (): void => openSessionGroupDialog({ kind: 'new-session', group })
  const items = (kind: SessionGroupMenuKind): React.ReactNode => {
    const { Item, Separator, Sub, SubTrigger, SubContent } = SESSION_GROUP_MENU_PARTS[kind]
    return (
      <>
        {takesSessions ? (
          <>
            <Item onSelect={newSession}>
              <MessageSquarePlus className="size-3.5" />
              {t('sessionGroups.newSession', 'New Session')}
            </Item>
            <NewTeamChatItem kind={kind} group={group} />
          </>
        ) : null}
        <RenameItem kind={kind} group={group} />
        {others.length > 0 ? (
          <Sub>
            <SubTrigger>
              <FolderInput className="size-3.5" />
              {t('sessionGroups.moveToIteration', 'Move to Another Group')}
            </SubTrigger>
            <SubContent className="max-h-80 max-w-60 overflow-y-auto scrollbar-sleek">
              {others.map((target) => (
                <Item
                  key={target.id}
                  onSelect={() =>
                    void applySessionGroups({
                      type: 'move-subgroup',
                      groupId: group.id,
                      parentId: target.id
                    })
                  }
                >
                  <span className="truncate">{target.name}</span>
                </Item>
              ))}
            </SubContent>
          </Sub>
        ) : null}
        <Separator />
        <Item
          onSelect={() =>
            void applySessionGroups({
              type: 'complete-subgroup',
              groupId: group.id,
              completed: !completed
            })
          }
        >
          {completed ? <RotateCcw className="size-3.5" /> : <CircleCheck className="size-3.5" />}
          {completed
            ? t('sessionGroups.reopen', 'Mark as Not Completed')
            : t('sessionGroups.complete', 'Mark as Completed')}
        </Item>
        <Item onSelect={() => void dissolve(group, iteration)}>
          <Ungroup className="size-3.5" />
          {t('sessionGroups.dissolveAction', 'Dissolve…')}
        </Item>
      </>
    )
  }
  const content = (dropTarget: boolean): React.JSX.Element => (
    <>
      <SessionGroupRowShell
        depth={depth}
        folded={folded}
        leading={
          completed ? <CircleCheck className="size-3 shrink-0 text-muted-foreground" /> : undefined
        }
        label={group.name}
        title={group.name}
        muted={completed}
        dropTarget={dropTarget}
        trailing={
          completed
            ? t('sessionGroups.sessionCount', '{{count}} sessions', {
                count: node.total,
                defaultValue_one: '{{count}} session'
              })
            : String(node.open.length)
        }
        action={
          takesSessions
            ? {
                label: t('sessionGroups.newSession', 'New Session'),
                icon: <Plus className="size-3.5" />,
                onClick: newSession
              }
            : undefined
        }
        menu={{ label: t('sessionGroups.subgroupActions', 'Subgroup actions'), items }}
        onClick={() => foldSessionGroupRow(group.id, !folded)}
      />
      {folded ? null : (
        <SessionGroupRows listKey={group.id} rows={node.open} depth={depth + 1} context={context} />
      )}
    </>
  )
  return takesSessions ? (
    <SessionGroupDropArea group={group} sessions={context.sessions} accepts={context.accepts}>
      {content}
    </SessionGroupDropArea>
  ) : (
    <div data-drop-group={group.id}>{content(false)}</div>
  )
}

function NewTeamChatItem({
  kind,
  group
}: {
  kind: SessionGroupMenuKind
  group: SessionGroup
}): React.JSX.Element {
  const t = useTranslate()
  const { Item } = SESSION_GROUP_MENU_PARTS[kind]
  return (
    <Item onSelect={() => openSessionGroupDialog({ kind: 'new-team-chat', group })}>
      <Users className="size-3.5" />
      {t('sessionGroups.newTeamChat', 'New Team Chat')}
    </Item>
  )
}

function RenameItem({
  kind,
  group
}: {
  kind: SessionGroupMenuKind
  group: SessionGroup
}): React.JSX.Element {
  const t = useTranslate()
  const { Item } = SESSION_GROUP_MENU_PARTS[kind]
  return (
    <Item onSelect={() => openSessionGroupDialog({ kind: 'rename-group', group })}>
      <PencilLine className="size-3.5" />
      {t('sessionGroups.rename', 'Rename…')}
    </Item>
  )
}
