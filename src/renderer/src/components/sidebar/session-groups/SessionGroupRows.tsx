import { ChevronDown, Users } from 'lucide-react'
import React, { useState } from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useTranslate } from '@/i18n/use-translate'
import { agentLabel } from '#shared/ai-vault/session-display/ai-vault-session-filters'
import { TEAM_ROOM_AGENT } from '#shared/session-groups/team-room-session'
import type { GroupedSessionRow, SessionListRow } from './session-group-tree'
import { foldSessionGroupRow, useSessionGroupView } from './session-group-view-state'
import { SessionGroupRowShell } from './SessionGroupRowShell'

export type SessionGroupRowsContext = {
  isFolded: (key: string, byDefault: boolean) => boolean
  renderSession: (row: SessionListRow, depth: number) => React.ReactNode
}

type RowsProps = {
  rows: readonly SessionListRow[]
  depth: number
  /** How many to list before "Show more"; under each agent when grouped by agent. */
  limit?: number
  context: SessionGroupRowsContext
}

/** The sessions of one list, under a row per agent when the view groups by agent. */
export function SessionGroupRows({
  listKey,
  ...props
}: RowsProps & { listKey: string }): React.JSX.Element {
  const t = useTranslate()
  const { byAgent } = useSessionGroupView()
  if (!byAgent) {
    return <LimitedRows {...props} />
  }
  const { rows, depth, context } = props
  return (
    <>
      {[...Map.groupBy(rows, (row) => ('team' in row ? TEAM_ROOM_AGENT : row.session.agent))].map(
        ([agent, agentRows]) => {
          const key = `${listKey}:agent:${agent}`
          const folded = context.isFolded(key, false)
          return (
            <React.Fragment key={agent}>
              <SessionGroupRowShell
                depth={depth}
                folded={folded}
                leading={
                  agent === TEAM_ROOM_AGENT ? (
                    <Users className="size-4" />
                  ) : (
                    <AgentMark agent={agent} />
                  )
                }
                label={
                  agent === TEAM_ROOM_AGENT ? t('sessionGroups.team', 'Team') : agentLabel(agent)
                }
                trailing={agentRows.length}
                onClick={() => foldSessionGroupRow(key, !folded)}
              />
              {folded ? null : <LimitedRows {...props} rows={agentRows} depth={depth + 1} />}
            </React.Fragment>
          )
        }
      )}
    </>
  )
}

function LimitedRows({ rows, depth, limit, context }: RowsProps): React.JSX.Element {
  const t = useTranslate()
  const [all, setAll] = useState(false)
  const hidden = all ? 0 : Math.max(0, rows.length - (limit ?? rows.length))
  return (
    <>
      {rows.slice(0, rows.length - hidden).map((row) => context.renderSession(row, depth))}
      {hidden > 0 ? (
        <SessionGroupRowShell
          depth={depth}
          leading={<ChevronDown className="size-3 shrink-0 text-muted-foreground" />}
          label={t('sessionGroups.showMore', 'Show {{value}} More', { value: hidden })}
          muted
          onClick={() => setAll(true)}
        />
      ) : null}
    </>
  )
}

export function AgentMark({
  agent
}: {
  agent: GroupedSessionRow['session']['agent']
}): React.JSX.Element {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
      <AgentIcon agent={agent} size={14} />
    </span>
  )
}
