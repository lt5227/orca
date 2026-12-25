import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import type { AiVaultSession } from '../../shared/ai-vault/contracts/ai-vault-types'
import { agentMarksGivenNames } from '../../shared/session-groups/session-names'
import { readNativeChatForHost } from '../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-spawn'

type TitledSession = Pick<AiVaultSession, 'agent' | 'sessionId' | 'filePath' | 'titleKind'>

/** Whether the user typed this title in the agent; null when the agent doesn't record it. */
export async function isHandMadeTitle(session: TitledSession): Promise<boolean | null> {
  const { agent, titleKind } = session
  if (agent === 'codex' || agent === 'claude') {
    return titleKind === 'named' && (agent === 'codex' || (await hasCustomTitle(session.filePath)))
  }
  if (agentMarksGivenNames(agent)) {
    return titleKind === 'named'
  }
  if (agent !== 'zcode' && agent !== 'hermes') {
    return null
  }
  const source = await titleSource(session, agent === 'zcode' ? 'zcode' : undefined)
  return source === null ? null : source === (agent === 'zcode' ? 'custom' : 'user')
}

/** Claude keeps the titles it generates apart from the user's, which always shows. */
async function hasCustomTitle(filePath: string): Promise<boolean> {
  const lines = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity })
  try {
    for await (const line of lines) {
      // A title record is short; the words can also appear inside a long message.
      if (line.length < 4_096 && line.includes('"type":"custom-title"')) {
        return true
      }
    }
    return false
  } finally {
    lines.close()
  }
}

async function titleSource(
  { filePath, sessionId }: TitledSession,
  agent?: 'zcode'
): Promise<string | null> {
  const suffix = `#${sessionId}`
  try {
    const value = await readNativeChatForHost({
      kind: 'title-source',
      dbPath: filePath.endsWith(suffix) ? filePath.slice(0, -suffix.length) : filePath,
      sessionId,
      ...(agent ? { agent } : {})
    })
    return value !== null && 'titleSource' in value ? value.titleSource : null
  } catch {
    // Older stores have no such column.
    return null
  }
}
