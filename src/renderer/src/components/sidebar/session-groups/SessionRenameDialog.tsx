import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { agentLabel } from '#shared/ai-vault/session-display/ai-vault-session-filters'
import {
  agentMustRunToRename,
  agentRenamesShow,
  agentTakesSessionNames,
  chatAgentTakesNames,
  nameGivenInOrca
} from '#shared/session-groups/session-names'
import { agentMissedName, renameSession, type SessionToRename } from './session-group-rename'
import { SessionGroupNameDialog } from '@/components/session-groups/SessionGroupNameDialog'

export function SessionRenameDialog({
  row,
  name: shown,
  onClose
}: {
  row: SessionToRename
  name: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { session, member } = row
  const agent = agentLabel(session.agent)
  const values = { agent }
  // Only a name kept beside the agent's own title leaves something to go back to.
  const agentTakes = (session.structuredSession ? chatAgentTakesNames : agentTakesSessionNames)(
    session.agent
  )
  const resettable =
    !session.structuredSession && nameGivenInOrca(member, session.title) !== undefined
  return (
    <SessionGroupNameDialog
      title={t('sessionGroups.renameSessionTitle', 'Rename Session')}
      description={
        agentTakes
          ? agentMustRunToRename(session.agent)
            ? t(
                'sessionGroups.renameHelpRunning',
                'The session is renamed in {{agent}} too, if {{agent}} is running.',
                values
              )
            : t('sessionGroups.renameHelpBoth', 'The session is renamed in {{agent}} too.', values)
          : agentRenamesShow(session.agent)
            ? t(
                'sessionGroups.renameHelpOneWay',
                '{{agent}} can’t take names from Orca, so this one shows only here, until you rename the session in {{agent}}.',
                values
              )
            : t(
                'sessionGroups.renameHelpOrca',
                '{{agent}} can’t take names from Orca, so this one shows only here.',
                values
              )
      }
      label={t('sessionGroups.sessionName', 'Session Name')}
      placeholder={session.title}
      initialName={shown}
      submitLabel={t('sessionGroups.save', 'Save')}
      allowEmpty={resettable}
      onClose={onClose}
      onSubmit={async (name) =>
        (name === shown && !agentMissedName(session)) || (await renameSession(row, name))
      }
    />
  )
}
