import { Button } from '@astryxdesign/core/Button'
import { Icon } from '@astryxdesign/core/Icon'
import { useEffect, useMemo, useState } from 'react'
import type { FolderProject } from '@shared/workspace'
import { dayHeader, plural, relative, todayKey } from '../domain/format'
import { activityDays, dayLine, heatmap, promptCounts } from '../domain/sessions'
import { navigate, useApp } from '../state/store'
import * as I from '../components/icons'
import { ReportCard } from '../components/ReportCard'
import { SessionNode } from '../components/SessionTree'
import { Heatmap, Node } from '../components/Tree'

/** One folder project: its report, how busy each day was, then day → session → prompt → action. */
export function FolderView({ project, session, turn }: { project: FolderProject; session?: string | undefined; turn?: number | undefined }) {
  const hubExists = useApp((s) => Boolean(project.hubProject && s.snapshot?.projects.some((p) => p.name === project.hubProject)))
  const today = todayKey()
  const [day, setDay] = useState<string | undefined>()
  const days = useMemo(() => activityDays([project]), [project])
  const columns = useMemo(() => heatmap(promptCounts([project]), today), [project, today])
  const byDay = useMemo(() => new Map(days.map((d) => [d.day, d])), [days])
  const shown = day ? days.filter((d) => d.day === day) : days
  const target = session ? project.sessions.find((s) => s.file === session) : undefined
  const targetDay = target ? Object.keys(target.days).sort().pop() : undefined
  const last = project.sessions[0]

  useEffect(() => {
    // A search hit scrolls to its prompt instead (SessionTree).
    if (!session || turn !== undefined) return
    const id = CSS.escape('session:' + session)
    const timer = setTimeout(() => document.querySelector(`[data-node="${id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120)
    return () => clearTimeout(timer)
  }, [session, turn])

  return (
    <div className="ah-scroll">
      <div className="ah-column ah-t-page" key={project.path}>
        <header className="ah-t-head ah-folder-head">
          <div className="ah-grow">
            <p className="ah-folder-group">{project.group}</p>
            <h1 className="ah-t-title">{project.name}</h1>
            <p className="ah-t-sub">
              {last
                ? `${plural(project.sessions.length, 'session', 'sessions')} · last activity ${relative(last.ended)}${last.branch ? ` on ${last.branch}` : ''}`
                : 'No Claude Code session in this folder yet.'}
            </p>
          </div>
          {hubExists && (
            <Button size="sm" label="Hub records" icon={<Icon icon={I.List} size="sm" />} onClick={() => navigate({ name: 'project', project: project.hubProject! })} />
          )}
          <Button size="sm" variant="ghost" label="Open folder" icon={<Icon icon={I.FolderOpen} size="sm" />} onClick={() => void window.hub.showInFolder(project.path)} />
        </header>

        <ReportCard project={project.path} hasSessions={project.sessions.length > 0} />

        {project.sessions.length > 0 && (
          <section className="ah-section">
            <Heatmap
              columns={columns}
              today={today}
              selected={day}
              onSelect={setDay}
              describe={(cell) => {
                const entry = byDay.get(cell.day)
                return entry ? `${dayLine(entry)}: ${entry.projects[0]!.sessions.map((s) => s.title).join(' · ')}` : 'no activity'
              }}
            />
          </section>
        )}

        <section className="ah-section">
          {day && (
            <h2 className="ah-section-title">
              {dayHeader(day, today)}
              <button type="button" className="ah-link-button" onClick={() => setDay(undefined)}>
                Show all days
              </button>
            </h2>
          )}
          {shown.map((d, i) => {
            const sessions = d.projects[0]?.sessions ?? []
            return (
              <Node
                key={d.day === targetDay ? `${d.day}|${session}` : d.day}
                id={'day:' + d.day}
                title={dayHeader(d.day, today)}
                line={`${plural(d.prompts, 'prompt', 'prompts')} — ${sessions.map((s) => s.title).slice(0, 3).join(' · ')}`}
                defaultOpen={target ? d.day === targetDay : i === 0}
              >
                {sessions.map((s) => (
                  <SessionNode key={s.file} session={s} level={1} defaultOpen={s.file === session} focusTurn={s.file === session ? turn : undefined} />
                ))}
              </Node>
            )
          })}
        </section>
      </div>
    </div>
  )
}
