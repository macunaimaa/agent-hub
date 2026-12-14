// What the hub recorded for a project, day by day: each decision with the results that answer it, and results
// without a same-day decision. Activity and the folder page show these beside the sessions of the same day.
import type { Item, Project, Snapshot } from '@shared/model'
import type { FolderProject } from '@shared/workspace'
import { newestFirst, outcomesFor, type DecisionBlock } from './outcomes'

export interface DayRecords {
  /** Decisions recorded that day. */
  blocks: DecisionBlock[]
  /** Results of that day without a same-day decision. */
  loose: Item[]
}

const dayOf = (item: Item) => item.date.slice(0, 10)

export function recordsByDay(project: Project): Map<string, DayRecords> {
  const days = new Map<string, DayRecords>()
  const at = (day: string) => days.get(day) ?? (days.set(day, { blocks: [], loose: [] }), days.get(day)!)
  const { blocks, attached } = outcomesFor(project)
  for (const block of blocks.values()) {
    const day = dayOf(block.decision)
    if (day) at(day).blocks.push(block)
    for (const result of block.results) {
      if (dayOf(result) && dayOf(result) !== day) at(dayOf(result)).loose.push(result)
    }
  }
  for (const item of project.items) {
    if (item.kind === 'result' && !attached.has(item.id) && dayOf(item)) at(dayOf(item)).loose.push(item)
  }
  return days
}

/** The hub project a folder is linked to, if the hub knows it. */
export function hubProjectOf(snapshot: Snapshot | null, folder: FolderProject): Project | undefined {
  return folder.hubProject ? snapshot?.projects.find((p) => p.name === folder.hubProject) : undefined
}

/** Results of `block` recorded on `day`. */
export function resultsOn(block: DecisionBlock, day: string): Item[] {
  return block.results.filter((r) => dayOf(r) === day)
}


/** Decisions newest first (by date, then by number). */
export const newestDecisions = (blocks: DecisionBlock[]): DecisionBlock[] => [...blocks].sort((a, b) => newestFirst(a.decision, b.decision))

/** The first `limit` of a newest-first list, and how many stay behind "View more" until `all` is set. */
export function splitRecent<T>(items: T[], limit: number, all: boolean): { shown: T[]; hidden: number } {
  if (all || items.length <= limit) return { shown: items, hidden: 0 }
  return { shown: items.slice(0, limit), hidden: items.length - limit }
}

export function recordHeadline(records?: DayRecords): string {
  if (!records) return ''
  const result = [...records.loose, ...records.blocks.flatMap(b => resultsOn(b, dayOf(b.decision)))].sort(newestFirst)[0]
  if (result) return result.title
  const decision = newestDecisions(records.blocks)[0]?.decision
  if (!decision) return ''
  const status = decision.state || 'recorded'
  return status[0]!.toUpperCase() + status.slice(1) + ' · ' + decision.title
}
