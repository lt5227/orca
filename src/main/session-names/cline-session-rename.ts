import { runProcess } from '@orca/process-host'
import type { AgentSessionRenameOutcome } from '../../shared/session-groups/session-names'
import { resolveCliCommandAsync } from '../../shared/shell/command-resolution/node-cli-command-async-resolution'

const RENAME_TIMEOUT_MS = 30_000

/** `cline history update`, which needs neither a sign-in nor a running Cline. */
export async function renameClineSession(input: {
  sessionId: string
  name: string
  environment: NodeJS.ProcessEnv
}): Promise<AgentSessionRenameOutcome> {
  const { code, stdout, stderr } = await runProcess(
    {
      program: await resolveCliCommandAsync('cline'),
      // One argument, so a name that starts with a dash isn't read as a flag.
      args: ['history', 'update', '--session-id', input.sessionId, `--title=${input.name}`],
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
    reason: /^Session .+ not found$/m.test(error) ? 'not-found' : 'error',
    error: error.slice(-500) || 'Cline did not rename the session.'
  }
}
