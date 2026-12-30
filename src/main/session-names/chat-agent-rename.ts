import { isNativeLocalLocation } from '#shared/execution-host/execution-host'
import {
  agentSessionAccountHomePath,
  isLegacyAgentSessionAccountHome
} from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import { agentSessionProviderHandleChainHead } from '#shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import {
  chatAgentTakesNames,
  type AgentSessionRenameOutcome
} from '#shared/session-groups/session-names'
import { getManagedDataAccountService } from '../managed-data-accounts/service'
import type { StructuredAgentCommandSettings } from '../native-chat/agent-launch/structured-agent-command-resolution'
import type { StructuredAgentSessionAdapter } from '../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { environmentForStructuredOpenCodeAccountHome } from '../opencode/accounts/opencode-structured-account-home'
import { agentTitleKey, agentTitleMemory } from './agent-title-memory'
import { chatRenames } from './chat-renames-in-flight'
import { AgentNotRunningError } from './agent-not-running-error'
import { renameClineSession } from './cline-session-rename'
import { renameHermesSession } from './hermes-session-rename'
import { renameOpenCodeSession } from './opencode-session-rename'
import { renameZcodeSession } from './zcode-session-rename'

type RenamingAdapter = Pick<
  StructuredAgentSessionAdapter,
  'renameProviderSession' | 'nameProviderConversation' | 'stopProviderNaming'
>
type RenameInput = Parameters<
  NonNullable<StructuredAgentSessionAdapter['renameProviderSession']>
>[0]
type AgentEnvironment = {
  resolveAgentEnvironment: (agent: string) => Promise<Record<string, string>>
}
type ResolveCommandSettings = (() => StructuredAgentCommandSettings) | undefined

/** Adds the agents whose chat adapter has no rename of its own, and keeps every rename's outcome. */
export function withAgentStoreRenames(
  adapter: RenamingAdapter,
  agents: AgentEnvironment,
  resolveCommandSettings: ResolveCommandSettings
): RenamingAdapter {
  return {
    stopProviderNaming: () => adapter.stopProviderNaming?.(),
    nameProviderConversation: (input) => {
      if (chatRenames.cameFromAgent(input.record.sessionId, input.name)) {
        return Promise.resolve()
      }
      const captured = adapter.nameProviderConversation?.(input)
      if (captured) {
        const head = agentSessionProviderHandleChainHead(input.record.providerHandleChain)
        void trackRename(input, head?.handle.nativeId, captured.then(renamed))
      }
      return captured
    },
    renameProviderSession: async (input) => {
      if (chatRenames.cameFromAgent(input.record.sessionId, input.name)) {
        return
      }
      const outcome = await trackRename(
        input,
        input.providerSessionId,
        renameInStore(input, agents, resolveCommandSettings) ?? renameWithAdapter(input, adapter)
      )
      if (outcome.outcome === 'failed') {
        throw new Error(outcome.error)
      }
    }
  }
}

const renamed = (): AgentSessionRenameOutcome => ({ outcome: 'renamed' })

function trackRename(
  { record, name }: Pick<RenameInput, 'record' | 'name'>,
  agentSessionId: string | undefined,
  work: Promise<AgentSessionRenameOutcome>
): Promise<AgentSessionRenameOutcome> {
  return chatRenames.track(
    record.sessionId,
    work.then(async (outcome) => {
      if (outcome.outcome === 'renamed' && agentSessionId) {
        // Without it, a rename in the agent before the next scan would pass for the first title seen.
        const memory = await agentTitleMemory()
        await memory.note(agentTitleKey(record.sessionId, agentSessionId), name)
      }
      return outcome
    })
  )
}

async function renameWithAdapter(
  input: RenameInput,
  adapter: RenamingAdapter
): Promise<AgentSessionRenameOutcome> {
  try {
    await adapter.renameProviderSession?.(input)
  } catch (error) {
    if (error instanceof AgentNotRunningError) {
      return { outcome: 'failed', reason: 'not-running', error: error.message }
    }
    throw error
  }
  return chatAgentTakesNames(input.record.provider) ? renamed() : { outcome: 'unsupported' }
}

/** Null leaves the rename to the chat's own adapter. */
function renameInStore(
  { record, providerSessionId: sessionId, name }: RenameInput,
  agents: AgentEnvironment,
  resolveCommandSettings: ResolveCommandSettings
): Promise<AgentSessionRenameOutcome> | null {
  if (!isNativeLocalLocation(record.location)) {
    return null
  }
  switch (record.provider) {
    case 'zcode':
      return agents.resolveAgentEnvironment('zcode').then((environment) =>
        renameZcodeSession({
          sessionId,
          name,
          environment,
          accountHome: record.accountHome,
          commandSettings: resolveCommandSettings?.()
        })
      )
    case 'opencode':
      return agents.resolveAgentEnvironment('opencode').then((environment) =>
        renameOpenCodeSession({
          sessionId,
          name,
          environment: openCodeEnvironment(record, environment)
        })
      )
    case 'hermes':
      return agents.resolveAgentEnvironment('hermes').then((environment) => {
        const home = agentSessionAccountHomePath(record.accountHome)
        return renameHermesSession({
          sessionId,
          name,
          environment: home ? { ...environment, HERMES_HOME: home } : environment
        })
      })
    case 'cline':
      return agents.resolveAgentEnvironment('cline').then((environment) => {
        const home = agentSessionAccountHomePath(record.accountHome)
        return renameClineSession({
          sessionId,
          name,
          environment: home ? { ...environment, CLINE_DIR: home } : environment
        })
      })
    default:
      return null
  }
}

function openCodeEnvironment(
  { accountHome }: AgentSessionRecord,
  baseEnvironment: Record<string, string>
): Record<string, string> {
  return accountHome && !isLegacyAgentSessionAccountHome(accountHome)
    ? environmentForStructuredOpenCodeAccountHome(accountHome, {
        managedAccounts: getManagedDataAccountService(),
        baseEnvironment
      })
    : baseEnvironment
}
