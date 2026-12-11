import { Button } from '@astryxdesign/core/Button'
import { useState } from 'react'
import type { Item, Pending, Project } from '@shared/model'
import { resultsOn, type DayRecords } from '../domain/decided'
import { plural } from '../domain/format'
import type { DecisionBlock } from '../domain/outcomes'
import { summaryOf, whyMissing } from '../domain/records'
import { answerQuestion, navigate, useApp } from '../state/store'
import { Prose } from './Prose'
import { Node } from './Tree'

const STATE_LABEL: Record<string, string> = {
  proposed: 'proposed',
  accepted: 'accepted',
  superseded: 'superseded',
  pending: 'pending',
  unverified: 'unverified',
}

/** What the hub recorded for a project on one day: its decisions, each with the results that answer it. */
export function DecidedNode({ project, records, day, level }: { project: Project; records: DayRecords; day: string; level: number }) {
  const decisions = records.blocks.length
  const results = records.blocks.reduce((n, b) => n + resultsOn(b, day).length, 0) + records.loose.length
  const titles = [...records.blocks.map((b) => b.decision.title), ...records.loose.map((r) => r.title)]
  return (
    <Node
      level={level}
      title={[decisions && plural(decisions, 'decision', 'decisions'), results && plural(results, 'result', 'results')].filter(Boolean).join(' · ')}
      line={titles.slice(0, 2).join('; ') + (titles.length > 2 ? '…' : '')}
    >
      {records.blocks.map((block) => (
        <DecisionNode key={block.decision.id} project={project} block={block} day={day} level={level + 1} />
      ))}
      {records.loose.map((result) => (
        <ResultNode key={result.id} project={project} result={result} level={level + 1} />
      ))}
    </Node>
  )
}

function DecisionNode({ project, block, day, level }: { project: Project; block: DecisionBlock; day: string; level: number }) {
  const { decision } = block
  const shown = resultsOn(block, day)
  const why = whyMissing(decision) ? '' : decision.explain.why
  const what = summaryOf(decision) || decision.fields['decision'] || ''
  const state = STATE_LABEL[decision.state] ?? decision.state
  return (
    <Node
      level={level}
      title={decision.title}
      line={[decision.id, state, block.results.length ? plural(block.results.length, 'result', 'results') : 'no result yet'].filter(Boolean).join(' · ')}
    >
      {what && <Prose text={what} size="sm" />}
      {why && (
        <p className="ah-record-why">
          <span className="ah-reply-label">Why</span>
          {why}
        </p>
      )}
      {shown.map((result) => (
        <ResultNode key={result.id} project={project} result={result} level={level + 1} />
      ))}
      <button type="button" className="ah-link-button ah-open-project" onClick={() => navigate({ name: 'project', project: project.name, itemId: decision.id })}>
        Open {decision.id} with its history →
      </button>
    </Node>
  )
}

function ResultNode({ project, result, level }: { project: Project; result: Item; level: number }) {
  const value = result.sensitive ? '' : (result.fields['value'] ?? '')
  return (
    <div className="ah-record-result" data-level={level}>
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
