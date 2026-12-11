// App state outside React: snapshot, navigation, owner preferences.
// Components subscribe with `useApp(selector)`; every write goes through `window.hub` (the CLI).
import { useSyncExternalStore } from 'react'
import type { AnnotateInput, HubInfo, SnapshotEvent } from '@shared/ipc'
import type { Snapshot } from '@shared/model'
import { projectColor, rgbIntToHex } from '../domain/colors'
import type { HubLocation } from '../domain/location'
import { collectUpdates, type FeedUpdate } from './feed'
import { SearchIndex } from '../domain/search'


export type Route =
  | { name: 'home' }
  | { name: 'project'; project: string; itemId?: string; turn?: number; notes?: boolean }
  | { name: 'library'; project: string }
  | { name: 'page'; project: string; pageId: string; inspector: boolean }
  | { name: 'conversations' }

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
  updates: ReadonlyMap<string, FeedUpdate>
  feed: FeedUpdate[]
  searchIndex: SearchIndex
  route: Route
  history: Route[]
  homeProject: string | null
  appearances: Record<string, Appearance>
  readMarks: Record<string, string>
  layout: LibraryLayout
  /** Show only what was decided and done today. */
  todayOnly: boolean
}

const initialRoute: Route = { name: 'home' }

let state: AppState = {
  info: null,
  snapshot: null,
  loading: true,
  error: null,
  updates: new Map(),
  feed: [],
  searchIndex: new SearchIndex(null),
  route: initialRoute,
  history: [],
  homeProject: null,
  appearances: {},
  readMarks: {},
  layout: localStorage.getItem('hub.library.layout') === 'list' ? 'list' : 'grid',
  // Today is the first screen until the owner turns it off.
  todayOnly: localStorage.getItem('hub.todayOnly') !== '0',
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
  const previous = state.snapshot ? state.updates : null
  assignNumbers(snapshot)
  const feed = collectUpdates(snapshot, previous)
  set({
    snapshot,
    loading: false,
    error: null,
    updates: new Map(feed.map((u) => [u.key, u])),
    feed,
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
  applyEvent(await window.hub.current())
  applyStartView(info)
}

/** Capture helper: AGENTHUB_VIEW / AGENTHUB_SELECT choose the first screen. */
function applyStartView(info: HubInfo): void {
  const snapshot = state.snapshot
  if (!snapshot) return
  const [selProject, selItem] = info.startSelect.split('|')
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
