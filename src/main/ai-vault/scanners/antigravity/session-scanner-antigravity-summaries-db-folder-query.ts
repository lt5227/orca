import { extractString } from '../../../../shared/text/trimmed-string'
import { asRecord } from '../../parsing/session-record-fields'
import { ANTIGRAVITY_FOLDER_SEPARATOR } from './session-scanner-antigravity-metadata'
import {
  boundedConversationIds,
  ID_QUERY_CHUNK,
  MAX_ID_LENGTH,
  MAX_PATH_LENGTH,
  MAX_WORKSPACE_URIS_JSON_BYTES,
  SUMMARY_TABLE,
  type OpenedAntigravitySummaryDb
} from './session-scanner-antigravity-summaries-db-query'

/** Joined folder lists of multi-folder conversations; other conversations are omitted. */
export function queryAntigravitySummaryFolders(
  opened: Pick<OpenedAntigravitySummaryDb, 'db' | 'hasWorkspaceUris' | 'listWorkspaceFolders'>,
  conversationIds: readonly string[]
): [string, string][] | null {
  if (!opened.hasWorkspaceUris) {
    return null
  }
  const ids = boundedConversationIds(conversationIds)
  const foldersById: [string, string][] = []
  for (let start = 0; start < ids.length; start += ID_QUERY_CHUNK) {
    const chunk = ids.slice(start, start + ID_QUERY_CHUNK)
    const query = [
      'SELECT conversation_id, workspace_uris',
      `FROM ${SUMMARY_TABLE}`,
      `WHERE conversation_id IN (${chunk.map(() => '?').join(', ')})`,
      `AND typeof(workspace_uris) = 'text' AND octet_length(workspace_uris) <= ${MAX_WORKSPACE_URIS_JSON_BYTES}`,
      "AND instr(workspace_uris, ',') > 0"
    ].join(' ')
    for (const row of opened.db.prepare(query).iterate(...chunk)) {
      const record = asRecord(row)
      const id = record ? extractString(record.conversation_id) : null
      if (!id || id.length > MAX_ID_LENGTH) {
        continue
      }
      const folders = opened
        .listWorkspaceFolders(parseUris(record?.workspace_uris))
        .filter((path) => path.length <= MAX_PATH_LENGTH)
      if (folders.length > 1) {
        foldersById.push([id, folders.join(ANTIGRAVITY_FOLDER_SEPARATOR)])
      }
    }
  }
  return foldersById
}

function parseUris(raw: unknown): unknown {
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
