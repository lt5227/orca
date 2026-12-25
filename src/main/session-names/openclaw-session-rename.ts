import { runProcess } from '@orca/process-host'
import type { AgentSessionRenameOutcome } from '../../shared/session-groups/session-names'
import { resolveCliCommandAsync } from '../../shared/shell/command-resolution/node-cli-command-async-resolution'

const CALL_TIMEOUT_MS = 20_000

/** OpenClaw renames only through its running gateway, which knows sessions by key, not by id. */
export async function renameOpenClawSession(input: {
  agentId: string
  sessionId: string
  name: string
  environment: NodeJS.ProcessEnv
}): Promise<AgentSessionRenameOutcome> {
  const { agentId, sessionId, name, environment } = input
  const program = await resolveCliCommandAsync('openclaw')
  const call = async (method: string, params: object): Promise<{ ok: boolean; output: string }> => {
    const { code, stdout, stderr } = await runProcess(
      {
        program,
        args: ['gateway', 'call', method, '--json', '--params', JSON.stringify(params)],
        env: environment,
        timeoutMs: CALL_TIMEOUT_MS
      },
      'tail'
    )
    return code === 0
      ? { ok: true, output: stdout }
      : { ok: false, output: `${stdout}\n${stderr}`.trim() }
  }
  const found = await call('sessions.resolve', { sessionId, agentId })
  const key = found.ok ? /"key":\s*("(?:[^"\\]|\\.)*")/.exec(found.output)?.[1] : undefined
  if (!key) {
    return failure(found.output)
  }
  const patched = await call('sessions.patch', { key: JSON.parse(key), label: name })
  return patched.ok ? { outcome: 'renamed' } : failure(patched.output)
}

function failure(output: string): AgentSessionRenameOutcome {
  return {
    outcome: 'failed',
    reason: /label already in use/i.test(output)
      ? 'name-taken'
      : /No session found/i.test(output)
        ? 'not-found'
        : /ECONNREFUSED|gateway (?:is )?(?:closed|not running|unreachable)/i.test(output)
          ? 'not-running'
          : 'error',
    error: output.slice(-500) || 'OpenClaw did not rename the session.'
  }
}
