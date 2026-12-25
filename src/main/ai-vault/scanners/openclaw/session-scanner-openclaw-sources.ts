import { join } from 'node:path'
import type { AiVaultScanIssue } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { wslGatedReaddir } from '../../../native-chat/transcript-filesystem/wsl-transcript-fs-access'
import { throwIfAiVaultScanCancelled } from '../../scan-lifecycle/ai-vault-scan-cancellation'
import type { AiVaultScanOptions, SessionFileDiscovery } from '../../session-scanner-types'
import { discoverStandaloneSqliteSessions } from '../opencode/sqlite/session-scanner-opencode-sqlite-discovery'
import { OPENCLAW_AGENT_SOURCE } from './openclaw-session-layout'

/** Newer OpenClaw versions keep the sessions of each of their agents in a database. */
export function openClawDatabaseDiscoveries(
  options: AiVaultScanOptions,
  wslHomeDirs: readonly string[],
  limit: number,
  issues: AiVaultScanIssue[]
): Promise<SessionFileDiscovery>[] {
  return OPENCLAW_AGENT_SOURCE.rootDirs(options, wslHomeDirs).map(
    async (rootDir): Promise<SessionFileDiscovery> => {
      const found = await Promise.all(
        (await agentNames(rootDir, options.signal)).map((name) =>
          discoverStandaloneSqliteSessions(
            'openclaw',
            join(rootDir, name, 'agent', 'openclaw-agent.sqlite'),
            options,
            limit,
            issues
          )
        )
      )
      const scoped = found.some(({ scopeFiles }) => scopeFiles)
      return {
        agent: 'openclaw',
        rootDir,
        files: found.flatMap(({ files }) => files),
        ...(scoped ? { scopeFiles: found.flatMap(({ scopeFiles }) => scopeFiles ?? []) } : {})
      }
    }
  )
}

async function agentNames(rootDir: string, signal: AbortSignal | undefined): Promise<string[]> {
  try {
    const entries = await wslGatedReaddir(rootDir, 'scan', signal)
    return entries.filter((entry) => entry.isDirectory()).map(({ name }) => name)
  } catch {
    // The search for .jsonl files reads this folder too and reports what is wrong with it.
    throwIfAiVaultScanCancelled(signal)
    return []
  }
}
