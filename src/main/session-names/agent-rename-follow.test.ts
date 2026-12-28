import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { agentTitleChange } from '../ai-vault/session-names/agent-rename-follow'
import { agentTitleKey, AgentTitleMemory } from './agent-title-memory'
import { chatRenames } from './chat-renames-in-flight'

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'orca-agent-titles-'))
})
afterEach(() => {
  vi.useRealTimers()
  return rm(directory, { recursive: true, force: true })
})

it('takes a title for a rename only when it changed after the name Orca gave', async () => {
  const key = agentTitleKey('chat', 'session')
  await new AgentTitleMemory(directory).note(key, 'Refunds')
  const seen = (await new AgentTitleMemory(directory).load()).get(key)
  if (!seen) {
    throw new Error('the name given was not kept')
  }
  const after = seen.at + 1
  expect(agentTitleChange(seen, { title: 'Refunds', at: after })).toBe('none')
  expect(agentTitleChange(seen, { title: 'Billing', at: after })).toBe('changed')
  // This scan began before the rename, so it may have read the name from before it.
  expect(agentTitleChange(seen, { title: 'Hello', at: seen.at - 1 })).toBe('none')
  expect(agentTitleChange(undefined, { title: 'Hello', at: after })).toBe('first')
})

it('distrusts every scan begun before the agent answered a rename', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_000 })
  let answer = (): void => {}
  const rename = chatRenames.track(
    'chat',
    new Promise((resolve) => {
      answer = () => resolve({ outcome: 'renamed' })
    })
  )
  expect(chatRenames.mayPredateRename('chat', 61_000)).toBe(true)
  vi.setSystemTime(2_000)
  answer()
  await rename
  expect(chatRenames.mayPredateRename('chat', 2_000)).toBe(true)
  expect(chatRenames.mayPredateRename('chat', 2_001)).toBe(false)
  expect(chatRenames.mayPredateRename('other chat', 1_000)).toBe(false)
})
