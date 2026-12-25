// A chat can continue a conversation Antigravity's desktop app owns, in the app's own store.

export const ANTIGRAVITY_DESKTOP_SYNC_METHOD = 'antigravityDesktop.sync'

/** Why Orca must not write a desktop conversation now: the app has it open, is still answering in
 *  it, or the setting that shares conversations is off. */
export type AntigravityDesktopHold = 'open' | 'answering' | 'off'

export type AntigravityDesktopSyncResult = {
  enabled: boolean
  /** Changes whenever the app's saved conversations did. */
  listRevision: number
  /** Only for a chat that continues a desktop conversation. */
  chat?: { hold: AntigravityDesktopHold | null; appRunning: boolean }
}
