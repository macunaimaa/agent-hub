import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, session, shell } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CHANNEL,
  type AnnotateInput,
  type AppCommand,
  type HubInfo,
  type Result,
  type Settings,
  type SnapshotEvent,
  type ThumbnailRequest,
} from '@shared/ipc'
import { HubCli } from './hub-cli'
import { isInsideHub } from './paths'
import { handlePages, registerPageScheme } from './protocol'
import { HubService } from './service'
import { loadSettings, resolveHubDir, saveSettings } from './settings'
import { Thumbnails } from './thumbnails'
import { keepZoom, zoom } from './zoom'
import { PromptDescriptions } from './describe'
import { Reports } from './reports'
import { UsageLedger } from './usage'
import { SessionStore } from './sessions'
import { buildWorkspace } from './workspace'
import { readLiveSessions } from './live'
import { SessionSearch } from './search-sessions'
import { detail } from './transcript'
import type { ReportSize, WorkspaceSnapshot } from '@shared/workspace'

if (process.env['AGENTHUB_USER_DATA']) app.setPath('userData', process.env['AGENTHUB_USER_DATA'])
registerPageScheme()

const env = process.env
const rendererUrl = env['ELECTRON_RENDERER_URL']
let settings = loadSettings()
const cli = new HubCli(resolveHubDir(settings), settings.pythonPath)
const service = new HubService(cli, env['AGENTHUB_FIXTURE'] || null)
let thumbnails: Thumbnails
let mainWindow: BrowserWindow | null = null
let sessions: SessionStore
let reports: Reports
let briefs: PromptDescriptions
let ledger: UsageLedger
const brief = (prompt: string) => briefs.get(prompt)
let workspace: WorkspaceSnapshot = { generated: '', groups: [], live: {}, ready: false, scanned: 0, total: 0 }
let live = readLiveSessions()
let workspaceTimer: NodeJS.Timeout | null = null

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload)
}

function rebuildWorkspace(): void {
  workspace = buildWorkspace(settings.workspaceRoots, cli.dir, sessions, reports.sessionDescriptions, brief, live)
  broadcast(CHANNEL.workspaceEvent, workspace)
}

/** Session files change many times a second while an agent works; the screen follows at most once a second. */
function scheduleWorkspace(): void {
  if (workspaceTimer) return
  workspaceTimer = setTimeout(() => {
    workspaceTimer = null
    rebuildWorkspace()
  }, 1000)
}

const folderProject = (path: string) => workspace.groups.flatMap((g) => g.projects).find((p) => p.path === path)

async function guard<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await work() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Folders the app may serve or open from: the configured hub, the hub the CLI reports and the workspace roots. */
function hubRoots(): string[] {
  return [...hubFolders(), ...settings.workspaceRoots]
}

function hubFolders(): string[] {
  const latest = service.current()
  return [cli.dir, ...(latest.kind === 'snapshot' ? [latest.snapshot.hub] : [])]
}

function sendCommand(command: AppCommand): void {
  mainWindow?.webContents.send(CHANNEL.command, command)
}

function createWindow(): void {
  const size = (env['AGENTHUB_SIZE'] ?? '1400x900').split('x').map(Number)
  const dark = nativeTheme.shouldUseDarkColors
  const window = new BrowserWindow({
    width: size[0] || 1400,
    height: size[1] || 900,
    minWidth: 900,
    minHeight: 600,
    show: !env['AGENTHUB_SHOT'],
    title: 'Agent Hub',
    backgroundColor: dark ? '#14161a' : '#fcfaf5',
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 14 } }
      : { autoHideMenuBar: true }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  })
  mainWindow = window
  keepZoom(window)
  window.on('closed', () => (mainWindow = null))
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // Links clicked inside a hub page (iframe) leave for the system browser; the app itself never navigates.
  window.webContents.on('will-frame-navigate', (event) => {
    if (/^https?:/i.test(event.url)) {
      event.preventDefault()
      void shell.openExternal(event.url)
    }
  })
  if (rendererUrl) void window.loadURL(rendererUrl)
  else void window.loadFile(join(__dirname, '../renderer/index.html'))
  if (env['AGENTHUB_SHOT']) scheduleShot(window, env['AGENTHUB_SHOT'])
}

/** AGENTHUB_SHOT=<png>: capture the window after the first snapshot settles, then quit. */
function scheduleShot(window: BrowserWindow, file: string): void {
  const wait = Number(env['AGENTHUB_SHOT_DELAY'] ?? 4000)
  window.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      void window.webContents.capturePage().then((image) => {
        writeFileSync(file, image.toPNG())
        app.quit()
      })
    }, wait)
  })
}

function buildMenu(): void {
  const mac = process.platform === 'darwin'
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(mac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => sendCommand('settings') },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        ...(mac ? [] : [{ label: 'Settings…', accelerator: 'Ctrl+,', click: () => sendCommand('settings') }]),
        mac ? { role: 'close' as const } : { role: 'quit' as const },
      ],
    },
    {
      label: 'Edit',
      submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Activity', accelerator: 'CmdOrCtrl+1', click: () => sendCommand('activity') },
        { label: 'Today', accelerator: 'CmdOrCtrl+2', click: () => sendCommand('today') },
        { label: 'Overview', accelerator: 'CmdOrCtrl+3', click: () => sendCommand('overview') },
        { label: 'Search the hub', accelerator: 'CmdOrCtrl+K', click: () => sendCommand('search') },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => zoom(mainWindow, 0) },
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => zoom(mainWindow, 1) },
        // ⌘+ and ⌘⇧= reach the same item on keyboards where + needs Shift.
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', visible: false, acceleratorWorksWhenHidden: true, click: () => zoom(mainWindow, 1) },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => zoom(mainWindow, -1) },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function registerIpc(): void {
  const info = async (): Promise<HubInfo> => ({
    hubDir: cli.dir,
    installed: cli.installed || service.isFixture,
    python: service.isFixture ? 'fixture' : await cli.pythonLabel().catch(() => ''),
    fixture: service.isFixture,
    platform: process.platform,
    version: app.getVersion(),
    startView: env['AGENTHUB_VIEW'] ?? '',
    startSelect: env['AGENTHUB_SELECT'] ?? '',
  })
  ipcMain.handle(CHANNEL.info, info)
  ipcMain.handle(CHANNEL.current, () => service.current())
  ipcMain.handle(CHANNEL.reload, () => service.refresh())
  const write = (work: () => Promise<void>): Promise<Result<null>> =>
    guard(async () => {
      await work()
      await service.refresh()
      return null
    })
  ipcMain.handle(CHANNEL.annotate, (_e, input: AnnotateInput) => write(() => cli.annotate(input)))
  ipcMain.handle(CHANNEL.answer, (_e, gid: string, text: string) =>
    write(async () => {
      if (!/^[\w.][\w.-]*\/Q-\d+$/.test(gid)) throw new Error(`Not a question id: ${gid}`)
      await cli.answer(gid, text)
    }),
  )
  ipcMain.handle(CHANNEL.reply, (_e, project: string, id: string, text: string) => write(() => cli.reply(project, id, text)))
  ipcMain.handle(CHANNEL.promote, (_e, project: string, id: string) => write(() => cli.promote(project, id)))
  ipcMain.handle(CHANNEL.archive, (_e, project: string, id: string) => write(() => cli.archive(project, id)))
  ipcMain.handle(CHANNEL.activate, (_e, project: string | null) => write(() => cli.activate(project)))

  ipcMain.handle(CHANNEL.importHtml, (_e, project: string) =>
    guard(async () => {
      const choice = await dialog.showOpenDialog({
        title: `Import HTML into ${project}`,
        message: 'Choose an HTML page, or the folder of a publication with its images, styles and scripts.',
        buttonLabel: 'Import',
        properties: ['openFile', 'openDirectory'],
        filters: [{ name: 'HTML', extensions: ['html', 'htm'] }],
      })
      const source = choice.filePaths[0]
      if (choice.canceled || !source) return null
      await cli.importHtml(project, source)
      await service.refresh()
      return source
    }),
  )

  ipcMain.handle(CHANNEL.openPath, async (_e, path: string) => {
    // Inside project folders only pages open: shell.openPath would run a script or an app.
    const allowed = isInsideHub(hubFolders(), path) || (/\.html?$/i.test(path) && isInsideHub(hubRoots(), path))
    if (allowed) await shell.openPath(path)
  })
  ipcMain.handle(CHANNEL.showInFolder, (_e, path: string) => {
    if (isInsideHub(hubRoots(), path)) shell.showItemInFolder(path)
  })
  ipcMain.handle(CHANNEL.openExternal, (_e, url: string) => {
    if (/^(https?|mailto):/i.test(url)) return shell.openExternal(url)
  })
  ipcMain.handle(CHANNEL.thumbnail, (_e, request: ThumbnailRequest) => thumbnails.get(request))
  ipcMain.handle(CHANNEL.getSettings, () => settings)
  ipcMain.handle(CHANNEL.setSettings, (_e, next: Settings) => {
    const hubChanged = next.hubDir !== settings.hubDir || next.pythonPath !== settings.pythonPath
    settings = next
    saveSettings(settings)
    if (hubChanged) {
      cli.configure(resolveHubDir(settings), settings.pythonPath)
      service.restart()
    }
    rebuildWorkspace()
  })

  ipcMain.handle(CHANNEL.workspace, () => workspace)
  ipcMain.handle(CHANNEL.session, (_e, file: string) => {
    const state = sessions.get(file)
    return state ? detail(state, reports.sessionDescriptions[state.id] ?? '', brief) : null
  })
  ipcMain.handle(CHANNEL.addWorkspaceRoot, () =>
    guard(async () => {
      const choice = await dialog.showOpenDialog({
        title: 'Add a folder of projects',
        message: 'Each folder inside the one you choose becomes a project.',
        buttonLabel: 'Add',
        properties: ['openDirectory'],
      })
      const root = choice.filePaths[0]
      if (choice.canceled || !root) return null
      if (!settings.workspaceRoots.includes(root)) {
        settings = { ...settings, workspaceRoots: [...settings.workspaceRoots, root] }
        saveSettings(settings)
        rebuildWorkspace()
      }
      return root
    }),
  )
  const reportOptions = () => ({ model: settings.reportModel, claudePath: settings.claudePath })
  ipcMain.handle(CHANNEL.report, (_e, project: string) => reports.state(project))
  ipcMain.handle(CHANNEL.generateReport, (_e, project: string, size: ReportSize) => {
    const folder = folderProject(project)
    if (folder) void reports.generate(folder, sessions, cli.dir, size, reportOptions())
  })
  ipcMain.handle(CHANNEL.ensureReport, (_e, project: string) => {
    const folder = folderProject(project)
    if (folder && settings.reportsAuto) reports.ensureToday(folder, sessions, cli.dir, settings.reportSize, reportOptions(), settings.dailyCapUsd)
  })
  const finder = new SessionSearch(sessions)
  ipcMain.handle(CHANNEL.searchSessions, (_e, query: string, project: string | null) => finder.search(String(query).slice(0, 200), workspace, project))
  ipcMain.handle(CHANNEL.usage, () => ledger.summary(settings.dailyCapUsd))

  service.subscribe((event: SnapshotEvent) => broadcast(CHANNEL.snapshot, event))
}

function applyContentSecurityPolicy(): void {
  if (rendererUrl) return // the dev server needs inline scripts for fast refresh
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders }
    if (details.url.startsWith('file:')) {
      headers['Content-Security-Policy'] = [
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
          "font-src 'self' data:; frame-src hubpage:; connect-src 'none'",
      ]
    }
    callback({ responseHeaders: headers })
  })
}

void app.whenReady().then(() => {
  if (env['AGENTHUB_THEME'] === 'dark' || env['AGENTHUB_THEME'] === 'light') nativeTheme.themeSource = env['AGENTHUB_THEME']
  thumbnails = new Thumbnails(join(app.getPath('userData'), 'thumbnails'))
  handlePages(() => hubRoots())
  applyContentSecurityPolicy()
  buildMenu()
  sessions = new SessionStore(join(app.getPath('userData'), 'sessions-cache.json'), scheduleWorkspace)
  ledger = new UsageLedger(join(app.getPath('userData'), 'usage.jsonl'), () => broadcast(CHANNEL.usageEvent, ledger.summary(settings.dailyCapUsd)))
  reports = new Reports(
    ledger,
    join(app.getPath('userData'), 'reports'),
    (project, state) => broadcast(CHANNEL.reportEvent, { project, state }),
    scheduleWorkspace,
  )
  briefs = new PromptDescriptions(
    join(app.getPath('userData'), 'prompt-descriptions.json'),
    () => settings.claudePath,
    () => {
      broadcast(CHANNEL.descriptionsEvent, null)
      scheduleWorkspace()
    },
    ledger,
    () => ledger.allowsAutomatic(settings.dailyCapUsd),
  )
  registerIpc()
  service.start()
  sessions.start()
  rebuildWorkspace()
  // Open and closed Claude Code processes change no transcript, so they are polled.
  setInterval(() => {
    const next = readLiveSessions()
    if (JSON.stringify(next) === JSON.stringify(live)) return
    live = next
    scheduleWorkspace()
  }, 3000)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  service.stop()
  sessions.stop()
  if (process.platform !== 'darwin') app.quit()
})
