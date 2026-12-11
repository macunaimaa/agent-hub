// Decisions and the results that answer them. A result points at its decision with `refers to: D-004`;
// a decision with no result yet is pending; a result that answers no decision stands on its own.
import type { Item, Project } from '@shared/model'

const DECISION_REF = /(?<![A-Za-z0-9])(?:([a-z0-9_-]+)\/)?(D-\d+)(?![0-9])/g

/** Ids of this project's decisions that a result answers. */
export function decisionIdsOf(project: Project, result: Item): string[] {
  if (result.kind !== 'result') return []
  const ids: string[] = []
  for (const m of (result.fields['refers to'] ?? '').matchAll(DECISION_REF)) {
    if (!m[1] || m[1] === project.name) ids.push(m[2]!)
  }
  return ids
}

export interface DecisionBlock {
  decision: Item
  /** Newest first. */
  results: Item[]
  /** Day of the newest activity in the block: the decision or its latest result. */
  day: string
}

export interface Outcomes {
  blocks: Map<string, DecisionBlock>
  /** Results attached to a decision of this project; they show inside the decision's block. */
  attached: Set<string>
}

export const newestFirst = (a: Item, b: Item) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id, undefined, { numeric: true })

export function outcomesFor(project: Project): Outcomes {
  const blocks = new Map<string, DecisionBlock>()
  for (const item of project.items) {
    if (item.kind === 'decision') blocks.set(item.id, { decision: item, results: [], day: item.date })
  }
  const attached = new Set<string>()
  for (const item of project.items) {
    for (const id of decisionIdsOf(project, item)) {
      const block = blocks.get(id)
      if (!block || block.results.includes(item)) continue
      block.results.push(item)
      attached.add(item.id)
      if (item.date > block.day) block.day = item.date
    }
  }
  for (const block of blocks.values()) block.results.sort(newestFirst)
  return { blocks, attached }
}

export type Outcome = 'answered' | 'pending' | 'closed'

/** "pending" means no result answers the decision yet; a superseded decision expects none. */
export function outcomeOf(block: DecisionBlock, state: string): Outcome {
  if (block.results.length > 0) return 'answered'
  return state === 'superseded' ? 'closed' : 'pending'
}

export interface DayInProject {
  project: Project
  blocks: DecisionBlock[]
  /** Results from that day that answer no decision. */
  loose: Item[]
  /** Needs recorded that day and still open. */
  needs: Item[]
}

/** What was decided and done on a day: decision blocks touched that day, loose results and that day's needs. */
export function dayIn(project: Project, today: string): DayInProject {
  const { blocks, attached } = outcomesFor(project)
  return {
    project,
    blocks: [...blocks.values()]
      .filter((b) => b.decision.date === today || b.results.some((r) => r.date === today))
      .sort((a, b) => newestFirst(a.decision, b.decision)),
    loose: project.items.filter((i) => i.kind === 'result' && i.date === today && !attached.has(i.id)).sort(newestFirst),
    needs: project.items.filter((i) => i.kind === 'need' && i.date === today && i.done !== true),
  }
}

export type BadgeTone = 'proposed' | 'accepted' | 'superseded' | 'open' | 'neutral'

/** The pills shown on a decision: its own state, plus "no result yet" while nothing answers it (a superseded one expects none). */
export function decisionBadges(state: string, results: number): { label: string; tone: BadgeTone }[] {
  const tone: BadgeTone = state.startsWith('superseded') ? 'superseded' : state === 'proposed' ? 'proposed' : state === 'accepted' ? 'accepted' : 'neutral'
  const badges: { label: string; tone: BadgeTone }[] = [{ label: state.startsWith('superseded') ? 'superseded' : state, tone }]
  if (results === 0 && tone !== 'superseded') badges.push({ label: 'no result yet', tone: 'open' })
  return badges
}
