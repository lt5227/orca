// Antigravity's desktop app keeps its conversations beside agy's, in a store agy refuses to open
// unless it is started on it.

import { dirname, join } from 'node:path'
import { ANTIGRAVITY_DESKTOP_ORIGIN } from '../../../shared/agent-session/lifecycle/provider-handles/antigravity-session-origin'
import { hasCommittedAntigravityConversationDb } from '../sessions/antigravity-session-slot-lookup'
import { isSafeAntigravityConversationId } from '../transcripts/antigravity-brain-paths'
import { antigravityDesktopSharingOn } from './desktop-sharing-switch'

export const antigravityDesktopStore = (geminiDir: string): string =>
  join(geminiDir, ANTIGRAVITY_DESKTOP_ORIGIN)

/** The desktop app's store as one more place to read a transcript from, while sharing is on. */
export const sharedAntigravityDesktopStores = (geminiDir: string): string[] =>
  antigravityDesktopSharingOn() ? [antigravityDesktopStore(geminiDir)] : []

/** The same, from agy's own store, which every other lookup is given. */
export const antigravityDesktopStoresBeside = (agyStore: string): string[] =>
  sharedAntigravityDesktopStores(dirname(agyStore))

export const antigravityDesktopTranscriptLogs = (geminiDir: string, conversationId: string) =>
  join(antigravityDesktopStore(geminiDir), 'brain', conversationId, '.system_generated', 'logs')

/** Where a fork of a chat on a desktop conversation copies it from. */
export async function antigravityDesktopCopySource(input: {
  geminiDir: string
  conversationId: string
  ownStores: readonly string[]
}): Promise<string | null> {
  return antigravityDesktopSharingOn() && (await isAntigravityDesktopConversation(input))
    ? antigravityDesktopStore(input.geminiDir)
    : null
}

/** Whether only the desktop app holds this conversation; a copy in `ownStores` is Orca's or agy's. */
export async function isAntigravityDesktopConversation(input: {
  geminiDir: string
  conversationId: string
  ownStores: readonly string[]
}): Promise<boolean> {
  const { geminiDir, conversationId, ownStores } = input
  if (
    !isSafeAntigravityConversationId(conversationId) ||
    !(await hasCommittedAntigravityConversationDb(
      antigravityDesktopStore(geminiDir),
      conversationId
    ))
  ) {
    return false
  }
  const owned = await Promise.all(
    ownStores.map((store) => hasCommittedAntigravityConversationDb(store, conversationId))
  )
  return !owned.includes(true)
}
