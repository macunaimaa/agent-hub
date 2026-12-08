// What the snapshot says about a record, in one place: labels, state rules, decision reading.
import type { Item, ItemKind, Project, RecordState } from '@shared/model'
import { sentenceCase } from './format'

export const KIND_LABEL: Record<ItemKind, { plural: string; singular: string; chip: string }> = {
  decision: { plural: 'Decisions', singular: 'Decision', chip: 'Decision' },
  result: { plural: 'Results', singular: 'Result', chip: 'Result' },
  need: { plural: 'Needs', singular: 'Need', chip: 'Need' },
  question: { plural: 'Questions', singular: 'Question', chip: 'Question' },
  session: { plural: 'Sessions', singular: 'Session', chip: 'Session' },
  viz: { plural: 'Visualizations', singular: 'Visualization', chip: 'HTML page' },
}

export const KIND_ORDER: ItemKind[] = ['decision', 'result', 'need', 'question', 'session', 'viz']

export const STATE_LABEL: Record<RecordState, string> = {
  proposed: 'Awaiting approval',
  accepted: 'Approved',
  superseded: 'Superseded',
  pending: 'Postponed',
  unverified: 'Unverified',
  answered: 'Answered',
  resolved: 'Resolved',
}

/** States that still ask something of the owner. */
export const needsYou = (state: RecordState | ''): boolean => state === 'proposed' || state === 'pending'

/** Words `hub status` accepts for a decision or result. */
export const STATUS_WORD: Partial<Record<RecordState, string>> = {
  accepted: 'accepted',
  proposed: 'proposed',
  pending: 'pending',
  unverified: 'unverified',
}

const SUMMARY_MISSING = ['summary not recorded', 'resumo não registrado']
const WHY_MISSING = ['why not recorded', 'porquê não registrado']

const clean = (text: string | undefined): string => (text ?? '').trim()
const isOneOf = (text: string, list: string[]) => list.includes(text.trim().toLowerCase())

export const isPlaceholder = (text: string): boolean => text === '' || text === '(fill in)' || text === '(preencher)'

const rawSummary = (item: Item): string => clean(item.explain.summary) || clean(item.fields['summary'])

export function summaryOf(item: Item): string {
  if (item.kind !== 'decision') return ''
  const text = rawSummary(item)
  return text && !isOneOf(text, SUMMARY_MISSING) ? sentenceCase(text) : ''
}

export const summaryMissing = (item: Item): boolean => item.kind === 'decision' && isOneOf(rawSummary(item), SUMMARY_MISSING)
export const whyMissing = (item: Item): boolean => isOneOf(item.explain.why, WHY_MISSING)
export const leadsWithSummary = (item: Item): boolean => summaryOf(item) !== ''

export function contextOf(item: Item): string {
  if (item.kind !== 'decision') return ''
  const text = clean(item.fields['context'])
  return text ? sentenceCase(text) : ''
}

export const isHighImpact = (item: Item): boolean =>
  item.kind === 'decision' && (item.explain.impact || item.fields['impact'] || '').toLowerCase() === 'high'

/** "viz/x.html" -> "V:x.html": the id of the explanation page among the project's visualizations. */
export function explanationPageId(item: Item): string {
  if (item.kind !== 'decision') return ''
  const path = clean(item.explain.explanation) || clean(item.fields['explanation'])
  if (!path) return ''
  return 'V:' + (path.startsWith('viz/') ? path.slice(4) : path)
}

export const explanationPage = (project: Project, item: Item): Item | undefined => {
  const id = explanationPageId(item)
  return id ? project.items.find((p) => p.kind === 'viz' && p.id === id) : undefined
}

const DECISION_ID = /(?<![A-Za-z0-9])D-\d+(?![0-9])/

/** The decision an HTML page explains: by link in the record, or by a "D-022" in the file name. */
export function decisionExplainedBy(project: Project, page: Item): { decision: Item; isExplanation: boolean } | undefined {
  const linked = project.items.find((i) => i.kind === 'decision' && explanationPageId(i) === page.id)
  if (linked) return { decision: linked, isExplanation: true }
  const name = page.file.split('/').pop() ?? page.file
  const id = DECISION_ID.exec(name)?.[0]
  const decision = id ? project.items.find((i) => i.kind === 'decision' && i.id === id) : undefined
  return decision ? { decision, isExplanation: false } : undefined
}

/** Display state: optimistic overrides first. */
export const effectiveState = (item: Item, optimistic: ReadonlyMap<string, RecordState>): RecordState | '' =>
  optimistic.get(item.gid) ?? item.state

export function stateFromStatusLabel(label: string): RecordState | '' {
  const word = label.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  if (word.startsWith('supersed') || word.startsWith('substitu')) return 'superseded'
  if (word === 'unverified' || word.startsWith('não') || word.startsWith('nao')) return 'unverified'
  const map: Record<string, RecordState> = {
    proposed: 'proposed',
    proposta: 'proposed',
    accepted: 'accepted',
    aceita: 'accepted',
    pending: 'pending',
    pendente: 'pending',
  }
  return map[word] ?? ''
}
