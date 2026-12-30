import { useState } from 'react'
import { toast } from 'sonner'
import type { BotGroup, BotRoomGroup, BotRoomGroupAction } from '#shared/bots/groups/bot-group'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import {
  BotGroupRoomUnavailableError,
  openBotGroup,
  startBotGroupThread
} from '@/lib/bot-group-catalog'
import { refreshBotHostGroups } from '@/lib/bot-group-list'
import { callBotGroupRpc } from '@/lib/bot-group-rpc'
import { HOSTS_BEFORE, isMethodMissing } from '#shared/older-versions/hosts-before'
import { botErrorMessage } from '../core/bot-presentation'
import type { TeamRoom } from './team-room-tree'

type NamePrompt = {
  title: string
  description: string
  label: string
  initialName: string
  submitLabel: string
  onSubmit: (name: string) => Promise<boolean>
}

export function useTeamRoomActions(group: BotGroup, reveal: (folder?: BotRoomGroup) => void) {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [prompt, setPrompt] = useState<NamePrompt | null>(null)

  const run = async (operation: () => Promise<unknown>): Promise<boolean> => {
    try {
      await operation()
      return true
    } catch (error) {
      if (error instanceof BotGroupRoomUnavailableError) {
        if (!error.userNotified) {
          toast.error(error.message)
        }
      } else if (isMethodMissing(error, HOSTS_BEFORE.v1_4_327)) {
        toast.error(
          t(
            'bots.groups.organizeNeedsUpdate',
            'Update Orca on the computer hosting this group to organize its chats.'
          )
        )
      } else {
        toast.error(botErrorMessage(error))
      }
      return false
    }
  }

  const organize = (action: BotRoomGroupAction) =>
    run(async () => {
      const { group: saved } = await callBotGroupRpc(group, 'bots.groups.organize', {
        groupId: group.id,
        action
      })
      await refreshBotHostGroups(group.hostId)
      if (action.kind === 'move' || action.kind === 'create') {
        const id = action.kind === 'move' ? action.targetId : action.parentId
        reveal(saved.roomGroups?.find((entry) => entry.id === id))
      }
    })

  function create(parent?: BotRoomGroup): void {
    setPrompt({
      title: parent
        ? t('sessionGroups.newSubgroupTitle', 'New Subgroup in “{{name}}”', { name: parent.name })
        : t('sessionGroups.newIteration', 'New Group'),
      description: t('sessionGroups.iterationHelp', 'Keeps related sessions together.'),
      label: t('sessionGroups.name', 'Name'),
      initialName: '',
      submitLabel: t('sessionGroups.create', 'Create'),
      onSubmit: (name) => organize({ kind: 'create', parentId: parent?.id, name })
    })
  }

  function rename(folder: BotRoomGroup): void {
    setPrompt({
      title: t('sessionGroups.renameTitle', 'Rename “{{name}}”', { name: folder.name }),
      description: t('sessionGroups.renameHelp', 'Its sessions stay where they are.'),
      label: t('sessionGroups.name', 'Name'),
      initialName: folder.name,
      submitLabel: t('sessionGroups.save', 'Save'),
      onSubmit: (name) => organize({ kind: 'rename', id: folder.id, name })
    })
  }

  function renameRoom(room: TeamRoom): void {
    setPrompt({
      title: t('sessionGroups.renameSessionTitle', 'Rename Session'),
      description: group.name,
      label: t('sessionGroups.sessionName', 'Session Name'),
      initialName: room.label,
      submitLabel: t('sessionGroups.save', 'Save'),
      onSubmit: (title) =>
        run(async () => {
          await callBotGroupRpc(group, 'bots.groups.renameThread', {
            groupId: group.id,
            threadId: room.id,
            title
          })
          await refreshBotHostGroups(group.hostId)
        })
    })
  }

  function start(folder?: BotRoomGroup): void {
    setPrompt({
      title: folder
        ? t('sessionGroups.newSessionTitle', 'New Session in “{{name}}”', { name: folder.name })
        : t('sessionGroups.newSession', 'New Session'),
      description: t('bots.groups.newThread', 'New thread in {{name}}', { name: group.name }),
      label: t('sessionGroups.sessionName', 'Session Name'),
      initialName: '',
      submitLabel: t('sessionGroups.create', 'Create'),
      onSubmit: (title) =>
        run(async () => {
          await startBotGroupThread(group, undefined, undefined, { roomGroupId: folder?.id, title })
          reveal(folder)
        })
    })
  }

  async function dissolve(folder: BotRoomGroup): Promise<void> {
    if (
      await confirm({
        title: t('sessionGroups.dissolveTitle', 'Dissolve “{{name}}”?', { name: folder.name }),
        description: t(
          'bots.groups.dissolveRoomGroup',
          'All chats here and in subgroups move to Ungrouped. Chat history is kept.'
        ),
        confirmLabel: t('sessionGroups.dissolve', 'Dissolve'),
        confirmVariant: 'destructive'
      })
    ) {
      await organize({ kind: 'delete', id: folder.id })
    }
  }

  return {
    prompt,
    close: () => setPrompt(null),
    create,
    rename,
    start,
    renameRoom,
    dissolve,
    open: (room: TeamRoom) => run(() => openBotGroup(group, room.id)),
    move: (roomId: string, targetId?: string) => organize({ kind: 'move', roomId, targetId }),
    archive: (folder: BotRoomGroup) =>
      organize({ kind: 'archive', id: folder.id, archived: folder.archivedAt === undefined })
  }
}
