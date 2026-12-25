import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  syncAntigravityDesktop,
  useAskWhileVisible
} from '@/runtime/native-chat/antigravity-desktop/antigravity-desktop-sync'
import type {
  AntigravityDesktopHold,
  AntigravityDesktopSyncResult
} from '../../../../../shared/agent-session/antigravity-desktop/antigravity-desktop-sync'
import type { NativeChatComposerNotice } from '../composer/controls/native-chat-composer-notice'
import type { NativeChatStructuredViewProps } from '../native-chat-view-types'

const SHARED_CHAT_MS = 2_500
const PAIRED_HOST_MS = 10_000
/** Most Antigravity chats are Orca's own; one becomes shared only when it is opened from history. */
const OTHER_CHAT_MS = 15_000

type DesktopChat = NonNullable<AntigravityDesktopSyncResult['chat']>

/** Chats whose restart reminder was closed, until Antigravity itself is seen closed. */
const dismissedReminders = new Set<string>()
const dismissalListeners = new Set<() => void>()

const onDismissalChange = (listener: () => void): (() => void) => {
  dismissalListeners.add(listener)
  return () => dismissalListeners.delete(listener)
}

function setReminderDismissed(sessionId: string, dismissed: boolean): void {
  if (dismissedReminders.has(sessionId) === dismissed) {
    return
  }
  if (dismissed) {
    dismissedReminders.add(sessionId)
  } else {
    dismissedReminders.delete(sessionId)
  }
  dismissalListeners.forEach((listener) => listener())
}

export function antigravityDesktopHoldText(hold: AntigravityDesktopHold, t: Translate): string {
  switch (hold) {
    case 'open':
      return t(
        'components.native-chat.antigravityDesktop.open',
        'Antigravity has this conversation open. Switch to another conversation there to send from here.'
      )
    case 'answering':
      return t(
        'components.native-chat.antigravityDesktop.answering',
        'Antigravity is still answering in this conversation. You can send once it finishes.'
      )
    case 'off':
      return t(
        'components.native-chat.antigravityDesktop.off',
        'This conversation belongs to the Antigravity app. To continue it here, turn on “Continue Antigravity app conversations” in Settings → Chat.'
      )
  }
}

/** Why a chat on one of the Antigravity app's conversations can't send now, or what to do before
 *  going back to the app. Asking also catches the chat up on what the app added. */
export function useAntigravityDesktopChat({
  target,
  sessionId,
  agent,
  isVisible
}: Pick<NativeChatStructuredViewProps, 'target' | 'sessionId' | 'agent' | 'isVisible'>): {
  sendBlockedReason: string | null
  notice: NativeChatComposerNotice | null
} {
  const t = useTranslate()
  const [answer, setAnswer] = useState<{ sessionId: string; chat: DesktopChat } | null>(null)
  const dismissed = useSyncExternalStore(onDismissalChange, () => dismissedReminders.has(sessionId))
  const ask = useCallback(async (): Promise<number> => {
    try {
      const { chat } = await syncAntigravityDesktop(target, sessionId)
      if (chat && !chat.appRunning) {
        setReminderDismissed(sessionId, false)
      }
      setAnswer((previous) => {
        if (!chat) {
          return null
        }
        return previous?.sessionId === sessionId &&
          previous.chat.hold === chat.hold &&
          previous.chat.appRunning === chat.appRunning
          ? previous
          : { sessionId, chat }
      })
      return chat ? (target.kind === 'local' ? SHARED_CHAT_MS : PAIRED_HOST_MS) : OTHER_CHAT_MS
    } catch {
      // An older or unreachable host; it still refuses a send it must not make.
      return OTHER_CHAT_MS
    }
  }, [target, sessionId])
  useAskWhileVisible(agent === 'antigravity' && isVisible ? ask : null)

  const chat = answer?.sessionId === sessionId ? answer.chat : null
  const hold = chat?.hold ?? null
  const reminds = chat !== null && !hold && chat.appRunning && !dismissed
  return useMemo(() => {
    if (hold) {
      const text = antigravityDesktopHoldText(hold, t)
      return {
        sendBlockedReason: text,
        notice: { key: 'antigravity-desktop', kind: 'other-app', text }
      }
    }
    return {
      sendBlockedReason: null,
      notice: reminds
        ? {
            key: 'antigravity-desktop',
            kind: 'other-app',
            text: t(
              'components.native-chat.antigravityDesktop.restart',
              'Antigravity is running. After you send from here, quit and reopen it before you continue this conversation there, or its next message overwrites what you added here.'
            ),
            onDismiss: () => setReminderDismissed(sessionId, true)
          }
        : null
    }
  }, [hold, reminds, sessionId, t])
}
