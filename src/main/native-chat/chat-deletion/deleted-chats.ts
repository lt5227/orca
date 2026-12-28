// The host's deleted chats, in memory: loaded from their tombstones as the chat store opens, added
// to by each delete's commit. Their ids are never reused; their conversations are neither listed nor
// adopted until their agent uses them again.

/** A provider conversation as Session History rows it: the chat's agent and the row's session id. */
export type DeletedChatConversation = { provider: string; providerSessionId: string }

export type DeletedChat = {
  /** The first session of the chat's /clear lineage. */
  chatId: string
  sessionIds: string[]
  conversations: DeletedChatConversation[]
  /** Epoch ms. Absent from tombstones older builds wrote, until this host stamps them. */
  deletedAt?: number
}

// Why: an agent can stamp its last lines just after the chat it was stopped for is deleted.
const STOPPING_WRITES_MS = 5_000

const conversationKey = (conversation: DeletedChatConversation): string =>
  `${conversation.provider}\0${conversation.providerSessionId}`

/** The host's deleted chats, in memory: loaded with the store, added to by each delete's commit. */
export class DeletedChats {
  private readonly sessions = new Set<string>()
  private readonly conversations = new Map<string, number>()

  constructor(chats: readonly DeletedChat[] = []) {
    chats.forEach(this.add)
  }

  add = (chat: DeletedChat): void => {
    chat.sessionIds.forEach((id) => this.sessions.add(id))
    for (const conversation of chat.conversations) {
      const key = conversationKey(conversation)
      // Without a time nothing proves later use. One that came back can be deleted again: the last counts.
      this.conversations.set(
        key,
        Math.max(this.conversations.get(key) ?? 0, chat.deletedAt ?? Infinity)
      )
    }
  }

  sessionIds = (): string[] => [...this.sessions]

  hasSession = (sessionId: string): boolean => this.sessions.has(sessionId)

  hasConversation = (conversation: DeletedChatConversation): boolean =>
    this.conversations.has(conversationKey(conversation))

  /** Whether the conversation is still a deleted chat's; use after the delete makes it the agent's own
   *  again, to list and adopt. */
  holdsConversation = (conversation: DeletedChatConversation, lastUsedAt: number): boolean => {
    const deletedAt = this.conversations.get(conversationKey(conversation))
    if (deletedAt === undefined) {
      return false
    }
    if (lastUsedAt <= deletedAt + STOPPING_WRITES_MS) {
      return true
    }
    this.conversations.delete(conversationKey(conversation))
    return false
  }
}
