// What the hub recorded for a project, day by day: each decision with the results that answer it, and results
// that answer no decision. Activity and the folder page show these beside the sessions of the same day.
import type { Item, Project, Snapshot } from '@shared/model'
import type { FolderProject } from '@shared/workspace'
import { newestFirst, outcomesFor, type DecisionBlock } from './outcomes'

export interface DayRecords {
  /** Decisions made or answered that day. */
  blocks: DecisionBlock[]
  /** Results of that day that answer no decision. */
  loose: Item[]
}

const dayOf = (item: Item) => item.date.slice(0, 10)

export function recordsByDay(project: Project): Map<string, DayRecords> {
  const days = new Map<string, DayRecords>()
  const at = (day: string) => days.get(day) ?? (days.set(day, { blocks: [], loose: [] }), days.get(day)!)
  const { blocks, attached } = outcomesFor(project)
  for (const block of blocks.values()) {
    for (const day of new Set([dayOf(block.decision), ...block.results.map(dayOf)])) if (day) at(day).blocks.push(block)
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

/** Results of `block` recorded on `day` (all of them when the decision itself is from that day). */
export function resultsOn(block: DecisionBlock, day: string): Item[] {
  return dayOf(block.decision) === day ? block.results : block.results.filter((r) => dayOf(r) === day)
}

/** Open questions the owner has to answer, newest first. */
export const openQuestions = (snapshot: Snapshot | null) => (snapshot?.needsYou ?? []).filter((p) => p.kind === 'question' && !p.answer)

/** Decisions newest first (by date, then by number). */
export const newestDecisions = (blocks: DecisionBlock[]): DecisionBlock[] => [...blocks].sort((a, b) => newestFirst(a.decision, b.decision))

/** The first `limit` of a newest-first list, and how many stay behind "View more" until `all` is set. */
export function splitRecent<T>(items: T[], limit: number, all: boolean): { shown: T[]; hidden: number } {
  if (all || items.length <= limit) return { shown: items, hidden: 0 }
  return { shown: items.slice(0, limit), hidden: items.length - limit }
}
