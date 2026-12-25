import { Check, CircleCheck, ExternalLink, GitBranch, RotateCcw } from 'lucide-react'
import React from 'react'
import { AgentStateDot, type AgentDotState } from '@/components/agent/status/AgentStateDot'
import type { AiVaultOriginalPaneTarget } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-original-pane'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { agentLabel } from '../../../../shared/ai-vault/session-display/ai-vault-session-filters'
import { applySessionGroups } from './session-group-client'
import { endSessionRowDrag, startSessionRowDrag } from './session-group-drag'
import { SESSION_GROUP_MENU_PARTS, type SessionGroupMenuKind } from './session-group-menu-parts'
import { SessionGroupDeleteItem } from './SessionGroupDeleteItem'
import { SessionGroupMoveMenu } from './SessionGroupMoveMenu'
import { AgentMark } from './SessionGroupRows'
import { SessionGroupRowShell } from './SessionGroupRowShell'
import { SessionRenameItem } from './SessionRenameItem'
import { useSessionRowName } from './use-session-row-name'
import type { GroupedSessionRow } from './session-group-tree'
import { useSessionGroupView } from './session-group-view-state'

export type GroupedSessionItemState = {
  liveState: AgentDotState | null
  originalPane: AiVaultOriginalPaneTarget | null
  current: boolean
  /** The separate workspace the session runs in, unless it is the project's own folder. */
  workspaceName: string | null
}

export function GroupedSessionItem({
  row,
  depth,
  state,
  onOpen,
  onDelete
}: {
  row: GroupedSessionRow
  depth: number
  state: GroupedSessionItemState
  onOpen: () => void
  onDelete: (session: AiVaultSession) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { byAgent } = useSessionGroupView()
  const { session, member } = row
  const title = useSessionRowName(row, state.originalPane)
  const completed = member?.completedAt !== undefined
  const items = (kind: SessionGroupMenuKind): React.ReactNode => {
    const { Item, Separator } = SESSION_GROUP_MENU_PARTS[kind]
    return (
      <>
        <Item onSelect={onOpen}>
          <ExternalLink className="size-3.5" />
          {t('sessionGroups.openSession', 'Open Session')}
        </Item>
        <SessionGroupMoveMenu menuKind={kind} rows={[row]} />
        <Separator />
        <SessionRenameItem menuKind={kind} row={row} />
        {member?.groupId ? (
          <Item
            onSelect={() =>
              void applySessionGroups({
                type: 'complete-session',
                memberId: member.id,
                completed: !completed
              })
            }
          >
            {completed ? <RotateCcw className="size-3.5" /> : <CircleCheck className="size-3.5" />}
            {completed
              ? t('sessionGroups.reopen', 'Mark as Not Completed')
              : t('sessionGroups.complete', 'Mark as Completed')}
          </Item>
        ) : null}
        <SessionGroupDeleteItem menuKind={kind} session={session} onDelete={onDelete} />
      </>
    )
  }
  return (
    <SessionGroupRowShell
      depth={depth}
      leading={
        <>
          {byAgent ? null : <AgentMark agent={session.agent} />}
          <SessionMark liveState={state.liveState} completed={completed} dot={byAgent} />
        </>
      }
      label={title}
      title={title}
      muted={completed}
      current={state.current}
      badge={state.workspaceName ? <WorkspaceBadge name={state.workspaceName} /> : null}
      trailing={byAgent ? undefined : agentLabel(session.agent)}
      menu={{ label: t('sessionGroups.sessionActions', 'Session actions'), items }}
      onClick={onOpen}
      draggable
      onDragStart={(event) => startSessionRowDrag(event, row)}
      onDragEnd={endSessionRowDrag}
    />
  )
}

function SessionMark({
  liveState,
  completed,
  dot
}: {
  liveState: AgentDotState | null
  completed: boolean
  /** Without an agent icon beside it, a session with nothing to report shows a dot. */
  dot: boolean
}): React.JSX.Element | null {
  const live = liveState && liveState !== 'done' && liveState !== 'idle' ? liveState : null
  if (!live && !completed && !dot) {
    return null
  }
  return (
    <span className={cn('flex shrink-0 items-center justify-center', dot && 'size-4')}>
      {live ? (
        <AgentStateDot state={live} />
      ) : completed ? (
        <Check className="size-3 text-muted-foreground" />
      ) : (
        <span className="size-1.5 rounded-full bg-muted-foreground/40" />
      )}
    </span>
  )
}

function WorkspaceBadge({ name }: { name: string }): React.JSX.Element {
  return (
    <span className="inline-flex h-4 min-w-8 shrink items-center gap-0.5 rounded bg-theme-accent/10 px-1 text-3xs font-medium text-theme-accent">
      <GitBranch className="size-2.5 shrink-0" />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  )
}
