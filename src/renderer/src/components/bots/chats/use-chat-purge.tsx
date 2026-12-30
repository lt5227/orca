import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { pinBotChatHost } from '@/lib/bot-chat-recycle'
import { refreshBotHostGroups } from '@/lib/bot-group-list'
import { refreshBotHost } from '@/lib/bot-host-refresh'
import { callBotRpc, type BotRef } from '@/lib/bot-hosts'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'

export type BinEntry = { id: string; label: string; detail?: string; trashedAt: number }
export type ChatBin = {
  owner: BotRef & { name: string }
  scope: 'team' | 'bot'
  chats: BinEntry[]
}

export function useChatPurge({ owner, scope, chats }: ChatBin) {
  const t = useTranslate()
  const confirm = useConfirmationDialog()

  return async (single?: BinEntry): Promise<void> => {
    const selected = single ? [single] : chats
    if (!selected.length) {
      return
    }
    const pin = pinBotChatHost(owner)
    const unavailable = t('botTrash.unavailable', 'This chat cannot be changed right now.')
    if (!pin) {
      toast.error(unavailable)
      return
    }
    const selection = selected.map(({ id, trashedAt }) => ({ id, trashedAt }))
    const accepted = await confirm({
      title: single
        ? t('botTrash.purgeTitle', 'Permanently delete “{{name}}”?', { name: single.label })
        : t('botTrash.emptyTitle', 'Empty the Recycle Bin? Chats to delete: {{total}}', {
            total: selection.length
          }),
      subtitle: owner.name,
      description: t(
        'botTrash.purgeHint',
        'Orca will permanently delete the selected chat history and group links. This cannot be undone. External tools keep their own records.'
      ),
      details: single ? (
        single.detail
      ) : (
        <ul className="scrollbar-sleek max-h-40 overflow-y-auto text-xs">
          {selected.map((chat) => (
            <li key={chat.id} className="break-words py-0.5">
              {chat.label}
              {chat.detail && <span className="text-muted-foreground"> · {chat.detail}</span>}
            </li>
          ))}
        </ul>
      ),
      confirmLabel: single
        ? t('botTrash.purge', 'Delete Permanently')
        : t('botTrash.emptyConfirm', 'Empty Recycle Bin'),
      confirmVariant: 'destructive',
      initialFocus: 'cancel',
      ignoresOpeningGesture: true
    })
    if (!accepted) {
      return
    }
    const result = await callBotRpc(
      owner,
      'bots.chats.purge',
      { scope, ownerId: owner.id, selection },
      pin
    )
    const refresh = scope === 'team' ? refreshBotHostGroups : refreshBotHost
    const refreshed = await refresh(owner.hostId).then(
      () => true,
      () => false
    )
    if (
      result.deleted.length &&
      (result.outcome !== 'ok' || result.deleted.length !== selection.length)
    ) {
      toast.warning(
        t(
          'botTrash.incomplete',
          'Deletion started for {{total}} chats. Retry permanent deletion for the remaining entries in the Recycle Bin to finish.',
          { total: result.deleted.length }
        )
      )
    } else if (result.deleted.length && (!refreshed || result.linksPending)) {
      toast.warning(
        t(
          'botTrash.pending',
          'Deleted in Orca: {{total}}. Some entries may still be listed. Refresh and check the Recycle Bin and groups.',
          { total: result.deleted.length }
        )
      )
    } else if (result.outcome === 'busy') {
      toast.error(
        t('botTrash.busy', 'This chat has active or pending work. Finish it before trying again.')
      )
    } else if (result.outcome === 'changed') {
      toast.error(t('botTrash.changed', 'The Recycle Bin changed. Review the list and try again.'))
    } else if (result.outcome !== 'ok' || !result.deleted.length) {
      toast.error(unavailable)
    } else {
      toast.success(
        t('botTrash.purged', 'Chats permanently deleted: {{total}}', {
          total: result.deleted.length
        })
      )
    }
  }
}
