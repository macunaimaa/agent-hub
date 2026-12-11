import type { Item, Pending, RecordState, Snapshot } from '@shared/model'
import { dueLabel } from './format'

export interface Need {
  pending: Pending
  item: Item | undefined
  state: RecordState | ''
  gid: string
  project: string
  /** Lower is more urgent: expired or overdue, deadline, blocker, the rest. */
  urgency: number
}

/** What asks something of the owner: open questions and needs recorded today. Decisions are observed, never queued. */
export function buildNeeds(snapshot: Snapshot, projectFilter: string | null, today: string): Need[] {
  const needs: Need[] = []
  for (const pending of snapshot.needsYou) {
    if (pending.kind === 'decision') continue
    if (projectFilter && projectFilter !== pending.project) continue
    const project = snapshot.projects.find((p) => p.name === pending.project)
    const item = project?.items.find((i) => i.id === pending.id)
    // Needs last one day: one recorded earlier stops asking, even if nobody closed it.
    if (pending.kind === 'need' && item && item.date !== today) continue
    const expires = pending.expires || item?.explain.expires || ''
    const overdue = item?.expired || pending.expired || pending.overdue || dueLabel(expires, today)?.overdue === true
    const urgency = overdue ? 0 : expires || pending.deadline ? 1 : item?.kind === 'need' && item.fields['blocks'] ? 2 : 3
    needs.push({ pending, item, state: pending.state || item?.state || '', gid: pending.gid, project: pending.project, urgency })
  }
  return needs.sort((a, b) => a.urgency - b.urgency || (b.item?.date ?? '').localeCompare(a.item?.date ?? ''))
}
