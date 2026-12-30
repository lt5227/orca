import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import { NewTeamChatDialog } from './NewTeamChatDialog'
import { NewGroupSessionDialog } from './NewGroupSessionDialog'
import { applySessionGroups } from '@/lib/session-group-client'
import {
  closeSessionGroupDialog,
  useHostedSessionGroupDialog,
  type SessionGroupDialog
} from './session-group-dialogs'
import { foldSessionGroupRow } from './session-group-view-state'
import { SessionGroupNameDialog } from '@/components/session-groups/SessionGroupNameDialog'
import { SessionRenameDialog } from './SessionRenameDialog'

export function SessionGroupDialogs(): React.JSX.Element | null {
  const t = useTranslate()
  const dialog = useHostedSessionGroupDialog()
  switch (dialog?.kind) {
    case undefined:
      return null
    case 'new-team-chat':
      return <NewTeamChatDialog group={dialog.group} onClose={closeSessionGroupDialog} />
    case 'new-session':
      return <NewGroupSessionDialog group={dialog.group} onClose={closeSessionGroupDialog} />
    case 'create-group':
      return (
        <SessionGroupNameDialog
          title={
            dialog.parent
              ? t('sessionGroups.newSubgroupTitle', 'New Subgroup in “{{name}}”', {
                  name: dialog.parent.name
                })
              : t('sessionGroups.newIteration', 'New Group')
          }
          description={
            dialog.sessions
              ? t('sessionGroups.createAndMove', 'The chosen sessions move into it.')
              : dialog.parent
                ? t('sessionGroups.subgroupHelp', 'Keeps related sessions of this group together.')
                : t('sessionGroups.iterationHelp', 'Keeps related sessions together.')
          }
          label={t('sessionGroups.name', 'Name')}
          placeholder={
            dialog.parent ? undefined : t('sessionGroups.iterationPlaceholder', 'e.g. Sprint 24')
          }
          initialName=""
          submitLabel={t('sessionGroups.create', 'Create')}
          onClose={closeSessionGroupDialog}
          onSubmit={(name) => createGroup(dialog, name)}
        />
      )
    case 'rename-group':
      return (
        <SessionGroupNameDialog
          title={t('sessionGroups.renameTitle', 'Rename “{{name}}”', { name: dialog.group.name })}
          description={t('sessionGroups.renameHelp', 'Its sessions stay where they are.')}
          label={t('sessionGroups.name', 'Name')}
          initialName={dialog.group.name}
          submitLabel={t('sessionGroups.save', 'Save')}
          onClose={closeSessionGroupDialog}
          onSubmit={async (name) =>
            (await applySessionGroups({ type: 'rename-group', groupId: dialog.group.id, name })) !==
            null
          }
        />
      )
    case 'rename-session':
      return <SessionRenameDialog {...dialog} onClose={closeSessionGroupDialog} />
  }
}

async function createGroup(
  { repoId, parent, sessions, onCreated }: Extract<SessionGroupDialog, { kind: 'create-group' }>,
  name: string
): Promise<boolean> {
  const id = createNonSecureContextUuid()
  const created = await applySessionGroups({
    type: 'create-group',
    group: { id, repoId, parentId: parent?.id ?? null, name }
  })
  if (!created) {
    return false
  }
  if (sessions && !(await applySessionGroups({ type: 'place', groupId: id, sessions }))) {
    return false
  }
  if (parent) {
    foldSessionGroupRow(parent.id, false)
  }
  onCreated?.(name)
  return true
}
