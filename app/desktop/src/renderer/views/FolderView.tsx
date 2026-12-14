import { Button } from '@astryxdesign/core/Button'
import { Icon } from '@astryxdesign/core/Icon'
import { useEffect, useMemo, useState } from 'react'
import type { FolderProject } from '@shared/workspace'
import { dayHeader, plural, relative, todayKey } from '../domain/format'
import { activityDays, dayLine, heatmap, promptCounts } from '../domain/sessions'
import { displayName, identityKey, navigate, useApp } from '../state/store'
import * as I from '../components/icons'
import { DecidedNode } from '../components/Records'
import { ReportCard } from '../components/ReportCard'
import { ProjectCode } from '../components/Primitives'
import { hubProjectOf, recordHeadline, recordsByDay } from '../domain/decided'
import { SessionNode } from '../components/SessionTree'
import { Heatmap, Node } from '../components/Tree'

/** One folder project: its report, how busy each day was, then day → session → prompt → action. */
export function FolderView({
  project,
  session,
  turn,
  match,
  onAppearance,
}: {
  project: FolderProject
  session?: string | undefined
  turn?: number | undefined
  match: string
  onAppearance: (key: string) => void
}) {
  const key = identityKey(project)
  const name = useApp((s) => displayName(s, key))
  const snapshot = useApp((s) => s.snapshot)
  const hub = hubProjectOf(snapshot, project)
  const records = useMemo(() => (hub ? recordsByDay(hub) : undefined), [hub])
  const today = todayKey()
  const [day, setDay] = useState<string | undefined>()
  const days = useMemo(() => activityDays([project], () => records), [project, records])
  const columns = useMemo(() => heatmap(promptCounts([project]), today), [project, today])
  const byDay = useMemo(() => new Map(days.map((d) => [d.day, d])), [days])
  const shown = day ? days.filter((d) => d.day === day) : days
  const target = session ? project.sessions.find((s) => s.file === session) : undefined
  const targetDay = target && (Object.keys(target.days).sort().find(d => turn !== undefined && (target.daily?.[d]?.turn ?? -1) >= turn) ?? Object.keys(target.days).sort().pop())
  const last = project.sessions[0]
  const live = useApp(s => s.workspace?.live)
  const states = project.sessions.map(session => live?.[session.id])
  const status = states.includes('working') ? 'Working' : states.includes('waiting') ? 'Waiting' : 'Idle'
  const blocker = hub?.now['blocked by']?.trim()

  useEffect(() => {
    // A search hit scrolls to its prompt instead (SessionTree).
    if (!session || turn !== undefined) return
    const id = CSS.escape('session:' + session + ':' + targetDay)
    const timer = setTimeout(() => document.querySelector(`[data-node="${id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120)
    return () => clearTimeout(timer)
  }, [session, turn, targetDay])

  return (
    <div className="ah-scroll">
      <div className="ah-column ah-t-page" key={project.path}>
        <header className="ah-t-head ah-folder-head">
          <div className="ah-grow">
            <p className="ah-folder-group">{project.group}</p>
            <h1 className="ah-t-title ah-identity-title">
              <ProjectCode project={key} size="lg" />
              {name}
            </h1>
            <p className="ah-t-sub">
              {last && <strong>{status} · </strong>}
              {last
                ? `${plural(project.sessions.length, 'session', 'sessions')} · last activity ${relative(last.ended)}${last.branch ? ` on ${last.branch}` : ''}`
                : 'No Claude Code session in this folder yet.'}
            </p>
          </div>
          {hub && (
            <Button
              size="sm"
              variant="ghost"
              label="All decisions"
              tooltip="Every decision, result and note the agents recorded for this project, as one list"
              icon={<Icon icon={I.List} size="sm" />}
              onClick={() => navigate({ name: 'project', project: hub.name })}
            />
          )}
          <Button size="sm" variant="ghost" label="Name and color" isIconOnly tooltip="Name and color" icon={<Icon icon={I.Palette} size="sm" />} onClick={() => onAppearance(key)} />
          <Button size="sm" variant="ghost" label="Open folder" icon={<Icon icon={I.FolderOpen} size="sm" />} onClick={() => void window.hub.showInFolder(project.path)} />
        </header>

        {blocker && !/^(none|nothing|no|n\/a|nenhum|nada)[.!]?$/i.test(blocker) &&
          <p className="ah-blocker">Reported blocker · {blocker}</p>}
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
          {day && !shown.length && <p className="ah-empty-line">No sessions or records on this date. Choose another day or show all days.</p>}
          {shown.map((d, i) => {
            const entry = d.projects[0]
            const sessions = entry?.sessions ?? []
            const decided = recordHeadline(entry?.records)
            return (
              <Node
                key={d.day + (day ?? '')}
                id={'day:' + d.day}
                title={dayHeader(d.day, today)}
                line={[dayLine(d, false), decided || sessions[0]?.daily?.[d.day]?.summary].filter(Boolean).join(' — ')}
                defaultOpen={day ? true : target ? d.day === targetDay : i === 0}
              >
                {hub && entry?.records && <DecidedNode project={hub} records={entry.records} day={d.day} level={1} />}
                {sessions.map((s) => (
                  <SessionNode key={s.file} session={s} level={1} day={d.day} match={match} defaultOpen={s.file === session && d.day === targetDay} focusTurn={s.file === session && d.day === targetDay ? turn : undefined} />
                ))}
              </Node>
            )
          })}
        </section>
      </div>
    </div>
  )
}
