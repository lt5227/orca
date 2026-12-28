import { randomBytes } from 'node:crypto'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { spawnProcess } from '@orca/process-host'
import { forceTerminateProcessTree } from '@orca/process-host/process-tree-termination'
import type { AgentSessionRenameOutcome } from '../../shared/session-groups/session-names'
import { resolveOpenCodeCommandForDelete } from '../codex-cli/command'
import { resolveHiddenProbeCwdAsync } from '../lib/hidden-probe-cwd'

const START_TIMEOUT_MS = 20_000
const REQUEST_TIMEOUT_MS = 10_000
const LISTENING = /listening on (http:\/\/127\.0\.0\.1:\d+)/

/** OpenCode renames only over HTTP: a private server on a free port, behind a one-time password. */
export async function renameOpenCodeSession(input: {
  sessionId: string
  name: string
  environment: NodeJS.ProcessEnv
}): Promise<AgentSessionRenameOutcome> {
  const program = await resolveOpenCodeCommandForDelete()
  if (!program) {
    return { outcome: 'failed', reason: 'not-found', error: 'OpenCode CLI not found.' }
  }
  const password = randomBytes(24).toString('base64url')
  const child = spawnProcess({
    program,
    args: ['serve', '--hostname', '127.0.0.1', '--port', '0'],
    cwd: await resolveHiddenProbeCwdAsync(),
    env: {
      ...input.environment,
      OPENCODE_SERVER_USERNAME: 'opencode',
      OPENCODE_SERVER_PASSWORD: password,
      OPENCODE_DISABLE_AUTOUPDATE: '1'
    },
    detached: process.platform !== 'win32',
    stdio: 'pipe'
  })
  try {
    const url = await serverUrl(child)
    const patch = (path: string): Promise<Response> =>
      fetch(`${url}${path}/${encodeURIComponent(input.sessionId)}`, {
        method: 'PATCH',
        headers: {
          authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ title: input.name }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
    const current = await patch('/api/session')
    if (current.ok) {
      return { outcome: 'renamed' }
    }
    // OpenCode 1 serves the same change without the /api prefix.
    const legacy = await patch('/session')
    if (legacy.ok && legacy.headers.get('content-type')?.includes('json')) {
      return { outcome: 'renamed' }
    }
    return {
      outcome: 'failed',
      reason: current.status === 404 ? 'not-found' : 'error',
      error: `OpenCode answered ${current.status}.`
    }
  } finally {
    await forceTerminateProcessTree(child)
  }
}

function serverUrl(child: ChildProcessWithoutNullStreams): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = ''
    const fail = (reason: string): void =>
      reject(new Error(`${reason} ${output.trim().slice(-500)}`.trim()))
    const timer = setTimeout(() => fail('OpenCode did not start in time.'), START_TIMEOUT_MS)
    const read = (chunk: Buffer): void => {
      output = `${output}${chunk.toString('utf8')}`.slice(-8_000)
      const url = LISTENING.exec(output)?.[1]
      if (url) {
        clearTimeout(timer)
        resolve(url)
      }
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.stdin.on('error', () => undefined)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('exit', () => {
      clearTimeout(timer)
      fail('OpenCode stopped before it was ready.')
    })
  })
}
