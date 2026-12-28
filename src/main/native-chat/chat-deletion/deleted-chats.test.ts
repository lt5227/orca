import { afterEach, expect, it } from 'vitest'
import { projectStructuredAiVaultSessions } from '../../ai-vault/structured-sessions/structured-session-ownership'
import {
  historySession,
  installChats,
  PROVIDER_SESSION
} from '../../ai-vault/structured-sessions/structured-session-ownership.test-support'
import Database from '../../sqlite/sync-database'
import {
  readDeletedChats,
  stampDeletedChats,
  writeDeletedChat
} from '../agent-session-journal/maintenance/journal-deleted-chats'
import { setStructuredAgentSessionHost } from '../agent-session-wire/host/structured-agent-session-registry'
import type { AiVaultSession } from '../../../shared/ai-vault/contracts/ai-vault-types'
import { DeletedChats, type DeletedChat } from './deleted-chats'

const DELETED_AT = Date.parse('2026-12-24T12:00:00.000Z')
const BEFORE = '2026-12-24T11:00:00.000Z'
const AFTER = '2026-12-24T13:00:00.000Z'

const chat = (deletedAt?: number, provider = 'codex'): DeletedChat => ({
  chatId: 'chat-1',
  sessionIds: ['chat-1'],
  conversations: [{ provider, providerSessionId: PROVIDER_SESSION }],
  ...(deletedAt === undefined ? {} : { deletedAt })
})

afterEach(() => setStructuredAgentSessionHost(null))

function listed(deleted: DeletedChats, row: Partial<AiVaultSession>): boolean {
  Object.assign(installChats([]), { deletedChats: deleted })
  const result = { sessions: [historySession(row)], issues: [], scannedAt: AFTER }
  return projectStructuredAiVaultSessions(result, () => true).sessions.length === 1
}

it('lists a deleted conversation again only once its agent used it after the delete', () => {
  const conversation = { provider: 'codex', providerSessionId: PROVIDER_SESSION }
  const deleted = new DeletedChats([chat(DELETED_AT)])
  expect(listed(deleted, { updatedAt: BEFORE, modifiedAt: BEFORE })).toBe(false)
  // The stopping agent's last lines are no later use.
  expect(listed(deleted, { updatedAt: '2026-12-24T12:00:02.000Z', modifiedAt: BEFORE })).toBe(false)
  expect(deleted.hasConversation(conversation)).toBe(true)

  expect(listed(deleted, { updatedAt: AFTER, modifiedAt: AFTER })).toBe(true)
  expect(deleted.hasConversation(conversation)).toBe(false)
  expect(deleted.hasSession('chat-1')).toBe(true)

  deleted.add(chat(Date.parse(AFTER)))
  expect(listed(deleted, { updatedAt: AFTER, modifiedAt: AFTER })).toBe(false)
})

it('counts unarchiving in Codex as use, and neither its compression nor another agent’s file time', () => {
  const touched = { updatedAt: BEFORE, modifiedAt: AFTER }
  expect(listed(new DeletedChats([chat(DELETED_AT)]), touched)).toBe(true)
  expect(
    listed(new DeletedChats([chat(DELETED_AT)]), { ...touched, filePath: '/s/rollout-x.jsonl.zst' })
  ).toBe(false)
  expect(
    listed(new DeletedChats([chat(DELETED_AT, 'claude')]), { ...touched, agent: 'claude' })
  ).toBe(false)
})

it('times a tombstone an older build left, once, and never one it can already date', () => {
  const db = new Database(':memory:')
  db.exec('CREATE TABLE agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT)')
  writeDeletedChat(db, chat())
  // Until it is timed, nothing proves the use came later.
  expect(listed(new DeletedChats(readDeletedChats(db)), { updatedAt: AFTER })).toBe(false)
  stampDeletedChats(db, DELETED_AT)
  stampDeletedChats(db, Date.parse(AFTER) + 60_000)
  expect(readDeletedChats(db)).toEqual([chat(DELETED_AT)])
  expect(listed(new DeletedChats(readDeletedChats(db)), { updatedAt: AFTER })).toBe(true)
  db.close()
})
