// Notices what the desktop app saves, only while a chat or the history list keeps asking.

import { watch, type FSWatcher } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { antigravityDesktopStore } from './desktop-store'

/** An answer is saved in many small writes; report them together, and a long one now and then. */
const SETTLE_MS = 1_500
const LONGEST_WAIT_MS = 10_000
const UNASKED_MS = 60_000

type DesktopChange = (conversationIds: ReadonlySet<string>) => void

export type AntigravityDesktopActivity = {
  /** Starts watching on the first call; the number changes after the app saved something. */
  revision: () => number
  stop: () => void
}

/** `brain/<id>/…/transcript*.jsonl`, `conversations/<id>.db`: the conversation a change is about. */
export function antigravityDesktopChangedConversation(relativePath: string): string | null {
  const [root, name, ...rest] = relativePath.split('/')
  if (root === 'brain' && name && /^transcript.*\.jsonl$/.test(rest.at(-1) ?? '')) {
    return name
  }
  return root === 'conversations' ? (/^([\w-]+)\.db$/.exec(name ?? '')?.[1] ?? null) : null
}

export function createAntigravityDesktopActivity(
  onChange: DesktopChange,
  store = antigravityDesktopStore(join(homedir(), '.gemini'))
): AntigravityDesktopActivity {
  let revision = 0
  let watcher: FSWatcher | null = null
  let settle: ReturnType<typeof setTimeout> | undefined
  let unasked: ReturnType<typeof setTimeout> | undefined
  let firstChangeAt = 0
  let changed = new Set<string>()

  const report = (): void => {
    settle = undefined
    const conversations = changed
    changed = new Set()
    firstChangeAt = 0
    revision++
    onChange(conversations)
  }
  const note = (_event: string, path: string | null): void => {
    const conversation = path === null ? null : antigravityDesktopChangedConversation(path)
    if (!conversation) {
      return
    }
    changed.add(conversation)
    firstChangeAt ||= Date.now()
    clearTimeout(settle)
    const left = firstChangeAt + LONGEST_WAIT_MS - Date.now()
    settle = setTimeout(report, Math.max(0, Math.min(SETTLE_MS, left)))
    settle.unref?.()
  }
  const stop = (): void => {
    watcher?.close()
    watcher = null
    clearTimeout(settle)
    clearTimeout(unasked)
    settle = undefined
    changed = new Set()
    firstChangeAt = 0
  }
  const start = (): void => {
    try {
      watcher = watch(store, { persistent: false, recursive: true }, note)
      watcher.on('error', stop)
      // Whatever was saved while nobody asked.
      revision++
    } catch {
      // No desktop app here, or its folder is gone; the next ask tries again.
      watcher = null
    }
  }
  return {
    revision: () => {
      if (!watcher) {
        start()
      }
      clearTimeout(unasked)
      unasked = setTimeout(stop, UNASKED_MS)
      unasked.unref?.()
      return revision
    },
    stop
  }
}
