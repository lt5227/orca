import type { AgentSessionFailureCopyValues } from '../../../../../src/shared/agent-session/failures/agent-session-failure-copy'
import type { Translate } from '../../../i18n/mobile-i18n'

/** What the phone says when another program holds the conversation. */
export function conversationOpenCopy(t: Translate) {
  return {
    conversationOpenElsewhere: (values: AgentSessionFailureCopyValues) =>
      t(
        'session.failure.conversationOpenElsewhere',
        'Another Codex window, terminal or chat has this conversation open. Close it there and try again.',
        values
      ),
    conversationOpenInAntigravity: (values: AgentSessionFailureCopyValues) =>
      t(
        'session.failure.conversationOpenInAntigravity',
        'Antigravity has this conversation open or is still answering in it. Switch to another conversation there, then try again.',
        values
      )
  }
}
