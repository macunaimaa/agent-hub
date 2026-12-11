import { Button } from '@astryxdesign/core/Button'
import { useMemo, useState } from 'react'
import type { Item, Project } from '@shared/model'
import { dayBefore, fold, formatDay, plural, todayKey } from '../domain/format'
import { buildNeeds } from '../domain/needs'
import { dayIn, outcomeOf, type DayInProject, type DecisionBlock } from '../domain/outcomes'
import { summaryOf, whyMissing } from '../domain/records'
import { colorOf, displayName, openLocation, showOverview, useApp } from '../state/store'
import * as I from '../components/icons'
import { Inline } from '../components/Inline'
import { Outcome } from '../components/Outcome'
import { Prose } from '../components/Prose'
import { EmptyHint, StateBadge } from '../components/Primitives'

/** Home with "Today" on: what agents decided and did today and yesterday, each decision with its results. */
export function TodayView() {
  const snapshot = useApp((s) => s.snapshot)!
  const homeProject = useApp((s) => s.homeProject)
  const today = todayKey()
  const yesterday = dayBefore(today)
  const projects = useMemo(() => snapshot.projects.filter((p) => !homeProject || p.name === homeProject), [snapshot, homeProject])
  const { todays, yesterdays, continued } = useMemo(() => {
    const todayDays = projects.map((p) => dayIn(p, today))
    const shownToday = new Set(todayDays.flatMap((d) => d.blocks.map((b) => b.decision.gid)))
    const yesterdayDays = projects.map((p) => dayIn(p, yesterday))
    // A decision touched on both days gets its full row under Today; Yesterday keeps a one-line pointer to it.
    const both = yesterdayDays.map((d) => ({ ...d, blocks: d.blocks.filter((b) => shownToday.has(b.decision.gid)) }))
    const onlyYesterday = yesterdayDays.map((d) => ({ ...d, blocks: d.blocks.filter((b) => !shownToday.has(b.decision.gid)) }))
    return { todays: flatten(todayDays), yesterdays: flatten(onlyYesterday), continued: flatten(both).blocks }
  }, [projects, today, yesterday])
  const all = [...todays.blocks, ...yesterdays.blocks]
  const made = all.filter(({ block }) => block.decision.date >= yesterday).length
  const withoutResult = all.filter(({ block }) => outcomeOf(block, block.decision.state) === 'pending').length
  const nothing = all.length === 0 && todays.loose.length === 0 && yesterdays.loose.length === 0

  return (
    <div className="ah-scroll">
      <div className="ah-column ah-t-page">
        <header className="ah-t-head">
          <h1 className="ah-t-title">Today</h1>
          <p className="ah-t-sub">
            {formatDay(today)} · {plural(made, 'decision made', 'decisions made')} since yesterday
            {withoutResult > 0 && <span className="ah-t-warn"> · {plural(withoutResult, 'decision', 'decisions')} without a result</span>}
          </p>
        </header>

        <OpenQuestions />

        {nothing ? (
          <EmptyHint glyph={I.Calendar} title="Nothing recorded today or yesterday" message="Decisions and the results that answer them show up here as agents record them.">
            <Button label="See the overview" onClick={showOverview} />
          </EmptyHint>
        ) : (
          <>
            <DaySection title="Today" day={today} today={today} content={todays} empty="Nothing recorded yet today." />
            <DaySection title="Yesterday" day={yesterday} today={today} content={yesterdays} continued={continued} empty="Nothing was recorded yesterday." />
          </>
        )}
      </div>
    </div>
  )
}

/**
 * What only the owner can answer: open questions, and needs recorded today. One folded line; each row opens the
 * question with its answer box.
 */
function OpenQuestions() {
  const snapshot = useApp((s) => s.snapshot)!
  const homeProject = useApp((s) => s.homeProject)
  const [open, setOpen] = useState(false)
  const asks = useMemo(() => buildNeeds(snapshot, homeProject, todayKey()), [snapshot, homeProject])
  if (asks.length === 0) return null
  const questions = asks.filter((a) => a.pending.kind === 'question').length
  const label = [questions > 0 && plural(questions, 'open question', 'open questions'), asks.length > questions && plural(asks.length - questions, 'need today', 'needs today')]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="ah-t-asks">
      <button type="button" className="ah-t-asks-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <I.ChevronRight size={12} className="ah-t-caret" />
        <I.Hand size={13} />
        <span className="ah-grow">{label} for you</span>
      </button>
      {open && (
        <div className="ah-t-asks-list">
          {asks.map((ask) => (
            <button key={ask.gid} type="button" className="ah-t-ask" data-need={ask.gid} onClick={() => openLocation({ project: ask.project, itemId: ask.pending.id })}>
              <ProjectTag project={ask.project} />
              <span className="ah-t-id">{ask.pending.id}</span>
              <span className="ah-t-ask-title">
                <Inline>{ask.pending.title}</Inline>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface InProject<T> {
  project: Project
  item: T
}

interface Placed {
  project: Project
  block: DecisionBlock
}

interface DayContent {
  blocks: Placed[]
  loose: InProject<Item>[]
  needs: InProject<Item>[]
}

function flatten(days: DayInProject[]): DayContent {
  return {
    blocks: days.flatMap((d) => d.blocks.map((block) => ({ project: d.project, block }))),
    loose: days.flatMap((d) => d.loose.map((item) => ({ project: d.project, item }))),
    needs: days.flatMap((d) => d.needs.map((item) => ({ project: d.project, item }))),
  }
}

function DaySection({ title, day, today, content, continued = [], empty }: { title: string; day: string; today: string; content: DayContent; continued?: Placed[]; empty: string }) {
  const results =
    [...content.blocks, ...continued].reduce((n, { block }) => n + block.results.filter((r) => r.date === day).length, 0) + content.loose.length
  const isEmpty = content.blocks.length === 0 && content.loose.length === 0 && continued.length === 0
  return (
    <section aria-label={title} className="ah-t-section">
      <h2 className="ah-t-label">
        <span>{title}</span>
        <span className="ah-t-label-meta">
          {formatDay(day)} · {plural(content.blocks.length + continued.length, 'decision', 'decisions')} · {plural(results, 'result', 'results')}
        </span>
      </h2>
      {isEmpty ? (
        <p className="ah-t-empty">{empty}</p>
      ) : (
        <div className="ah-t-list">
          {content.blocks.map(({ project, block }) => (
            <DecisionRow key={block.decision.gid} project={project} block={block} day={day} today={today} />
          ))}
          {continued.map(({ project, block }) => (
            <ContinuedRow key={block.decision.gid} project={project} block={block} day={day} />
          ))}
          {content.loose.map(({ project, item }) => (
            <LooseResult key={item.gid} project={project} result={item} today={today} />
          ))}
        </div>
      )}
    </section>
  )
}

/** Same words, ignoring case and punctuation: a summary that only repeats the title is left out. */
const sameText = (a: string, b: string): boolean => {
  const norm = (t: string) => fold(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return norm(a) === norm(b)
}

/** States worth a badge here: the ones that change how to read the decision. */
const NOTABLE = new Set(['superseded', 'pending', 'unverified'])

/** Why an older decision shows on this day: its first line says when it was made and what is new. */
function whenLine(block: DecisionBlock, day: string, today: string): string {
  const { decision } = block
  const fresh = block.results.filter((r) => r.date === day).length
  const label = (d: string) => (d === today ? 'today' : d === dayBefore(today) ? 'yesterday' : formatDay(d))
  if (decision.date === day) return `Decided ${label(day)}`
  return `Decided ${label(decision.date)} · ${plural(fresh, 'new result', 'new results')} ${label(day)}`
}

function ProjectTag({ project }: { project: string }) {
  const name = useApp((s) => displayName(s, project))
  const color = useApp((s) => colorOf(s, project))
  return (
    <span className="ah-t-project" style={{ ['--ah-project' as string]: color }}>
      <span className="ah-t-project-dot" />
      {name}
    </span>
  )
}

function DecisionRow({ project, block, day, today }: { project: Project; block: DecisionBlock; day: string; today: string }) {
  const [more, setMore] = useState(false)
  const { decision } = block
  const state = decision.state
  const sensitive = decision.sensitive
  const what = decision.fields['decision'] ?? ''
  const summary = summaryOf(decision)
  const why = whyMissing(decision) ? '' : decision.explain.why
  const answeredThatDay = block.results.some((r) => r.date === day)
  const open = () => openLocation({ project: project.name, itemId: decision.id })
  return (
    <article className="ah-t-row" data-entry={`${project.name}/${decision.id}`}>
      <div className="ah-t-meta">
        <ProjectTag project={project.name} />
        <span className="ah-t-id">{decision.id}</span>
        <span className="ah-t-when">{whenLine(block, day, today)}</span>
        {state && NOTABLE.has(state) && <StateBadge state={state} />}
      </div>
      <button type="button" className="ah-t-heading" onClick={open}>
        <Inline>{decision.title}</Inline>
      </button>
      {sensitive ? (
        <p className="ah-t-summary">
          <I.Lock size={12} /> Sensitive content. Open the record and click Show.
        </p>
      ) : (
        summary && !sameText(summary, decision.title) && (
          <p className="ah-t-summary">
            <Inline>{summary}</Inline>
          </p>
        )
      )}
      <div className="ah-t-results">
        <Outcome project={project} block={block} state={state} today={today} {...(answeredThatDay ? { day } : {})} detailed folded />
      </div>
      {!sensitive && (what || why || whyMissing(decision)) && (
        <div className="ah-t-more">
          <button type="button" className="ah-t-link" aria-expanded={more} onClick={() => setMore((v) => !v)}>
            <I.ChevronRight size={12} className="ah-t-caret" />
            How and why
          </button>
          {more && (
            <dl className="ah-t-fields">
              {what && (
                <>
                  <dt>How</dt>
                  <dd>
                    <Prose text={what} size="sm" />
                  </dd>
                </>
              )}
              <dt>Why</dt>
              <dd>{why ? <Prose text={why} size="sm" /> : <span className="ah-warning">why not recorded</span>}</dd>
            </dl>
          )}
        </div>
      )}
    </article>
  )
}

/** Yesterday's side of a decision that was touched again today: what happened yesterday, and a pointer up. */
function ContinuedRow({ project, block, day }: { project: Project; block: DecisionBlock; day: string }) {
  const { decision } = block
  const thatDay = block.results.filter((r) => r.date === day)
  const what = decision.date === day ? 'Decided' : thatDay.length > 0 ? plural(thatDay.length, 'result', 'results') : 'Updated'
  return (
    <article className="ah-t-row ah-t-row-quiet" data-entry={`${project.name}/${decision.id}`}>
      <div className="ah-t-meta">
        <ProjectTag project={project.name} />
        <span className="ah-t-id">{decision.id}</span>
        <span className="ah-t-when">{what} yesterday · continued today, above</span>
      </div>
      <button type="button" className="ah-t-heading ah-t-heading-sm" onClick={() => openLocation({ project: project.name, itemId: decision.id })}>
        <Inline>{decision.title}</Inline>
      </button>
      {thatDay.map((r) => (
        <button key={r.gid} type="button" className="ah-t-quiet-result" onClick={() => openLocation({ project: project.name, itemId: r.id })}>
          <span className="ah-t-id">{r.id}</span>
          <Inline>{r.title}</Inline>
        </button>
      ))}
    </article>
  )
}

function LooseResult({ project, result, today }: { project: Project; result: Item; today: string }) {
  const value = result.sensitive ? '' : (result.fields['value'] ?? '')
  return (
    <article className="ah-t-row">
      <div className="ah-t-meta">
        <ProjectTag project={project.name} />
        <span className="ah-t-id">{result.id}</span>
        <span className="ah-t-when">Recorded {result.date === today ? 'today' : result.date === dayBefore(today) ? 'yesterday' : formatDay(result.date)} · no decision</span>
      </div>
      <button type="button" className="ah-t-heading" onClick={() => openLocation({ project: project.name, itemId: result.id })}>
        <Inline>{result.title}</Inline>
      </button>
      {value && <Prose text={value} size="sm" className="ah-soft" />}
    </article>
  )
}
