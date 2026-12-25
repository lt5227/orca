import { expect, it } from 'vitest'
import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { applySessionGroupOperation } from '../../../../shared/session-groups/session-group-operations'
import { parseSessionGroupOperation } from '../../../../shared/session-groups/session-group-schema'
import {
  EMPTY_SESSION_GROUPS,
  type SessionGroupsState
} from '../../../../shared/session-groups/session-group-types'
import { sessionsToLearn } from './session-group-learning'
import { memberSession } from './session-group-session'

const listed = (sessionId: string, folder: string): AiVaultSession => ({
  ...memberSession({ id: sessionId, agent: 'claude', groupId: null, placedAt: 1 }, 'Refunds'),
  id: `local:claude:${sessionId}:${folder}`,
  sessionId,
  cwd: folder,
  filePath: `${folder}/${sessionId}.jsonl`
})

function grouped(sessionId: string): SessionGroupsState {
  return applySessionGroupOperation(
    applySessionGroupOperation(
      EMPTY_SESSION_GROUPS,
      { type: 'create-group', group: { id: 'g', repoId: 'repo', parentId: null, name: '1225' } },
      1
    ),
    { type: 'place', groupId: 'g', sessions: [{ id: 'm', agent: 'claude', sessionId }] },
    1
  )
}

/** Saves until nothing is left to learn, as the view does on every change of the groups. */
function settle(state: SessionGroupsState, sessions: AiVaultSession[], taught = new Map()) {
  let saves = 0
  for (; saves < 20; saves++) {
    const learned = sessionsToLearn(state, sessions, taught)
    if (learned.length === 0) {
      break
    }
    const operation = parseSessionGroupOperation({ type: 'learn', sessions: learned })
    state = applySessionGroupOperation(state, operation, 1)
  }
  return { state, saves }
}

// Endless saving froze the window, and again after every restart.
it('stops saving when two files hold the same conversation', () => {
  const { state, saves } = settle(grouped('a'), [listed('a', '/shop'), listed('a', '/docs')])
  expect(saves).toBe(1)
  expect(state.members.map(({ groupId, snapshot }) => [groupId, snapshot?.cwd])).toEqual([
    ['g', '/shop']
  ])
})

it('tells a member the same thing once when saving it does not take', () => {
  const taught = new Map<string, string>()
  const state = grouped('a')
  expect(sessionsToLearn(state, [listed('a', '/shop')], taught)).toHaveLength(1)
  expect(sessionsToLearn(state, [listed('a', '/shop')], taught)).toEqual([])
})

it('finds a deleted session again each time it comes back', () => {
  const taught = new Map<string, string>()
  const sessions = [listed('a', '/shop')]
  let { state } = settle(grouped('a'), sessions, taught)
  for (let round = 0; round < 2; round++) {
    state = applySessionGroupOperation(
      state,
      { type: 'mark-missing', memberIds: ['m'], missing: true },
      1
    )
    state = settle(state, sessions, taught).state
    expect(state.members[0].missing).toBeUndefined()
  }
})
