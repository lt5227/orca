import { errorMessage } from '#shared/errors/error-message'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { AiVaultSession } from '#shared/ai-vault/contracts/ai-vault-types'
import { buildOpenCodeSqliteCandidatePath } from '#shared/agent-session/lifecycle/provider-handles/opencode-sqlite-session-path'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import {
  isPathInsideOrEqual,
  normalizeRuntimePathForComparison
} from '#shared/file-access/cross-platform-path'
import { isWslUncPath } from '#shared/file-access/wsl-paths'
import {
  agentTakesSessionNames,
  type AgentSessionRenameOutcome
} from '#shared/session-groups/session-names'
import { hasHermesSessionViaWorker } from '../scanners/hermes/session-scanner-hermes-worker'
import { resolveClineSessionsDir } from '../scanners/cline/session-scanner-cline-paths'
import { resolveCodexDeleteTarget } from '../deletion/codex-session-delete'
import { invalidateDeletedAiVaultSessionPaths } from '../deletion/host-session-delete'
import {
  resolveOpenCodeDeleteTarget,
  resolveOpenCodeSessionRow
} from '../deletion/opencode-session-delete'
import { renameClaudeTranscript } from '../../claude/transcripts/claude-provider-session-rename'
import type { StructuredAgentCommandSettings } from '../../native-chat/agent-launch/structured-agent-command-resolution'
import { renameClineSession } from '../../session-names/cline-session-rename'
import { renameCodexSession } from '../../session-names/codex-session-rename'
import { renameHermesSession } from '../../session-names/hermes-session-rename'
import { renameOpenClawSession } from '../../session-names/openclaw-session-rename'
import { renameOpenCodeSession } from '../../session-names/opencode-session-rename'
import { renameZcodeSession } from '../../session-names/zcode-session-rename'

export type ListedSessionToRename = Pick<
  AiVaultSession,
  'agent' | 'sessionId' | 'filePath' | 'executionHostId'
>

const UNSUPPORTED: AgentSessionRenameOutcome = { outcome: 'unsupported' }
// Ids become file names and command arguments.
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/

/** Gives a session from the history list its new name in the agent that owns it. */
export async function renameListedSession(
  session: ListedSessionToRename,
  name: string,
  commandSettings?: StructuredAgentCommandSettings
): Promise<AgentSessionRenameOutcome> {
  if (
    session.executionHostId !== LOCAL_EXECUTION_HOST_ID ||
    !SESSION_ID.test(session.sessionId) ||
    (session.agent !== 'claude' && isWslUncPath(session.filePath))
  ) {
    return UNSUPPORTED
  }
  const outcome = await renameInAgent(session, name, commandSettings).catch(
    (error: unknown): AgentSessionRenameOutcome => ({
      outcome: 'failed',
      reason: 'error',
      error: errorMessage(error)
    })
  )
  if (outcome.outcome === 'renamed') {
    const { filePath, sessionId } = session
    await invalidateDeletedAiVaultSessionPaths([
      filePath,
      buildOpenCodeSqliteCandidatePath(databasePath(filePath, sessionId), sessionId)
    ])
  } else if (outcome.outcome === 'failed') {
    console.warn(`[session-names] ${session.agent} did not take the new name:`, outcome.error)
  }
  return outcome
}

async function renameInAgent(
  { agent, sessionId, filePath }: ListedSessionToRename,
  name: string,
  commandSettings?: StructuredAgentCommandSettings
): Promise<AgentSessionRenameOutcome> {
  if (!agentTakesSessionNames(agent)) {
    return UNSUPPORTED
  }
  switch (agent) {
    case 'claude': {
      const projects = dirname(dirname(filePath))
      if (basename(projects) !== 'projects' || basename(filePath) !== `${sessionId}.jsonl`) {
        return UNSUPPORTED
      }
      await renameClaudeTranscript(dirname(projects), sessionId, name)
      return { outcome: 'renamed' }
    }
    case 'codex': {
      const target = await resolveCodexDeleteTarget(filePath, [])
      return target && !target.wslDistro
        ? renameCodexSession({ sessionId, name, codexHome: target.homePath })
        : UNSUPPORTED
    }
    case 'zcode':
      // ZCode keeps one store per user, whatever ZCODE_HOME says.
      return samePath(
        databasePath(filePath, sessionId),
        join(homedir(), '.zcode', 'cli', 'db', 'db.sqlite')
      )
        ? renameZcodeSession({ sessionId, name, environment: process.env, commandSettings })
        : UNSUPPORTED
    case 'opencode':
    case 'opencode2': {
      const row = resolveOpenCodeSessionRow(filePath, sessionId)
      const target = row && (await resolveOpenCodeDeleteTarget(row.dbPath, []))
      return target && 'dbPath' in target
        ? renameOpenCodeSession({
            sessionId,
            name,
            environment: {
              ...process.env,
              OPENCODE_DB: target.dbPath,
              XDG_DATA_HOME: dirname(dirname(target.dbPath))
            }
          })
        : UNSUPPORTED
    }
    case 'hermes': {
      const store = databasePath(filePath, sessionId)
      const home = dirname(store)
      return basename(store) === 'state.db' &&
        (await hasHermesSessionViaWorker({ dbPath: store, sessionId }))
        ? renameHermesSession({
            sessionId,
            name,
            environment: { ...process.env, HERMES_HOME: home }
          })
        : UNSUPPORTED
    }
    case 'cline':
      return isPathInsideOrEqual(resolveClineSessionsDir(), filePath)
        ? renameClineSession({ sessionId, name, environment: process.env })
        : UNSUPPORTED
    case 'openclaw': {
      // <agentId>/sessions/<id>.jsonl, or <agentId>/agent/openclaw-agent.sqlite#<id>
      const folder = dirname(filePath)
      return ['sessions', 'agent'].includes(basename(folder))
        ? renameOpenClawSession({
            agentId: basename(dirname(folder)),
            sessionId,
            name,
            environment: process.env
          })
        : UNSUPPORTED
    }
  }
}

function databasePath(filePath: string, sessionId: string): string {
  const suffix = `#${sessionId}`
  return filePath.endsWith(suffix) ? filePath.slice(0, -suffix.length) : filePath
}

function samePath(a: string, b: string): boolean {
  return normalizeRuntimePathForComparison(a) === normalizeRuntimePathForComparison(b)
}
