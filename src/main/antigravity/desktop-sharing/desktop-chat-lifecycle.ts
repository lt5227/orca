import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { antigravityDesktopChat } from './desktop-chat'
import { noteOrcaWroteDesktopConversation } from './desktop-hold'

/** The turn's last writes and queued sends settle first, so an early try can find the agent busy. */
const RELEASE_DELAYS_MS = [300, 1_000, 3_000, 10_000, 30_000]

type SharingHost = Pick<
  StructuredAgentSessionHost,
  'subscribeTurnCompletions' | 'releaseIdleSession'
> & {
  reads: Pick<StructuredAgentSessionHost['reads'], 'agentRunning' | 'sessionAgent'>
  deps: { store: Pick<StructuredAgentSessionHost['deps']['store'], 'getConversation'> }
}

/** Ends the agent of a chat on a desktop conversation whenever it goes idle. One kept for the next
 *  message would answer from its own memory and overwrite what the desktop app added meanwhile. */
export function releaseAntigravityDesktopChatsWhenIdle(
  host: SharingHost,
  findChat: typeof antigravityDesktopChat = antigravityDesktopChat
): () => void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const cancel = (sessionId: string): void => {
    clearTimeout(timers.get(sessionId))
    timers.delete(sessionId)
  }
  const schedule = (sessionId: string, attempt = 0): void => {
    const delay = RELEASE_DELAYS_MS[attempt]
    if (delay === undefined || timers.has(sessionId)) {
      return
    }
    const timer = setTimeout(() => {
      void release(sessionId, attempt)
        .catch((error: unknown) =>
          console.warn('[antigravity] a shared desktop chat kept its agent:', error)
        )
        .then((again) => {
          if (timers.get(sessionId) === timer) {
            timers.delete(sessionId)
            if (again) {
              schedule(sessionId, attempt + 1)
            }
          }
        })
    }, delay)
    timer.unref?.()
    timers.set(sessionId, timer)
  }
  const release = async (sessionId: string, attempt: number): Promise<boolean> => {
    const chat = await findChat(host.deps.store.getConversation(sessionId))
    if (!chat) {
      return false
    }
    await host.releaseIdleSession(sessionId, true)
    if (host.reads.agentRunning(sessionId)) {
      return attempt < RELEASE_DELAYS_MS.length
    }
    noteOrcaWroteDesktopConversation(chat.conversationId)
    return false
  }
  const unsubscribe = host.subscribeTurnCompletions({
    id: 'antigravity-desktop-sharing',
    emit: () => {},
    onObserved: (sessionId, running) => {
      if (running) {
        cancel(sessionId)
      } else if (
        host.reads.sessionAgent(sessionId) === 'antigravity' &&
        host.reads.agentRunning(sessionId)
      ) {
        schedule(sessionId)
      }
    }
  })
  return () => {
    unsubscribe()
    timers.forEach((timer) => clearTimeout(timer))
    timers.clear()
  }
}

let stopReleasing: (() => void) | undefined

/** Follows the chat host that was just installed. */
export function startAntigravityDesktopSharing(): void {
  stopReleasing?.()
  const host = getStructuredAgentSessionHost()
  stopReleasing = host ? releaseAntigravityDesktopChatsWhenIdle(host) : undefined
}
