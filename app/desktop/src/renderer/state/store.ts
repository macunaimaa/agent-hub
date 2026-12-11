// App state outside React: snapshot, navigation, owner preferences.
// Components subscribe with `useApp(selector)`; every write goes through `window.hub` (the CLI).
import { useSyncExternalStore } from 'react'
import type { AnnotateInput, HubInfo, ReportEvent, Settings, SnapshotEvent } from '@shared/ipc'
import type { ReportSize, ReportState, UsageSummary, WorkspaceSnapshot } from '@shared/workspace'
import type { Snapshot } from '@shared/model'
import { projectColor, rgbIntToHex } from '../domain/colors'
import type { HubLocation } from '../domain/location'
import { SearchIndex } from '../domain/search'


export type Route =
  | { name: 'home' }
  | { name: 'project'; project: string; itemId?: string; turn?: number; notes?: boolean }
  | { name: 'library'; project: string }
  | { name: 'page'; project: string; pageId: string; inspector: boolean }
  | { name: 'conversations' }
  | { name: 'activity'; day?: string }
  /** A folder project; `session` opens one session (transcript path) in place. */
  | { name: 'folder'; path: string; session?: string; turn?: number }

export interface Appearance {
  number: number
  name?: string
  rgb?: number
}

export type LibraryLayout = 'grid' | 'list'

interface AppState {
  info: HubInfo | null
  snapshot: Snapshot | null
  loading: boolean
  /** Last CLI/read error (shown as a banner; the previous snapshot stays on screen). */
  error: string | null
  searchIndex: SearchIndex
  route: Route
  history: Route[]
  homeProject: string | null
  appearances: Record<string, Appearance>
  readMarks: Record<string, string>
  layout: LibraryLayout
  /** Show only what was decided and done today. */
  todayOnly: boolean
  workspace: WorkspaceSnapshot | null
  reports: ReadonlyMap<string, ReportState>
  settings: Settings | null
  /** Sidebar rows the owner opened (groups and folder projects), kept across launches. */
  expanded: ReadonlySet<string>
  /** Grows when Claude writes new prompt descriptions; open sessions reload on it. */
  descriptions: number
  /** What the app spent on Claude on its own. */
  usage: UsageSummary | null
  /** The folder added a moment ago, until the owner opens a session or dismisses what was found. */
  justAdded: string | null
}

const initialRoute: Route = { name: 'activity' }

let state: AppState = {
  info: null,
  snapshot: null,
  loading: true,
  error: null,
  searchIndex: new SearchIndex(null),
  route: initialRoute,
  history: [],
  homeProject: null,
  appearances: {},
  readMarks: {},
  layout: localStorage.getItem('hub.library.layout') === 'list' ? 'list' : 'grid',
  // Today is the first screen until the owner turns it off.
  todayOnly: localStorage.getItem('hub.todayOnly') !== '0',
  workspace: null,
  reports: new Map(),
  settings: null,
  expanded: new Set(loadJsonArray('hub.sidebar.expanded')),
  descriptions: 0,
  usage: null,
  justAdded: null,
}

function loadJsonArray(key: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

const listeners = new Set<() => void>()

function set(patch: Partial<AppState>): void {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

export function useApp<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => selector(state),
  )
}

export const getApp = (): AppState => state

/** The hub project a route shows, if any. */
export function routeProject(route: Route): string | null {
  return route.name === 'project' || route.name === 'library' || route.name === 'page' ? route.project : null
}

export function setTodayOnly(todayOnly: boolean): void {
  localStorage.setItem('hub.todayOnly', todayOnly ? '1' : '0')
  set({ todayOnly })
}

export const toggleTodayOnly = (): void => setTodayOnly(!state.todayOnly)

/** The two home destinations: what happened today and yesterday, and every project ranked by its signals. */
export function showToday(): void {
  setTodayOnly(true)
  goHome()
}

export function showOverview(): void {
  setTodayOnly(false)
  goHome()
}

// ---- owner preferences (per hub dir) -------------------------------------------------------------

const appearanceKey = () => 'hub.appearance.' + (state.info?.hubDir ?? '')
const readKey = () => 'hub.read.' + (state.info?.hubDir ?? '')

function loadJson<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') as T
  } catch {
    return fallback
  }
}

/** New projects get the next free P-number, alphabetically among the new ones. */
function assignNumbers(snapshot: Snapshot): void {
  const missing = snapshot.projects.map((p) => p.name).filter((n) => !state.appearances[n]).sort()
  if (missing.length === 0) return
  const next = Math.max(0, ...Object.values(state.appearances).map((a) => a.number)) + 1
  const appearances = { ...state.appearances }
  missing.forEach((name, i) => (appearances[name] = { number: next + i }))
  localStorage.setItem(appearanceKey(), JSON.stringify(appearances))
  set({ appearances })
}

export function setAppearance(project: string, name: string, rgb: number | undefined): void {
  const current = state.appearances[project]
  if (!current) return
  const label = name.trim()
  const next: Appearance = { number: current.number }
  if (label && label !== project) next.name = label
  if (rgb !== undefined) next.rgb = rgb
  const appearances = { ...state.appearances, [project]: next }
  localStorage.setItem(appearanceKey(), JSON.stringify(appearances))
  set({ appearances })
}

export const nameIn = (appearances: Record<string, Appearance>, project: string): string => appearances[project]?.name ?? project
export const displayName = (s: AppState, project: string): string => nameIn(s.appearances, project)
export const colorOf = (s: AppState, project: string): string => {
  const rgb = s.appearances[project]?.rgb
  return rgb === undefined ? projectColor(project) : rgbIntToHex(rgb)
}
export const projectTag = (s: AppState, project: string): string => {
  const a = s.appearances[project]
  return a ? `P${a.number} · ${a.name ?? project}` : project
}

export function markThreadRead(threadId: string, stamp: string): void {
  const readMarks = { ...state.readMarks, [threadId]: stamp }
  localStorage.setItem(readKey(), JSON.stringify(readMarks))
  set({ readMarks })
}

export function setLayout(layout: LibraryLayout): void {
  localStorage.setItem('hub.library.layout', layout)
  set({ layout })
}

// ---- snapshot lifecycle ---------------------------------------------------------------------------

function applyEvent(event: SnapshotEvent): void {
  if (event.kind === 'loading') return set({ loading: true })
  if (event.kind === 'error') return set({ loading: false, error: event.message })
  const { snapshot } = event
  assignNumbers(snapshot)
  set({
    snapshot,
    loading: false,
    error: null,
    searchIndex: new SearchIndex(
      snapshot,
      Object.fromEntries(Object.entries(state.appearances).flatMap(([k, a]) => (a.name ? [[k, a.name]] : []))),
    ),
  })
  const route = state.route
  if (route.name === 'project' && !snapshot.projects.some((p) => p.name === route.project)) {
    set({ route: initialRoute, history: [] })
  }
}

export async function init(): Promise<void> {
  const info = await window.hub.info()
  set({
    info,
    appearances: loadJson(`hub.appearance.${info.hubDir}`, {}),
    readMarks: loadJson(`hub.read.${info.hubDir}`, {}),
  })
  window.hub.onSnapshot(applyEvent)
  window.hub.onWorkspace((workspace) => set({ workspace }))
  window.hub.onReport(applyReport)
  window.hub.onUsage((usage) => set({ usage }))
  void window.hub.usage().then((usage) => set({ usage }))
  window.hub.onDescriptions(() => set({ descriptions: state.descriptions + 1 }))
  const settings = await window.hub.getSettings()
  // Every launch starts on Activity: with no folder yet, it is where the first one is added.
  set({ workspace: await window.hub.workspace(), settings })
  applyEvent(await window.hub.current())
  applyStartView(info)
}

// ---- folders, sessions and reports -------------------------------------------------------------

function applyReport({ project, state: report }: ReportEvent): void {
  set({ reports: new Map(state.reports).set(project, report) })
}

export async function loadReport(project: string): Promise<void> {
  applyReport({ project, state: await window.hub.report(project) })
  void window.hub.ensureReport(project)
}

export const generateReport = (project: string, size: ReportSize) => void window.hub.generateReport(project, size)

export async function saveSettings(settings: Settings): Promise<void> {
  set({ settings })
  await window.hub.setSettings(settings)
}

export async function addWorkspaceRoot(): Promise<void> {
  const result = await window.hub.addWorkspaceRoot()
  if (!result.ok) return set({ error: result.error })
  if (!result.value) return
  set({ settings: await window.hub.getSettings(), expanded: new Set(state.expanded).add('group:' + result.value), justAdded: result.value })
  navigate({ name: 'activity' })
}

export const dismissJustAdded = () => set({ justAdded: null })

/** The folder just added had no sessions: drop it and choose again. */
export async function replaceWorkspaceRoot(root: string): Promise<void> {
  if (state.settings) await saveSettings({ ...state.settings, workspaceRoots: state.settings.workspaceRoots.filter((r) => r !== root) })
  set({ justAdded: null })
  await addWorkspaceRoot()
}

export function toggleExpanded(key: string, open?: boolean): void {
  const expanded = new Set(state.expanded)
  const next = open ?? !expanded.has(key)
  if (next) expanded.add(key)
  else expanded.delete(key)
  localStorage.setItem('hub.sidebar.expanded', JSON.stringify([...expanded]))
  set({ expanded })
}

export const showActivity = (day?: string) => navigate(day ? { name: 'activity', day } : { name: 'activity' })

export function openFolder(path: string, session?: string, turn?: number): void {
  const group = state.workspace?.groups.find((g) => g.projects.some((p) => p.path === path))
  if (group) toggleExpanded('group:' + group.root, true)
  toggleExpanded('project:' + path, true)
  const route: Route = { name: 'folder', path, ...(session ? { session } : {}), ...(session && turn !== undefined ? { turn } : {}) }
  if (state.route.name === 'folder' && state.route.path === path) replaceRoute(route)
  else navigate(route)
}

/** Capture helper: AGENTHUB_VIEW / AGENTHUB_SELECT choose the first screen. */
function applyStartView(info: HubInfo): void {
  const [selProject, selItem] = info.startSelect.split('|')
  if (info.startView === 'folder') return selProject ? openFolder(selProject, selItem || undefined) : undefined
  const snapshot = state.snapshot
  if (!snapshot) return
  const project = snapshot.projects.find((p) => p.name === selProject) ?? snapshot.projects[0]
  switch (info.startView) {
    case 'overview':
      return showOverview()
    case 'today':
      return set({ todayOnly: true })
    case 'today-timeline':
      set({ todayOnly: true })
      return project ? navigate({ name: 'project', project: project.name }) : undefined
    case 'timeline':
      return project ? navigate({ name: 'project', project: project.name }) : undefined
    case 'item':
      return project ? navigate({ name: 'project', project: project.name, ...(selItem ? { itemId: selItem } : {}) }) : undefined
    case 'session': {
      const session = project?.items.find((i) => i.kind === 'session')
      return project && session ? navigate({ name: 'project', project: project.name, itemId: session.id }) : undefined
    }
    case 'library':
      return project ? navigate({ name: 'library', project: project.name }) : undefined
    case 'reader': {
      const page = project?.items.find((i) => i.kind === 'viz' && (!selItem || i.id === selItem))
      return project && page ? navigate({ name: 'page', project: project.name, pageId: page.id, inspector: false }) : undefined
    }
    case 'conversations':
      return navigate({ name: 'conversations' })
    case 'home':
      return navigate({ name: 'home' })
    default:
      return
  }
}

export async function reload(): Promise<void> {
  set({ loading: true })
  await window.hub.reload()
}

// ---- navigation ------------------------------------------------------------------------------------

const sameRoute = (a: Route, b: Route) => JSON.stringify(a) === JSON.stringify(b)

export function navigate(route: Route): void {
  if (sameRoute(route, state.route)) return
  set({ route, history: [...state.history, state.route].slice(-30) })
}

/** Replace without growing history (selecting another item inside the same project). */
export function replaceRoute(route: Route): void {
  set({ route })
}

/** The row or card a record was opened from, so going back puts keyboard focus where the owner was reading. */
let returnFocusTo: string | null = null

export function back(): void {
  const history = [...state.history]
  const route = history.pop()
  if (!route) return
  set({ route, history })
  const selector = returnFocusTo
  if (selector) requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus()))
}

export const goHome = (project: string | null = null): void => {
  set({ homeProject: project })
  navigate({ name: 'home' })
}

export function openLocation(location: HubLocation): void {
  const host = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-entry], [data-need]')
  if (host) {
    const [attr, value] = host.dataset['entry'] !== undefined ? ['data-entry', host.dataset['entry']] : ['data-need', host.dataset['need'] ?? '']
    const match = `[${attr}="${CSS.escape(value)}"]`
    returnFocusTo = `${match} button, button${match}`
  }
  const item = state.snapshot?.projects.find((p) => p.name === location.project)?.items.find((i) => i.id === location.itemId)
  if (item?.kind === 'viz') {
    navigate({ name: 'page', project: location.project, pageId: item.id, inspector: false })
    return
  }
  navigate({
    name: 'project',
    project: location.project,
    ...(location.itemId ? { itemId: location.itemId } : { notes: false }),
    ...(location.turn === undefined ? {} : { turn: location.turn }),
  })
}

export function setHomeProject(project: string | null): void {
  set({ homeProject: project })
}

// ---- writes -----------------------------------------------------------------------------------------

export async function answerQuestion(gid: string, text: string): Promise<boolean> {
  const result = await window.hub.answer(gid, text)
  if (!result.ok) {
    set({ error: result.error })
    return false
  }
  set({ error: null })
  return true
}

async function write(work: () => Promise<{ ok: true; value: unknown } | { ok: false; error: string }>): Promise<boolean> {
  const result = await work()
  set({ error: result.ok ? null : result.error })
  return result.ok
}

export const annotate = (input: AnnotateInput) => write(() => window.hub.annotate(input))
export const reply = (project: string, threadId: string, text: string) => write(() => window.hub.reply(project, threadId, text))
export const promote = (project: string, threadId: string) => write(() => window.hub.promote(project, threadId))
export const archive = (project: string, threadId: string) => write(() => window.hub.archive(project, threadId))
export const activate = (project: string | null) => write(() => window.hub.activate(project))
export const clearError = () => set({ error: null })
export const reportError = (message: string) => set({ error: message })
