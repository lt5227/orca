import React, { useState } from 'react'
import { toast } from 'sonner'
import {
  isTeamRoomDrag,
  placeTeamRoom,
  readTeamRoomDrop,
  warnTeamLinkFailed
} from '@/lib/team-room-projects'
import { foldSessionGroupRow } from './session-group-view-state'
import { useTranslate } from '@/i18n/use-translate'
import type { AiVaultSession } from '#shared/ai-vault/contracts/ai-vault-types'
import type { SessionGroup } from '#shared/session-groups/session-group-types'
import { moveSessionsToGroup } from './session-group-actions'
import { readDroppedSessions, sessionDropEffect } from './session-group-drag'
import { clearHistorySelection, selectedHistorySessions } from './session-group-selection'
import { rowPlacement } from './session-group-session'
import type { SessionGroupMoveRow } from './use-session-project-keys'

/** Takes sessions dropped on a group's row or on anything listed under it. */
export function SessionGroupDropArea({
  group,
  sessions,
  accepts,
  children
}: {
  /** Null takes sessions out of their group. */
  group: SessionGroup | null
  sessions: readonly AiVaultSession[]
  /** Whether the session belongs to the group's project. */
  accepts: (row: SessionGroupMoveRow) => boolean
  children: (dropTarget: boolean) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const [over, setOver] = useState(false)
  const overSubgroup = (event: React.DragEvent<HTMLDivElement>) =>
    event.target instanceof Element &&
    event.target.closest('[data-drop-group]') !== event.currentTarget
  return (
    <div
      onDragOver={(event) => {
        if (overSubgroup(event)) {
          return
        }
        const effect = isTeamRoomDrag(event.dataTransfer)
          ? 'move'
          : sessionDropEffect(event.dataTransfer)
        if (!effect) {
          return
        }
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = effect
        setOver(true)
      }}
      // A nested group stops the event, so this area must notice it lost the pointer to one.
      onDragOverCapture={(event) => {
        if (overSubgroup(event)) {
          setOver(false)
        }
      }}
      onDragLeave={(event) => {
        const next = event.relatedTarget
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          setOver(false)
        }
      }}
      onDrop={(event) => {
        if (overSubgroup(event)) {
          return
        }
        if (isTeamRoomDrag(event.dataTransfer)) {
          event.preventDefault()
          event.stopPropagation()
          setOver(false)
          const source = readTeamRoomDrop(event.dataTransfer)
          if (!source) {
            warnTeamLinkFailed()
            return
          }
          void placeTeamRoom(source.team, source.roomId, group).then((linked) => {
            if (linked && group) {
              foldSessionGroupRow(group.id, false)
            }
          })
          return
        }
        if (!sessionDropEffect(event.dataTransfer)) {
          return
        }
        event.preventDefault()
        event.stopPropagation()
        setOver(false)
        const dropped = readDroppedSessions(event.dataTransfer, sessions)
        if (!dropped) {
          toast.error(
            t('sessionGroups.onlyLocal', 'Only sessions on this computer can be grouped for now.')
          )
          return
        }
        const accepted = dropped.filter(accepts)
        if (accepted.length < dropped.length) {
          toast.error(
            t('sessionGroups.otherProject', 'A group takes only sessions of its own project.')
          )
        }
        if (accepted.length > 0) {
          void moveSessionsToGroup(group, accepted.map(rowPlacement)).then((moved) => {
            if (
              moved &&
              accepted.some(({ session }) => selectedHistorySessions().includes(session))
            ) {
              clearHistorySelection()
            }
          })
        }
      }}
      data-drop-group={group?.id ?? ''}
    >
      {children(over)}
    </div>
  )
}
