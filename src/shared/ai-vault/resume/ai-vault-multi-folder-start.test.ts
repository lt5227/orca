import { expect, it } from 'vitest'
import { tokenizeStartupCommand } from '../../agent-launch/startup/tui-agent-startup-shell'
import { aiVaultSessionAt } from '../session-display/ai-vault-session-test-fixture'
import { withAiVaultResumeStartFolder } from './ai-vault-multi-folder-start'
import { buildAiVaultLocalResumeStartup } from './ai-vault-resume-startup'
import { prepareAiVaultSessionContinuation } from './ai-vault-session-continuation'

const transcript = (root: string) =>
  `/home/me/.gemini/${root}/brain/conv-1/.system_generated/logs/transcript.jsonl`

const session = (folders: string[], root = 'antigravity') => ({
  ...aiVaultSessionAt(folders[0]),
  agent: 'antigravity' as const,
  sessionId: 'conv-1',
  filePath: transcript(root),
  ...(folders.length > 1 ? { workspaceFolders: folders } : {})
})

const start = (
  source: ReturnType<typeof session>,
  workspacePath: string,
  platform: NodeJS.Platform = 'darwin'
) =>
  buildAiVaultLocalResumeStartup({
    session: withAiVaultResumeStartFolder(source, workspacePath),
    host: {
      platform,
      codexHome: null,
      liveShell: platform === 'win32' ? 'powershell' : undefined
    },
    settings: { agentDefaultArgs: { antigravity: '--model fast' } },
    embedCwd: false
  })

const addedFolders = (command: string, shell: 'posix' | 'powershell' = 'posix') => {
  const parsed = tokenizeStartupCommand(command, shell)
  const tokens = parsed.ok ? parsed.tokens : []
  return tokens.filter((_, index) => tokens[index - 1] === '--add-dir')
}

it('starts in the target workspace’s folder and adds the others', () => {
  const source = session(['/docs/巡检 cases', '/work/app', '/work/app/web', "/work/it's api"])

  const inApp = start(source, '/work/app')
  expect(inApp.cwd).toBe('/work/app')
  expect(addedFolders(inApp.command)).toEqual(['/docs/巡检 cases', "/work/it's api"])
  expect(inApp.command).toMatch(/^agy .*'--model' 'fast' .*--prompt-interactive 'Review /)
  // Restored terminals relaunch from the saved arguments.
  expect(addedFolders(inApp.launchConfig?.agentArgs ?? '')).toEqual([
    '/docs/巡检 cases',
    "/work/it's api"
  ])

  // A workspace that owns none of the folders leaves the session where it was.
  expect(start(source, '/work/other').cwd).toBe('/docs/巡检 cases')
})

it('quotes Windows folders for PowerShell', () => {
  const startup = start(
    session(['C:\\docs', 'C:\\Work\\app', "D:\\it's $data"]),
    'c:\\work\\app',
    'win32'
  )
  expect(startup.cwd).toBe('C:\\Work\\app')
  expect(addedFolders(startup.command, 'powershell')).toEqual(['C:\\docs', "D:\\it's $data"])
})

it('leaves single-folder sessions and real CLI resumes in their own folder', () => {
  const single = start(session(['/docs']), '/work/app')
  expect(single.cwd).toBe('/docs')
  expect(single.command).not.toContain('--add-dir')

  const cli = start(session(['/docs', '/work/app'], 'antigravity-cli'), '/work/app')
  expect(cli.cwd).toBe('/docs')
  expect(cli.command).not.toContain('--add-dir')
})

it('hands off into the target workspace’s folder', () => {
  const initialCwd = (folders: string[], targetWorkspacePath: string) =>
    prepareAiVaultSessionContinuation({
      session: session(folders),
      targetWorktreeId: 'target',
      targetWorkspacePath
    }).initialCwd
  expect(initialCwd(['/docs', '/work/app'], '/work/app')).toBe('/work/app')
  expect(initialCwd(['/docs', '/work/app'], '/work/other')).toBe('/docs')
  expect(initialCwd(['/docs'], '/work/app')).toBe('/docs')
})
