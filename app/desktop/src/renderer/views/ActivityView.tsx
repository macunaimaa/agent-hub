import { Button } from '@astryxdesign/core/Button'
import { useMemo } from 'react'
import type { Project, Snapshot } from '@shared/model'
import type { FolderProject } from '@shared/workspace'
import { hubProjectOf, openQuestions, recordsByDay, type DayRecords } from '../domain/decided'
import { dayHeader, plural, relative, todayKey } from '../domain/format'
import { activityDays, allProjects, dayLine, describeSession, heatmap, LIVE_LABEL, promptCounts, type ActivityDay, type DayProject } from '../domain/sessions'
import { money } from '../domain/usage'
import { addWorkspaceRoot, dismissJustAdded, openFolder, replaceWorkspaceRoot, showActivity, useApp, identityKey } from '../state/store'
import { DecidedNode, QuestionsNode } from '../components/Records'
import { SessionNode } from '../components/SessionTree'
import { ProjectCode } from '../components/Primitives'
import { Heatmap, LiveDot, Node } from '../components/Tree'

/** The first screen: what is open now, how busy each day was, and day → project → session → prompt → action. */
export function ActivityView({ day }: { day?: string | undefined }) {
  const workspace = useApp((s) => s.workspace)
  const settings = useApp((s) => s.settings)
  const snapshot = useApp((s) => s.snapshot)
  const projects = useMemo(() => allProjects(workspace), [workspace])
  const records = useMemo(() => recordsOfFolders(projects, snapshot), [projects, snapshot])
  const days = useMemo(() => activityDays(projects, (p) => records.get(p.path)?.byDay), [projects, records])
  const today = todayKey()
  const columns = useMemo(() => heatmap(promptCounts(projects), today), [projects, today])
  const byDay = useMemo(() => new Map(days.map((d) => [d.day, d])), [days])
  const open = projects.flatMap((p) => p.sessions.flatMap((s) => (workspace?.live[s.id] ? [{ project: p, session: s, state: workspace.live[s.id]! }] : [])))
  const working = open.filter((o) => o.state === 'working').length
  const shown = day ? days.filter((d) => d.day === day) : days.slice(0, 14)
  const todayDay = byDay.get(today)

  if (!settings?.workspaceRoots.length) return <FirstFolder capUsd={settings?.dailyCapUsd ?? 0} questions={<QuestionsNode questions={openQuestions(snapshot)} />} />

  return (
    <div className="ah-scroll">
      <div className="ah-column ah-t-page">
        <header className="ah-t-head">
          <h1 className="ah-t-title">Activity</h1>
          <p className="ah-t-sub">
            {todayDay ? `Today: ${dayLine(todayDay)}` : 'Nothing yet today.'}
            {open.length > 0 && ` · ${plural(open.length, 'session', 'sessions')} open, ${working} working`}
            {workspace && !workspace.ready && ` · reading sessions ${workspace.scanned} of ${workspace.total}`}
          </p>
        </header>

        <JustAdded projects={projects} />

        <QuestionsNode questions={openQuestions(snapshot)} />

        {open.length > 0 && (
          <section className="ah-section">
            <h2 className="ah-section-title">Open in Claude Code</h2>
            {open.map(({ project, session, state }) => (
              <button key={session.file} type="button" className="ah-running" onClick={() => openFolder(project.path, session.file)}>
                <LiveDot state={state} />
                <span className="ah-running-project">{project.name}</span>
                <span className="ah-grow ah-ellipsis">{session.title}</span>
                <span className="ah-node-meta">
                  {LIVE_LABEL[state]} · last prompt {relative(session.ended)}
                </span>
              </button>
            ))}
          </section>
        )}

        <section className="ah-section">
          <h2 className="ah-section-title">Prompts per day</h2>
          <Heatmap
            columns={columns}
            today={today}
            selected={day}
            onSelect={(d) => showActivity(d)}
            describe={(cell) => {
              const entry = byDay.get(cell.day)
              return entry ? `${dayLine(entry)}: ${entry.projects.map((p) => p.project.name).join(', ')}` : 'no prompts'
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
            <DayNode key={d.day} day={d} today={today} defaultOpen={i === 0} hubOf={(p) => records.get(p.path)?.project} />
          ))}
        </section>
      </div>
    </div>
  )
}

/** A project's line under a day: what was decided, then what its one session did or the titles of its sessions. */
function projectLine(entry: DayProject): string {
  const decided = entry.records?.blocks.map((b) => b.decision.title) ?? []
  const sessions = entry.sessions.length === 1 ? [describeSession(entry.sessions[0]!)] : entry.sessions.map((s) => s.title).slice(0, 3)
  return [...decided.slice(0, 1).map((t) => `Decided: ${t}`), ...sessions].join(' · ')
}

/** Each folder's hub project and its records by day, for the folders linked to one. */
function recordsOfFolders(projects: FolderProject[], snapshot: Snapshot | null): Map<string, { project: Project; byDay: Map<string, DayRecords> }> {
  const map = new Map<string, { project: Project; byDay: Map<string, DayRecords> }>()
  for (const folder of projects) {
    const project = hubProjectOf(snapshot, folder)
    if (project) map.set(folder.path, { project, byDay: recordsByDay(project) })
  }
  return map
}

function DayNode({ day, today, defaultOpen, hubOf }: { day: ActivityDay; today: string; defaultOpen: boolean; hubOf: (folder: FolderProject) => Project | undefined }) {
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
              <ProjectCode project={identityKey(entry.project)} />
              {entry.project.name}
              <WorkingDot sessions={entry.sessions} />
              <span className="ah-node-group">{entry.project.group}</span>
            </>
          }
          line={projectLine(entry)}
          meta={entry.prompts ? plural(entry.prompts, 'prompt', 'prompts') : undefined}
          defaultOpen={defaultOpen && day.projects.length <= 2}
        >
          <button type="button" className="ah-link-button ah-open-project" onClick={() => openFolder(entry.project.path)}>
            Open {entry.project.name} →
          </button>
          {entry.records && hubOf(entry.project) && <DecidedNode project={hubOf(entry.project)!} records={entry.records} day={day.day} level={2} />}
          {entry.sessions.map((session) => (
            <SessionNode key={session.file} session={session} level={2} />
          ))}
        </Node>
      ))}
    </Node>
  )
}

/** A pulsing dot on a project's row while one of its sessions is working. */
function WorkingDot({ sessions }: { sessions: FolderProject['sessions'] }) {
  const working = useApp((s) => sessions.some((x) => s.workspace?.live[x.id] === 'working'))
  return working ? <LiveDot state="working" /> : null
}

/** The first screen of a new install: one folder to choose, and what the app will do with it. */
function FirstFolder({ capUsd, questions }: { capUsd: number; questions: React.ReactNode }) {
  return (
    <div className="ah-scroll">
      <div className="ah-column ah-t-page">
        <header className="ah-t-head">
          <h1 className="ah-t-title">Start with your projects folder</h1>
          <p className="ah-t-sub">Choose the folder where your projects live, such as ~/work. Each folder inside it becomes a project, with the Claude Code sessions that ran in it.</p>
        </header>
        <div className="ah-pt-4">
          <Button variant="primary" label="Add a folder of projects…" onClick={() => void addWorkspaceRoot()} />
        </div>
        {questions}
        <section className="ah-section">
          <h2 className="ah-section-title">What the app does with it</h2>
          <ul className="ah-onboard-list">
            <li>Reads the sessions Claude Code keeps in ~/.claude/projects; it never changes them.</li>
            <li>
              Writes a short report the first time you open an active project each day. For that it sends that project's recent prompts, answers, commit
              titles and hub notes to Claude, through your own Claude Code login.
            </li>
            <li>
              Spends at most {money(capUsd)} a day on those reports and on prompt titles; you can change the cap, or turn daily reports off, in Settings.
            </li>
          </ul>
        </section>
      </div>
    </div>
  )
}

/** Right after a folder is added: what was found in it, and the way into its newest session. */
function JustAdded({ projects }: { projects: FolderProject[] }) {
  const root = useApp((s) => s.justAdded)
  const ready = useApp((s) => s.workspace?.ready ?? false)
  if (!root) return null
  const inside = projects.filter((p) => p.path.startsWith(root + '/'))
  const sessions = inside.flatMap((p) => p.sessions.map((s) => ({ project: p, session: s }))).sort((a, b) => b.session.ended.localeCompare(a.session.ended))
  const newest = sessions[0]
  return (
    <section className="ah-callout" aria-live="polite">
      {!ready ? (
        <p>Reading your Claude Code sessions…</p>
      ) : newest ? (
        <>
          <p>
            Found {plural(inside.length, 'project', 'projects')} and {plural(sessions.length, 'session', 'sessions')} in {root}.
          </p>
          <div className="ah-callout-actions">
            <Button
              variant="primary"
              size="sm"
              label="Open the most recent session"
              onClick={() => {
                dismissJustAdded()
                openFolder(newest.project.path, newest.session.file)
              }}
            />
            <Button variant="ghost" size="sm" label="Dismiss" onClick={dismissJustAdded} />
          </div>
        </>
      ) : (
        <>
          <p>
            Found {plural(inside.length, 'folder', 'folders')} in {root}, but no Claude Code session ran inside them. The app looks for sessions in
            ~/.claude/projects.
          </p>
          <div className="ah-callout-actions">
            <Button size="sm" label="Choose another folder…" onClick={() => void replaceWorkspaceRoot(root)} />
            <Button variant="ghost" size="sm" label="Keep it" onClick={dismissJustAdded} />
          </div>
        </>
      )}
    </section>
  )
}
