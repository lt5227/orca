import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AgentSessionAccountHome } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRenameOutcome } from '#shared/session-groups/session-names'
import type { StructuredAgentCommandSettings } from '../native-chat/agent-launch/structured-agent-command-resolution'
import { withDisposableZcodeBackend } from '../zcode/structured/conversation/zcode-conversation-copy'
import { zcodeStorageHome } from '../zcode/structured/launch/zcode-session-storage'

const RENAME_TIMEOUT_MS = 20_000
// ZCode answers this for a session its store does not hold.
const NOT_FOUND_REASON = 'fault.command.queryUnavailable'

/** Runs ZCode's own rename in a short-lived app server; one already open keeps the new title. */
export async function renameZcodeSession(input: {
  sessionId: string
  name: string
  environment: NodeJS.ProcessEnv
  accountHome?: AgentSessionAccountHome
  commandSettings?: StructuredAgentCommandSettings
}): Promise<AgentSessionRenameOutcome> {
  return withDisposableZcodeBackend(
    {
      resolveEnvironment: async () =>
        Object.fromEntries(
          Object.entries(input.environment).filter(
            (entry): entry is [string, string] => entry[1] !== undefined
          )
        ),
      resolveCommandSettings: () => input.commandSettings ?? {}
    },
    input.environment.HOME ?? input.environment.USERPROFILE ?? homedir(),
    // History-list renames are admitted only for the default database.
    input.accountHome ?? zcodeStorageHome(join(homedir(), '.zcode')),
    undefined,
    async (connection) =>
      readOutcome(
        await connection.request(
          'v4/command',
          {
            commandId: randomUUID(),
            clientId: 'orca',
            sessionId: input.sessionId,
            type: 'renameSession',
            payload: { title: input.name },
            issuedAt: Date.now()
          },
          { timeoutMs: RENAME_TIMEOUT_MS }
        )
      )
  )
}

function readOutcome(reply: unknown): AgentSessionRenameOutcome {
  const { status, reasonCode, message } = Object(reply)
  if (status === 'accepted' || status === 'noop' || status === 'duplicate') {
    return { outcome: 'renamed' }
  }
  return {
    outcome: 'failed',
    reason: reasonCode === NOT_FOUND_REASON ? 'not-found' : 'error',
    error: String(message ?? reasonCode ?? 'ZCode did not rename the session.')
  }
}
