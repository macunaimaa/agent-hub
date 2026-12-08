// The project timeline: one entry per record or session turn, grouped by day and task.
import type { Item, ItemKind, Project, Turn, UnloggedSession } from '@shared/model'
import { clockTime, fold, formatTime } from './format'
import type { Outcomes } from './outcomes'
import { isPlaceholder } from './records'

export interface ActivityEntry {
  project: Project
  item: Item
  task: string
  turnIndex: number | null
  /** Day the entry is shown on (a decision moves to the day of its newest result). */
  day: string
  time: string
  title: string
  /** Stable id: project / item / turn. */
  key: string
}

const taskName = (value: string | undefined): string => {
  const task = (value ?? '').trim()
  return isPlaceholder(task) || task.toLowerCase() === 'nothing' || task.toLowerCase() === 'nada' ? '' : task
}

/** First meaningful line of a turn: its "done" line, else the first non-metadata line. */
export function turnSummary(turn: Turn): string {
  const lines = turn.text.split(/\r?\n/).map((l) => l.trim())
  const metadata = /^- (files|records|tests|to verify|arquivos|registros|testes|falta verificar):/
  const done = lines.find((l) => /^- (done|feito):/.test(l))
  if (done) {
    const value = done.replace(/^- [^:]+:/, '').trim()
    if (value) return value
  }
  const line = lines.find((l) => l && !metadata.test(l))
  if (!line) return ''
  return line.startsWith('- ') ? line.slice(2) : line
}

export function entriesFor(project: Project): ActivityEntry[] {
  const tasksBySession = new Map<string, string>()
  for (const item of project.items) {
    const task = taskName(item.fields['task'])
    if (item.kind === 'session' && task) tasksBySession.set(item.file, task)
  }
  const entries: ActivityEntry[] = []
  for (const item of project.items) {
    const session = (item.fields['session'] ?? '').trim()
    const task = taskName(item.fields['task']) || (session && tasksBySession.get(session)) || taskName(item.fields['blocks'])
    const base = { project, item, task: task || '', day: item.date }
    if (item.kind === 'session' && item.turns.length > 0) {
      item.turns.forEach((turn, index) => {
        entries.push({
          ...base,
          turnIndex: index,
          time: clockTime(turn.time),
          title: turnSummary(turn) || item.title || item.file,
          key: `${project.name}/${item.id}/${index}`,
        })
      })
    } else {
      entries.push({
        ...base,
        turnIndex: null,
        time: clockTime(item.fields['time'] ?? ''),
        title: item.title || item.file,
        key: `${project.name}/${item.id}/-1`,
      })
    }
  }
  return entries
}

const TODAY_KINDS: ReadonlySet<ItemKind> = new Set(['decision', 'result', 'need'])

/**
 * The timeline as decision blocks: a result that answers a decision shows inside it, the block sits on the day
 * of its newest activity, needs last one day, and "today only" keeps today's decisions, results and needs.
 */
export function timelineEntries(project: Project, outcomes: Outcomes, today: string, todayOnly: boolean): ActivityEntry[] {
  return entriesFor(project)
    .filter((e) => !(e.item.kind === 'result' && outcomes.attached.has(e.item.id)))
    .filter((e) => e.item.kind !== 'need' || e.item.date === today)
    .map((e) => (e.item.kind === 'decision' ? { ...e, day: outcomes.blocks.get(e.item.id)?.day ?? e.day } : e))
    .filter((e) => !todayOnly || (e.day === today && TODAY_KINDS.has(e.item.kind)))
}

/** A record (here: a result inside a decision block) matches the filter by id, title or text. */
export function itemMatches(item: Item, query: string): boolean {
  const needle = fold(query)
  return [item.id, item.gid, item.title, item.text].some((field) => fold(field).includes(needle))
}

export function entryMatches(entry: ActivityEntry, query: string): boolean {
  const turn = entry.turnIndex === null ? undefined : entry.item.turns[entry.turnIndex]
  const haystack = [
    entry.project.name,
    entry.task,
    entry.time,
    entry.item.title,
    entry.item.id,
    entry.item.fields['request'] ?? '',
    turn?.text ?? entry.item.text,
  ]
  const needle = fold(query)
  return haystack.some((field) => fold(field).includes(needle))
}

const newer = (a: ActivityEntry, b: ActivityEntry): number => {
  if (a.time !== b.time) return a.time > b.time ? -1 : 1
  if (a.item.title !== b.item.title) return a.item.title.localeCompare(b.item.title)
  if (a.item.id !== b.item.id) return a.item.id < b.item.id ? -1 : 1
  return (b.turnIndex ?? -1) - (a.turnIndex ?? -1)
}

export type Block =
  | { kind: 'entry'; entry: ActivityEntry }
  | { kind: 'session'; entries: ActivityEntry[] }
  | { kind: 'ghost'; ghost: UnloggedSession }

export interface Group {
  id: string
  header: string | null
  time: string
  blocks: Block[]
}

export interface Day {
  id: string
  groups: Group[]
  count: number
}

/** Turns of the same session become one card. */
function toBlocks(entries: ActivityEntry[]): Block[] {
  const blocks: Block[] = []
  const sessionAt = new Map<string, number>()
  for (const entry of entries) {
    if (entry.item.kind === 'session' && entry.turnIndex !== null) {
      const at = sessionAt.get(entry.item.id)
      const existing = at === undefined ? undefined : blocks[at]
      if (existing?.kind === 'session') {
        existing.entries = [...existing.entries, entry].sort((a, b) => (a.turnIndex ?? 0) - (b.turnIndex ?? 0))
      } else {
        sessionAt.set(entry.item.id, blocks.length)
        blocks.push({ kind: 'session', entries: [entry] })
      }
    } else {
      blocks.push({ kind: 'entry', entry })
    }
  }
  return blocks
}

export function groupByDay(entries: ActivityEntry[], ghosts: UnloggedSession[]): Day[] {
  const byDay = Map.groupBy(entries, (e) => e.day)
  const ghostsByDay = Map.groupBy(ghosts, (g) => g.started.slice(0, 10))
  const ids = [...new Set([...byDay.keys(), ...[...ghostsByDay.keys()].filter(Boolean)])].sort().reverse()
  return ids.map((id) => {
    const dayEntries = byDay.get(id) ?? []
    const contexts = [...Map.groupBy(dayEntries, (e) => e.task)].map(([task, list]) => ({
      task,
      entries: list.sort(newer),
    }))
    contexts.sort((a, b) => {
      const ta = a.entries[0]?.time ?? ''
      const tb = b.entries[0]?.time ?? ''
      return ta !== tb ? (ta > tb ? -1 : 1) : a.task.localeCompare(b.task)
    })
    const busy = contexts.length > 1 || contexts.some((c) => c.task !== '')
    const groups: Group[] = contexts.map((c) => ({
      id: `${id}/${c.task || '~'}`,
      header: busy ? c.task || 'General' : null,
      time: c.entries[0]?.time ?? '',
      blocks: toBlocks(c.entries),
    }))
    for (const ghost of ghostsByDay.get(id) ?? []) {
      groups.push({ id: `${id}/g/${ghost.session}`, header: null, time: formatTime(ghost.started), blocks: [{ kind: 'ghost', ghost }] })
    }
    groups.sort((a, b) => (a.time > b.time ? -1 : a.time < b.time ? 1 : 0))
    return { id, groups, count: groups.reduce((n, g) => n + g.blocks.length, 0) }
  })
}

export function recordReferences(entries: ActivityEntry[], recordIdsOf: (text: string) => string[]): string[] {
  const seen = new Set<string>()
  for (const entry of entries) {
    const turn = entry.turnIndex === null ? undefined : entry.item.turns[entry.turnIndex]
    for (const id of recordIdsOf(turn?.text ?? '')) seen.add(id)
  }
  return [...seen]
}
