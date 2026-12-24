import { expect, it } from 'vitest'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import { firstStructuredAgentSessionPrompt } from './structured-agent-session-first-prompt'
import { latestStructuredAgentSessionPrompt } from './structured-agent-session-latest-request'

it('previews what the user typed, not the reminder the Claude desktop app puts ahead of it', () => {
  const item: AgentJournalRenderItem = {
    itemId: 'prompt',
    sequence: 1,
    revision: 1,
    observedAt: 1,
    body: {
      kind: 'message',
      role: 'user',
      blocks: [
        { type: 'text', text: '<system-reminder>\nThis conversation moved.\n</system-reminder>' },
        { type: 'text', text: 'hello' }
      ]
    }
  }
  expect(latestStructuredAgentSessionPrompt([item])).toBe('hello')
  expect(firstStructuredAgentSessionPrompt([item])).toBe('hello')
})
