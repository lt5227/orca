import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import type { AgentSessionRenameOutcome } from '../../shared/session-groups/session-names'
import type { StructuredAgentCommandSettings } from '../native-chat/agent-launch/structured-agent-command-resolution'
import { spawnZcodeAppServerConnection } from '../zcode/app-server/zcode-app-server-connection'
import type {
  ZcodeAppServerConnection,
  ZcodeAppServerServerRequest
} from '../zcode/app-server/zcode-app-server-connection-types'
import { zcodeHeadlessLaunch } from '../zcode/structured/launch/zcode-headless-launch'
import { zcodeDesktopEnvKeys } from '../zcode/structured/launch/zcode-structured-launch-resolution'

const RENAME_TIMEOUT_MS = 20_000
// ZCode answers this for a session its store does not hold.
const NOT_FOUND_REASON = 'fault.command.queryUnavailable'

/** Runs ZCode's own rename in a short-lived app server; one already open keeps the new title. */
export async function renameZcodeSession(input: {
  sessionId: string
  name: string
  environment: NodeJS.ProcessEnv
  commandSettings?: StructuredAgentCommandSettings
}): Promise<AgentSessionRenameOutcome> {
  const launch = await zcodeHeadlessLaunch(input.environment, {
    commandSettings: input.commandSettings
  })
  const early: ZcodeAppServerServerRequest[] = []
  let ready: ZcodeAppServerConnection | null = null
  const connection = await spawnZcodeAppServerConnection(
    {
      command: launch.command,
      args: launch.args,
      cwd: input.environment.HOME ?? homedir(),
      env: launch.env,
      envToDelete: zcodeDesktopEnvKeys(input.environment, launch.env)
    },
    { onServerRequest: (ask) => (ready ? answer(ready, ask) : early.push(ask)) }
  )
  ready = connection
  early.splice(0).forEach((ask) => answer(connection, ask))
  try {
    return readOutcome(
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
  } finally {
    await connection.close().catch(() => undefined)
  }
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

function answer(connection: ZcodeAppServerConnection, ask: ZcodeAppServerServerRequest): void {
  if (ask.method === 'session/requestRuntimePreferences') {
    connection.respond(ask.id, {
      nativeSearchEnhancementsEnabled: false,
      memoryEnabled: false,
      askUserQuestionAutoResolutionEnabled: false
    })
    return
  }
  connection.respondWithError(ask.id, -32601, `Orca does not answer ${ask.method}`)
}
