import { toast } from 'sonner'
import type { BotGroup, BotRoomGroupAction } from '#shared/bots/groups/bot-group'
import { useChatRecyclePrompt } from '@/lib/bot-chat-recycle'
import { refreshBotHostGroups } from '@/lib/bot-group-list'
import { callBotRpc } from '@/lib/bot-hosts'
import { botErrorMessage } from '../core/bot-presentation'

type RoomAction = Extract<
  BotRoomGroupAction,
  { kind: 'trash-thread' | 'restore-thread' | 'clear-context' }
>

export function useTeamRoomRecycle() {
  const prompt = useChatRecyclePrompt('team')
  async function change(group: BotGroup, action: RoomAction, title: string): Promise<boolean> {
    try {
      const verb =
        action.kind === 'clear-context'
          ? 'clear'
          : action.kind === 'trash-thread'
            ? 'trash'
            : 'restore'
      const approved = await prompt(group, verb, title)
      if (!approved) {
        return false
      }
      await callBotRpc(group, 'bots.groups.organize', { groupId: group.id, action }, approved.pin)
      await refreshBotHostGroups(group.hostId)
      toast.success(approved.success)
      return true
    } catch (error) {
      toast.error(botErrorMessage(error))
      return false
    }
  }

  return {
    recycle: (group: BotGroup, roomId: string, title: string) =>
      change(
        group,
        group.id === roomId
          ? { kind: 'clear-context', revision: group.revision }
          : { kind: 'trash-thread', threadId: roomId },
        title
      ),
    restore: (group: BotGroup, threadId: string) =>
      change(group, { kind: 'restore-thread', threadId }, '')
  }
}
