import { useState, type ReactNode } from 'react'
import { dayHeader } from '../domain/format'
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
  live = false,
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
  live?: boolean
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
    <div className="ah-node" data-level={level} data-open={isOpen || undefined} data-node={id}>
      <button type="button" className="ah-node-head" aria-expanded={isOpen} onClick={toggle}>
        <I.ChevronRight size={13} className="ah-node-chevron" />
        <span className="ah-node-text">
          <span className="ah-node-title">
            {live && <span className="ah-live-dot" aria-label="Running now" />}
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
  const months = columns.map((column, i) => {
    const first = column[0]!.day
    const previous = columns[i - 1]?.[0]?.day
    return !previous || previous.slice(5, 7) !== first.slice(5, 7) ? new Date(first + 'T12:00').toLocaleString('en', { month: 'short' }) : ''
  })
  const shown = hover ?? (selected ? columns.flat().find((c) => c.day === selected) : undefined)
  return (
    <div className="ah-heat">
      <div className="ah-heat-grid" onMouseLeave={() => setHover(null)}>
        {columns.map((column, i) => (
          <div key={column[0]!.day} className="ah-heat-col">
            <span className="ah-heat-month">{months[i]}</span>
            {column.map((cell) => (
              <button
                key={cell.day}
                type="button"
                className="ah-heat-cell"
                data-level={cell.level}
                data-future={cell.future || undefined}
                data-today={cell.day === today || undefined}
                data-selected={cell.day === selected || undefined}
                aria-label={describe(cell)}
                disabled={cell.future}
                onMouseEnter={() => setHover(cell)}
                onFocus={() => setHover(cell)}
                onClick={() => onSelect?.(cell.day === selected ? undefined : cell.day)}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="ah-heat-caption">
        <span className="ah-grow">{shown ? `${dayHeader(shown.day, today)} — ${describe(shown)}` : 'Hover a day to read it; click to see only that day.'}</span>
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
