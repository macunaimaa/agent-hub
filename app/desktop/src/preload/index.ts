import { contextBridge, ipcRenderer } from 'electron'
import { CHANNEL, type AppCommand, type HubApi, type ReportEvent, type SnapshotEvent } from '@shared/ipc'
import type { UsageSummary, WorkspaceSnapshot } from '@shared/workspace'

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
  workspace: () => invoke(CHANNEL.workspace),
  onWorkspace: (listener) => subscribe<WorkspaceSnapshot>(CHANNEL.workspaceEvent, listener),
  session: (file) => invoke(CHANNEL.session, file),
  addWorkspaceRoot: () => invoke(CHANNEL.addWorkspaceRoot),
  report: (project) => invoke(CHANNEL.report, project),
  generateReport: (project, size) => invoke(CHANNEL.generateReport, project, size),
  ensureReport: (project) => invoke(CHANNEL.ensureReport, project),
  onReport: (listener) => subscribe<ReportEvent>(CHANNEL.reportEvent, listener),
  usage: () => invoke(CHANNEL.usage),
  searchSessions: (query, project) => invoke(CHANNEL.searchSessions, query, project),
  onUsage: (listener) => subscribe<UsageSummary>(CHANNEL.usageEvent, listener),
  onDescriptions: (listener) => subscribe<null>(CHANNEL.descriptionsEvent, () => listener()),
}

contextBridge.exposeInMainWorld('hub', api)
