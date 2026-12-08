import { contextBridge, ipcRenderer } from 'electron'
import { CHANNEL, type AppCommand, type HubApi, type SnapshotEvent } from '@shared/ipc'

const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: HubApi = {
  info: () => invoke(CHANNEL.info),
  current: () => invoke<SnapshotEvent>(CHANNEL.current),
  onSnapshot: (listener) => subscribe<SnapshotEvent>(CHANNEL.snapshot, listener),
  reload: () => invoke(CHANNEL.reload),
  setStatus: (gid, state) => invoke(CHANNEL.setStatus, gid, state),
  annotate: (input) => invoke(CHANNEL.annotate, input),
  answer: (gid, text) => invoke(CHANNEL.answer, gid, text),
  reply: (project, threadId, text) => invoke(CHANNEL.reply, project, threadId, text),
  promote: (project, threadId) => invoke(CHANNEL.promote, project, threadId),
  archive: (project, threadId) => invoke(CHANNEL.archive, project, threadId),
  activate: (project) => invoke(CHANNEL.activate, project),
  importHtml: (project) => invoke(CHANNEL.importHtml, project),
  openPath: (path) => invoke(CHANNEL.openPath, path),
  showInFolder: (path) => invoke(CHANNEL.showInFolder, path),
  openExternal: (url) => invoke(CHANNEL.openExternal, url),
  thumbnail: (request) => invoke(CHANNEL.thumbnail, request),
  getSettings: () => invoke(CHANNEL.getSettings),
  setSettings: (settings) => invoke(CHANNEL.setSettings, settings),
  onCommand: (listener) => subscribe<AppCommand>(CHANNEL.command, listener),
}

contextBridge.exposeInMainWorld('hub', api)
