import { ipcRenderer } from 'electron'
import { subscribeToIpc } from './subscribe-to-ipc'
import type { SessionGroupsState } from '../../shared/session-groups/session-group-types'
import type { SessionGroupsApi } from './session-groups-api'

export const sessionGroupsApi = {
  get: () => ipcRenderer.invoke('sessionGroups:get'),
  apply: (operation) => ipcRenderer.invoke('sessionGroups:apply', operation),
  checkMissing: (memberIds) => ipcRenderer.invoke('sessionGroups:checkMissing', memberIds),
  renameInAgent: (session, name) =>
    ipcRenderer.invoke('sessionGroups:renameInAgent', session, name),
  chatRenameOutcome: (chatId) => ipcRenderer.invoke('sessionGroups:chatRenameOutcome', chatId),
  onChanged: (callback) =>
    subscribeToIpc(
      'sessionGroups:changed',
      (_event: Electron.IpcRendererEvent, state: SessionGroupsState) => callback(state)
    )
} satisfies SessionGroupsApi
