import type { Item, Pending, RecordState, Snapshot } from '@shared/model'
import { dueLabel } from './format'
import { needsYou } from './records'

export interface Need {
  pending: Pending
  item: Item | undefined
  state: RecordState | ''
  gid: string
  project: string
  isProposal: boolean
  /** Lower is more urgent: expired or overdue, deadline, proposal, blocker, the rest. */
  urgency: number
}

export function buildNeeds(
  snapshot: Snapshot,
  optimistic: ReadonlyMap<string, RecordState>,
  projectFilter: string | null,
  today: string,
): Need[] {
  const needs: Need[] = []
  for (const pending of snapshot.needsYou) {
    const project = snapshot.projects.find((p) => p.name === pending.project)
    const item = project?.items.find((i) => i.id === pending.id)
    const state = optimistic.get(pending.gid) ?? (pending.state || item?.state || '')
    // Pending decisions left the owner's queue: they stay recorded but ask nothing.
    if (pending.kind === 'decision' && state !== '' && (!needsYou(state) || state === 'pending')) continue
    if (projectFilter && projectFilter !== pending.project) continue
    // Needs last one day: one recorded earlier stops asking, even if nobody closed it.
    if (pending.kind === 'need' && item && item.date !== today) continue
    const isProposal = pending.kind === 'decision' && state === 'proposed'
    const expires = pending.expires || item?.explain.expires || ''
    const overdue = item?.expired || pending.expired || pending.overdue || dueLabel(expires, today)?.overdue === true
    const urgency = overdue
      ? 0
      : expires || pending.deadline
        ? 1
        : isProposal
          ? 2
          : item?.kind === 'need' && item.fields['blocks']
            ? 3
            : 4
    needs.push({ pending, item, state, gid: pending.gid, project: pending.project, isProposal, urgency })
  }
  return needs.sort((a, b) => a.urgency - b.urgency || (b.item?.date ?? '').localeCompare(a.item?.date ?? ''))
}
