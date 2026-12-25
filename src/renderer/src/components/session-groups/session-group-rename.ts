import { toast } from 'sonner'
import { findOriginalAiVaultSessionPane } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-original-pane'
import { translate } from '@/i18n/i18n'
import {
  getTerminalSessionNameEntry,
  saveTerminalSessionName
} from '@/lib/agent-session/history/session-names/terminal-session-names'
import { structuredChatTabBySessionId } from '@/lib/agent-session/tab-identity/structured-chat-tab-index'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store/index'
import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { agentLabel } from '../../../../shared/ai-vault/session-display/ai-vault-session-filters'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { SessionGroupMember } from '../../../../shared/session-groups/session-group-types'
import {
  agentTakesSessionNames,
  chatAgentTakesNames,
  titleUnderName,
  type AgentSessionRenameOutcome
} from '../../../../shared/session-groups/session-names'
import { applySessionGroups } from './session-group-client'
import { refreshRenamedSessions } from './session-group-history-events'
import type { MemberSession } from './session-group-learning'
import { rowPlacement } from './session-group-session'

export type SessionToRename = { session: AiVaultSession; member: SessionGroupMember | null }

/** Settles true once Orca has the name; what the agent makes of it follows. */
export async function renameSession(target: SessionToRename, name: string): Promise<boolean> {
  const { session, member } = target
  const chat = session.structuredSession
  if (chat) {
    if (!(await renameChat(session, chat.sessionId, name))) {
      return false
    }
    dropTabName(chat)
    if (member?.alias) {
      // The chat's own name shows from now on.
      await applySessionGroups({ type: 'rename-session', session: rowPlacement(target), alias: '' })
    }
    refreshRenamedSessions()
    return true
  }
  const saved = await applySessionGroups({
    type: 'rename-session',
    session: rowPlacement(target),
    alias: name,
    over: titleUnderName({ agent: session.agent }, session)
  })
  if (!saved) {
    return false
  }
  if (name) {
    renameTerminalTab(session, name)
    void nameInAgent(session, name)
  }
  return true
}

/** Names an Orca chat on its host, which passes the name on to the agent. */
export async function renameChat(
  { agent, executionHostId }: { agent: string; executionHostId: ExecutionHostId },
  chatId: string,
  name: string
): Promise<boolean> {
  try {
    const target = structuredAgentSessionTargetForHost(executionHostId)
    if (!target) {
      throw new Error('the chat has no reachable host')
    }
    await callRuntimeRpc(target, 'agentSession.rename', { sessionId: chatId, name })
  } catch (error) {
    console.warn('[session-groups] chat rename failed', error)
    toast.error(translate('components.tab.bar.chatRename.failed', "Couldn't rename this chat"))
    return false
  }
  if (executionHostId === LOCAL_EXECUTION_HOST_ID && chatAgentTakesNames(agent)) {
    void tellOutcome(agent, chatId, () => window.api.sessionGroups?.chatRenameOutcome(chatId))
  }
  return true
}

const named = new Set<string>()

/** Gives sessions started from a group with a name that name in their agent, once it saved them. */
export function nameStartedSessions(started: Iterable<MemberSession>): void {
  for (const { member, session } of started) {
    if (
      member.launchTabId &&
      member.alias &&
      !member.aliasPassed &&
      member.aliasOver === undefined &&
      !session.structuredSession &&
      !named.has(member.id)
    ) {
      named.add(member.id)
      void nameInAgent(session, member.alias)
    }
  }
}

async function nameInAgent(session: AiVaultSession, name: string): Promise<void> {
  const { agent, sessionId, filePath, executionHostId } = session
  // Until the agent saves the session, its name waits for nameStartedSessions.
  if (sessionId && agentTakesSessionNames(agent)) {
    await tellOutcome(agent, sessionId, () =>
      window.api.sessionGroups?.renameInAgent({ agent, sessionId, filePath, executionHostId }, name)
    )
  }
}

const missedNames = new Set<string>()

/** Whether the agent has yet to take the name Orca shows, so saving it unchanged tries again. */
export function agentMissedName({ sessionId, structuredSession }: AiVaultSession): boolean {
  return missedNames.has(structuredSession?.sessionId ?? sessionId)
}

async function tellOutcome(
  agent: AiVaultSession['agent'],
  id: string,
  ask: () => Promise<AgentSessionRenameOutcome | null> | undefined
): Promise<void> {
  let outcome: AgentSessionRenameOutcome | null | undefined
  try {
    outcome = await ask()
  } catch (error) {
    console.warn('[session-groups] no answer about the new name', error)
  }
  if (!outcome) {
    return
  }
  if (outcome.outcome === 'renamed') {
    missedNames.delete(id)
    refreshRenamedSessions()
    return
  }
  missedNames.add(id)
  const values = { agent: agentLabel(agent) }
  const reason = outcome.outcome === 'failed' ? outcome.reason : 'error'
  toast.warning(translate('sessionGroups.renamedInOrcaOnly', 'Renamed in Orca only'), {
    description:
      reason === 'name-taken'
        ? translate(
            'sessionGroups.renameTaken',
            'Another {{agent}} session already has this name.',
            values
          )
        : reason === 'not-found'
          ? translate(
              'sessionGroups.renameNotSavedYet',
              '{{agent}} has not saved this session yet. Rename it again after its first message.',
              values
            )
          : reason === 'not-running'
            ? translate(
                'sessionGroups.renameNotRunning',
                '{{agent}} takes new names only while it is running. Rename the session again once it is.',
                values
              )
            : translate(
                'sessionGroups.renameRefused',
                '{{agent}} did not take the new name.',
                values
              )
  })
}

/** A name the chat's tab kept for itself would hide the new one. */
function dropTabName({ workspaceId, sessionId }: { workspaceId: string; sessionId: string }): void {
  const tab = structuredChatTabBySessionId(
    useAppStore.getState().unifiedTabsByWorktree,
    workspaceId,
    sessionId
  )
  if (tab?.customLabel) {
    appStoreActions.setTabCustomLabel(tab.id, null, { recordInteraction: false })
  }
}

/** History shows a terminal tab's own name before the session's, so a named tab follows along. */
function renameTerminalTab(session: AiVaultSession, name: string): void {
  const state = useAppStore.getState()
  const pane = findOriginalAiVaultSessionPane(state, session)
  const tab = pane && state.tabsByWorktree[pane.worktreeId]?.find(({ id }) => id === pane.tabId)
  if (tab?.customTitle) {
    appStoreActions.setTabCustomTitle(tab.id, name, { recordInteraction: false })
  }
  const { executionHostId, sessionId } = session
  const saved = getTerminalSessionNameEntry(executionHostId, sessionId)
  if (saved) {
    saveTerminalSessionName({
      executionHostId,
      sessionId,
      agent: saved.agent,
      tabId: saved.tabId,
      title: name
    })
  }
}
