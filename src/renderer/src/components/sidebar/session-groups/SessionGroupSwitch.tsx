import { ListTree } from 'lucide-react'
import React, { useEffect } from 'react'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { isSecondaryAppWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { sessionGroupsAvailable, useSessionGroups } from '@/lib/session-group-client'
import { linkStartedSessions } from './session-group-launch'
import {
  groupSessionsByAgent,
  showSessionGroups,
  useSessionGroupView
} from './session-group-view-state'
import { SessionGroupDialogs } from './SessionGroupDialogs'
import { SessionGroupsView } from './SessionGroupsView'
import { useSessionNameCheck } from './use-session-name-check'

/** Puts the session groups beside the workspace list, which stays mounted and as it was. */
export function SessionGroupSwitch({
  visible,
  children
}: {
  visible: boolean
  children: (workspacesVisible: boolean) => React.ReactNode
}): React.JSX.Element {
  const hasProjects = useAppStoreKey('repos', (repos) => repos.length > 0)
  if (!hasProjects || !sessionGroupsAvailable() || isSecondaryAppWindow()) {
    return <>{children(visible)}</>
  }
  return <Switch visible={visible}>{children}</Switch>
}

function Switch({
  visible,
  children
}: React.ComponentProps<typeof SessionGroupSwitch>): React.JSX.Element {
  const t = useTranslate()
  const { shown, byAgent } = useSessionGroupView()
  const { state } = useSessionGroups()
  useEffect(() => linkStartedSessions(state.members), [state.members])
  useSessionNameCheck()
  return (
    <>
      {visible ? (
        <div className="flex shrink-0 items-center gap-1 px-2 pb-1.5">
          <ToggleGroup
            type="single"
            variant="segmented-card"
            size="xs"
            density="compact"
            value={shown ? 'groups' : 'workspaces'}
            onValueChange={(value) => {
              if (value) {
                showSessionGroups(value === 'groups')
              }
            }}
            aria-label={t('sessionGroups.viewSwitch', 'Project list view')}
          >
            <ToggleGroupItem value="workspaces" className="h-6">
              {t('sessionGroups.workspacesView', 'Workspaces')}
            </ToggleGroupItem>
            <ToggleGroupItem value="groups" className="h-6">
              {t('sessionGroups.groupsView', 'Session Groups')}
            </ToggleGroupItem>
          </ToggleGroup>
          {shown ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0">
                  <Toggle
                    variant="segmented"
                    size="icon-toolbar-compact"
                    pressed={byAgent}
                    onPressedChange={groupSessionsByAgent}
                    aria-label={t('sessionGroups.groupByAgent', 'Group by Agent')}
                  >
                    <ListTree className="size-3.5" />
                  </Toggle>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                {t('sessionGroups.groupByAgent', 'Group by Agent')}
              </TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      ) : null}
      <div className={cn('flex min-h-0 flex-1 flex-col', shown && 'hidden')}>
        {children(visible && !shown)}
      </div>
      {shown && visible ? <SessionGroupsView /> : null}
      <SessionGroupDialogs />
    </>
  )
}
