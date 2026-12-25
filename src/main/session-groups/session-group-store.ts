import { readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { AtomicSnapshotWriter } from '../persistence/atomic-snapshot-writer'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { applySessionGroupOperation } from '../../shared/session-groups/session-group-operations'
import { parseSessionGroupsDocument } from '../../shared/session-groups/session-group-schema'
import {
  EMPTY_SESSION_GROUPS,
  type SessionGroupOperation,
  type SessionGroupsState
} from '../../shared/session-groups/session-group-types'

const SESSION_GROUPS_FILE_NAME = 'session-groups.json'

/** The user's session groups, in a file of their own so the profile's format stays untouched. */
export class SessionGroupStore {
  private readonly filePath: string
  private readonly writer: AtomicSnapshotWriter
  private state: SessionGroupsState | null = null
  private loading: Promise<SessionGroupsState> | null = null

  constructor(profileDirectory: string) {
    this.filePath = join(profileDirectory, SESSION_GROUPS_FILE_NAME)
    this.writer = new AtomicSnapshotWriter(() => this.filePath, { fileMode: 0o600 })
  }

  /** Rejects when the file exists but can't be read, so nothing overwrites groups still on disk. */
  load(): Promise<SessionGroupsState> {
    if (this.state) {
      return Promise.resolve(this.state)
    }
    this.loading ??= this.read()
      .then((state) => (this.state = state))
      .finally(() => {
        this.loading = null
      })
    return this.loading
  }

  async apply(
    operation: SessionGroupOperation,
    now = Date.now()
  ): Promise<{ state: SessionGroupsState; changed: boolean }> {
    await this.load()
    const previous = this.state ?? EMPTY_SESSION_GROUPS
    const next = applySessionGroupOperation(previous, operation, now)
    if (next === previous) {
      return { state: previous, changed: false }
    }
    this.state = next
    try {
      await this.writer.write(() => JSON.stringify({ version: 1, ...this.state }))
    } catch (error) {
      if (this.state === next) {
        this.state = previous
      }
      throw error
    }
    return { state: this.state, changed: true }
  }

  private async read(): Promise<SessionGroupsState> {
    let text: string
    try {
      text = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if (isDefinitiveAbsence(error)) {
        return EMPTY_SESSION_GROUPS
      }
      throw error
    }
    const parsed = parseSessionGroupsDocument(parseJson(text))
    if (parsed) {
      return parsed
    }
    // Set aside, never overwritten: a newer build's file or a damaged one can still be recovered.
    await rename(this.filePath, `${this.filePath}.unreadable-${Date.now()}`)
    return EMPTY_SESSION_GROUPS
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
