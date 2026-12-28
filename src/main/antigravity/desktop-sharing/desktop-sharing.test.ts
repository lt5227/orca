import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANTIGRAVITY_LAUNCH_SPEC } from '../acp/antigravity-acp-launch-spec'
import { releaseAntigravityDesktopChatsWhenIdle } from './desktop-chat-lifecycle'
import { installAntigravityDesktopSharing } from './desktop-sharing-switch'

const ID = '11111111-2222-4333-8444-555555555555'
const FINAL_ANSWER = { type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Done.' }
const TOOL_CALL = { type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'build' }] }

// The app's lock is read only on macOS; elsewhere sharing stays off.
describe.runIf(process.platform === 'darwin')('chats on Antigravity desktop conversations', () => {
  let root: string
  let store: string
  let holder: ChildProcess | undefined

  const prepare = () =>
    ANTIGRAVITY_LAUNCH_SPEC.prepareSessionStore!({
      dataDirectory: join(root, 'orca-data'),
      sessionId: 'chat-1',
      env: { HOME: join(root, 'home') },
      resumeNativeId: ID,
      assertCurrent: () => undefined
    })
  const saveTranscript = (rows: object[]) =>
    writeFile(
      join(store, 'brain', ID, '.system_generated', 'logs', 'transcript.jsonl'),
      `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`
    )
  const runApp = async () => {
    const support = join(root, 'home', 'Library', 'Application Support', 'antigravity')
    await mkdir(support, { recursive: true })
    await symlink(`host-${process.pid}`, join(support, 'SingletonLock'))
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'orca-agy-desktop-'))
    store = join(root, 'home', '.gemini', 'antigravity')
    await mkdir(join(store, 'conversations'), { recursive: true })
    await mkdir(join(store, 'presence'), { recursive: true })
    await mkdir(join(store, 'brain', ID, '.system_generated', 'logs'), { recursive: true })
    await writeFile(join(store, 'conversations', `${ID}.db`), 'desktop turns')
    await saveTranscript([FINAL_ANSWER])
    installAntigravityDesktopSharing(() => ({ antigravityDesktopSharing: true }))
  })

  afterEach(async () => {
    holder?.kill('SIGKILL')
    holder = undefined
    await rm(root, { recursive: true, force: true })
  })

  it("continues in the app's own store and leaves the conversation where it is", async () => {
    expect((await prepare())?.args).toEqual([
      '--gemini-dir',
      join(root, 'home', '.gemini'),
      '--app-data-dir',
      'antigravity'
    ])
    expect(await readFile(join(store, 'conversations', `${ID}.db`), 'utf8')).toBe('desktop turns')
    expect(await readdir(root)).toEqual(['home'])
  })

  it('refuses while the app has the conversation open, and not after it lets go', async () => {
    const lock = join(store, 'presence', `${ID}.lock`)
    holder = spawn(process.execPath, [
      '-e',
      // O_CREAT | O_RDWR | O_EXLOCK
      `require('fs').openSync(${JSON.stringify(lock)}, 0x222); console.log('held'); setInterval(() => {}, 1e3)`
    ])
    await once(holder.stdout!, 'data')
    await expect(prepare()).rejects.toMatchObject({ reason: 'conversationOpenElsewhere' })

    holder.kill('SIGKILL')
    await once(holder, 'exit')
    await expect(prepare()).resolves.toBeDefined()
  })

  it('refuses while the app still answers a conversation it no longer shows', async () => {
    await runApp()
    await saveTranscript([FINAL_ANSWER, TOOL_CALL])
    await expect(prepare()).rejects.toMatchObject({ reason: 'conversationOpenElsewhere' })

    await saveTranscript([FINAL_ANSWER, TOOL_CALL, FINAL_ANSWER])
    await expect(prepare()).resolves.toBeDefined()
  })

  it('never moves the conversation or starts it over when sharing is off', async () => {
    installAntigravityDesktopSharing(() => ({ antigravityDesktopSharing: false }))

    await expect(prepare()).rejects.toMatchObject({ reason: 'launchPreparationFailed' })
    expect(await readFile(join(store, 'conversations', `${ID}.db`), 'utf8')).toBe('desktop turns')
  })
})

describe('the agent of a chat on a desktop conversation', () => {
  afterEach(() => vi.useRealTimers())

  // A kept agent answers the next message from memory and overwrites the app's newer turns.
  it('ends after every turn, also when it is still settling at first', async () => {
    vi.useFakeTimers()
    let observe: ((sessionId: string, running: boolean) => void) | undefined
    let running = true
    const releases: string[] = []
    const host: Parameters<typeof releaseAntigravityDesktopChatsWhenIdle>[0] = {
      deps: { store: { getConversation: () => null } },
      reads: { sessionAgent: () => 'antigravity', agentRunning: () => running },
      releaseIdleSession: async (sessionId) => {
        releases.push(sessionId)
        running = releases.length < 2
      },
      subscribeTurnCompletions: (subscriber) => {
        observe = subscriber.onObserved
        return () => {}
      }
    }
    const stop = releaseAntigravityDesktopChatsWhenIdle(host, async () => ({
      geminiDir: '/gemini',
      conversationId: ID
    }))

    observe?.('chat-1', true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(releases).toEqual([])

    observe?.('chat-1', false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(releases).toEqual(['chat-1', 'chat-1'])
    expect(running).toBe(false)
    stop()
  })
})
