import type { getNativeOpenCodeSqliteClient } from '../opencode/reader-transport/session-scanner-opencode-sqlite-shared-client'

export type AntigravitySummaryColumn = 'workspaces' | 'titles' | 'folders'

export function readAntigravitySummaryColumn(
  client: Awaited<ReturnType<typeof getNativeOpenCodeSqliteClient>>,
  which: AntigravitySummaryColumn,
  dbPath: string,
  conversationIds: readonly string[],
  signal?: AbortSignal
): Promise<[string, string][] | null> {
  if (which === 'folders') {
    return client.readAntigravitySummaryFolders({ dbPath, conversationIds }, signal)
  }
  return which === 'titles'
    ? client.readAntigravitySummaryTitles({ dbPath, conversationIds }, signal)
    : client.readAntigravitySummaryWorkspaces({ dbPath, conversationIds }, signal)
}
