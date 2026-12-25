import type React from 'react'
import {
  hasAiVaultSessionDragData,
  readAiVaultSessionDragData
} from '@/lib/agent-session/resume/history/ai-vault-session-drag'
import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { readSessionGroups } from './session-group-client'
import { memberSession, sessionMemberLookup } from './session-group-session'
import { selectedHistorySessions } from './session-group-selection'
import type { GroupedSessionRow } from './session-group-tree'
import type { SessionGroupMoveRow } from './use-session-project-keys'

const ROW_DRAG_TYPE = 'application/x-orca-session-group-row'

let draggedRow: SessionGroupMoveRow | null = null

export function startSessionRowDrag(event: React.DragEvent, row: GroupedSessionRow): void {
  event.stopPropagation()
  draggedRow = row
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData(ROW_DRAG_TYPE, row.key)
}

export function endSessionRowDrag(): void {
  draggedRow = null
}

export function sessionDropEffect(dataTransfer: DataTransfer): 'move' | 'copy' | null {
  if (dataTransfer.types.includes(ROW_DRAG_TYPE)) {
    return 'move'
  }
  // The history panel's drag allows only a copy, as it also resumes into tabs.
  return hasAiVaultSessionDragData(dataTransfer) ? 'copy' : null
}

/** Null when what was dropped runs on another computer, or could not be read. */
export function readDroppedSessions(
  dataTransfer: DataTransfer,
  listed: readonly AiVaultSession[]
): SessionGroupMoveRow[] | null {
  if (dataTransfer.types.includes(ROW_DRAG_TYPE)) {
    return draggedRow && [draggedRow]
  }
  const payload = readAiVaultSessionDragData(dataTransfer)
  if (!payload || payload.sessionExecutionHostId !== LOCAL_EXECUTION_HOST_ID) {
    return null
  }
  const isDragged = (session: AiVaultSession): boolean =>
    payload.structuredSession
      ? session.structuredSession?.sessionId === payload.structuredSession.sessionId
      : session.agent === payload.agent && session.sessionId === payload.sessionId
  const memberOf = sessionMemberLookup(readSessionGroups().state)
  const asRow = (session: AiVaultSession): SessionGroupMoveRow => ({
    session,
    member: memberOf(session)
  })
  const selected = selectedHistorySessions()
  if (selected.some(isDragged)) {
    return selected.map(asRow)
  }
  const session = listed.find(isDragged)
  if (session) {
    return [asRow(session)]
  }
  const id = createNonSecureContextUuid()
  const standIn = memberSession(
    { id, agent: payload.agent, groupId: null, placedAt: Date.now() },
    payload.title
  )
  return [
    asRow({
      ...standIn,
      sessionId: payload.sessionId ?? '',
      cwd: payload.sessionCwd ?? null,
      filePath: payload.sessionFilePath ?? '',
      codexHome: payload.codexHome ?? null,
      messageCount: 1,
      ...(payload.structuredSession ? { structuredSession: payload.structuredSession } : {})
    })
  ]
}
