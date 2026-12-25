import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type {
  SessionGroupOperation,
  SessionGroupPlacement
} from '../../shared/session-groups/session-group-types'
import { nameGivenInOrca } from '../../shared/session-groups/session-names'
import { SessionGroupStore } from './session-group-store'

let directory: string
let store: SessionGroupStore

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'orca-session-groups-'))
  store = new SessionGroupStore(directory)
})
afterEach(() => rm(directory, { recursive: true, force: true }))

const codex = (
  sessionId: string,
  rest?: Partial<SessionGroupPlacement>
): SessionGroupPlacement => ({
  id: `member-${sessionId}`,
  agent: 'codex',
  sessionId,
  ...rest
})

const create = (
  id: string,
  parentId: string | null = null,
  repoId = 'repo'
): SessionGroupOperation => ({
  type: 'create-group',
  group: { id, repoId, parentId, name: id }
})

async function run(...operations: SessionGroupOperation[]): Promise<void> {
  for (const operation of operations) {
    await store.apply(operation, 1)
  }
}

async function placements(): Promise<Record<string, string | null>> {
  const { members } = await store.load()
  return Object.fromEntries(
    members.map((member) => [member.sessionId ?? member.id, member.groupId])
  )
}

it('keeps a session in one group, whichever of its ids names it', async () => {
  await run(
    create('1225'),
    create('1226'),
    { type: 'place', groupId: '1225', sessions: [codex('a')] },
    // Continued as an Orca chat, then moved by the chat's id alone.
    { type: 'learn', sessions: [codex('a', { chatId: 'chat-a' })] },
    {
      type: 'place',
      groupId: '1226',
      sessions: [{ id: 'other', agent: 'codex', chatId: 'chat-a' }]
    }
  )
  expect(await placements()).toEqual({ a: '1226' })
})

it('merges a chat started from a group with the session history lists it as', async () => {
  await run(
    create('1225'),
    {
      type: 'place',
      groupId: '1225',
      sessions: [{ id: 'new', agent: 'codex', chatId: 'chat', alias: 'Login' }]
    },
    { type: 'rename-session', session: codex('a'), alias: 'Listed first' },
    { type: 'learn', sessions: [codex('a', { chatId: 'chat' })] }
  )
  const { members } = await store.load()
  expect(members).toMatchObject([
    { id: 'new', groupId: '1225', sessionId: 'a', chatId: 'chat', alias: 'Login' }
  ])
})

it('never loses sessions when groups are dissolved, moved or archived', async () => {
  await run(
    create('1225'),
    create('1226'),
    create('search', '1225'),
    { type: 'place', groupId: '1225', sessions: [codex('a', { alias: 'Kept name' })] },
    { type: 'place', groupId: 'search', sessions: [codex('b'), codex('c')] },
    { type: 'move-subgroup', groupId: 'search', parentId: '1226' }
  )
  expect(await placements()).toEqual({ a: '1225', b: 'search', c: 'search' })
  await run({ type: 'dissolve-group', groupId: 'search' })
  expect(await placements()).toEqual({ a: '1225', b: '1226', c: '1226' })
  await run({ type: 'archive-iteration', groupId: '1226', archived: true })
  // An archived iteration takes no sessions, so this one stays where it is.
  await run({ type: 'place', groupId: '1226', sessions: [codex('a')] })
  expect(await placements()).toEqual({ a: '1225', b: '1226', c: '1226' })
  await run({ type: 'dissolve-group', groupId: '1225' })
  const { members } = await store.load()
  expect(members.find(({ sessionId }) => sessionId === 'a')).toMatchObject({
    groupId: null,
    alias: 'Kept name'
  })
})

it('nests one level deep and never across projects', async () => {
  await run(create('1225'), create('other', null, 'repo-2'), create('search', '1225'))
  await run(create('too-deep', 'search'), {
    type: 'move-subgroup',
    groupId: 'search',
    parentId: 'other'
  })
  const { groups } = await store.load()
  expect(groups.map(({ id, parentId }) => [id, parentId])).toEqual([
    ['1225', null],
    ['other', null],
    ['search', '1225']
  ])
})

it('returns a deleted session to its group once it is listed again', async () => {
  await run(
    create('1225'),
    { type: 'place', groupId: '1225', sessions: [codex('a')] },
    { type: 'mark-missing', memberIds: ['member-a'], missing: true }
  )
  expect((await store.load()).members[0]).toMatchObject({ groupId: '1225', missing: true })
  await run({ type: 'learn', sessions: [codex('a')] })
  expect((await store.load()).members[0]).toMatchObject({ groupId: '1225', missing: undefined })
})

it('reads back what it wrote and drops only damaged entries', async () => {
  await run(create('1225'), { type: 'place', groupId: '1225', sessions: [codex('a'), codex('b')] })
  const file = join(directory, 'session-groups.json')
  expect(await new SessionGroupStore(directory).load()).toEqual(await store.load())
  const saved = JSON.parse(await readFile(file, 'utf8'))
  delete saved.members[0].agent
  await writeFile(file, JSON.stringify(saved))
  const { groups, members } = await new SessionGroupStore(directory).load()
  expect(groups).toHaveLength(1)
  expect(members.map(({ sessionId }) => sessionId)).toEqual(['b'])
})

it('sets an unreadable file aside instead of overwriting it', async () => {
  await writeFile(join(directory, 'session-groups.json'), '{"version":1,"groups":[')
  await run(create('1225'))
  const names = await readdir(directory)
  const aside = names.find((name) => name.startsWith('session-groups.json.unreadable-'))
  expect(aside && (await readFile(join(directory, aside), 'utf8'))).toBe('{"version":1,"groups":[')
  expect((await new SessionGroupStore(directory).load()).groups).toHaveLength(1)
})

it('does not count learning what it already knows as a change', async () => {
  const learn: SessionGroupOperation = {
    type: 'learn',
    sessions: [codex('a', { chatId: 'chat-a', workspaceId: 'w' })]
  }
  await run(create('1225'), { type: 'place', groupId: '1225', sessions: [codex('a')] })
  expect((await store.apply(learn, 1)).changed).toBe(true)
  expect((await store.apply(learn, 1)).changed).toBe(false)
})

it('shows a name given in Orca until the agent renames the session', async () => {
  const listed = (title: string, rest?: Partial<SessionGroupPlacement>): SessionGroupOperation => ({
    type: 'learn',
    sessions: [
      codex('a', {
        snapshot: {
          id: 'local:codex:a',
          executionHostId: 'local',
          agent: 'codex',
          sessionId: 'a',
          title,
          titleKind: 'named',
          cwd: null,
          branch: null,
          model: null,
          filePath: '/codex/a.jsonl',
          codexHome: null,
          createdAt: null,
          updatedAt: null,
          modifiedAt: '2026-01-01T00:00:00.000Z',
          messageCount: 1,
          totalTokens: 0,
          previewMessages: [],
          queuedMessageCount: 0,
          resumeCommand: '',
          subagent: null,
          subagentTranscriptCount: 0
        },
        ...rest
      })
    ]
  })
  const shown = async (title: string): Promise<string> => {
    const [member] = (await new SessionGroupStore(directory).load()).members
    return nameGivenInOrca(member, title) ?? title
  }
  const rename = (alias: string, over: string): SessionGroupOperation => ({
    type: 'rename-session',
    session: codex('a'),
    alias,
    over
  })

  await run(rename('Refunds', 'Hello'), listed('Hello'))
  expect(await shown('Hello')).toBe('Refunds')

  // Going back to the first title is a rename too.
  await run(listed('Billing'), listed('Hello'))
  expect(await shown('Hello')).toBe('Hello')

  await run(rename('Refunds v2', 'Hello'), listed('Hello'))
  expect(await shown('Hello')).toBe('Refunds v2')

  // Continued as an Orca chat, it is listed by the chat's own title, which nobody renamed.
  await run(listed('Chat title', { chatId: 'chat-a' }))
  expect(await shown('Chat title')).toBe('Refunds v2')
  await run(listed('Renamed chat', { chatId: 'chat-a' }))
  expect(await shown('Renamed chat')).toBe('Renamed chat')
})
