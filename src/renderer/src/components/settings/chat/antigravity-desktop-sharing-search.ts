import { translate } from '@/i18n/i18n'
import { searchKeywords } from '../search/settings-search-keywords'

export function getAntigravityDesktopSharingEntry() {
  return {
    targetSectionId: 'chat-antigravity-desktop-sharing',
    title: translate(
      'components.settings.nativeChat.antigravityDesktopSharingTitle',
      'Continue Antigravity app conversations'
    ),
    description: translate(
      'components.settings.nativeChat.antigravityDesktopSharingCopy',
      "On a Mac, open the Antigravity app's conversations from Session History as chats, continue them in place, and list new ones as the app saves them. When off, they continue only as a copy in a terminal."
    ),
    keywords: searchKeywords([
      ['components.settings.nativeChat.antigravityDesktopSharingSearchDesktop', 'desktop'],
      ['components.settings.nativeChat.antigravityDesktopSharingSearchSync', 'sync']
    ])
  }
}
