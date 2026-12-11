// Plain-text descriptions of Claude Code sessions, and the day-by-day rollups the Activity and folder views show.
import type { Action, FolderProject, LiveState, SessionSummary, WorkspaceSnapshot } from '@shared/workspace'
import type { DayRecords } from './decided'
import { dayKey, parseDay, plural } from './format'

export type ActionKind = 'edit' | 'run' | 'read' | 'web' | 'agent' | 'other'

const KIND_OF: Record<string, ActionKind> = {
  Edit: 'edit',
  Write: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Bash: 'run',
  Read: 'read',
  Grep: 'read',
  Glob: 'read',
  LS: 'read',
  WebFetch: 'web',
  WebSearch: 'web',
  Agent: 'agent',
  Task: 'agent',
}

export const actionKind = (action: Pick<Action, 'tool'>): ActionKind => KIND_OF[action.tool] ?? 'other'

export const ACTION_LABEL: Record<ActionKind, string> = {
  edit: 'Edited',
  run: 'Ran',
  read: 'Read',
  web: 'Looked up',
  agent: 'Delegated',
  other: 'Used',
}

export interface ActionGroup {
  kind: ActionKind
  /** Distinct targets, in the order they first appeared. */
  targets: string[]
  count: number
  actions: Action[]
}

const ORDER: ActionKind[] = ['edit', 'run', 'agent', 'web', 'read', 'other']

export function groupActions(actions: Action[]): ActionGroup[] {
  const groups = new Map<ActionKind, ActionGroup>()
  for (const action of actions) {
    const kind = actionKind(action)
    const group = groups.get(kind) ?? { kind, targets: [], count: 0, actions: [] }
    group.count++
    group.actions.push(action)
    const target = kind === 'other' ? toolName(action.tool) : action.target
    if (target && !group.targets.includes(target)) group.targets.push(target)
    groups.set(kind, group)
  }
  return ORDER.flatMap((kind) => (groups.has(kind) ? [groups.get(kind)!] : []))
}

/** "mcp__hub__record_decision" → "hub record_decision". */
export function toolName(tool: string): string {
  const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool)
  return mcp ? `${mcp[1]!.replace(/^claude_ai_/, '')} ${mcp[2]}` : tool
}

/** "edited 3 files · ran 4 commands · read 6" — what an agent did, in the words a person would use. */
export function describeActions(actions: Action[]): string {
  const parts = groupActions(actions).map((g) => {
    switch (g.kind) {
      case 'edit':
        return `edited ${plural(g.targets.length, 'file', 'files')}`
      case 'run':
        return `ran ${plural(g.count, 'command', 'commands')}`
      case 'read':
        return `read ${g.count}`
      case 'web':
        return `looked up ${g.count} on the web`
      case 'agent':
        return `delegated ${plural(g.count, 'task', 'tasks')}`
      case 'other':
        return `${plural(g.count, 'other tool call', 'other tool calls')}`
    }
  })
  return capitalize(parts.join(' · ')) || 'Answered without tools'
}

/** What a session amounts to for the owner: prompts, files changed, pages; commands and reads stay in the details. */
export function describeSession(session: SessionSummary): string {
  const parts = [plural(session.prompts, 'prompt', 'prompts')]
  parts.push(session.files.length ? `changed ${plural(session.files.length, 'file', 'files')}` : 'no file changed')
  if (session.pages.length) parts.push(plural(session.pages.length, 'page', 'pages'))
  return parts.join(' · ')
}

const capitalize = (text: string) => (text ? text[0]!.toUpperCase() + text.slice(1) : text)

/** The session's Claude Code process, if it is open now (read from Claude Code's own process files). */
export const liveState = (workspace: WorkspaceSnapshot | null, session: SessionSummary): LiveState | undefined => workspace?.live[session.id]

export const LIVE_LABEL: Record<LiveState, string> = { working: 'working', waiting: 'waiting for you' }

export interface DayProject {
  project: FolderProject
  sessions: SessionSummary[]
  prompts: number
  /** Decisions and results the hub recorded for the project that day. */
  records?: DayRecords
}

export interface ActivityDay {
  day: string
  prompts: number
  sessions: number
  decisions: number
  projects: DayProject[]
}

export const allProjects = (workspace: WorkspaceSnapshot | null): FolderProject[] => workspace?.groups.flatMap((g) => g.projects) ?? []

/**
 * Each day with a prompt or a hub record, newest first: which projects moved, in which sessions, and what was
 * decided. `records` gives a folder's hub records by day, when it has a hub project.
 */
export function activityDays(projects: FolderProject[], records: (project: FolderProject) => Map<string, DayRecords> | undefined = () => undefined): ActivityDay[] {
  const days = new Map<string, Map<FolderProject, DayProject>>()
  const entry = (day: string, project: FolderProject) => {
    const byProject = days.get(day) ?? new Map<FolderProject, DayProject>()
    days.set(day, byProject)
    const found = byProject.get(project) ?? { project, sessions: [], prompts: 0 }
    byProject.set(project, found)
    return found
  }
  for (const project of projects) {
    for (const session of project.sessions) {
      for (const [day, prompts] of Object.entries(session.days)) {
        const found = entry(day, project)
        found.sessions.push(session)
        found.prompts += prompts
      }
    }
    for (const [day, dayRecords] of records(project) ?? []) entry(day, project).records = dayRecords
  }
  return [...days.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([day, byProject]) => {
      const list = [...byProject.values()].sort((a, b) => b.prompts - a.prompts)
      return {
        day,
        prompts: list.reduce((n, p) => n + p.prompts, 0),
        sessions: list.reduce((n, p) => n + p.sessions.length, 0),
        decisions: list.reduce((n, p) => n + (p.records?.blocks.length ?? 0), 0),
        projects: list,
      }
    })
}

export function dayLine(day: ActivityDay, withProjects = true): string {
  return [
    day.prompts ? plural(day.prompts, 'prompt', 'prompts') : null,
    day.decisions ? plural(day.decisions, 'decision', 'decisions') : null,
    withProjects ? plural(day.projects.length, 'project', 'projects') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

export interface HeatCell {
  day: string
  count: number
  /** 0 (none) to 4 (busiest quarter). */
  level: number
  future: boolean
}

/** Weeks of days (Sunday first), ending with the week of `today`; levels split the busy days in quarters. */
export function heatmap(counts: Map<string, number>, today: string, weeks = 52): HeatCell[][] {
  const end = parseDay(today) ?? new Date()
  const start = new Date(end)
  start.setDate(end.getDate() - end.getDay() - (weeks - 1) * 7)
  const values = [...counts.values()].filter((v) => v > 0).sort((a, b) => a - b)
  const cut = (q: number) => values[Math.min(values.length - 1, Math.floor(values.length * q))] ?? 0
  const thresholds = [cut(0.25), cut(0.5), cut(0.75)]
  const columns: HeatCell[][] = []
  const cursor = new Date(start)
  for (let w = 0; w < weeks; w++) {
    const column: HeatCell[] = []
    for (let d = 0; d < 7; d++) {
      const day = dayKey(cursor)
      const count = counts.get(day) ?? 0
      const level = count === 0 ? 0 : 1 + thresholds.filter((t) => count > t).length
      column.push({ day, count, level, future: day > today })
      cursor.setDate(cursor.getDate() + 1)
    }
    columns.push(column)
  }
  return columns
}

export function promptCounts(projects: FolderProject[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const project of projects)
    for (const session of project.sessions) for (const [day, n] of Object.entries(session.days)) counts.set(day, (counts.get(day) ?? 0) + n)
  return counts
}

/** Path relative to the project, or the file name when it is outside. */
export function shortPath(path: string, base: string): string {
  return path.startsWith(base + '/') ? path.slice(base.length + 1) : path
}
