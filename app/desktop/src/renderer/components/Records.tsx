import { useState } from 'react'
import type { Item, Project } from '@shared/model'
import { newestDecisions, resultsOn, splitRecent, type DayRecords } from '../domain/decided'
import { plural } from '../domain/format'
import { decisionBadges, newestFirst, type DecisionBlock } from '../domain/outcomes'
import { summaryOf, whyMissing } from '../domain/records'
import { navigate } from '../state/store'
import { Prose } from './Prose'
import { Node } from './Tree'

const RECENT = 3

/** Shows the newest few and keeps the rest behind one button. */
function useRecent<T>(items: T[]) {
  const [all, setAll] = useState(false)
  const { shown, hidden } = splitRecent(items, RECENT, all)
  const more = (noun: string) =>
    hidden > 0 ? (
      <button type="button" className="ah-more ah-view-more" onClick={() => setAll(true)}>
        View {hidden} more {noun}
      </button>
    ) : null
  return { shown, more }
}

/** What the hub recorded for a project on one day: its decisions, each with the results that answer it. */
export function DecidedNode({ project, records, day, level }: { project: Project; records: DayRecords; day: string; level: number }) {
  const decisions = records.blocks.length
  const results = records.blocks.reduce((n, b) => n + resultsOn(b, day).length, 0) + records.loose.length
  const sorted = newestDecisions(records.blocks)
  const loose = [...records.loose].sort(newestFirst)
  const decisionsShown = useRecent(sorted)
  const looseShown = useRecent(loose)
  const titles = [...sorted.map((b) => [(b.decision.state || 'recorded'), b.decision.title].join(' · ')), ...records.loose.map((r) => r.title)]
  return (
    <Node
      level={level}
      kind="decisions"
      title={[decisions && plural(decisions, 'decision', 'decisions'), results && plural(results, 'result', 'results')].filter(Boolean).join(' · ')}
      line={titles.slice(0, 2).join('; ') + (titles.length > 2 ? '…' : '')}
    >
      {decisionsShown.shown.map((block) => (
        <DecisionNode key={block.decision.id} project={project} block={block} day={day} level={level + 1} />
      ))}
      {decisionsShown.more('decisions')}
      {looseShown.shown.map((result) => (
        <ResultNode key={result.id} project={project} result={result} level={level + 1} />
      ))}
      {looseShown.more('results')}
    </Node>
  )
}

function DecisionNode({ project, block, day, level }: { project: Project; block: DecisionBlock; day: string; level: number }) {
  const { decision } = block
  const shown = resultsOn(block, day)
  const why = whyMissing(decision) ? '' : decision.explain.why
  const what = summaryOf(decision) || decision.fields['decision'] || ''
  const badges = decisionBadges(decision.state, block.results.length)
  const recent = useRecent(shown)
  return (
    <Node
      level={level}
      kind="decision"
      title={
        <>
          <span className="ah-chip">{decision.id}</span>
          {decision.title}
        </>
      }
      line={shown.length ? plural(shown.length, 'result', 'results') : undefined}
      meta={
        <span className="ah-pills">
          {badges.map((b) => (
            <span key={b.label} className="ah-pill" data-tone={b.tone}>
              {b.label}
            </span>
          ))}
        </span>
      }
    >
      {what && <Prose text={what} size="sm" />}
      {why && (
        <p className="ah-record-why">
          <span className="ah-reply-label">Why</span>
          {why}
        </p>
      )}
      {recent.shown.map((result) => (
        <ResultNode key={result.id} project={project} result={result} level={level + 1} step={block.results.length - block.results.indexOf(result)} />
      ))}
      {recent.more('results')}
      <button type="button" className="ah-link-button ah-open-project" onClick={() => navigate({ name: 'project', project: project.name, itemId: decision.id })}>
        Open {decision.id} with its history →
      </button>
    </Node>
  )
}

function ResultNode({ project, result, level, step }: { project: Project; result: Item; level: number; step?: number }) {
  const value = result.sensitive ? '' : (result.fields['value'] ?? '')
  return (
    <div className="ah-record-result" data-level={level}>
      {step !== undefined && <span className="ah-step ah-step-small" aria-label={`Result ${step}`}>{step}</span>}
      <button type="button" className="ah-record-result-title" onClick={() => navigate({ name: 'project', project: project.name, itemId: result.id })}>
        {result.title}
      </button>
      {value && <Prose text={value} size="sm" className="ah-record-result-value" />}
    </div>
  )
}
