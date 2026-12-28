import { Readable } from 'node:stream'
import { expect, it } from 'vitest'
import { learnUnderName, titleUnderName } from '../../shared/session-groups/session-names'
import { createCodebuddySessionResumeState } from '../ai-vault/scanners/codebuddy/session-scanner-codebuddy-parser'
import { copilotGivenName } from '../ai-vault/scanners/copilot/session-scanner-copilot-workspace-name'
import { parseClineSessionDocuments } from '../ai-vault/scanners/cline/session-scanner-cline-parser'

const file = { path: '/s/a/a.json', mtimeMs: 1, modifiedAt: '2026-01-01T00:00:00.000Z' }

it('takes from Copilot only a name the user gave', async () => {
  expect(await copilotGivenName('id: a\nname: "Refunds: part 2"\nuser_named: true\n')).toBe(
    'Refunds: part 2'
  )
  expect(await copilotGivenName('id: a\nname: |-\n  Refunds\nuser_named: true\n')).toBe('Refunds')
  expect(await copilotGivenName('id: a\nname: fix the refund bug\nuser_named: false\n')).toBeNull()
  expect(await copilotGivenName('id: a\nsummary: fix the refund bug\n')).toBeNull()
})

it('keeps a CodeBuddy rename over the summaries written after it', async () => {
  const state = createCodebuddySessionResumeState(file)
  const title = async () => {
    const session = await state.finalize('linux')
    return [session?.title, session?.titleKind]
  }
  state.consumeLine('{"type":"message","role":"user","content":"fix the refund bug"}')
  state.consumeLine('{"type":"summary","summary":"Refund bug"}')
  expect(await title()).toEqual(['Refund bug', undefined])
  state.consumeLine('{"type":"custom-title","customTitle":"Refunds"}')
  state.consumeLine('{"type":"summary","summary":"Refund bug, continued"}')
  expect(await title()).toEqual(['Refunds', 'named'])
  state.consumeLine('{"type":"custom-title","customTitle":"Refunds v2"}')
  expect(await title()).toEqual(['Refunds v2', 'named'])
})

it('tells a Cline rename from the title Cline made of the first prompt', async () => {
  const title = async (prompt: string, given: string) => {
    const manifest = JSON.stringify({ session_id: 'a', prompt, metadata: { title: given } })
    const session = await parseClineSessionDocuments(
      file,
      Readable.from([Buffer.from(manifest)]),
      () => Readable.from([Buffer.from('{}')]),
      'linux',
      {}
    )
    return [session?.title, session?.titleKind]
  }
  const prompt = '<user_input mode="act">fix the refund bug\nand add a test</user_input>'
  expect((await title(prompt, 'fix the refund bug'))[1]).toBeUndefined()
  expect((await title('x'.repeat(200), 'x'.repeat(120)))[1]).toBeUndefined()
  expect((await title('<Button> is <b>off</b>', '<Button> is <b>off</b>'))[1]).toBeUndefined()
  expect(await title(prompt, 'refund bug')).toEqual(['refund bug', 'named'])
})

it('drops a name given in Orca only for one the user gives in the agent later', () => {
  const member = { agent: 'copilot', alias: 'Refunds' }
  const auto = { title: 'fix the refund bug' }
  const named = { title: 'Billing', titleKind: 'named' as const }
  expect(titleUnderName(member, auto)).toBeUndefined()
  expect(learnUnderName(member, { title: 'another automatic title' })).toBeNull()
  expect(learnUnderName(member, named)).toEqual({ aliasPassed: true })
  // Given over a name from the agent, it holds until that one changes.
  const over = { ...member, aliasOver: titleUnderName(member, named) }
  expect(learnUnderName(over, named)).toBeNull()
  expect(learnUnderName(over, { ...named, title: 'Billing v2' })).toEqual({ aliasPassed: true })
})
