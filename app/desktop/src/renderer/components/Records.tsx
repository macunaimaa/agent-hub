import { Button } from '@astryxdesign/core/Button'
import { useState } from 'react'
import type { Item, Pending, Project } from '@shared/model'
import { newestDecisions, resultsOn, splitRecent, type DayRecords } from '../domain/decided'
import { plural } from '../domain/format'
import { decisionBadges, newestFirst, type DecisionBlock } from '../domain/outcomes'
import { summaryOf, whyMissing } from '../domain/records'
import { answerQuestion, navigate, useApp } from '../state/store'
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
  const titles = [...sorted.map((b) => b.decision.title), ...records.loose.map((r) => r.title)]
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
      line={block.results.length ? plural(block.results.length, 'result', 'results') : undefined}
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

/** The questions only the owner can answer, answered right here. */
export function QuestionsNode({ questions }: { questions: Pending[] }) {
  if (questions.length === 0) return null
  return (
    <section className="ah-section">
      <Node title={`${plural(questions.length, 'question waits', 'questions wait')} for your answer`} line={questions.map((q) => q.title).slice(0, 2).join('; ')} defaultOpen>
        {questions.map((question) => (
          <QuestionNode key={question.gid} question={question} />
        ))}
      </Node>
    </section>
  )
}

function QuestionNode({ question }: { question: Pending }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const name = useApp((s) => s.appearances[question.project]?.name ?? question.project)
  return (
    <Node level={1} title={question.title} line={[name, question.deadline && `answer by ${question.deadline}`].filter(Boolean).join(' · ')}>
      {question.assumption && (
        <p className="ah-record-why">
          <span className="ah-reply-label">Until you answer, the agent assumes</span>
          {question.assumption}
        </p>
      )}
      {question.fallback && (
        <p className="ah-record-why">
          <span className="ah-reply-label">If nobody answers</span>
          {question.fallback}
        </p>
      )}
      <form
        className="ah-answer"
        onSubmit={(event) => {
          event.preventDefault()
          if (!text.trim()) return
          setSending(true)
          void answerQuestion(question.gid, text.trim()).then((ok) => {
            setSending(false)
            if (ok) setText('')
          })
        }}
      >
        <textarea className="ah-answer-input" aria-label={`Answer to ${question.title}`} placeholder="Your answer" value={text} onChange={(e) => setText(e.target.value)} rows={2} />
        <Button type="submit" size="sm" variant="primary" label="Send answer" isLoading={sending} isDisabled={!text.trim()} />
      </form>
    </Node>
  )
}
