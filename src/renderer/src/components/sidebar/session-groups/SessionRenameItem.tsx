import { PencilLine } from 'lucide-react'
import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { openSessionGroupDialog } from './session-group-dialogs'
import { SESSION_GROUP_MENU_PARTS, type SessionGroupMenuKind } from './session-group-menu-parts'
import type { SessionToRename } from './session-group-rename'
import { useSessionRowName } from './use-session-row-name'

export function SessionRenameItem({
  menuKind,
  row
}: {
  menuKind: SessionGroupMenuKind
  row: SessionToRename
}): React.JSX.Element {
  const t = useTranslate()
  const name = useSessionRowName(row)
  const { Item } = SESSION_GROUP_MENU_PARTS[menuKind]
  return (
    <Item onSelect={() => openSessionGroupDialog({ kind: 'rename-session', row, name })}>
      <PencilLine className="size-3.5" />
      {t('sessionGroups.renameSession', 'Rename Session…')}
    </Item>
  )
}
