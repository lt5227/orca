import { noteGroupedSessionDeleted } from '@/components/sidebar/session-groups/session-group-history-events'
import { readHostBots } from '@/lib/bot-catalog'
import { useBotChatRecycle } from '@/lib/bot-chat-recycle'
import { isBotGroupMemberSession } from '#shared/bots/groups/bot-group'
import { botOfHomeWorkspace } from '#shared/bots/workspaces/bot-homes'
import { useCallback, useRef } from 'react'
import { toast } from 'sonner'
import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import { AI_VAULT_DELETE_SESSION_RUNTIME_CAPABILITY } from '../../../../../../shared/ai-vault/contracts/ai-vault-runtime-capabilities'
import { translate } from '@/i18n/i18n'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { lastVerifiedRuntimeStatus } from '../../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { useAppStore } from '@/store/index'
import {
  deletedSessionsComeBack,
  useDeleteOrcaChat
} from '@/lib/agent-session/chat-deletion/orca-chat-delete'
import { isCursorAcpSessionRow } from '#shared/ai-vault/session-display/cursor-acp-session-path'
import { isOrcaJournalSessionPath } from '#shared/ai-vault/session-display/orca-journal-session-path'
import { useRuntimeHostStatusSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { forgetAiVaultSessionResult } from '@/lib/agent-session/history/ai-vault-session-result-cache'
import { agentLabel } from '../../../../../../shared/ai-vault/session-display/ai-vault-session-filters'
import {
  aiVaultSessionDeleteTarget,
  aiVaultSessionHostUpdateRequiredReason,
  aiVaultSessionRuntimeEnvironmentId,
  type AiVaultSessionDeleteHost
} from './ai-vault-session-deletability'
import {
  closeAiVaultSessionTabs,
  executeAiVaultSessionDeleteWithTabClose
} from './ai-vault-session-delete-tabs'

export function useAiVaultSessionDeleteHost(
  session: Pick<AiVaultSession, 'executionHostId'>
): AiVaultSessionDeleteHost {
  const label = useAppStore((s) => selectExecutionHostDisplayLabel(s, session.executionHostId))
  const environmentId = aiVaultSessionRuntimeEnvironmentId(session)
  // Subscribe to the host's verified status so an in-place host update re-enables Delete.
  const deleteSupported = useRuntimeHostStatusSelector(environmentId, (entry) => {
    if (!environmentId) {
      return true
    }
    const status = lastVerifiedRuntimeStatus(entry)
    return status?.capabilities
      ? status.capabilities.includes(AI_VAULT_DELETE_SESSION_RUNTIME_CAPABILITY)
      : null
  })
  return { label, deleteSupported }
}

const HOST_PROBE_FEEDBACK_DELAY_MS = 1000

// An unreachable host fails the delete itself; only a definite "no" stops before the dialog.
async function runtimeHostLacksDelete(environmentId: string, hostLabel: string): Promise<boolean> {
  // The menu has closed, so a slow host needs visible feedback before its dialog appears.
  let feedback: string | number | undefined
  const timer = setTimeout(() => {
    feedback = toast.loading(
      translate(
        'auto.components.right.sidebar.AiVaultPanel.sessionDeleteCheckingHost',
        'Checking {{value0}}…',
        {
          value0: hostLabel
        }
      )
    )
  }, HOST_PROBE_FEEDBACK_DELAY_MS)
  try {
    return !(await runtimeEnvironmentSupportsCapability(
      environmentId,
      AI_VAULT_DELETE_SESSION_RUNTIME_CAPABILITY
    ))
  } catch {
    return false
  } finally {
    clearTimeout(timer)
    if (feedback !== undefined) {
      toast.dismiss(feedback)
    }
  }
}

export function useAiVaultSessionDeleteAction({
  refresh,
  onDeleted
}: {
  refresh: (options: { force: boolean }) => Promise<void>
  onDeleted?: (session: AiVaultSession) => void
}): (session: AiVaultSession) => Promise<void> {
  const confirm = useConfirmationDialog()
  const pendingSessionIds = useRef(new Set<string>())

  const recycle = useBotChatRecycle()
  const deleteChat = useDeleteOrcaChat()
  const runDelete = useCallback(
    async (session: AiVaultSession) => {
      const chat = session.structuredSession
      if (chat) {
        const bot = botOfHomeWorkspace(readHostBots(session.executionHostId), chat.workspaceId)
        if (bot && !isBotGroupMemberSession(chat.sessionId)) {
          const action = bot.chatSessionId === chat.sessionId ? 'clear' : 'trash'
          if (
            await recycle(bot, chat.sessionId, action, session.title, session.hostPairingRevision)
          ) {
            closeAiVaultSessionTabs(session)
            void refresh({ force: true })
          }
          return
        }
        if (
          await deleteChat({
            hostId: session.executionHostId,
            sessionId: chat.sessionId,
            agent:
              isOrcaJournalSessionPath(session.filePath) || isCursorAcpSessionRow(session)
                ? null
                : session.agent,
            pairingRevision: session.hostPairingRevision
          })
        ) {
          closeAiVaultSessionTabs(session)
          forgetAiVaultSessionResult(session.id)
          noteGroupedSessionDeleted(session)
          onDeleted?.(session)
          void refresh({ force: true })
        }
        return
      }
      const { environmentId, pairingRevision } = aiVaultSessionDeleteTarget(session)
      const hostLabel = selectExecutionHostDisplayLabel(
        useAppStore.getState(),
        session.executionHostId
      )
      if (environmentId && (await runtimeHostLacksDelete(environmentId, hostLabel))) {
        toast.error(aiVaultSessionHostUpdateRequiredReason(hostLabel))
        return
      }
      const agentName = agentLabel(session.agent)
      const archives = session.agent === 'codex' && (await deletedSessionsComeBack(environmentId))
      const confirmed = await confirm({
        title: translate('common.delete', 'Delete'),
        description: archives
          ? translate(
              'auto.components.right.sidebar.AiVaultSessionDeleteDialog.archiveDescription',
              '"{{value0}}" will be removed from {{value2}} and archived in {{value1}}. Unarchive or continue it there and it comes back to session history.',
              {
                value0: session.title,
                value1: agentName,
                value2: environmentId ? hostLabel : 'Orca'
              }
            )
          : environmentId
            ? translate(
                'auto.components.right.sidebar.AiVaultSessionDeleteDialog.remoteDescription',
                '"{{value0}}" will be deleted from {{value2}}. Once deleted, it will no longer be resumable from {{value1}}\'s own command line either.',
                { value0: session.title, value1: agentName, value2: hostLabel }
              )
            : translate(
                'auto.components.right.sidebar.AiVaultSessionDeleteDialog.description',
                '"{{value0}}" will be deleted. Once deleted, it will no longer be resumable from {{value1}}\'s own command line either.',
                { value0: session.title, value1: agentName }
              ),
        confirmLabel: translate(
          'auto.components.right.sidebar.AiVaultSessionDeleteDialog.confirm',
          'Delete'
        ),
        confirmVariant: 'destructive'
      })
      if (!confirmed) {
        return
      }
      try {
        const result = await executeAiVaultSessionDeleteWithTabClose({
          session,
          requestDelete: () =>
            window.api.aiVault.deleteSession({
              agent: session.agent,
              sessionId: session.sessionId,
              filePath: session.filePath,
              executionHostId: session.executionHostId,
              ...(pairingRevision !== undefined
                ? { expectedEnvironmentPairingRevision: pairingRevision }
                : {})
            })
        })
        if (
          result.outcome === 'rejected' &&
          (result.reason === 'host-update-required' ||
            (environmentId !== null && result.reason === 'unsupported-agent'))
        ) {
          toast.error(aiVaultSessionHostUpdateRequiredReason(hostLabel))
          return
        }
        if (result.outcome === 'rejected' && result.reason === 'session-in-use') {
          toast.error(
            translate(
              'auto.components.right.sidebar.AiVaultPanel.sessionInUse',
              '{{value0}} has this session open. Close it there, then delete it.',
              { value0: agentName }
            )
          )
          return
        }
        if (result.outcome !== 'deleted') {
          // Use one failure message rather than exposing raw main-side reasons.
          throw new Error(result.outcome)
        }
        forgetAiVaultSessionResult(session.id)
        noteGroupedSessionDeleted(session)
        onDeleted?.(session)
        toast.success(
          archives
            ? translate(
                'auto.components.right.sidebar.AiVaultPanel.sessionArchived',
                'Session archived in {{value0}}',
                { value0: agentName }
              )
            : translate(
                'auto.components.right.sidebar.AiVaultPanel.sessionDeleted',
                'Session deleted'
              )
        )
        // Main already invalidated its caches; this is only for immediate UX.
        void refresh({ force: true })
      } catch {
        toast.error(
          translate(
            'auto.components.right.sidebar.AiVaultPanel.sessionDeleteFailed',
            "Couldn't delete the session"
          )
        )
      }
    },
    [confirm, refresh, onDeleted, deleteChat, recycle]
  )

  return useCallback(
    async (session: AiVaultSession) => {
      // One flow per row: repeated clicks during a slow host check must not stack dialogs.
      if (pendingSessionIds.current.has(session.id)) {
        return
      }
      pendingSessionIds.current.add(session.id)
      try {
        await runDelete(session)
      } finally {
        pendingSessionIds.current.delete(session.id)
      }
    },
    [runDelete]
  )
}
