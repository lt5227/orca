import type { Bot } from '#shared/bot-types'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { withBotChatLock } from './bot-chat-session'
import { purgeRecycledNativeChats, type PurgeOutcome } from './bot-native-chat-purge'

type Selection = readonly { id: string; trashedAt: number }[]
type Result = { outcome: PurgeOutcome; deleted: string[] }

function selectedChats(bot: Bot | undefined, selection: Selection) {
  const trash = new Map(bot?.trashedChats?.map((entry) => [entry.chatId, entry]))
  if (trash.size !== bot?.trashedChats?.length) {
    return null
  }
  const ids = new Map<string, string>()
  for (const { id, trashedAt } of selection) {
    const entry = trash.get(id)
    if (!entry || entry.trashedAt !== trashedAt || !entry.sessionIds.includes(id)) {
      return null
    }
    for (const sessionId of entry.sessionIds) {
      if (ids.has(sessionId)) {
        return null
      }
      ids.set(sessionId, id)
    }
  }
  for (const entry of trash.values()) {
    if (entry.sessionIds.some((id) => ids.has(id) && ids.get(id) !== entry.chatId)) {
      return null
    }
  }
  return ids
}

/** Hold the same per-chat locks as restore, trash and delivery, in a stable order for overlapping batches. */
export async function purgeBotChats(
  runtime: OrcaRuntimeService,
  botId: string,
  selection: Selection
): Promise<Result> {
  const { records } = runtime.parts.bots
  const chosen = new Set(selection.map(({ id }) => id))
  if (!chosen.size || chosen.size !== selection.length) {
    return { outcome: 'changed', deleted: [] }
  }
  const ids = [...chosen].sort()
  const deleted: string[] = []
  const purge = async (): Promise<Result> => {
    const current = () => records.list().find((bot) => bot.id === botId)
    const targets = selectedChats(current(), selection)
    if (!targets) {
      return { outcome: 'changed', deleted }
    }
    const matches = (bot: Bot | undefined) => {
      const live = selectedChats(bot, selection)
      return (
        !!live &&
        live.size === targets.size &&
        [...targets].every(([id, root]) => live.get(id) === root)
      )
    }
    const outcome = await purgeRecycledNativeChats(
      runtime,
      [...targets.keys()],
      () => matches(current()),
      { botId, roots: targets }
    )
    if (outcome !== 'ok') {
      return { outcome, deleted }
    }
    deleted.push(...ids)
    const removed = await records.updateChatTrash(botId, (saved) =>
      matches(saved)
        ? (saved.trashedChats ?? []).filter((entry) => !chosen.has(entry.chatId))
        : null
    )
    return { outcome: removed ? 'ok' : 'changed', deleted }
  }
  const underLocks = (index: number): Promise<Result> => {
    const id = ids[index]
    return id === undefined ? purge() : withBotChatLock(botId, id, () => underLocks(index + 1))
  }
  try {
    records.assertEnabled()
    return await underLocks(0)
  } catch (error) {
    console.warn('[bots] could not empty the Recycle Bin', error)
    return { outcome: 'unavailable', deleted }
  }
}
