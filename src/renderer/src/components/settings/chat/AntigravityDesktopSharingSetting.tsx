import type { ComponentProps } from 'react'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getChatBehaviorEntriesByKey } from './chat-behavior-search'
import { NativeChatHostSwitchSetting } from './NativeChatHostSwitchSetting'

/** The chat's host opens the Antigravity app's conversations, so the switch is that host's. */
export function AntigravityDesktopSharingSetting({
  settings,
  hostScope,
  forceVisible
}: Pick<ComponentProps<typeof NativeChatHostSwitchSetting>, 'settings' | 'hostScope'> & {
  forceVisible?: boolean
}): React.JSX.Element {
  const entry = getChatBehaviorEntriesByKey().antigravityDesktopSharing
  return (
    <SearchableSetting
      {...entry}
      id={entry.targetSectionId}
      forceVisible={forceVisible}
      className="max-w-none"
    >
      <NativeChatHostSwitchSetting
        settings={settings}
        hostScope={hostScope}
        settingKey="antigravityDesktopSharing"
        label={entry.title}
        description={entry.description}
        ariaLabel={entry.title}
      />
    </SearchableSetting>
  )
}
