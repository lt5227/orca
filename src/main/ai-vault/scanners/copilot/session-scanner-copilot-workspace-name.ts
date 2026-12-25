import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { extractString } from '../../../../shared/text/trimmed-string'
import { wslGatedReadFile } from '../../../native-chat/transcript-filesystem/wsl-transcript-fs-access'
import { WslTranscriptFsError } from '../../../native-chat/transcript-filesystem/wsl-transcript-fs-error'
import type { SidecarEnrichment } from '../../parse-cache/session-scanner-sidecar-enrichment'
import type { SessionSidecarObservation } from '../../parse-cache/session-sidecar-stat'
import { asRecord } from '../../parsing/session-record-fields'
import { normalizeTitleText } from '../../parsing/session-scanner-text-normalization'
import { throwIfAiVaultScanCancelled } from '../../scan-lifecycle/ai-vault-scan-cancellation'

// Copilot's own file is a few hundred bytes.
const MAX_WORKSPACE_BYTES = 16 * 1024

/** `/rename` writes only this file beside the session's events.jsonl. */
export function copilotWorkspacePath(transcriptPath: string): string | undefined {
  return /[\\/]events\.jsonl$/.test(transcriptPath)
    ? `${transcriptPath.slice(0, -'events.jsonl'.length)}workspace.yaml`
    : undefined
}

export async function nameCopilotSession(
  session: AiVaultSession | null,
  sidecar: SessionSidecarObservation | undefined,
  signal?: AbortSignal
): Promise<SidecarEnrichment> {
  if (!session || typeof sidecar !== 'object' || sidecar.sizeBytes > MAX_WORKSPACE_BYTES) {
    return { session, refused: sidecar === 'unknown' }
  }
  try {
    const content = await wslGatedReadFile(sidecar.path, 'utf-8', 'scan', signal)
    const title = await copilotGivenName(content)
    return { session: title ? { ...session, title, titleKind: 'named' } : session, refused: false }
  } catch (error) {
    throwIfAiVaultScanCancelled(signal)
    return { session, refused: error instanceof WslTranscriptFsError }
  }
}

/** The user's name; `name` alone also holds the first prompt. */
export async function copilotGivenName(content: string): Promise<string | null> {
  // The scanner process has a size budget, and few users have a file to read here.
  const { parse: parseYaml } = await import('yaml')
  const workspace = asRecord(parseYaml(content, { maxAliasCount: 0 }))
  return workspace?.user_named === true
    ? normalizeTitleText(extractString(workspace.name) ?? '') || null
    : null
}
