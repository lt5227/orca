import { errorMessage } from '#shared/errors/error-message'
import type { AgentSessionRenameOutcome } from '#shared/session-groups/session-names'

/** The renames this run passed between chats and their agents, so neither side echoes the other. */
class ChatRenames {
  private readonly latest = new Map<string, Promise<AgentSessionRenameOutcome>>()
  private readonly settledAt = new Map<string, number>()
  private readonly fromAgent = new Map<string, string>()

  track(
    chatId: string,
    work: Promise<AgentSessionRenameOutcome>
  ): Promise<AgentSessionRenameOutcome> {
    const outcome = work
      .catch((error: unknown): AgentSessionRenameOutcome => ({
        outcome: 'failed',
        reason: 'error',
        error: errorMessage(error)
      }))
      .finally(() => {
        if (this.latest.get(chatId) === outcome) {
          this.settledAt.set(chatId, Date.now())
        }
      })
    this.settledAt.delete(chatId)
    this.latest.set(chatId, outcome)
    return outcome
  }

  /** What the agent did with the chat's last new name; null when nothing was sent to it. */
  outcome(chatId: string): Promise<AgentSessionRenameOutcome> | null {
    return this.latest.get(chatId) ?? null
  }

  /** Whether a scan begun at `time` can still show a title older than a name Orca sent. */
  mayPredateRename(chatId: string, time: number): boolean {
    return this.latest.has(chatId) && !(time > (this.settledAt.get(chatId) ?? Infinity))
  }

  /** Saves the agent's own name in Orca without sending it back. */
  async adopt(chatId: string, name: string, save: () => Promise<unknown>): Promise<void> {
    this.fromAgent.set(chatId, name)
    try {
      await save()
    } finally {
      this.fromAgent.delete(chatId)
    }
  }

  cameFromAgent(chatId: string, name: string): boolean {
    return this.fromAgent.get(chatId) === name
  }
}

export const chatRenames = new ChatRenames()
