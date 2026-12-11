import { Button } from '@astryxdesign/core/Button'
import { useMemo } from 'react'
import { dayHeader, plural, relative, todayKey } from '../domain/format'
import { activityDays, allProjects, dayLine, heatmap, isRunning, promptCounts, type ActivityDay } from '../domain/sessions'
import { addWorkspaceRoot, openFolder, showActivity, useApp } from '../state/store'
import { SessionNode } from '../components/SessionTree'
import { Heatmap, Node } from '../components/Tree'

/** The first screen: what is running, how busy each day was, and day → project → session → prompt → action. */
export function ActivityView({ day }: { day?: string | undefined }) {
  const workspace = useApp((s) => s.workspace)
  const settings = useApp((s) => s.settings)
  const projects = useMemo(() => allProjects(workspace), [workspace])
  const days = useMemo(() => activityDays(projects), [projects])
  const today = todayKey()
  const columns = useMemo(() => heatmap(promptCounts(projects), today), [projects, today])
  const byDay = useMemo(() => new Map(days.map((d) => [d.day, d])), [days])
  const running = projects.flatMap((p) => p.sessions.filter((s) => isRunning(s)).map((s) => ({ project: p, session: s })))
  const shown = day ? days.filter((d) => d.day === day) : days.slice(0, 14)
  const todayDay = byDay.get(today)

  if (!settings?.workspaceRoots.length) {
    return (
      <div className="ah-scroll">
        <div className="ah-column ah-t-page">
          <header className="ah-t-head">
            <h1 className="ah-t-title">Activity</h1>
            <p className="ah-t-sub">Add the folder where your projects live. Each folder inside it becomes a project, with its Claude Code sessions.</p>
          </header>
          <div className="ah-pt-4">
            <Button variant="primary" label="Add a folder of projects…" onClick={() => void addWorkspaceRoot()} />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="ah-scroll">
      <div className="ah-column ah-t-page">
        <header className="ah-t-head">
          <h1 className="ah-t-title">Activity</h1>
          <p className="ah-t-sub">
            {todayDay ? `Today: ${dayLine(todayDay)}` : 'Nothing yet today.'}
            {running.length > 0 && ` · ${plural(running.length, 'session', 'sessions')} running now`}
            {workspace && !workspace.ready && ` · reading sessions ${workspace.scanned} of ${workspace.total}`}
          </p>
        </header>

        {running.length > 0 && (
          <section className="ah-section">
            <h2 className="ah-section-title">Running now</h2>
            {running.map(({ project, session }) => (
              <button key={session.file} type="button" className="ah-running" onClick={() => openFolder(project.path, session.file)}>
                <span className="ah-live-dot" />
                <span className="ah-running-project">{project.name}</span>
                <span className="ah-grow ah-ellipsis">{session.title}</span>
                <span className="ah-node-meta">last prompt {relative(session.ended)}</span>
              </button>
            ))}
          </section>
        )}

        <section className="ah-section">
          <Heatmap
            columns={columns}
            today={today}
            selected={day}
            onSelect={(d) => showActivity(d)}
            describe={(cell) => {
              const entry = byDay.get(cell.day)
              return entry ? `${dayLine(entry)}: ${entry.projects.map((p) => p.project.name).join(', ')}` : 'no activity'
            }}
          />
        </section>

        <section className="ah-section">
          <h2 className="ah-section-title">
            {day ? dayHeader(day, today) : 'Last days'}
            {day && (
              <button type="button" className="ah-link-button" onClick={() => showActivity()}>
                Show all days
              </button>
            )}
          </h2>
          {shown.length === 0 && <p className="ah-empty-line">No Claude Code session in these folders on this day.</p>}
          {shown.map((d, i) => (
            <DayNode key={d.day} day={d} today={today} defaultOpen={i === 0} />
          ))}
        </section>
      </div>
    </div>
  )
}

function DayNode({ day, today, defaultOpen }: { day: ActivityDay; today: string; defaultOpen: boolean }) {
  return (
    <Node
      id={'day:' + day.day}
      title={dayHeader(day.day, today)}
      line={`${dayLine(day)} — ${day.projects
        .slice(0, 4)
        .map((p) => p.project.name)
        .join(', ')}${day.projects.length > 4 ? '…' : ''}`}
      defaultOpen={defaultOpen}
    >
      {day.projects.map((entry) => (
        <Node
          key={entry.project.path}
          level={1}
          title={
            <>
              {entry.project.name}
              <span className="ah-node-group">{entry.project.group}</span>
            </>
          }
          line={entry.sessions.length === 1 ? entry.sessions[0]!.description || entry.sessions[0]!.title : entry.sessions.map((s) => s.title).slice(0, 3).join(' · ')}
          meta={plural(entry.prompts, 'prompt', 'prompts')}
          defaultOpen={defaultOpen && day.projects.length <= 2}
        >
          <button type="button" className="ah-link-button ah-open-project" onClick={() => openFolder(entry.project.path)}>
            Open {entry.project.name} →
          </button>
          {entry.sessions.map((session) => (
            <SessionNode key={session.file} session={session} level={2} />
          ))}
        </Node>
      ))}
    </Node>
  )
}

