import { BrowserWindow } from 'electron'
import * as z from 'zod'
import { lazyZodSchema } from '#shared/schema/lazy-zod-schema'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import { AI_VAULT_AGENTS } from '#shared/ai-vault/contracts/ai-vault-types'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { parseSessionGroupOperation } from '#shared/session-groups/session-group-schema'
import {
  SESSION_GROUP_NAME_MAX_LENGTH,
  type SessionGroupOperation,
  type SessionGroupsState
} from '#shared/session-groups/session-group-types'
import type { StructuredAgentCommandSettings } from '../native-chat/agent-launch/structured-agent-command-resolution'
import { chatRenames } from '../session-names/chat-renames-in-flight'
import { renameListedSession } from '../ai-vault/session-names/listed-session-rename'
import { activeSessionGroups } from '../session-groups/active-session-groups'
import { findMissingSessionGroupMembers } from '../session-groups/missing-session-check'

const SessionToRename = lazyZodSchema(() =>
  z.object({
    agent: z.enum(AI_VAULT_AGENTS),
    sessionId: z.string(),
    filePath: z.string(),
    executionHostId: z.literal(LOCAL_EXECUTION_HOST_ID)
  })
)

export function registerSessionGroupHandlers(
  ipc: IpcHandleRegistrar,
  getCommandSettings: () => StructuredAgentCommandSettings
): void {
  const apply = async (operation: SessionGroupOperation): Promise<SessionGroupsState> => {
    const { state, changed } = await (await activeSessionGroups()).apply(operation)
    if (changed) {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) {
          window.webContents.send('sessionGroups:changed', state)
        }
      }
    }
    return state
  }
  ipc.handle('sessionGroups:get', async () => (await activeSessionGroups()).load())
  ipc.handle('sessionGroups:apply', (_event, raw: unknown) =>
    apply(parseSessionGroupOperation(raw))
  )
  ipc.handle('sessionGroups:checkMissing', async (_event, raw: unknown) => {
    const ids = new Set(z.array(z.string()).parse(raw))
    const { members } = await (await activeSessionGroups()).load()
    const memberIds = await findMissingSessionGroupMembers(
      members.filter(({ id, missing }) => ids.has(id) && !missing)
    )
    if (memberIds.length > 0) {
      await apply({ type: 'mark-missing', memberIds, missing: true })
    }
  })
  ipc.handle('sessionGroups:renameInAgent', (_event, session: unknown, name: unknown) =>
    renameListedSession(
      SessionToRename.parse(session),
      z.string().min(1).max(SESSION_GROUP_NAME_MAX_LENGTH).parse(name),
      getCommandSettings()
    )
  )
  ipc.handle('sessionGroups:chatRenameOutcome', (_event, chatId: unknown) =>
    chatRenames.outcome(z.string().parse(chatId))
  )
}
