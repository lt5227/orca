import { isTextBlock, type NativeChatBlock, type NativeChatMessage } from '../../native-chat-types'

// The closing tag may be gone: the journal caps long text.
function isReminderBlock(block: NativeChatBlock): boolean {
  return isTextBlock(block) && block.text.trimStart().startsWith('<system-reminder>')
}

function hasContent(block: NativeChatBlock): boolean {
  return !isTextBlock(block) || block.text.trim() !== ''
}

/** The Claude desktop app sends its reminders as blocks ahead of what the user typed. One after
 *  the typed text is the user's own paste. Returns the same array when nothing is dropped. */
export function withoutLeadingReminderBlocks(blocks: NativeChatBlock[]): NativeChatBlock[] {
  if (
    !blocks.some(isReminderBlock) ||
    blocks.some((block) => block.type === 'tool-call' || block.type === 'tool-result')
  ) {
    return blocks
  }
  const typedAt = blocks.findIndex(
    (block) => isTextBlock(block) && hasContent(block) && !isReminderBlock(block)
  )
  const kept = blocks.filter(
    (block, index) => (typedAt !== -1 && index > typedAt) || !isReminderBlock(block)
  )
  // Nothing but reminders stays whole, so it still reads as noise.
  return kept.length < blocks.length && kept.some(hasContent) ? kept : blocks
}

// Rows are reused by identity, so a stripped message must stay the same object.
const strippedPrompts = new WeakMap<NativeChatMessage, NativeChatMessage>()

export function withoutLeadingReminders(message: NativeChatMessage): NativeChatMessage {
  if (message.role !== 'user') {
    return message
  }
  const held = strippedPrompts.get(message)
  if (held) {
    return held
  }
  const blocks = withoutLeadingReminderBlocks(message.blocks)
  if (blocks === message.blocks) {
    return message
  }
  const stripped = { ...message, blocks }
  strippedPrompts.set(message, stripped)
  return stripped
}
