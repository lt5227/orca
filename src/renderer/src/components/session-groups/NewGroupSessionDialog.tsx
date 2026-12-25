import React, { useId, useState } from 'react'
import AgentCombobox from '@/components/agent/AgentCombobox'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'
import { useAgentsOfferedForLaunch } from '@/lib/agent-session/launch/inventory/host-chat-program-acquisition'
import { useDetectedAgents } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import { composerLaunchWorkspace } from '@/lib/workspace/creation/quick-workspace-agent-selection'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { pickTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import {
  SESSION_GROUP_NAME_MAX_LENGTH,
  type SessionGroup
} from '../../../../shared/session-groups/session-group-types'
import { startSessionInGroup, startSessionInNewWorkspace } from './session-group-launch'

const LOCAL_TARGET = { kind: 'local' } as const

type CodePlace = 'project' | 'workspace' | 'new-workspace'

export function NewGroupSessionDialog({
  group,
  onClose
}: {
  group: SessionGroup
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const nameId = useId()
  const [name, setName] = useState('')
  const [place, setPlace] = useState<CodePlace>('project')
  const [pickedAgent, setPickedAgent] = useState<TuiAgent | null>(null)
  const [pickedWorkspaceId, setPickedWorkspaceId] = useState<string | null>(null)
  const { agents, defaultAgent } = useStartableAgents(group.repoId)
  const repo = useRepoById(group.repoId)
  const sharesFolder = repo ? isFolderRepo(repo) : false
  const agent = pickedAgent ?? defaultAgent
  const workspaces = useAllWorktrees().filter(
    ({ repoId, isArchived, isBare }) => repoId === group.repoId && !isArchived && !isBare
  )
  const home = workspaces.find(({ isMainWorktree }) => isMainWorktree)
  const others = workspaces.filter(({ isMainWorktree }) => !isMainWorktree)
  const workspaceId =
    place === 'project' ? home?.id : (pickedWorkspaceId ?? others[0]?.id ?? undefined)
  const canSubmit = place === 'new-workspace' || (agent !== null && workspaceId !== undefined)

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (!canSubmit) {
      return
    }
    onClose()
    const alias = name.trim()
    if (place === 'new-workspace') {
      startSessionInNewWorkspace({ group, alias, agent, repoId: group.repoId })
    } else if (agent && workspaceId) {
      void startSessionInGroup({ group, alias, agent, worktreeId: workspaceId })
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md sm:max-w-md">
        <DialogHeader>
          <DialogTitle size="compact" className="wrap-anywhere">
            {t('sessionGroups.newSessionTitle', 'New Session in “{{name}}”', { name: group.name })}
          </DialogTitle>
          <DialogDescription size="compact">
            {t(
              'sessionGroups.newSessionDescription',
              'The session joins this group once it starts.'
            )}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-1">
            <Label htmlFor={nameId} variant="settings">
              {t('sessionGroups.sessionNameOptional', 'Session Name (Optional)')}
            </Label>
            <Input
              id={nameId}
              autoFocus
              value={name}
              maxLength={SESSION_GROUP_NAME_MAX_LENGTH}
              className="h-8"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label variant="settings">{t('sessionGroups.agent', 'Agent')}</Label>
            <AgentCombobox
              agents={agents}
              value={agent}
              onValueChange={setPickedAgent}
              triggerClassName="w-full"
            />
          </div>
          <div className="space-y-2">
            <Label variant="settings">{t('sessionGroups.codeLocation', 'Code Location')}</Label>
            <RadioGroup
              value={place}
              onValueChange={(value) => {
                if (value === 'project' || value === 'workspace' || value === 'new-workspace') {
                  setPlace(value)
                }
              }}
            >
              <PlaceOption
                value="project"
                disabled={!home}
                label={t('sessionGroups.projectFolder', 'Project folder')}
                detail={home?.path}
              />
              <PlaceOption
                value="workspace"
                disabled={others.length === 0}
                label={t('sessionGroups.existingWorkspace', 'Existing workspace')}
                detail={
                  others.length === 0
                    ? t('sessionGroups.noWorkspaces', 'This project has no other workspaces')
                    : undefined
                }
              />
              {place === 'workspace' && others.length > 0 ? (
                <Select value={workspaceId} onValueChange={setPickedWorkspaceId}>
                  <SelectTrigger size="xs" className="ml-6 w-[calc(100%-1.5rem)]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {others.map(({ id, displayName }) => (
                      <SelectItem key={id} value={id}>
                        {displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              <PlaceOption
                value="new-workspace"
                disabled={sharesFolder}
                label={t('sessionGroups.newWorkspace', 'New separate workspace')}
                detail={
                  sharesFolder
                    ? t(
                        'sessionGroups.newWorkspaceFolder',
                        'Workspaces of a folder project share its files. To separate code, add the Git repository itself as a project.'
                      )
                    : t(
                        'sessionGroups.newWorkspaceDetail',
                        'For code that overlaps with other sessions. The next step picks its branch.'
                      )
                }
              />
            </RadioGroup>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {t('sessionGroups.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={!canSubmit}>
              {place === 'new-workspace'
                ? t('sessionGroups.next', 'Next')
                : t('sessionGroups.create', 'Create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PlaceOption({
  value,
  label,
  detail,
  disabled = false
}: {
  value: CodePlace
  label: string
  detail?: string
  disabled?: boolean
}): React.JSX.Element {
  const id = useId()
  const detailId = `${id}-detail`
  return (
    <div className="flex items-start gap-2">
      <RadioGroupItem
        id={id}
        value={value}
        disabled={disabled}
        aria-describedby={detail ? detailId : undefined}
        className="mt-px"
      />
      <div className="min-w-0 space-y-0.5">
        <Label htmlFor={id} variant={disabled ? 'dialog-muted' : 'dialog'}>
          {label}
        </Label>
        {detail ? (
          <p id={detailId} className="text-2xs wrap-anywhere text-muted-foreground">
            {detail}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function useStartableAgents(repoId: string) {
  const settings = useAppStoreKey('settings')
  const repo = useRepoById(repoId)
  const { detectedIds } = useDetectedAgents(LOCAL_TARGET)
  const detected = detectedIds && new Set(detectedIds)
  const offered =
    useAgentsOfferedForLaunch(
      composerLaunchWorkspace({ repoId, selectedRepoIsGit: repo?.kind !== 'folder' }),
      detected
    ) ??
    detected ??
    new Set<TuiAgent>()
  return {
    agents: getAgentCatalog().filter(({ id }) => offered.has(id)),
    defaultAgent: pickTuiAgent(settings?.defaultTuiAgent, offered, settings?.disabledTuiAgents)
  }
}
