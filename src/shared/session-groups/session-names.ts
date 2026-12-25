import type { AiVaultAgent, AiVaultSession } from '../ai-vault/contracts/ai-vault-types'
import type { SessionGroupMember } from './session-group-types'

const AGENTS_TAKING_NAMES = [
  'claude',
  'codex',
  'zcode',
  'opencode',
  'opencode2',
  'hermes',
  'cline',
  'openclaw'
] as const satisfies readonly AiVaultAgent[]

/** Their listed titles say `named` only for one the user gave, so others changing means nothing. */
const AGENTS_MARKING_GIVEN_NAMES: ReadonlySet<string> = new Set<AiVaultAgent>([
  'copilot',
  'codebuddy',
  'cline',
  'openclaw'
])

// Elsewhere a title changes on its own too often to tell the user's rename from it.
const AGENTS_WHOSE_RENAMES_SHOW: ReadonlySet<string> = new Set<string>([
  ...AGENTS_MARKING_GIVEN_NAMES,
  'claude',
  'codex',
  'zcode',
  'opencode',
  'opencode2',
  'hermes',
  'antigravity',
  'pi',
  'omp'
])

/** What an agent did with a name given in Orca. */
export type AgentSessionRenameOutcome =
  | { outcome: 'renamed' }
  /** The agent offers no way to take a name, so it shows only in Orca. */
  | { outcome: 'unsupported' }
  | {
      outcome: 'failed'
      reason: 'name-taken' | 'not-found' | 'not-running' | 'error'
      error: string
    }

/** Whether a rename in Orca can be written to the agent's own session. */
export function agentTakesSessionNames(
  agent: string
): agent is (typeof AGENTS_TAKING_NAMES)[number] {
  return AGENTS_TAKING_NAMES.some((taking) => taking === agent)
}

/** Whether a rename of an Orca chat reaches its agent; Pi takes one only through its running chat. */
export function chatAgentTakesNames(
  agent: string
): agent is 'pi' | (typeof AGENTS_TAKING_NAMES)[number] {
  return agent === 'pi' || agentTakesSessionNames(agent)
}

/** Whether the agent takes a name only while it runs. */
export function agentMustRunToRename(agent: string): boolean {
  return agent === 'pi' || agent === 'openclaw'
}

/** Whether a rename in the agent can be told from a title that changed on its own. */
export function agentRenamesShow(agent: string): boolean {
  return AGENTS_WHOSE_RENAMES_SHOW.has(agent)
}

/** Whether the agent's listed titles mark the ones the user gave. */
export function agentMarksGivenNames(agent: string): boolean {
  return AGENTS_MARKING_GIVEN_NAMES.has(agent)
}

type Named = Pick<SessionGroupMember, 'agent' | 'chatId' | 'alias' | 'aliasOver' | 'aliasPassed'>
type Titled = Pick<AiVaultSession, 'title' | 'titleKind'>

/** The name given in Orca, which holds until the session's own title changes after it. */
export function nameGivenInOrca(member: Named | null, title: string): string | undefined {
  return member?.alias &&
    !member.aliasPassed &&
    (member.aliasOver === undefined || member.aliasOver === title)
    ? member.alias
    : undefined
}

/** The title a name given now stands over; undefined when no later title may replace the name. */
export function titleUnderName(member: Named, session: Titled): string | undefined {
  if (!member.chatId && agentMarksGivenNames(member.agent)) {
    return session.titleKind === 'named' ? session.title : undefined
  }
  // A first prompt stands in until the agent titles the session, which is no rename.
  return session.titleKind !== 'fallback' && (member.chatId || agentRenamesShow(member.agent))
    ? session.title
    : undefined
}

/** What a listed title says about a name given in Orca: nothing, what it stands over, or its end. */
export function learnUnderName(
  member: Named,
  session: Titled
): Pick<SessionGroupMember, 'aliasOver' | 'aliasPassed'> | null {
  const title = titleUnderName(member, session)
  if (!member.alias || member.aliasPassed || title === undefined || member.aliasOver === title) {
    return null
  }
  // Such a title was given after the name in Orca, or the name would stand over it.
  const givenLater = !member.chatId && agentMarksGivenNames(member.agent)
  return member.aliasOver === undefined && !givenLater
    ? { aliasOver: title }
    : { aliasPassed: true }
}
