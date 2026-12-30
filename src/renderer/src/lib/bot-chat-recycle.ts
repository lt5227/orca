import { useCallback } from 'react'
import { toast } from 'sonner'
import type { Bot } from '#shared/bot-types'
import { pairingEnvironmentId } from '#shared/remote-runtime/relay/relayed-wsl-host-id'
import { useTranslate } from '@/i18n/use-translate'
import {
  getRuntimeEnvironmentRevision,
  type IntegrationHostWritePin
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { useConfirmationDialog } from './confirmation/confirmation-dialog-context'
import { botTarget, callBotRpc, type BotOnHost } from './bot-hosts'
import { refreshBotHost } from './bot-host-refresh'

type BotChatAction = 'trash' | 'restore' | 'clear'

export function pinBotChatHost(
  host: BotOnHost,
  listedRevision?: number
): IntegrationHostWritePin | null {
  // Capture the pairing before a confirmation can outlive it.
  const target = botTarget(host)
  const revision =
    target.kind === 'environment'
      ? getRuntimeEnvironmentRevision(pairingEnvironmentId(target.environmentId))
      : undefined
  if (
    target.kind === 'environment' &&
    (revision === undefined || (listedRevision !== undefined && revision !== listedRevision))
  ) {
    return null
  }
  return { expectedEnvironmentPairingRevision: revision }
}

export function useChatRecyclePrompt(scope: 'bot' | 'team') {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  return useCallback(
    async (
      host: BotOnHost,
      action: BotChatAction,
      name: string,
      listedRevision?: number
    ): Promise<{ pin: IntegrationHostWritePin; success: string } | null> => {
      const pin = pinBotChatHost(host, listedRevision)
      if (!pin) {
        toast.error(t('botTrash.unavailable', 'This chat cannot be changed right now.'))
        return null
      }
      if (action === 'restore') {
        return { pin, success: t('botTrash.restored', 'Chat restored') }
      }
      const clear = action === 'clear'
      const approved = await confirm({
        title: clear
          ? t('botTrash.clearTitle', 'Clear context for “{{name}}”?', { name })
          : t('botTrash.moveTitle', 'Move “{{name}}” to the Recycle Bin?', { name }),
        description: !clear
          ? t(
              'botTrash.moveHint',
              'You can restore this chat and its group links from the Recycle Bin.'
            )
          : scope === 'team'
            ? t(
                'botTrash.teamClearHint',
                'Team members will start fresh on the next message. Chat history and groups are kept.'
              )
            : t(
                'botTrash.clearHint',
                'The bot will start a new Home Chat. The previous chat stays in history.'
              ),
        confirmLabel: clear
          ? t('botTrash.clear', 'Clear Context')
          : t('botTrash.move', 'Move to Recycle Bin'),
        confirmVariant: 'destructive'
      })
      if (!approved) {
        return null
      }
      return {
        pin,
        success: clear
          ? t('botTrash.cleared', 'Context cleared')
          : t('botTrash.moved', 'Chat moved to the Recycle Bin')
      }
    },
    [confirm, scope, t]
  )
}

export function useBotChatRecycle() {
  const t = useTranslate()
  const prompt = useChatRecyclePrompt('bot')
  return useCallback(
    async (
      bot: Bot,
      chatId: string,
      action: BotChatAction,
      name?: string,
      listedRevision?: number
    ): Promise<boolean> => {
      const unavailable = t('botTrash.unavailable', 'This chat cannot be changed right now.')
      try {
        const title = name || (action === 'clear' ? bot.name : t('bots.chats.untitled', 'New chat'))
        const approved = await prompt(bot, action, title, listedRevision)
        if (!approved) {
          return false
        }
        const result = await callBotRpc(
          bot,
          'bots.chats.recycle',
          { botId: bot.id, chatId, action },
          approved.pin
        )
        if (result.outcome !== 'ok') {
          toast.error(
            result.outcome === 'busy'
              ? t(
                  'botTrash.busy',
                  'This chat has active or pending work. Finish it before trying again.'
                )
              : unavailable
          )
          return false
        }
        await refreshBotHost(bot.hostId)
        toast.success(approved.success)
        return true
      } catch {
        toast.error(unavailable)
        return false
      }
    },
    [prompt, t]
  )
}
