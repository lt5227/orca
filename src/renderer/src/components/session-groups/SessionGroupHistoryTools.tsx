import { CheckSquare, FolderInput } from 'lucide-react'
import React, { useEffect } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { sessionGroupsAvailable, useSessionGroups } from './session-group-client'
import { onHistoryPanelRefresh, onSessionDeletedInGroups } from './session-group-history-events'
import { SESSION_GROUP_MENU_PARTS, type SessionGroupMenuKind } from './session-group-menu-parts'
import {
  clearHistorySelection,
  toggleHistorySelection,
  useHistoryRowSelected,
  useSelectedHistorySessions,
  useSelectingHistory
} from './session-group-selection'
import { canGroupSession, sessionMemberLookup } from './session-group-session'
import { SessionGroupDialogs } from './SessionGroupDialogs'
import { SessionGroupMoveItems, SessionGroupMoveMenu } from './SessionGroupMoveMenu'
import { SessionRenameItem } from './SessionRenameItem'

/** What the history panel gains from session groups, apart from its rows. */
export function SessionGroupHistoryTools({
  refresh,
  onDeletedInGroups
}: {
  refresh: Parameters<typeof onHistoryPanelRefresh>[0]
  onDeletedInGroups: (session: AiVaultSession) => void
}): React.JSX.Element | null {
  useEffect(() => onSessionDeletedInGroups(onDeletedInGroups), [onDeletedInGroups])
  useEffect(() => onHistoryPanelRefresh(refresh), [refresh])
  return sessionGroupsAvailable() ? (
    <>
      <SelectionBar />
      <SessionGroupDialogs />
    </>
  ) : null
}

function SelectionBar(): React.JSX.Element | null {
  const t = useTranslate()
  const selecting = useSelectingHistory()
  const rows = useMemberRows(useSelectedHistorySessions())
  // Selected rows must not stay selected out of sight.
  useEffect(() => clearHistorySelection, [])
  if (!selecting) {
    return null
  }
  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b border-sidebar-border bg-sidebar-accent/60 pr-1.5 pl-3">
      <span className="min-w-0 flex-1 truncate text-xs font-semibold tabular-nums">
        {t('sessionGroups.selected', '{{value}} selected', { value: rows.length })}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="xs" disabled={rows.length === 0}>
            <FolderInput className="size-3.5" />
            {t('sessionGroups.moveToGroup', 'Move to Group')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-60"
        >
          <SessionGroupMoveItems menuKind="dropdown" rows={rows} onMoved={notifyMoved} />
        </DropdownMenuContent>
      </DropdownMenu>
      <Button type="button" variant="ghost" size="xs" onClick={clearHistorySelection}>
        {t('sessionGroups.cancel', 'Cancel')}
      </Button>
    </div>
  )
}

/** A history row's group items; on a selected row they act on the whole selection. */
export function SessionGroupHistoryMenuItems({
  menuKind,
  session
}: {
  menuKind: SessionGroupMenuKind
  session: AiVaultSession
}): React.JSX.Element | null {
  const t = useTranslate()
  const selected = useSelectedHistorySessions()
  const rows = useMemberRows(selected.some(({ id }) => id === session.id) ? selected : [session])
  const [row] = useMemberRows([session])
  if (!sessionGroupsAvailable() || !row || session.subagent) {
    return null
  }
  const { Item, Separator } = SESSION_GROUP_MENU_PARTS[menuKind]
  if (!canGroupSession(session)) {
    // Groups are for this computer, but a chat elsewhere keeps its name on its own host.
    return session.structuredSession ? (
      <>
        <SessionRenameItem menuKind={menuKind} row={row} />
        <Separator />
      </>
    ) : null
  }
  return (
    <>
      <SessionRenameItem menuKind={menuKind} row={row} />
      <SessionGroupMoveMenu menuKind={menuKind} rows={rows} onMoved={notifyMoved} />
      <Item onSelect={() => toggleHistorySelection(session)}>
        <CheckSquare className="size-3.5" />
        {t('sessionGroups.select', 'Select Multiple')}
      </Item>
      <Separator />
    </>
  )
}

/** Shown in front of a history row's title while rows are being selected. */
export function HistoryRowCheckbox({
  session
}: {
  session: AiVaultSession
}): React.JSX.Element | null {
  const t = useTranslate()
  const selected = useHistoryRowSelected(session.id)
  if (selected === null || !canGroupSession(session)) {
    return null
  }
  return (
    <Checkbox
      checked={selected}
      tabIndex={-1}
      className="pointer-events-none mr-2 align-[-3px]"
      aria-label={t('sessionGroups.selectSession', 'Select session')}
    />
  )
}

/** True when the click selected the row instead of opening its details. */
export function selectHistoryRow(
  event: Pick<React.MouseEvent, 'metaKey' | 'ctrlKey'>,
  session: AiVaultSession,
  selecting: boolean
): boolean {
  const modified = navigator.userAgent.includes('Mac') ? event.metaKey : event.ctrlKey
  if (!sessionGroupsAvailable() || !canGroupSession(session) || !(selecting || modified)) {
    return false
  }
  toggleHistorySelection(session)
  return true
}

function useMemberRows(sessions: readonly AiVaultSession[]) {
  const memberOf = sessionMemberLookup(useSessionGroups().state)
  return sessions.map((session) => ({ session, member: memberOf(session) }))
}

function notifyMoved(count: number, groupName: string | null): void {
  clearHistorySelection()
  toast.success(
    groupName === null
      ? translate('sessionGroups.removed', 'Sessions removed from their group: {{value}}', {
          value: count
        })
      : translate('sessionGroups.moved', 'Sessions moved to “{{name}}”: {{value}}', {
          value: count,
          name: groupName
        })
  )
}
