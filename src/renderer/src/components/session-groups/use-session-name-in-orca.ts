import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type { SessionGroupsState } from '../../../../shared/session-groups/session-group-types'
import { nameGivenInOrca } from '../../../../shared/session-groups/session-names'
import { useSessionGroups } from './session-group-client'
import { canGroupSession, sessionMemberLookup } from './session-group-session'

let lookup: { state: SessionGroupsState; find: ReturnType<typeof sessionMemberLookup> } | null =
  null

function memberLookup(state: SessionGroupsState): ReturnType<typeof sessionMemberLookup> {
  if (lookup?.state !== state) {
    lookup = { state, find: sessionMemberLookup(state) }
  }
  return lookup.find
}

/** Puts the name given in Orca over the title a row would show, while that name holds. */
export function useSessionNameInOrca(session: AiVaultSession): (shown: string) => string {
  const { state } = useSessionGroups()
  const member = canGroupSession(session) ? memberLookup(state)(session) : null
  return (shown) => {
    const given = nameGivenInOrca(member, session.title)
    if (given) {
      return given
    }
    // The tab still has the name Orca gave it, but the agent renamed the session since.
    return member?.aliasOver !== undefined && !session.structuredSession && shown === member.alias
      ? session.title
      : shown
  }
}
