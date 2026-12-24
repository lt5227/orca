import { expect, it } from 'vitest'
import type { NativeChatBlock, NativeChatMessage } from '../../native-chat-types'
import { stripNoiseMessages } from './native-chat-noise'

const reminder = (body: string) => `<system-reminder>\n${body}\n</system-reminder>`
const shown = (...blocks: (string | NativeChatBlock)[]) => {
  const message: NativeChatMessage = {
    id: 'prompt',
    role: 'user',
    blocks: blocks.map((block) =>
      typeof block === 'string' ? { type: 'text', text: block } : block
    ),
    timestamp: 1,
    source: 'transcript'
  }
  return stripNoiseMessages([message]).flatMap((row) =>
    row.blocks.map((block) => (block.type === 'text' ? block.text : block.type))
  )
}

it('keeps what the user typed beside the reminder the Claude desktop app adds', () => {
  const moved = reminder('This conversation is now continuing in the Claude desktop app.')
  expect(shown(moved, 'hello')).toEqual(['hello'])
  expect(shown(moved, { type: 'image-ref' })).toEqual(['image-ref'])
  // The journal caps long text, which cuts the closing tag off.
  expect(shown('<system-reminder>\nThis conv [output truncated]', 'hello')).toEqual(['hello'])
})

it('keeps a pasted log that looks like a reminder', () => {
  const log = reminder('2026-01-01 log line')
  expect(shown('explain this log', log)).toEqual(['explain this log', log])
  expect(shown(reminder('Guidance.'), 'explain this log', log)).toEqual(['explain this log', log])
})

it('still hides a message nobody typed', () => {
  expect(shown(reminder('Guidance.'))).toEqual([])
  expect(shown(reminder('Guidance.'), '')).toEqual([])
  expect(
    shown(`${reminder('Guidance.')}\n\nTask (from the session that started this one)`)
  ).toEqual([])
  expect(shown(reminder('Guidance.'), '<task-notification>\ndone')).toEqual([])
})
