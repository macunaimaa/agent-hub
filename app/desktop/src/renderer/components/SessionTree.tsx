import { Spinner } from '@astryxdesign/core/Spinner'
import { useEffect, useState } from 'react'
import { pageUrl } from '@shared/ipc'
import type { DescribedTurn, SessionDetail, SessionSummary } from '@shared/workspace'
import { dayKey, formatDay, formatTime, relative } from '../domain/format'
import { ACTION_LABEL, describeActions, describeSession, groupActions, isRunning, shortPath, type ActionGroup } from '../domain/sessions'
import * as I from './icons'
import { useApp } from '../state/store'
import { Prose } from './Prose'
import { Node } from './Tree'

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
}: {
  session: SessionSummary
  defaultOpen?: boolean
  level?: number
  showProject?: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => setOpen(defaultOpen), [defaultOpen])
  const detail = useDetail(session, open)
  const running = isRunning(session)
  return (
    <Node
      id={'session:' + session.file}
      level={level}
      open={open}
      onToggle={setOpen}
      live={running}
      title={session.title}
      line={session.description || [showProject, describeSession(session)].filter(Boolean).join(' · ')}
      meta={running ? 'running' : relative(session.ended)}
    >
      <p className="ah-session-facts">
        {[timeRange(session), session.branch && `branch ${session.branch}`, session.description && describeSession(session)].filter(Boolean).join(' · ')}
      </p>
      {session.pages.map((page) => (
        <PagePreview key={page} path={page} base={session.cwd} />
      ))}
      {detail ? <Prompts detail={detail} level={level + 1} /> : <Spinner size="sm" label="Reading the session" />}
    </Node>
  )
}

function Prompts({ detail, level }: { detail: SessionDetail; level: number }) {
  const [all, setAll] = useState(false)
  const hidden = all ? 0 : Math.max(0, detail.turns.length - 12)
  const turns = detail.turns.slice(hidden)
  const lastIndex = detail.turns.length - 1
  return (
    <div className="ah-prompts">
      {hidden > 0 && (
        <button type="button" className="ah-more" onClick={() => setAll(true)}>
          Show {hidden} earlier prompts
        </button>
      )}
      {turns.map((turn, i) => (
        <PromptNode key={turn.time + i} turn={turn} base={detail.cwd} level={level} last={hidden + i === lastIndex} />
      ))}
    </div>
  )
}

function PromptNode({ turn, base, level, last }: { turn: DescribedTurn; base: string; level: number; last: boolean }) {
  // The few words Claude wrote about the prompt; its first line only until they arrive.
  const title = turn.brief || firstLine(turn.prompt)
  return (
    <Node level={level} title={title || '(empty prompt)'} line={`${formatTime(turn.time)} · ${describeActions(turn.actions)}`} defaultOpen={last}>
      {(turn.brief || turn.prompt.length > title.length) && (
        <div className="ah-prompt">
          <span className="ah-reply-label">You asked</span>
          <p className="ah-prompt-full">{turn.prompt}</p>
        </div>
      )}
      {turn.reply && (
        <div className="ah-reply">
          <span className="ah-reply-label">Claude</span>
          <Prose text={turn.reply} size="sm" />
        </div>
      )}
      {groupActions(turn.actions).map((group) => (
        <ActionNode key={group.kind} group={group} base={base} level={level + 1} />
      ))}
    </Node>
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
export function PagePreview({ path, base }: { path: string; base: string }) {
  const [open, setOpen] = useState(true)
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
