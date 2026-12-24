import { isKnownHarnessInjectedUserTurnText } from '../../../agent-session/journal/harness-injected-user-turns'
import { isTextBlock, type NativeChatBlock, type NativeChatMessage } from '../../native-chat-types'
import { isNativeChatOrcaCard } from '../../native-chat-orca-card'
import { isNativeChatProviderTurnStart } from '../turns/native-chat-provider-turn-start'

function messageText(message: NativeChatMessage): string {
  return message.blocks
    .filter(isTextBlock)
    .map((block) => block.text)
    .join('')
    .trim()
}

// The closing tag may be gone: the journal caps long text.
function isReminderBlock(block: NativeChatBlock): boolean {
  return isTextBlock(block) && block.text.trimStart().startsWith('<system-reminder>')
}

// Rows are reused by identity, so a stripped message must stay the same object.
const strippedPrompts = new WeakMap<NativeChatMessage, NativeChatMessage>()

/** The Claude desktop app sends its own reminder as a block beside what the user typed. */
export function withoutReminderBlocks(message: NativeChatMessage): NativeChatMessage {
  if (
    message.role !== 'user' ||
    !message.blocks.some(isReminderBlock) ||
    message.blocks.some((block) => block.type === 'tool-call' || block.type === 'tool-result')
  ) {
    return message
  }
  const held = strippedPrompts.get(message)
  if (held) {
    return held
  }
  const blocks = message.blocks.filter((block) => !isReminderBlock(block))
  // Nothing but reminders stays whole, so it still reads as noise.
  const typed = blocks.some((block) => !isTextBlock(block) || block.text.trim())
  const stripped = typed ? { ...message, blocks } : message
  strippedPrompts.set(message, stripped)
  return stripped
}

/** Harness-injected user/system turns are transport machinery, not conversation. */
export function isNoiseMessage(message: NativeChatMessage): boolean {
  if (isNativeChatOrcaCard(message) || isNativeChatProviderTurnStart(message)) {
    return false
  }
  if (message.role !== 'user' && message.role !== 'system') {
    return false
  }
  if (message.blocks.some((block) => block.type === 'tool-call' || block.type === 'tool-result')) {
    return false
  }
  return isKnownHarnessInjectedUserTurnText(messageText(withoutReminderBlocks(message)))
}

export function stripNoiseMessages(messages: readonly NativeChatMessage[]): NativeChatMessage[] {
  // Keep restart sends as turn boundaries through folding. Only their status draws.
  return messages
    .filter((message) => !message.restartContinuation && !isNoiseMessage(message))
    .map(withoutReminderBlocks)
}
