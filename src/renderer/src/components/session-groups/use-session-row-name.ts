import type { AiVaultOriginalPaneTarget } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-original-pane'
import { useAiVaultSessionDisplayTitle } from '@/components/right-sidebar/ai-vault/session-list/use-ai-vault-session-display-title'
import { nameGivenInOrca } from '../../../../shared/session-groups/session-names'
import type { SessionToRename } from './session-group-rename'

/** A session its agent has not saved yet has no id to find its name by, only its member. */
export function useSessionRowName(
  { session, member }: SessionToRename,
  originalPane?: AiVaultOriginalPaneTarget | null
): string {
  const { title } = useAiVaultSessionDisplayTitle(session, originalPane)
  return nameGivenInOrca(member, session.title) ?? title
}
