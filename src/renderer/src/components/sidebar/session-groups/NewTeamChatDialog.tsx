import React, { useId, useState } from 'react'
import { toast } from 'sonner'
import { SessionGroupNameDialog } from '@/components/session-groups/SessionGroupNameDialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { BotGroupRoomUnavailableError, startBotGroupThread } from '@/lib/bot-group-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { placeTeamRoom, teamTargetAvailable } from '@/lib/team-room-projects'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import type { SessionGroup } from '#shared/session-groups/session-group-types'
import { foldSessionGroupRow } from './session-group-view-state'

export function NewTeamChatDialog({
  group,
  onClose
}: {
  group: SessionGroup
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const repo = useRepoById(group.repoId)
  const teams = useBotGroups().filter((team) => team.hostId === LOCAL_EXECUTION_HOST_ID)
  const [picked, setPicked] = useState<string>()
  const team = picked ? teams.find((entry) => entry.id === picked) : teams[0]
  const hint = t(
    'sessionGroups.teamProjectHint',
    'The team will see the project name and local path when replying.'
  )
  const create = async (title: string): Promise<boolean> => {
    if (!team || !repo || !teamTargetAvailable(group)) {
      toast.error(t('sessionGroups.saveFailed', 'Could not save the session groups.'))
      return false
    }
    let created = false
    try {
      await startBotGroupThread(
        team,
        async (saved, roomId) => {
          created = true
          if (await placeTeamRoom(saved, roomId, group)) {
            foldSessionGroupRow(group.id, false)
          }
        },
        undefined,
        { title }
      )
      return true
    } catch (error) {
      if (!(error instanceof BotGroupRoomUnavailableError && error.userNotified)) {
        toast.error(
          error instanceof Error
            ? error.message
            : t('sessionGroups.teamUnavailable', 'Team chat unavailable')
        )
      }
      // Don't offer a second creation if only the navigation failed.
      return created
    }
  }
  return (
    <SessionGroupNameDialog
      title={t('sessionGroups.newTeamChat', 'New Team Chat')}
      description={
        team
          ? [repo?.displayName, group.name].join(' / ')
          : t('sessionGroups.noLocalTeams', 'Create a bot group on this computer first.')
      }
      label={t('sessionGroups.sessionName', 'Session Name')}
      submitLabel={t('sessionGroups.create', 'Create')}
      initialName=""
      disabled={!team || !repo}
      onClose={onClose}
      onSubmit={create}
    >
      {teams.length > 0 && (
        <div className="space-y-1">
          <Label htmlFor={id} variant="settings">
            {t('sessionGroups.team', 'Team')}
          </Label>
          <Select value={team?.id ?? ''} onValueChange={setPicked}>
            <SelectTrigger id={id} size="xs" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {teams.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {entry.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
      )}
    </SessionGroupNameDialog>
  )
}
