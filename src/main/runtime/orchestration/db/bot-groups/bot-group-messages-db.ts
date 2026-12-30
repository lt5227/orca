import type Database from '../../../../sqlite/sync-database'
import { BotGroupMessageSchema } from '../../../../../shared/bots/groups/bot-group-schema'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { BotGroupMessage, BotGroupTurn } from '../../../../../shared/bots/groups/bot-group'

const MessageRecordSchema = lazyZodSchema(() => BotGroupMessageSchema.omit({ sequence: true }))
export type PendingGroupTurn = { message: BotGroupMessage; turn: BotGroupTurn }

export function runBotGroupTransaction(db: Database.Database, work: () => void): void {
  db.exec('SAVEPOINT bot_group_write')
  try {
    work()
    db.exec('RELEASE bot_group_write')
  } catch (error) {
    db.exec('ROLLBACK TO bot_group_write')
    db.exec('RELEASE bot_group_write')
    throw error
  }
}

export class BotGroupMessageStore {
  constructor(private readonly db: Database.Database) {}

  private messageRowFromDb(row: Record<string, unknown>): BotGroupMessage {
    const message = MessageRecordSchema.parse(JSON.parse(String(row.record)))
    const workers = this.db.prepare(
      'SELECT dispatch_id FROM bot_group_worker_operations WHERE operation_id = ? ORDER BY rowid'
    )
    return {
      ...message,
      sequence: Number(row.sequence),
      turns: message.turns.map(({ workerDispatchIds: _stored, ...turn }) => {
        const dispatchIds = workers
          .all(turn.operationId)
          .map((worker) => String(worker.dispatch_id))
        return dispatchIds.length > 0 ? { ...turn, workerDispatchIds: dispatchIds } : turn
      })
    }
  }

  private linkOperation(operationId: string, messageId: string): void {
    this.db
      .prepare('INSERT INTO bot_group_operations(operation_id, message_id) VALUES (?, ?)')
      .run(operationId, messageId)
  }

  listBotGroupMessages(
    groupId: string,
    limit = 40,
    beforeSequence = Number.MAX_SAFE_INTEGER
  ): BotGroupMessage[] {
    return this.messagePage(groupId, limit, beforeSequence)
  }

  listBotGroupRoomMessages(
    groupId: string,
    threadId: string | undefined,
    limit = 40,
    beforeSequence = Number.MAX_SAFE_INTEGER
  ): BotGroupMessage[] {
    return this.messagePage(groupId, limit, beforeSequence, threadId ?? '')
  }

  private messagePage(
    groupId: string,
    limit: number,
    beforeSequence: number,
    room?: string
  ): BotGroupMessage[] {
    const roomFilter =
      room === undefined ? '' : " AND coalesce(json_extract(record, '$.threadId'), '') = ?"
    const params =
      room === undefined ? [groupId, beforeSequence, limit] : [groupId, beforeSequence, room, limit]
    return this.db
      .prepare(
        `SELECT sequence, record FROM bot_group_messages WHERE group_id = ? AND sequence < ?${roomFilter} ORDER BY sequence DESC LIMIT ?`
      )
      .all(...params)
      .toReversed()
      .map((row) => this.messageRowFromDb(row))
  }

  /** Reuse a large room check only until this connection or another writer changes the database. */
  changeStamp(): string | undefined {
    const row = this.db
      .prepare('SELECT total_changes() AS local, data_version AS external FROM pragma_data_version')
      .get()
    return row ? `${String(row.local)}:${String(row.external)}` : undefined
  }

  latestThreadSequence(groupId: string, threadId: string): number {
    const row = this.db
      .prepare(
        `SELECT sequence FROM bot_group_messages WHERE group_id = ?
         AND coalesce(json_extract(record, '$.threadId'), '') = ? ORDER BY sequence DESC LIMIT 1`
      )
      .get(groupId, threadId)
    return row ? Number(row.sequence) : 0
  }

  /** Work can be owed before a native session starts, or after its turn ends. */
  roomHasOutstandingWork(groupId: string, threadId?: string): boolean {
    const room = threadId ?? null
    return !!this.db
      .prepare(
        `SELECT 1 FROM bot_group_reply_intents WHERE group_id = ? AND thread_id IS ?
         UNION ALL
         SELECT 1 FROM bot_group_pending p
           JOIN bot_group_operations o ON o.operation_id = p.operation_id
           JOIN bot_group_messages m ON m.id = o.message_id
           WHERE p.group_id = ? AND json_extract(m.record, '$.threadId') IS ?
         UNION ALL
         SELECT 1 FROM bot_group_messages m, json_each(m.record, '$.remoteAsks') ask
           WHERE m.group_id = ? AND coalesce(json_extract(m.record, '$.threadId'), '') = ?
             AND json_extract(ask.value, '$.reply') IS NULL
             AND json_extract(ask.value, '$.state') IS NOT 'failed'
         LIMIT 1`
      )
      .get(groupId, room, groupId, room, groupId, threadId ?? '')
  }

  private messageByReference(
    kind: 'message' | 'remoteAsk' | 'operation',
    id: string
  ): BotGroupMessage | null {
    const source = {
      message: '?',
      remoteAsk: '(SELECT message_id FROM bot_group_remote_asks WHERE request_id = ?)',
      operation: '(SELECT message_id FROM bot_group_operations WHERE operation_id = ?)'
    }[kind]
    const row = this.db
      .prepare(`SELECT id, sequence, group_id, record FROM bot_group_messages WHERE id = ${source}`)
      .get(id)
    if (!row) {
      return null
    }
    const message = this.messageRowFromDb(row)
    return message.id === row.id && message.groupId === row.group_id ? message : null
  }

  getBotGroupMessage(id: string): BotGroupMessage | null {
    return this.messageByReference('message', id)
  }

  getBotGroupRemoteAskMessage(requestId: string): BotGroupMessage | null {
    return this.messageByReference('remoteAsk', requestId)
  }

  getBotGroupOperationMessage(operationId: string): BotGroupMessage | null {
    return this.messageByReference('operation', operationId)
  }

  appendBotGroupMessage(
    message: Omit<BotGroupMessage, 'sequence'>,
    contexts = new Map<string, string>()
  ): BotGroupMessage {
    runBotGroupTransaction(this.db, () => {
      this.db
        .prepare('INSERT INTO bot_group_messages(id, group_id, record) VALUES (?, ?, ?)')
        .run(message.id, message.groupId, JSON.stringify(message))
      for (const { requestId } of message.remoteAsks ?? []) {
        this.db
          .prepare(
            'INSERT OR IGNORE INTO bot_group_remote_asks(request_id, message_id) VALUES (?, ?)'
          )
          .run(requestId, message.id)
      }
      for (const { operationId } of message.turns) {
        this.linkOperation(operationId, message.id)
        const context = contexts.get(operationId)
        if (context !== undefined) {
          this.db
            .prepare(
              'INSERT INTO bot_group_pending(operation_id, group_id, context) VALUES (?, ?, ?)'
            )
            .run(operationId, message.groupId, context)
        }
      }
    })
    const stored = this.getBotGroupMessage(message.id)
    if (!stored) {
      throw new Error('The group message was not stored.')
    }
    return stored
  }

  updateBotGroupMessage({ sequence: _sequence, ...message }: BotGroupMessage): void {
    const turns = message.turns.map(({ workerDispatchIds: _workers, ...turn }) => turn)
    this.db
      .prepare('UPDATE bot_group_messages SET record = ? WHERE id = ? AND group_id = ?')
      .run(JSON.stringify({ ...message, turns }), message.id, message.groupId)
  }

  retargetBotGroupMessage(messageId: string, operationId: string): void {
    const message = this.getBotGroupMessage(messageId)
    if (!message?.turns[0]) {
      return
    }
    runBotGroupTransaction(this.db, () => {
      const { error: _error, failure: _failure, ...turn } = message.turns[0]
      this.updateBotGroupMessage({ ...message, turns: [{ ...turn, operationId }] })
      this.linkOperation(operationId, messageId)
    })
  }

  bindBotGroupWorker(dispatchId: string, operationId: string): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO bot_group_worker_operations(dispatch_id, operation_id) VALUES (?, ?)'
      )
      .run(dispatchId, operationId)
  }

  getBotGroupWorkerOperation(dispatchId: string): string | null {
    const row = this.db
      .prepare('SELECT operation_id FROM bot_group_worker_operations WHERE dispatch_id = ?')
      .get(dispatchId)
    return row ? String(row.operation_id) : null
  }

  listPendingBotGroupTurns(): PendingGroupTurn[] {
    return this.db
      .prepare('SELECT operation_id FROM bot_group_pending')
      .all()
      .flatMap((row) => {
        const message = this.getBotGroupOperationMessage(String(row.operation_id))
        const turn = message?.turns.find((turn) => turn.operationId === row.operation_id)
        return message && turn ? [{ message, turn }] : []
      })
  }

  getBotGroupPendingContext(operationId: string): string | null {
    const row = this.db
      .prepare('SELECT context FROM bot_group_pending WHERE operation_id = ?')
      .get(operationId)
    return row ? String(row.context) : null
  }

  markBotGroupOperationsDelivered(operationIds: readonly string[]): void {
    const remove = this.db.prepare('DELETE FROM bot_group_pending WHERE operation_id = ?')
    for (const operationId of operationIds) {
      remove.run(operationId)
    }
  }

  findBotGroupMailLine(sessionId: string, mailId: string): BotGroupMessage | null {
    const prefix = `mail:${sessionId}:`
    const id = this.db
      .prepare(
        `SELECT id FROM bot_group_messages WHERE id >= ? AND id < ? AND instr(id, ?) > 0
       ORDER BY sequence DESC`
      )
      .all(prefix, `${prefix}\uffff`, mailId)
      .map((row) => String(row.id))
      .find((candidate) =>
        candidate.slice(prefix.length).split('#', 1)[0]?.split(',').includes(mailId)
      )
    return id ? this.getBotGroupMessage(id) : null
  }
}
