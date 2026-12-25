import { toast } from 'sonner'
import { useAiVaultOriginalPaneActions } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-original-pane-actions'
import { resolveAiVaultSessionRowChatActions } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-session-chat-action'
import { useAiVaultSessionLaunchActions } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-session-launch-actions'
import { useAiVaultPanelSessionResume } from '@/components/right-sidebar/ai-vault/session-actions/use-ai-vault-panel-session-resume'
import { useAiVaultResumeCatalogs } from '@/components/right-sidebar/ai-vault/session-actions/use-ai-vault-resume-catalogs'
import { useTranslate } from '@/i18n/use-translate'
import { ownWorkspaceEntries } from '@/lib/workspace/ownership/own-workspace-entries'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { useAppStore } from '@/store/index'
import { useRepos } from '@/store/repos/use-repository-catalog'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import {
  useActiveWorktree,
  useActiveWorktreeId
} from '@/store/workspaces/selection/use-selected-worktree'
import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { GroupedSessionRow } from './session-group-tree'

const RESUME_TARGET_KEYS = [
  'projects',
  'settings',
  'folderWorkspaces',
  'projectGroups',
  'repos',
  'worktreesByRepo'
] as const

/** Opens a session as its history row would: where it is open, else on as a chat, else in a terminal. */
export function useOpenGroupedSession(sessions: readonly AiVaultSession[]) {
  const t = useTranslate()
  const repos = useRepos()
  const allWorktrees = useAllWorktrees()
  const activeWorktree = useActiveWorktree() ?? null
  const activeWorktreeId = useActiveWorktreeId() ?? activeWorktree?.id ?? null
  const targetState = useAppStoreFields(RESUME_TARGET_KEYS, (fields) => fields)
  useAiVaultResumeCatalogs(LOCAL_EXECUTION_HOST_ID)
  const paneActions = useAiVaultOriginalPaneActions()
  const resume = useAiVaultPanelSessionResume({
    sessions,
    repos,
    allWorktrees,
    workspaceId: activeWorktreeId,
    resumeTargetState: targetState,
    getSessionPaneOwnerWorkspaceId: paneActions.getSessionPaneOwnerWorkspaceId
  })
  const launch = useAiVaultSessionLaunchActions({
    activeWorktree,
    activeWorktreeId,
    targetState,
    agentCmdOverrides: targetState.settings?.agentCmdOverrides
  })

  const open = ({ session, member }: GroupedSessionRow): void => {
    const actions = resolveAiVaultSessionRowChatActions({
      session,
      originalPaneTarget: paneActions.getOriginalPaneTarget(session),
      structuredSessionOpen: paneActions.isStructuredSessionOpen(session),
      resumeState: resume.getSessionResumeState(session),
      resumeInChat: resume.getSessionResumeInChat(session),
      searchHit: undefined
    })
    if (actions.canJumpToOriginalPane) {
      void paneActions.jumpToOriginalPane(session)
    } else if (session.structuredSession) {
      launch.handleResume(session)
    } else if (
      member?.launchTabId &&
      openLaunchTab(member.launchTabId, paneActions.jumpToWorktree)
    ) {
      // The terminal it was started in is still open, before its agent named the session.
    } else if (actions.resumeInNewChatWorkspaceId) {
      launch.handleResumeInNewChat(session, actions.resumeInNewChatWorkspaceId)
    } else if (actions.resumeWorktreeId) {
      launch.handleResume(session, actions.resumeWorktreeId)
    } else {
      toast.error(
        t(
          'sessionGroups.cannotOpen',
          'This session cannot be opened. Its workspace may be gone, or it has no messages yet.'
        )
      )
    }
  }
  return {
    open,
    getOriginalPaneTarget: paneActions.getOriginalPaneTarget,
    getSessionLiveState: paneActions.getSessionLiveState,
    getSessionWorktreeInfo: resume.getSessionWorktreeInfo
  }
}

function openLaunchTab(tabId: string, jumpToWorktree: (worktreeId: string) => void): boolean {
  const owner = ownWorkspaceEntries(useAppStore.getState().tabsByWorktree).find(([, tabs]) =>
    tabs.some(({ id }) => id === tabId)
  )
  if (!owner) {
    return false
  }
  jumpToWorktree(owner[0])
  activateTabAndFocusPane(tabId, null)
  return true
}
