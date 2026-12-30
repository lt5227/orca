import { Trash2 } from 'lucide-react'
import React from 'react'
import { aiVaultSessionDeleteBlockedReason } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-session-deletability'
import { MenuItemBlockedReason } from '@/components/ui/menu-item-blocked-reason'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useBotForWorkspace } from '@/lib/bots/workspaces/bot-workspace'
import { orcaChatGroupDeleteReason } from '@/lib/agent-session/chat-deletion/orca-chat-delete'
import type { AiVaultSession } from '#shared/ai-vault/contracts/ai-vault-types'
import { isBotGroupMemberSession } from '#shared/bots/groups/bot-group'
import { SESSION_GROUP_MENU_PARTS, type SessionGroupMenuKind } from './session-group-menu-parts'

// Groups hold only this computer's sessions, which can always be asked to delete.
const THIS_COMPUTER = { label: '', deleteSupported: true }

/** Deletes a session as its history row would, under the same limits. */
export function SessionGroupDeleteItem({
  menuKind,
  session,
  onDelete
}: {
  menuKind: SessionGroupMenuKind
  session: AiVaultSession
  onDelete: (session: AiVaultSession) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { Item, Separator } = SESSION_GROUP_MENU_PARTS[menuKind]
  const chat = session.structuredSession
  const bot = useBotForWorkspace(chat?.workspaceId ?? null, session.executionHostId)
  const label =
    bot && chat && !isBotGroupMemberSession(chat.sessionId)
      ? bot.chatSessionId === chat.sessionId
        ? t('botTrash.clear', 'Clear Context')
        : t('botTrash.move', 'Move to Recycle Bin')
      : t('auto.components.right.sidebar.AiVaultSessionRow.delete', 'Delete')
  const reason = deleteBlockedReason(session, t)
  return (
    <>
      <Separator />
      <MenuItemBlockedReason
        reason={reason}
        label={label}
        side="right"
        render={(blocked) => (
          <Item
            variant="destructive"
            {...blocked}
            onSelect={reason ? undefined : () => onDelete(session)}
          >
            <Trash2 className="size-3.5" />
            {label}
          </Item>
        )}
      />
    </>
  )
}

function deleteBlockedReason(session: AiVaultSession, t: Translate): string | null {
  if (session.structuredSession) {
    return isBotGroupMemberSession(session.structuredSession.sessionId)
      ? orcaChatGroupDeleteReason(t)
      : null
  }
  return session.filePath
    ? aiVaultSessionDeleteBlockedReason(session, THIS_COMPUTER, t)
    : t(
        'sessionGroups.nothingToDelete',
        'This session has no history to delete yet. To take it off this list, remove it from the group.'
      )
}
