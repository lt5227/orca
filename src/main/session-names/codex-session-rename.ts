import type { AgentSessionRenameOutcome } from '../../shared/session-groups/session-names'
import { runCodexAppServerSession } from '../codex/app-server/codex-app-server-session'
import { resolveCodexCommandForDelete } from '../codex-cli/command'
import { CODEX_SHORT_LIVED_PROBE_APP_SERVER_ARGS } from '../codex-cli/codex-read-only-app-server-args'
import { resolveHiddenProbeCwdAsync } from '../lib/hidden-probe-cwd'

const RENAME_TIMEOUT_MS = 20_000

/** Codex's own /rename, for a thread no Orca chat holds. */
export async function renameCodexSession(input: {
  sessionId: string
  name: string
  codexHome: string
}): Promise<AgentSessionRenameOutcome> {
  const command = await resolveCodexCommandForDelete()
  await runCodexAppServerSession(
    {
      command,
      args: [...CODEX_SHORT_LIVED_PROBE_APP_SERVER_ARGS],
      cwd: await resolveHiddenProbeCwdAsync(),
      cliPath: command,
      env: { CODEX_HOME: input.codexHome },
      timeoutMs: RENAME_TIMEOUT_MS
    },
    (rpc) => rpc.request('thread/name/set', { threadId: input.sessionId, name: input.name })
  )
  return { outcome: 'renamed' }
}
