import { ContextMenu } from '@astryxdesign/core/ContextMenu'
import { Divider } from '@astryxdesign/core/Divider'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea'
import { VStack } from '@astryxdesign/core/VStack'
import type { Project } from '@shared/model'
import type { FolderProject, WorkspaceGroup } from '@shared/workspace'
import { allThreads, isUnread } from '../domain/threads'
import { plural, relative, todayKey } from '../domain/format'
import { LIVE_LABEL, liveState } from '../domain/sessions'
import type { LiveState } from '@shared/workspace'
import { money, totalsLine } from '../domain/usage'
import {
  activate,
  collapseFolders,
  addWorkspaceRoot,
  colorOf,
  displayName,
  identityKey,
  navigate,
  openFolder,
  reload,
  showActivity,
  toggleExpanded,
  useApp,
} from '../state/store'
import * as I from './icons'
import { ProjectCode } from './Primitives'
import { LiveDot } from './Tree'

/**
 * Navigation as a tree that stays closed until asked: a folder shows one line about itself; opening it lists its
 * projects, each with one line; opening a project lists its latest sessions.
 */
export function Sidebar({ onAppearance, onSearch }: { onAppearance: (project: string) => void; onSearch: () => void }) {
  const snapshot = useApp((s) => s.snapshot)
  const workspace = useApp((s) => s.workspace)
  const route = useApp((s) => s.route)
  const appearances = useApp((s) => s.appearances)
  const loading = useApp((s) => s.loading)
  const readMarks = useApp((s) => s.readMarks)
  const expanded = useApp((s) => s.expanded)
  const mod = navigator.platform.includes('Mac') ? '⌘' : 'Ctrl '
  // Hub projects linked to a folder live inside that folder's page; the rest are listed on their own.
  const linked = new Set(workspace?.groups.flatMap((g) => g.projects.map((p) => p.hubProject)) ?? [])
  const hubProjects = [...(snapshot?.projects ?? [])]
    .filter((p) => !linked.has(p.name))
    .sort((a, b) => (appearances[a.name]?.number ?? 0) - (appearances[b.name]?.number ?? 0))
  const pins = workspace?.groups.flatMap(group => group.projects).filter(p => expanded.has('pin:' + p.path)) ?? []
  const unread = snapshot ? allThreads(snapshot).filter(({ thread }) => isUnread(thread, readMarks)).length : 0
  const hubOpen = expanded.has('group:hub')
  const selectedHub = route.name === 'project' || route.name === 'library' || route.name === 'page' ? route.project : null

  return (
    <VStack className="ah-sidebar" gap={0}>
      <nav aria-label="Home" className="ah-home-nav">
        <NavRow className="ah-activity-entry" icon={I.Activity} label="Activity" shortcut={`${mod}1`} selected={route.name === 'activity'} onClick={() => showActivity()} title="What was asked, decided and changed, day by day" />
      </nav>

      <HStack gap={1} align="center" className="ah-projects-header">
        <h2 className="ah-side-label ah-grow">Folders</h2>
        <IconButton variant="ghost" size="sm" label="Search the hub" tooltip="Search the hub" icon={<Icon icon={I.Search} size="sm" />} onClick={onSearch} />
        <IconButton variant="ghost" size="sm" label="Add a folder of projects" tooltip="Add a folder of projects" icon={<Icon icon={I.Plus} size="sm" />} onClick={() => void addWorkspaceRoot()} />
      </HStack>

      {workspace?.groups.length ? (
        <div className="ah-side-tools">
          <button aria-pressed={expanded.has('activeOnly')} onClick={() => toggleExpanded('activeOnly')}>Active today</button>
          <button onClick={collapseFolders}>Collapse all</button>
        </div>
      ) : null}
      <ScrollableArea label="Folders and projects" axis="block" paddingInline={2} className="ah-projects-scroll">
        <VStack gap={0.5}>
          {pins.length > 0 && <h2 className="ah-side-label">Pinned</h2>}
          {pins.map(p => (
            <FolderRow key={p.path} project={p} selected={route.name === 'folder' && route.path === p.path} onAppearance={onAppearance} />
          ))}
          {workspace?.groups.map((group) => (
            <GroupRow key={group.root} group={group} open={expanded.has('group:' + group.root)} selectedPath={route.name === 'folder' ? route.path : null} onAppearance={onAppearance} />
          ))}
          {workspace && workspace.groups.length === 0 && (
            <button type="button" className="ah-side-empty" onClick={() => void addWorkspaceRoot()}>
              Add the folder where your projects live; each folder inside it becomes a project.
            </button>
          )}
          {hubProjects.length > 0 && (
            <>
              <TreeRow
                open={hubOpen}
                onToggle={() => toggleExpanded('group:hub')}
                onClick={() => toggleExpanded('group:hub')}
                icon={<I.BadgeCheck size={13} className="ah-nav-icon" />}
                title="Other hub projects"
                line={`${plural(hubProjects.length, 'project', 'projects')} with decisions but no folder`}
              />
              {hubOpen && (
                <div className="ah-side-children">
                  {hubProjects.map((project) => (
                    <HubProjectRow key={project.name} project={project} selected={selectedHub === project.name} active={snapshot?.active === project.name} onAppearance={onAppearance} />
                  ))}
                </div>
              )}
            </>
          )}
        </VStack>
      </ScrollableArea>

      <UsageMeter />
      <Divider />
      <HStack gap={1} align="center" className="ah-side-foot">
        <button type="button" className="ah-utility ah-grow" onClick={() => navigate({ name: 'conversations' })}>
          <I.MessagesSquare size={15} />
          <span className="ah-grow">Conversations</span>
          {unread > 0 && <span className="ah-utility-count">{unread}</span>}
        </button>
        <IconButton variant="ghost" size="sm" label="Reload" tooltip="Reload" isLoading={loading} icon={<Icon icon={I.RefreshCw} size="sm" />} onClick={() => void reload()} />
      </HStack>
    </VStack>
  )
}

/** What the app itself spent on Claude today, against the daily cap that pauses its automatic calls. */
function UsageMeter() {
  const usage = useApp((s) => s.usage)
  if (!usage || usage.all.calls === 0) return null
  const spent = usage.today.costUsd
  const cap = usage.capUsd
  const capped = cap > 0 && spent >= cap
  return (
    <div
      className="ah-usage"
      data-capped={capped || undefined}
      title={`Today: ${totalsLine(usage.today)}\nThis week: ${totalsLine(usage.week)}\nSettings has the details and the cap.`}
    >
      <div className="ah-usage-line">
        <span className="ah-grow">App spend today</span>
        <span>
          {money(spent)}
          {cap > 0 && ` of ${money(cap)}`}
        </span>
      </div>
      {cap > 0 && (
        <div className="ah-usage-bar">
          <span style={{ width: `${Math.min(100, (spent / cap) * 100)}%` }} />
        </div>
      )}
      {capped && <div className="ah-usage-note">Automatic reports and titles paused until tomorrow</div>}
    </div>
  )
}

function NavRow({ className, icon: Glyph, label, shortcut, selected, onClick, title }: { className: string; icon: typeof I.Calendar; label: string; shortcut: string; selected: boolean; onClick: () => void; title: string }) {
  return (
    <button type="button" className={`ah-nav-row ${className}`} data-selected={selected || undefined} aria-current={selected ? 'page' : undefined} onClick={onClick} title={title}>
      <Glyph size={14} className="ah-nav-icon" />
      <span className="ah-grow">{label}</span>
      <span className="ah-shortcut">{shortcut}</span>
    </button>
  )
}

/** A row of the tree: the chevron opens it, the text goes there. */
function TreeRow({
  open,
  onToggle,
  onClick,
  icon,
  title,
  line,
  meta,
  selected,
  live,
  color,
  tag,
  depth = 0,
}: {
  open?: boolean
  onToggle?: () => void
  onClick: () => void
  icon?: React.ReactNode
  title: string
  line?: string
  meta?: string
  selected?: boolean
  live?: LiveState | undefined
  /** The project's identity color, for the selected-row rule. */
  color?: string
  /** Identity key whose letter tag shows before the name. */
  tag?: string
  depth?: number
}) {
  return (
    <div className="ah-tree-row" data-selected={selected || undefined} data-depth={depth} style={color ? { ['--ah-project' as string]: color } : undefined}>
      {onToggle ? (
        <button type="button" className="ah-tree-chevron" aria-expanded={open} aria-label={open ? `Close ${title}` : `Open ${title}`} onClick={onToggle}>
          <I.ChevronRight size={12} />
        </button>
      ) : (
        <span className="ah-tree-chevron" aria-hidden />
      )}
      <button type="button" className="ah-tree-main" onClick={onClick} title={line ? `${title} — ${line}` : title}>
        <span className="ah-tree-title">
          {icon}
          {tag && <ProjectCode project={tag} />}
          {live && <LiveDot state={live} />}
          <span className="ah-ellipsis ah-grow">{title}</span>
          {meta && <span className="ah-tree-meta">{meta}</span>}
        </span>
        {line && <span className="ah-tree-line">{line}</span>}
      </button>
    </div>
  )
}

function GroupRow({ group, open, selectedPath, onAppearance }: { group: WorkspaceGroup; open: boolean; selectedPath: string | null; onAppearance: (key: string) => void }) {
  const today = todayKey()
  const active = group.projects.filter((p) => p.sessions.length > 0).sort((a, b) => b.lastActivity.localeCompare(a.lastActivity))
  const expanded = useApp(s => s.expanded)
  const activeOnly = useApp(s => s.expanded.has('activeOnly'))
  const quiet = group.projects.filter((p) => p.sessions.length === 0 && !expanded.has('pin:' + p.path))
  const activeToday = active.filter((p) => p.sessions.some((s) => s.days[today])).length
  const quietOpen = useApp((s) => s.expanded.has('quiet:' + group.root))
  const toggle = () => toggleExpanded('group:' + group.root)
  return (
    <>
      <TreeRow
        open={open}
        onToggle={toggle}
        onClick={toggle}
        icon={<I.Folder size={13} className="ah-nav-icon" />}
        title={group.name}
        line={[activeToday ? `${activeToday} active today` : null, plural(group.projects.length, 'project', 'projects')].filter(Boolean).join(' · ')}
      />
      {open && (
        <div className="ah-side-children">
          {active.filter(p => !expanded.has('pin:' + p.path) && (!activeOnly || p.sessions.some(s => s.days[today]))).map((project) => (
            <FolderRow key={project.path} project={project} selected={selectedPath === project.path} onAppearance={onAppearance} />
          ))}
          {activeOnly && !activeToday && <span className="ah-side-empty">No sessions today</span>}
          {!activeOnly && quiet.length > 0 && (
            <button type="button" className="ah-side-more" onClick={() => toggleExpanded('quiet:' + group.root)}>
              {quietOpen ? 'Hide' : 'Show'} {plural(quiet.length, 'folder', 'folders')} without sessions
            </button>
          )}
          {!activeOnly && quietOpen && quiet.map((project) => <FolderRow key={project.path} project={project} selected={selectedPath === project.path} onAppearance={onAppearance} />)}
        </div>
      )}
    </>
  )
}

function FolderRow({ project, selected, onAppearance }: { project: FolderProject; selected: boolean; onAppearance: (key: string) => void }) {
  const open = useApp((s) => s.expanded.has('project:' + project.path))
  const pinned = useApp(s => s.expanded.has('pin:' + project.path))
  const key = identityKey(project)
  const name = useApp((s) => displayName(s, key))
  const color = useApp((s) => colorOf(s, key))
  const route = useApp((s) => s.route)
  const last = project.sessions[0]
  const workspace = useApp((s) => s.workspace)
  const states = project.sessions.map((s) => liveState(workspace, s))
  const running: LiveState | undefined = states.includes('working') ? 'working' : states.includes('waiting') ? 'waiting' : undefined
  const openSession = route.name === 'folder' && route.path === project.path ? route.session : undefined
  return (
    <>
      <ContextMenu
        label={`${name} options`}
        menuWidth={220}
        items={[
          { label: pinned ? 'Unpin project' : 'Pin project', onClick: () => toggleExpanded('pin:' + project.path) },
          { label: 'Name and color…', icon: <Icon icon={I.Palette} size="sm" />, onClick: () => onAppearance(key) },
          { label: 'Open folder', icon: <Icon icon={I.FolderOpen} size="sm" />, onClick: () => void window.hub.showInFolder(project.path) },
        ]}
      >
      <TreeRow
        depth={1}
        open={open}
        onToggle={project.sessions.length ? () => toggleExpanded('project:' + project.path) : undefined}
        onClick={() => openFolder(project.path)}
        selected={selected && !openSession}
        live={running}
        color={color}
        tag={key}
        title={name}
        line={last ? open ? plural(project.sessions.length, 'session', 'sessions') : last.title : 'no sessions'}
        meta={last ? shortRelative(last.ended) : undefined}
      />
      </ContextMenu>
      {open && (
        <div className="ah-side-children" data-depth={2} style={{ ['--ah-project' as string]: color }}>
          {project.sessions.slice(0, 3).map((session, i) => (
            <TreeRow
              key={session.file}
              depth={2}
              onClick={() => openFolder(project.path, session.file)}
              selected={openSession === session.file}
              live={states[i]}
              title={session.title}
              line={session.description || undefined}
              meta={states[i] ? LIVE_LABEL[states[i]] : shortRelative(session.ended)}
            />
          ))}
          {project.sessions.length > 3 && (
            <button type="button" className="ah-side-more" onClick={() => openFolder(project.path)}>
              All {project.sessions.length} sessions
            </button>
          )}
        </div>
      )}
    </>
  )
}

/** "4 min ago" → "4m", "2 h ago" → "2h", "3 days ago" → "3d". */
function shortRelative(iso: string): string {
  return relative(iso)
    .replace(/^just now$/, 'now')
    .replace(/ min ago$/, 'm')
    .replace(/ h ago$/, 'h')
    .replace(/^yesterday$/, '1d')
    .replace(/ days ago$/, 'd')
}

function HubProjectRow({ project, selected, active, onAppearance }: { project: Project; selected: boolean; active: boolean; onAppearance: (project: string) => void }) {
  const name = useApp((s) => displayName(s, project.name))
  const color = useApp((s) => colorOf(s, project.name))
  return (
    <ContextMenu
      label={`${name} options`}
      menuWidth={240}
      items={[
        { label: 'Name and color…', icon: <Icon icon={I.Palette} size="sm" />, onClick: () => onAppearance(project.name) },
        { type: 'divider' },
        active
          ? { label: 'Stop being the active project', icon: <Icon icon={I.Star} size="sm" />, onClick: () => void activate(null) }
          : { label: 'Make active project', icon: <Icon icon={I.Star} size="sm" />, onClick: () => void activate(project.name) },
        { label: 'Open folder', icon: <Icon icon={I.FolderOpen} size="sm" />, onClick: () => void window.hub.showInFolder(project.path) },
      ]}
    >
      <button
        type="button"
        className="ah-project-row ah-hub-row"
        data-selected={selected || undefined}
        style={{ ['--ah-project' as string]: color }}
        onClick={() => navigate({ name: 'project', project: project.name })}
      >
        <ProjectCode project={project.name} />
        <span className="ah-project-name">{name}</span>
        {active && <I.Star size={11} fill="currentColor" aria-label="Active hub project" />}
      </button>
    </ContextMenu>
  )
}
