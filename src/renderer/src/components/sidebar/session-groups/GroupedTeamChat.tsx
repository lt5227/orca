import {
  CircleCheck,
  Eraser,
  FolderOutput,
  PencilLine,
  RotateCcw,
  Trash2,
  Users
} from 'lucide-react'
import React, { useState } from 'react'
import { toast } from 'sonner'
import { useTeamRoomRecycle } from '@/components/bots/groups/use-team-room-recycle'
import { SessionGroupNameDialog } from '@/components/session-groups/SessionGroupNameDialog'
import { useTranslate } from '@/i18n/use-translate'
import { BotGroupRoomUnavailableError, openBotGroup } from '@/lib/bot-group-catalog'
import { refreshBotHostGroups } from '@/lib/bot-group-list'
import { callBotGroupRpc } from '@/lib/bot-group-rpc'
import { applySessionGroups } from '@/lib/session-group-client'
import { endTeamRoomDrag, startTeamRoomDrag, type ProjectTeamRoom } from '@/lib/team-room-projects'
import type { SessionGroupMember } from '#shared/session-groups/session-group-types'
import { SESSION_GROUP_MENU_PARTS, type SessionGroupMenuKind } from './session-group-menu-parts'
import { SessionGroupRowShell } from './SessionGroupRowShell'

export function GroupedTeamChat({
  member,
  room,
  current,
  depth
}: {
  member: SessionGroupMember
  room?: ProjectTeamRoom
  current: boolean
  depth: number
}): React.JSX.Element {
  const t = useTranslate()
  const { recycle } = useTeamRoomRecycle()
  const [renaming, setRenaming] = useState(false)
  const unavailable = t('sessionGroups.teamUnavailable', 'Team chat unavailable')
  const label = room?.title ?? unavailable
  const completed = !!member.completedAt
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    try {
      await action()
      return true
    } catch (error) {
      if (!(error instanceof BotGroupRoomUnavailableError && error.userNotified)) {
        toast.error(error instanceof Error ? error.message : unavailable)
      }
      return false
    }
  }
  const menu = (kind: SessionGroupMenuKind) => {
    const { Item, Separator } = SESSION_GROUP_MENU_PARTS[kind]
    return (
      <>
        {room && room.roomId !== room.team.id && (
          <Item onSelect={() => setRenaming(true)}>
            <PencilLine className="size-3.5" />
            {t('sessionGroups.rename', 'Rename…')}
          </Item>
        )}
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
        <Separator />
        <Item
          onSelect={() =>
            void applySessionGroups({
              type: 'place',
              groupId: null,
              sessions: [{ id: member.id, agent: member.agent, sessionId: member.sessionId }]
            })
          }
        >
          <FolderOutput className="size-3.5" />
          {t('sessionGroups.unlinkTeamChat', 'Remove from Project Group')}
        </Item>
        {room && (
          <Item variant="destructive" onSelect={() => void recycle(room.team, room.roomId, label)}>
            {room.roomId === room.team.id ? (
              <Eraser className="size-3.5" />
            ) : (
              <Trash2 className="size-3.5" />
            )}
            {room.roomId === room.team.id
              ? t('botTrash.clear', 'Clear Context')
              : t('botTrash.move', 'Move to Recycle Bin')}
          </Item>
        )}
      </>
    )
  }
  return (
    <>
      <SessionGroupRowShell
        depth={depth}
        leading={<Users className="size-3.5 shrink-0 text-muted-foreground" />}
        label={label}
        title={room ? `${room.team.name} · ${label}` : label}
        current={current}
        muted={!room || completed}
        trailing={
          room && room.team.id !== room.roomId ? (
            <span className="max-w-20 truncate">{room.team.name}</span>
          ) : (
            t('sessionGroups.team', 'Team')
          )
        }
        menu={{ label: t('sessionGroups.sessionActions', 'Session actions'), items: menu }}
        draggable={!!room}
        onDragStart={(event) => {
          event.stopPropagation()
          if (room) {
            startTeamRoomDrag(event.dataTransfer, room.team, room.roomId)
          }
        }}
        onDragEnd={endTeamRoomDrag}
        onClick={() => {
          if (room) {
            void run(() => openBotGroup(room.team, room.roomId))
          } else {
            toast.error(unavailable)
          }
        }}
      />
      {renaming && room && (
        <SessionGroupNameDialog
          title={t('sessionGroups.renameSessionTitle', 'Rename Session')}
          description={room.team.name}
          label={t('sessionGroups.sessionName', 'Session Name')}
          initialName={label}
          submitLabel={t('sessionGroups.save', 'Save')}
          onClose={() => setRenaming(false)}
          onSubmit={(title) =>
            run(async () => {
              await callBotGroupRpc(room.team, 'bots.groups.renameThread', {
                groupId: room.team.id,
                threadId: room.roomId,
                title
              })
              await refreshBotHostGroups(room.team.hostId)
            })
          }
        />
      )}
    </>
  )
}
