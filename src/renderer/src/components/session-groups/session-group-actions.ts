import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import type {
  SessionGroup,
  SessionGroupPlacement
} from '../../../../shared/session-groups/session-group-types'
import { applySessionGroups } from './session-group-client'
import { foldSessionGroupRow } from './session-group-view-state'

/** Moves sessions into a group, or out of theirs when it is null. */
export async function moveSessionsToGroup(
  group: SessionGroup | null,
  sessions: SessionGroupPlacement[]
): Promise<boolean> {
  const moved = await applySessionGroups({ type: 'place', groupId: group?.id ?? null, sessions })
  if (moved && group) {
    foldSessionGroupRow(group.id, false)
  }
  return moved !== null
}

export function useDissolveSessionGroup(): (
  group: SessionGroup,
  parent: SessionGroup | null
) => Promise<void> {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  return async (group, parent) => {
    const confirmed = await confirm({
      title: t('sessionGroups.dissolveTitle', 'Dissolve “{{name}}”?', { name: group.name }),
      description: parent
        ? t(
            'sessionGroups.dissolveSubgroupDescription',
            'Its sessions move to “{{name}}”. No session is deleted.',
            { name: parent.name }
          )
        : t(
            'sessionGroups.dissolveIterationDescription',
            'Its subgroups are dissolved too, and their sessions become ungrouped. No session is deleted.'
          ),
      confirmLabel: t('sessionGroups.dissolve', 'Dissolve')
    })
    if (confirmed) {
      await applySessionGroups({ type: 'dissolve-group', groupId: group.id })
    }
  }
}
