// Typed contract between the renderer and the main process. The preload exposes `HubApi` as `window.hub`.
import type { AnnotationTarget, Snapshot, StatusReply } from './model'

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

export interface HubInfo {
  hubDir: string
  /** hub.py exists in the hub dir (the CLI can run). */
  installed: boolean
  python: string
  /** Running against a read-only fixture instead of the CLI (AGENTHUB_FIXTURE). */
  fixture: boolean
  platform: NodeJS.Platform
  version: string
  /** Capture helpers: AGENTHUB_VIEW (needs | today | today-timeline | overview | library | timeline | item | reader | conversations) and AGENTHUB_SELECT ("project|item"). */
  startView: string
  startSelect: string
}

export interface Settings {
  /** Empty means "detect" (py -3 / python on Windows, python3 elsewhere). */
  pythonPath: string
  /** Empty means $HUB_DIR or ~/hub. */
  hubDir: string
}

export type SnapshotEvent =
  | { kind: 'snapshot'; snapshot: Snapshot }
  | { kind: 'error'; message: string }
  | { kind: 'loading' }

export type CommentType = 'comment' | 'later' | 'ask_agent' | 'understood' | 'unclear'

export interface AnnotateInput {
  project: string
  type: CommentType
  text: string
  target: Pick<AnnotationTarget, 'type' | 'id' | 'file' | 'exact' | 'prefix' | 'suffix'>
}

export interface ThumbnailRequest {
  /** Absolute path of the HTML page. */
  path: string
  mtime: string
}

export interface HubApi {
  info(): Promise<HubInfo>
  /** The latest snapshot (or error) as soon as one is available. */
  current(): Promise<SnapshotEvent>
  onSnapshot(listener: (event: SnapshotEvent) => void): () => void
  reload(): Promise<void>
  setStatus(gid: string, state: string): Promise<Result<StatusReply>>
  annotate(input: AnnotateInput): Promise<Result<null>>
  /** The owner's answer to an open question (`hub answer`). */
  answer(gid: string, text: string): Promise<Result<null>>
  reply(project: string, threadId: string, text: string): Promise<Result<null>>
  promote(project: string, threadId: string): Promise<Result<null>>
  archive(project: string, threadId: string): Promise<Result<null>>
  activate(project: string | null): Promise<Result<null>>
  /** Opens a file dialog (page or folder) and imports the choice into viz/. */
  importHtml(project: string): Promise<Result<string | null>>
  openPath(path: string): Promise<void>
  showInFolder(path: string): Promise<void>
  openExternal(url: string): Promise<void>
  /** PNG data URL of the page's first screen, cached by path + mtime + theme. */
  thumbnail(request: ThumbnailRequest): Promise<string | null>
  getSettings(): Promise<Settings>
  setSettings(settings: Settings): Promise<void>
  onCommand(listener: (command: AppCommand) => void): () => void
}

export type AppCommand = 'search' | 'home' | 'today' | 'settings'

export const CHANNEL = {
  info: 'hub:info',
  current: 'hub:current',
  snapshot: 'hub:snapshot',
  reload: 'hub:reload',
  setStatus: 'hub:set-status',
  annotate: 'hub:annotate',
  answer: 'hub:answer',
  reply: 'hub:reply',
  promote: 'hub:promote',
  archive: 'hub:archive',
  activate: 'hub:activate',
  importHtml: 'hub:import-html',
  openPath: 'hub:open-path',
  showInFolder: 'hub:show-in-folder',
  openExternal: 'hub:open-external',
  thumbnail: 'hub:thumbnail',
  getSettings: 'hub:get-settings',
  setSettings: 'hub:set-settings',
  command: 'hub:command',
} as const

/** Scheme served by the main process: HTML pages from the hub dir, read-only, inside a sandboxed iframe. */
export const PAGE_SCHEME = 'hubpage'

export function pageUrl(absolutePath: string): string {
  const normalized = absolutePath.replace(/\\/g, '/')
  const withRoot = normalized.startsWith('/') ? normalized : '/' + normalized
  return `${PAGE_SCHEME}://local${withRoot.split('/').map(encodeURIComponent).join('/')}`
}
