import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

/** The second key only lets the runtime's narrower settings type match. */
type SharingSettings = Pick<
  GlobalSettings,
  'antigravityDesktopSharing' | 'nativeChatIdleCompaction'
>

let readSettings: (() => SharingSettings) | null = null

/** Installed with the chat host; read at each use, so the setting applies without a restart. */
export function installAntigravityDesktopSharing(read: () => SharingSettings): void {
  readSettings = read
}

// macOS only: elsewhere Orca can't yet tell whether the desktop app has a conversation open.
export function antigravityDesktopSharingOn(platform: NodeJS.Platform = process.platform): boolean {
  return (
    platform === 'darwin' &&
    readSettings !== null &&
    readSettings().antigravityDesktopSharing !== false
  )
}
