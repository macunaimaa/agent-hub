import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { LiveState } from '@shared/workspace'
import { dayHeader, dayKey } from '../domain/format'
import type { HeatCell } from '../domain/sessions'
import * as I from './icons'

/**
 * One level of the activity hierarchy: a heading and one line that say what is inside, closed until clicked.
 * Every level (day, project, session, prompt, action group) uses this, so opening one always works the same way.
 */
export function Node({
  title,
  line,
  meta,
  open,
  onToggle,
  defaultOpen = false,
  level = 0,
  live,
  lead,
  kind,
  children,
  id,
}: {
  title: ReactNode
  line?: ReactNode
  meta?: ReactNode
  open?: boolean
  onToggle?: (open: boolean) => void
  defaultOpen?: boolean
  level?: number
  /** The session's Claude Code process is open: working, or waiting for the owner. */
  live?: LiveState | undefined
  /** A marker drawn before the chevron (a step number). */
  lead?: ReactNode
  /** Styles the node as a kind of record (decisions, decision, step). */
  kind?: 'decisions' | 'decision' | 'step'
  children?: ReactNode
  id?: string
}) {
  const [own, setOwn] = useState(defaultOpen)
  const isOpen = open ?? own
  const toggle = () => {
    onToggle?.(!isOpen)
    if (open === undefined) setOwn(!isOpen)
  }
  return (
    <div className="ah-node" data-level={level} data-open={isOpen || undefined} data-node={id} data-kind={kind}>
      <button type="button" className="ah-node-head" aria-expanded={isOpen} onClick={toggle}>
        {lead}
        <I.ChevronRight size={13} className="ah-node-chevron" />
        <span className="ah-node-text">
          <span className="ah-node-title">
            {live && <LiveDot state={live} />}
            {title}
          </span>
          {line && <span className="ah-node-line">{line}</span>}
        </span>
        {meta && <span className="ah-node-meta">{meta}</span>}
      </button>
      {isOpen && children && <div className="ah-node-body">{children}</div>}
    </div>
  )
}

/** A numbered step in an ordered list; the latest is filled, and pulses while Claude is still working on it. */
export function StepMarker({ n, current, live }: { n: number; current?: boolean; live?: boolean }) {
  return (
    <span className="ah-step" data-current={current || undefined} data-live={live || undefined} aria-label={`Step ${n}${live ? ', in progress' : ''}`}>
      {n}
    </span>
  )
}

export function LiveDot({ state }: { state: LiveState }) {
  return <span className="ah-live-dot" data-state={state} aria-label={state === 'working' ? 'Claude is working' : 'Open, waiting for you'} />
}

/** Days as small squares, one column per week; a square's tone is how busy the day was. */
export function Heatmap({
  columns,
  today,
  selected,
  onSelect,
  describe,
}: {
  columns: HeatCell[][]
  today: string
  selected?: string | undefined
  onSelect?: (day: string | undefined) => void
  describe: (cell: HeatCell) => string
}) {
  const [hover, setHover] = useState<HeatCell | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = grid.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      const target = element.querySelector<HTMLElement>('[tabindex="0"]')
      if (target) element.scrollLeft = target.offsetParent instanceof HTMLElement ? target.offsetParent.offsetLeft - element.clientWidth / 2 : element.scrollWidth
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [selected])
  const months = columns.map((column, i) => {
    const first = column[0]!.day
    const previous = columns[i - 1]?.[0]?.day
    return !previous || previous.slice(5, 7) !== first.slice(5, 7) ? new Date(first + 'T12:00').toLocaleString('en', { month: 'short' }) : ''
  })
  const shown = hover ?? (selected ? columns.flat().find((c) => c.day === selected) : undefined)
  // One Tab stop for the whole grid (the selected day, else today); arrows move by day and by week.
  const stop = selected && columns.some((column) => column.some((c) => c.day === selected)) ? selected : today
  const move = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[event.key]
    const from = (event.target as HTMLElement).dataset['day']
    if (step === undefined || !from) return
    event.preventDefault()
    const date = new Date(from + 'T12:00')
    date.setDate(date.getDate() + step)
    const target = event.currentTarget.querySelector<HTMLButtonElement>(`[data-day="${dayKey(date)}"]:not(:disabled)`)
    target?.focus()
  }
  return (
    <div className="ah-heat">
      <div className="ah-heat-scroll">
      <div className="ah-weekdays" aria-hidden="true"><span>Mo</span><span>We</span><span>Fr</span></div>
      <div ref={grid} className="ah-heat-grid" role="group" aria-label="Prompts per day; arrow keys move between days" onBlur={() => setHover(null)} onMouseLeave={() => setHover(null)} onKeyDown={move}>
        {columns.map((column, i) => (
          <div key={column[0]!.day} className="ah-heat-col">
            <span className="ah-heat-month">{months[i]}</span>
            {column.map((cell) => (
              <button
                key={cell.day}
                type="button"
                data-day={cell.day}
                tabIndex={cell.day === stop ? 0 : -1}
                className="ah-heat-cell"
                data-level={cell.level}
                data-future={cell.future || undefined}
                data-today={cell.day === today || undefined}
                data-selected={cell.day === selected || undefined}
                aria-label={`${dayHeader(cell.day, today)}: ${describe(cell)}`}
                aria-pressed={cell.day === selected}
                disabled={cell.future}
                onMouseEnter={() => setHover(cell)}
                onFocus={() => setHover(cell)}
                onClick={() => onSelect?.(cell.day === selected ? undefined : cell.day)}
              />
            ))}
          </div>
        ))}
      </div>
      </div>
      <div className="ah-heat-caption">
        <span className="ah-grow">{shown ? `${dayHeader(shown.day, today)} — ${describe(shown)}` : 'Select a day to filter · Use arrow keys to explore'}</span>
        <span className="ah-heat-legend" aria-hidden>
          less
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className="ah-heat-cell" data-level={l} />
          ))}
          more
        </span>
      </div>
    </div>
  )
}
