import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as z from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { readActiveProfileDirectory } from '../orca-profiles/active-profile-directory'
import { AtomicSnapshotWriter } from '../persistence/atomic-snapshot-writer'

const FILE_NAME = 'agent-session-titles.json'

export type SeenAgentTitle = {
  title: string
  /** When the scan that read it began, or when the agent took it from Orca. */
  at: number
}

const Document = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    titles: z.record(z.string(), z.object({ title: z.string(), at: z.number() }))
  })
)

/** The title each chat's agent last showed; only a change from it can be a rename there. */
export class AgentTitleMemory {
  private readonly filePath: string
  private readonly writer: AtomicSnapshotWriter
  private titles: Promise<Map<string, SeenAgentTitle>> | null = null

  constructor(profileDirectory: string) {
    this.filePath = join(profileDirectory, FILE_NAME)
    this.writer = new AtomicSnapshotWriter(() => this.filePath, { fileMode: 0o600 })
  }

  load(): Promise<Map<string, SeenAgentTitle>> {
    this.titles ??= this.read()
    return this.titles
  }

  /** Keeps a title the agent just took from Orca. */
  async note(key: string, title: string): Promise<void> {
    try {
      const titles = await this.load()
      titles.set(key, { title, at: Date.now() })
      await this.save()
    } catch (error) {
      console.warn('[session-names] could not keep the title given to the agent:', error)
    }
  }

  async save(): Promise<void> {
    const titles = await this.load()
    await this.writer.write(() =>
      JSON.stringify({ version: 1, titles: Object.fromEntries(titles) })
    )
  }

  private async read(): Promise<Map<string, SeenAgentTitle>> {
    try {
      const parsed = Document.safeParse(JSON.parse(await readFile(this.filePath, 'utf8')))
      return new Map(parsed.success ? Object.entries(parsed.data.titles) : [])
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        console.warn('[session-names] starting over with the agent titles seen:', error)
      }
      return new Map()
    }
  }
}

/** One chat can go on in another agent session, whose own title is no rename. */
export function agentTitleKey(chatId: string, agentSessionId: string): string {
  return `${chatId}\0${agentSessionId}`
}

let memory: AgentTitleMemory | null = null

export async function agentTitleMemory(): Promise<AgentTitleMemory> {
  if (!memory) {
    const directory = await readActiveProfileDirectory()
    memory ??= new AgentTitleMemory(directory)
  }
  return memory
}
