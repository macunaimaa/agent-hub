import type { Project } from '@shared/model'
import { dayKey, plural } from './format'
import { needsYou } from './records'

export type BarStatus = 'none' | 'ok' | 'awaiting' | 'alert'

export interface DayBar {
  id: string
  records: number
  sessions: number
  awaiting: number
  expired: number
  unlogged: number
  unloggedWithWork: number
  status: BarStatus
  summary: string[]
}

function summarize(bar: Omit<DayBar, 'status' | 'summary'>): string[] {
  const lines: string[] = []
  if (bar.records > 0) lines.push(plural(bar.records, 'record', 'records'))
  if (bar.sessions > 0) lines.push(plural(bar.sessions, 'session', 'sessions'))
  if (bar.awaiting > 0) lines.push(`${bar.awaiting} waiting for you`)
  if (bar.expired > 0) lines.push(`${bar.expired} expired`)
  if (bar.unlogged > 0) {
    lines.push(
      bar.unloggedWithWork > 0
        ? plural(bar.unlogged, 'unlogged session, files changed', 'unlogged sessions, files changed')
        : plural(bar.unlogged, 'unlogged session', 'unlogged sessions'),
    )
  }
  return lines.length ? lines : ['No activity']
}

/** One bar per day for the last `days` days, oldest first. */
export function dayBars(project: Project, days = 30, now = new Date()): DayBar[] {
  const byDay = Map.groupBy(project.items, (i) => i.date)
  const ghostsByDay = Map.groupBy(project.unloggedSessions, (g) => g.started.slice(0, 10))
  const bars: DayBar[] = []
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
    const id = dayKey(date)
    const items = byDay.get(id) ?? []
    const ghosts = ghostsByDay.get(id) ?? []
    const open = items.filter((i) =>
      i.state ? needsYou(i.state) && i.kind !== 'result' : (i.kind === 'question' || i.kind === 'need') && i.done === false,
    )
    const base = {
      id,
      records: items.filter((i) => i.kind !== 'session' && i.kind !== 'viz').length,
      sessions: items.filter((i) => i.kind === 'session').length,
      awaiting: open.length,
      expired: items.filter((i) => i.expired).length,
      unlogged: ghosts.length,
      unloggedWithWork: ghosts.filter((g) => g.worked).length,
    }
    const total = base.records + base.sessions + base.unlogged
    const status: BarStatus =
      base.unloggedWithWork > 0 || base.expired > 0
        ? 'alert'
        : base.awaiting > 0 || base.unlogged > 0
          ? 'awaiting'
          : total > 0
            ? 'ok'
            : 'none'
    bars.push({ ...base, status, summary: summarize(base) })
  }
  return bars
}
