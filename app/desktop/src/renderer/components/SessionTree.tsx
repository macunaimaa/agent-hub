import { Spinner } from '@astryxdesign/core/Spinner'
import { useEffect, useState } from 'react'
import { pageUrl } from '@shared/ipc'
import type { DescribedTurn, SessionDetail, SessionSummary } from '@shared/workspace'
import { dayKey, fold, formatDay, formatTime, plural, relative } from '../domain/format'
import { ACTION_LABEL, describeActions, describeSession, groupActions, LIVE_LABEL, liveState, shortPath, type ActionGroup } from '../domain/sessions'
import * as I from './icons'
import { useApp } from '../state/store'
import { Prose } from './Prose'
import { Node, StepMarker } from './Tree'

const details = new Map<string, SessionDetail>()

/** Loads a session's prompts once per version of its transcript. */
function useDetail(session: SessionSummary, enabled: boolean): SessionDetail | null {
  const version = useApp((s) => s.descriptions)
  const key = `${session.file}|${session.ended}|${version}`
  const [detail, setDetail] = useState<SessionDetail | null>(() => details.get(key) ?? null)
  useEffect(() => {
    if (!enabled || details.has(key)) return setDetail(details.get(key) ?? null)
    let live = true
    void window.hub.session(session.file).then((value) => {
      if (!value) return
      details.set(key, value)
      if (live) setDetail(value)
    })
    return () => void (live = false)
  }, [key, enabled, session.file])
  return detail
}

const firstLine = (text: string, limit = 150) => {
  const line = text.split('\n').find((l) => l.trim())?.trim() ?? ''
  return line.length > limit ? line.slice(0, limit - 1) + '…' : line
}

function timeRange(session: SessionSummary): string {
  const start = formatTime(session.started)
  const end = formatTime(session.ended)
  const startDay = dayKey(new Date(session.started))
  const endDay = dayKey(new Date(session.ended))
  if (startDay !== endDay) return `${formatDay(startDay)} ${start} → ${formatDay(endDay)} ${end}`
  return start === end ? start : `${start}–${end}`
}

export function SessionNode({
  session,
  defaultOpen = false,
  level = 0,
  showProject,
  day,
  match,
  focusTurn,
}: {
  session: SessionSummary
  defaultOpen?: boolean
  level?: number
  showProject?: string
  /** A prompt to open and scroll to (a search hit). */
  day?: string
  match?: string
  focusTurn?: number | undefined
}) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => setOpen(defaultOpen), [defaultOpen])
  const detail = useDetail(session, open)
  const daily = day ? session.daily?.[day] : undefined
  const latestDay = !day || day === dayKey(new Date(session.ended))
  const live = useApp((s) => latestDay ? liveState(s.workspace, session) : undefined)
  return (
    <Node
      id={'session:' + session.file + (day ? ':' + day : '')}
      level={level}
      open={open}
      onToggle={setOpen}
      live={live}
      title={session.title}
      line={daily ? plural(session.days[day!] ?? 0, 'prompt', 'prompts') : session.description || [showProject, describeSession(session)].filter(Boolean).join(' · ')}
      meta={daily ? formatTime(daily.time) : live ? LIVE_LABEL[live] : relative(session.ended)}
    >
      <p className="ah-session-facts">
        {[day ? formatDay(day) : timeRange(session), session.branch && `branch ${session.branch}`, !day && session.description && describeSession(session)].filter(Boolean).join(' · ')}
      </p>
      {detail ? <Prompts day={day} match={match} detail={detail} level={level + 1} focusTurn={focusTurn} working={live === 'working'} /> : <Spinner size="sm" label="Reading the session" />}
      {session.pages.length > 0 && <Pages pages={session.pages} base={session.cwd} level={level + 1} />}
    </Node>
  )
}

/** One page shows inline right away; several stay behind one line so the prompts come first. */
function Pages({ pages, base, level }: { pages: string[]; base: string; level: number }) {
  if (pages.length === 1) return <PagePreview path={pages[0]!} base={base} />
  return (
    <Node level={level} title={`${pages.length} pages`} line={pages.map((p) => shortPath(p, base)).join(', ')}>
      {pages.map((page) => (
        <PagePreview key={page} path={page} base={base} startOpen={false} />
      ))}
    </Node>
  )
}

function Prompts({ detail, level, focusTurn, working, day, match }: { day: string | undefined; match: string | undefined; detail: SessionDetail; level: number; focusTurn?: number | undefined; working: boolean }) {
  const [all, setAll] = useState(false)
  const hidden = day || all || (focusTurn !== undefined && focusTurn < detail.turns.length - 12) ? 0 : Math.max(0, detail.turns.length - 12)
  const indexed = detail.turns.map((turn,index) => ({turn,index}))
  const sameDay = day ? indexed.filter(({turn}) => dayKey(new Date(turn.time)) === day) : indexed
  const turns = day && !all ? sameDay : indexed.slice(hidden)
  const target = focusTurn ?? sameDay.at(-1)?.index
  useEffect(() => {
    if (focusTurn === undefined) return
    const id = CSS.escape(`turn:${detail.file}:${focusTurn}`)
    const timer = setTimeout(() => {
      const node = document.querySelector(`[data-node="${id}"]`)
      if (!node) return
      node.scrollIntoView({ block: 'center' })
      if (!match?.trim()) return
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
      const ranges: Range[] = []
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        const value = text.textContent ?? ''
        for (const word of match.trim().split(/\s+/)) {
          const offset = fold(value).indexOf(fold(word))
          if (offset < 0 || offset + word.length > value.length) continue
          const range = document.createRange()
          range.setStart(text, offset)
          range.setEnd(text, offset + word.length)
          ranges.push(range)
        }
      }
      CSS.highlights.set('search-hit', new Highlight(...ranges))
      const first = ranges[0]
      const scroll = node.closest('.ah-scroll')
      if (first && scroll) scroll.scrollBy(0, first.getBoundingClientRect().top - scroll.getBoundingClientRect().top - scroll.clientHeight / 3)
    }, 100)
    return () => { clearTimeout(timer); CSS.highlights.delete('search-hit') }
  }, [focusTurn, detail.file, match])
  return (
    <div className="ah-prompts">
      {day && !all && sameDay.length < indexed.length && <button type="button" className="ah-more" onClick={() => setAll(true)}>Show full session · {indexed.length} prompts</button>}
      {!day && hidden > 0 && (
        <button type="button" className="ah-more" onClick={() => setAll(true)}>
          Show {hidden} earlier prompts
        </button>
      )}
      {turns.map(({turn, index}) => (
        <PromptNode reveal={focusTurn === index} key={`${index}:${focusTurn}`} id={`turn:${detail.file}:${index}`} turn={turn} base={detail.cwd} level={level} open={index === target} last={index === detail.turns.length - 1} step={index + 1} working={working} />
      ))}
    </div>
  )
}

/**
 * One prompt, read the way the owner thinks of it: what they asked, what Claude answered, which files changed.
 * Commands, reads and other tool calls wait one level down, under Details.
 */
function PromptNode({ reveal, id, turn, base, level, open, last, step, working }: { reveal: boolean; id: string; turn: DescribedTurn; base: string; level: number; open: boolean; last: boolean; step: number; working: boolean }) {
  // The few words Claude wrote about the prompt; its first line only until they arrive.
  const title = turn.brief || firstLine(turn.prompt)
  const files = turn.files.map((f) => shortPath(f, base))
  const details = groupActions(turn.actions).filter((g) => g.kind !== 'edit')
  const line = [
    dayKey(new Date(turn.time)) + ' · ' + formatTime(turn.time),
    turn.handoff && 'after a handoff from another agent',
    files.length ? `changed ${plural(files.length, 'file', 'files')}` : turn.reply ? 'answered' : last ? 'no answer yet' : 'no written answer',
  ]
  return (
    <Node id={id} level={level} kind="step" lead={<StepMarker n={step} current={last} live={last && working} />} title={title || '(empty prompt)'} line={line.filter(Boolean).join(' · ')} defaultOpen={open}>
      {(turn.brief || turn.prompt.length > title.length) && (
        <div className="ah-prompt">
          <span className="ah-reply-label">{turn.handoff ? 'You asked (in a handoff from another agent)' : 'You asked'}</span>
          <p className="ah-prompt-full">{turn.prompt}</p>
        </div>
      )}
      {turn.reply && <Reply text={turn.reply} reveal={reveal} />}
      {files.length > 0 && (
        <div className="ah-changed">
          <span className="ah-reply-label">Changed {plural(files.length, 'file', 'files')}</span>
          <ul>
            {files.map((file) => (
              <li key={file}>
                <code>{file}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      {details.length > 0 && (
        <Node level={level + 1} title="Details" line={describeActions(details.flatMap((g) => g.actions))}>
          {details.map((group) => (
            <ActionNode key={group.kind} group={group} base={base} level={level + 2} />
          ))}
        </Node>
      )}
    </Node>
  )
}

/** Long answers start folded to a few lines, so the next prompt stays in view. */
function Reply({ text, reveal }: { text: string; reveal: boolean }) {
  const long = text.length > 700
  const [full, setFull] = useState(reveal || !long)
  return (
    <div className="ah-reply" data-folded={!full || undefined}>
      <span className="ah-reply-label">Claude</span>
      <Prose text={text} size="sm" />
      {long && (
        <button type="button" className="ah-more" onClick={() => setFull(!full)}>
          {full ? 'Show less' : 'Show the whole answer'}
        </button>
      )}
    </div>
  )
}

function groupTitle(group: ActionGroup): string {
  const label = ACTION_LABEL[group.kind]
  switch (group.kind) {
    case 'edit':
      return `${label} ${group.targets.length} ${group.targets.length === 1 ? 'file' : 'files'}`
    case 'run':
      return `${label} ${group.count} ${group.count === 1 ? 'command' : 'commands'}`
    default:
      return `${label} ${group.count}×`
  }
}

function ActionNode({ group, base, level }: { group: ActionGroup; base: string; level: number }) {
  const preview = group.targets
    .slice(0, 3)
    .map((t) => shortPath(t, base))
    .join(', ')
  return (
    <Node level={level} title={groupTitle(group)} line={preview + (group.targets.length > 3 ? ` and ${group.targets.length - 3} more` : '')}>
      <ul className="ah-actions">
        {group.actions.map((action, i) => (
          <li key={i}>
            <span className="ah-action-time">{formatTime(action.time)}</span>
            <code className="ah-action-target">{group.kind === 'other' ? `${action.tool} ${action.target}` : shortPath(action.target, base) || action.tool}</code>
          </li>
        ))}
      </ul>
    </Node>
  )
}

/** An HTML page the agent wrote, drawn inside the session like a chat artifact; sandboxed and read-only. */
export function PagePreview({ path, base, startOpen = true }: { path: string; base: string; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const [tall, setTall] = useState(false)
  return (
    <figure className="ah-page" data-open={open || undefined}>
      <figcaption className="ah-page-bar">
        <button type="button" className="ah-page-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <I.ChevronRight size={13} className="ah-node-chevron" />
          <I.Presentation size={13} />
          <span>{shortPath(path, base)}</span>
        </button>
        <span className="ah-grow" />
        {open && (
          <button type="button" className="ah-page-action" onClick={() => setTall(!tall)}>
            {tall ? 'Shorter' : 'Taller'}
          </button>
        )}
        <button type="button" className="ah-page-action" onClick={() => void window.hub.openPath(path)}>
          Open <I.ArrowUpRight size={12} />
        </button>
      </figcaption>
      {open && (
        <iframe
          title={shortPath(path, base)}
          className="ah-page-frame"
          data-tall={tall || undefined}
          src={pageUrl(path)}
          sandbox="allow-scripts allow-popups"
          referrerPolicy="no-referrer"
          loading="lazy"
        />
      )}
    </figure>
  )
}
