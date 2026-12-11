import { useState } from 'react'
import type { Item, Project } from '@shared/model'
import { formatDay, plural } from '../domain/format'
import { outcomeOf, type DecisionBlock } from '../domain/outcomes'
import { openLocation } from '../state/store'
import * as I from './icons'
import { Inline } from './Inline'
import { Prose } from './Prose'

/**
 * Under a decision: the results that answer it, or "Pending" while none does. With `day`, only that day's results
 * show and the earlier ones fold into a history line.
 */
export function Outcome({
  project,
  block,
  state,
  today,
  day,
  detailed = false,
  highlight,
  folded = false,
}: {
  project: Project
  block: DecisionBlock
  state: string
  today?: string
  day?: string
  detailed?: boolean
  highlight?: (result: Item) => boolean
  /** Results stay behind a one-line toggle under the decision until the owner opens them. */
  folded?: boolean
}) {
  const outcome = outcomeOf(block, state)
  if (outcome === 'closed') return null
  if (outcome === 'pending') {
    return (
      <div className="ah-outcome" data-pending="">
        <span className="ah-outcome-pending">
          <I.Hourglass size={12} />
          No result recorded yet
        </span>
      </div>
    )
  }
  if (folded) return <FoldedOutcome project={project} block={block} {...(today !== undefined ? { today } : {})} {...(day !== undefined ? { day } : {})} detailed={detailed} {...(highlight ? { highlight } : {})} />
  return <ResultSteps project={project} block={block} {...(today !== undefined ? { today } : {})} {...(day !== undefined ? { day } : {})} detailed={detailed} {...(highlight ? { highlight } : {})} />
}

/**
 * The results as a vertical stepper, oldest first: numbered circles joined by a line, the newest filled. One result
 * gets a plain dot. With `day`, the steps before that day fold into one line at the top.
 */
function ResultSteps({ project, block, today, day, detailed, highlight }: { project: Project; block: DecisionBlock; today?: string; day?: string; detailed: boolean; highlight?: (result: Item) => boolean }) {
  const steps = [...block.results].reverse()
  const firstOfDay = day ? steps.findIndex((r) => r.date === day) : -1
  const hidden = firstOfDay > 0 ? firstOfDay : 0
  const [showEarlier, setShowEarlier] = useState(false)
  const numbered = steps.length > 1
  return (
    <ol className="ah-steps" data-numbered={numbered || undefined}>
      {hidden > 0 && !showEarlier && (
        <li className="ah-steps-item" data-earlier="">
          <span className="ah-steps-marker" aria-hidden="true">…</span>
          <button type="button" className="ah-steps-earlier" onClick={() => setShowEarlier(true)}>
            {hidden === 1 ? 'Step 1' : `Steps 1–${hidden}`} before {day === today ? 'today' : 'that day'}
          </button>
        </li>
      )}
      {steps.map((result, index) =>
        index < hidden && !showEarlier ? null : (
          <li key={result.id} className="ah-steps-item" data-last={index === steps.length - 1 || undefined}>
            <span className="ah-steps-marker" aria-label={numbered ? `Step ${index + 1} of ${steps.length}` : undefined}>
              {numbered ? index + 1 : ''}
            </span>
            <ResultRow project={project} result={result} isToday={today !== undefined && result.date === today} detailed={detailed} highlighted={highlight?.(result) ?? false} />
          </li>
        ),
      )}
    </ol>
  )
}

/**
 * "▸ 2 results · Tests passed in the built app · today": the newest result's title is what tells one decision's
 * results apart from another's, so it leads the folded line. Opens by itself when the filter matches a result.
 */
function FoldedOutcome(props: { project: Project; block: DecisionBlock; today?: string; day?: string; detailed: boolean; highlight?: (result: Item) => boolean }) {
  const { block, today } = props
  const matched = props.highlight ? block.results.some(props.highlight) : false
  const [open, setOpen] = useState(false)
  const expanded = open || matched
  const newest = block.results[0]!
  const when = newest.date === today ? 'today' : formatDay(newest.date)
  return (
    <div className="ah-outcome-fold">
      <button type="button" className="ah-outcome-toggle" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
        <I.ChevronRight size={12} className="ah-outcome-caret" />
        <span className="ah-outcome-toggle-count">{plural(block.results.length, 'result', 'results')}</span>
        {!newest.sensitive && (
          <span className="ah-outcome-toggle-latest">
            <Inline>{newest.title}</Inline>
          </span>
        )}
        <span className="ah-outcome-toggle-meta">{when}</span>
      </button>
      {expanded && <Outcome {...props} state="accepted" />}
    </div>
  )
}

function ResultRow({ project, result, isToday, detailed, highlighted }: { project: Project; result: Item; isToday: boolean; detailed: boolean; highlighted: boolean }) {
  const value = result.sensitive ? '' : (result.fields['value'] ?? '')
  const evidence = result.sensitive ? '' : (result.fields['source'] ?? '')
  return (
    <button type="button" className="ah-outcome-row" data-highlight={highlighted || undefined} onClick={() => openLocation({ project: project.name, itemId: result.id })}>
      <span className="ah-outcome-head">
        <span className="ah-outcome-title">
          <Inline>{result.title}</Inline>
        </span>
        <span className="ah-outcome-stamp">
          {result.id} · {isToday ? 'today' : formatDay(result.date)}
        </span>
      </span>
      {value &&
        (detailed ? (
          <Prose text={value} size="sm" className="ah-outcome-body" />
        ) : (
          <span className="ah-outcome-body ah-clamp-2">
            <Inline>{value}</Inline>
          </span>
        ))}
      {detailed && evidence && (
        <span className="ah-outcome-evidence">
          <span className="ah-outcome-evidence-label">Evidence</span>
          <Inline>{evidence}</Inline>
        </span>
      )}
    </button>
  )
}
