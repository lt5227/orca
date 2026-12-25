import { ANTIGRAVITY_DESKTOP_ORIGIN } from '../../../shared/agent-session/lifecycle/provider-handles/antigravity-session-origin'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { antigravityDesktopSharingOn } from './desktop-sharing-switch'
import { antigravityDesktopHold, noteOrcaWroteDesktopConversation } from './desktop-hold'
import { isAntigravityDesktopConversation } from './desktop-store'

/** The `--app-data-dir` for a chat on a desktop conversation: the app's own store, so both keep one
 *  copy and nothing is moved. Undefined for every other chat; throws while Orca may not write it. */
export async function antigravityDesktopLaunchDir(input: {
  geminiDir: string
  conversationId: string | undefined
  ownStores: readonly string[]
  /** This chat signs in with a key, which agy would save into the desktop app's settings. */
  overridesLogin: boolean
}): Promise<string | undefined> {
  const { geminiDir, conversationId, ownStores } = input
  if (
    !conversationId ||
    !(await isAntigravityDesktopConversation({ geminiDir, conversationId, ownStores }))
  ) {
    return undefined
  }
  if (!antigravityDesktopSharingOn() || input.overridesLogin) {
    throw new AgentSessionPreSpawnError(
      new Error('this conversation belongs to the Antigravity app, which this chat does not share'),
      { reason: 'launchPreparationFailed' }
    )
  }
  const hold = await antigravityDesktopHold(geminiDir, conversationId)
  if (hold) {
    throw new AgentSessionPreSpawnError(
      new Error(`the Antigravity app still holds this conversation (${hold})`),
      { reason: 'conversationOpenElsewhere' }
    )
  }
  noteOrcaWroteDesktopConversation(conversationId)
  return ANTIGRAVITY_DESKTOP_ORIGIN
}
