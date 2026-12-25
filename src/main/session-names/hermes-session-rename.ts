import { runProcess } from '@orca/process-host'
import type { AgentSessionRenameOutcome } from '../../shared/session-groups/session-names'
import { resolveCliCommandAsync } from '../../shared/shell/command-resolution/node-cli-command-async-resolution'

const RENAME_TIMEOUT_MS = 30_000

/** `hermes sessions rename`, in the profile home that holds the session. */
export async function renameHermesSession(input: {
  sessionId: string
  name: string
  environment: NodeJS.ProcessEnv
}): Promise<AgentSessionRenameOutcome> {
  const { code, stdout, stderr } = await runProcess(
    {
      program: await resolveCliCommandAsync('hermes'),
      // `--` keeps a name that starts with a dash from being read as a flag.
      args: ['sessions', 'rename', input.sessionId, '--', input.name],
      env: input.environment,
      timeoutMs: RENAME_TIMEOUT_MS
    },
    'tail'
  )
  if (code === 0) {
    return { outcome: 'renamed' }
  }
  const error = `${stdout}\n${stderr}`.trim()
  return {
    outcome: 'failed',
    reason: /already in use/i.test(error)
      ? 'name-taken'
      : /^No session /m.test(error)
        ? 'not-found'
        : 'error',
    error: error.slice(-500) || 'Hermes did not rename the session.'
  }
}
