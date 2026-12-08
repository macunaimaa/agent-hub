import { ContextMenu } from '@astryxdesign/core/ContextMenu'
import { Divider } from '@astryxdesign/core/Divider'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import type { Project } from '@shared/model'
import { allThreads, isUnread } from '../domain/threads'
import { formatDay, formatTime, todayKey } from '../domain/format'
import type { FeedUpdate } from '../state/feed'
import {
  activate,
  colorOf,
  displayName,
  navigate,
  openLocation,
  projectTag,
  reload,
  showNeeds,
  showToday,
  useApp,
} from '../state/store'
import { Inline } from './Inline'
import * as I from './icons'
import { ProjectCode } from './Primitives'

export function Sidebar({ onAppearance, onSearch }: { onAppearance: (project: string) => void; onSearch: () => void }) {
  const snapshot = useApp((s) => s.snapshot)
  const route = useApp((s) => s.route)
  const appearances = useApp((s) => s.appearances)
  const feed = useApp((s) => s.feed)
  const loading = useApp((s) => s.loading)
  const error = useApp((s) => s.error)
  const readMarks = useApp((s) => s.readMarks)
  const todayOnly = useApp((s) => s.todayOnly)
  const needs = snapshot?.needsYou.length ?? 0
  const mod = navigator.platform.includes('Mac') ? '⌘' : 'Ctrl '
  const projects = [...(snapshot?.projects ?? [])].sort((a, b) => (appearances[a.name]?.number ?? 0) - (appearances[b.name]?.number ?? 0))
  const inHome = route.name === 'home'
  const unread = snapshot ? allThreads(snapshot).filter(({ thread }) => isUnread(thread, readMarks)).length : 0

  return (
    <VStack className="ah-sidebar" gap={0}>
      <nav aria-label="Home" className="ah-home-nav">
        <button
          type="button"
          className="ah-needs-entry ah-today-entry"
          data-selected={(inHome && todayOnly) || undefined}
          aria-current={inHome && todayOnly ? 'page' : undefined}
          onClick={showToday}
        >
          <span className="ah-needs-icon">
            <I.Calendar size={15} strokeWidth={2.4} />
          </span>
          <VStack gap={0} className="ah-needs-text">
            <Text size="base" weight="bold">
              Today
            </Text>
            <Text size="xsm" color="secondary">
              Decided and done today
            </Text>
          </VStack>
          <span className="ah-shortcut">{mod}1</span>
        </button>
        <button
          type="button"
          className="ah-needs-entry"
          data-selected={(inHome && !todayOnly) || undefined}
          aria-current={inHome && !todayOnly ? 'page' : undefined}
          data-clear={needs === 0 || undefined}
          onClick={showNeeds}
          aria-label={`Needs you, ${needs}`}
        >
          <span className="ah-needs-icon">{needs > 0 ? <I.Hand size={15} strokeWidth={2.6} /> : <I.Check size={16} strokeWidth={3} />}</span>
          <VStack gap={0} className="ah-needs-text">
            <Text size="base" weight="bold">
              Needs you
            </Text>
            <Text size="xsm" color="secondary">
              {needs > 0 ? 'Waiting for your answer' : 'All caught up'}
            </Text>
          </VStack>
          {needs > 0 && <span className="ah-count">{needs}</span>}
          <span className="ah-shortcut">{mod}2</span>
        </button>
      </nav>

      <HStack gap={2} align="center" className="ah-projects-header">
        <img src="./icon.png" alt="" width={26} height={26} className="ah-app-icon" />
        <Text as="h2" size="xl" weight="semibold" className="ah-serif ah-grow">
          Projects
        </Text>
        <IconButton variant="ghost" size="sm" label="Search the hub" tooltip="Search the hub" icon={<Icon icon={I.Search} size="sm" />} onClick={onSearch} />
        {route.name !== 'home' && route.name !== 'conversations' && (
          <IconButton
            variant="ghost"
            size="sm"
            label="Name and color of the selected project"
            tooltip="Name and color of the selected project"
            icon={<Icon icon={I.Palette} size="sm" />}
            onClick={() => onAppearance(route.project)}
          />
        )}
      </HStack>

      <ScrollableArea label="Projects" axis="block" paddingInline={2} className="ah-projects-scroll">
        <VStack gap={0.5}>
          {projects.map((project) => (
            <ProjectRow
              key={project.name}
              project={project}
              selected={!inHome && route.name !== 'conversations' && route.project === project.name}
              active={snapshot?.active === project.name}
              onAppearance={onAppearance}
            />
          ))}
        </VStack>
      </ScrollableArea>

      <Divider />
      <HStack gap={1.5} align="center" className="ah-activity-header">
        <Text as="h2" size="base" weight="bold" className="ah-grow">
          All activity
        </Text>
        <StatusDot variant={error ? 'error' : 'success'} label={error ? 'Sync failed' : 'Live'} />
        <Text size="xsm" color="secondary">
          {error ? 'Update failed' : 'Live'}
        </Text>
        <IconButton
          variant="ghost"
          size="sm"
          label="Reload projects"
          tooltip="Reload projects"
          isLoading={loading}
          icon={<Icon icon={I.RefreshCw} size="sm" />}
          onClick={() => void reload()}
        />
      </HStack>
      <ScrollableArea label="All activity" axis="block" paddingInline={2} className="ah-feed-scroll">
        {/* One Tab stop for the whole feed; arrow keys move inside it. */}
        <VStack gap={0} onKeyDown={moveInFeed}>
          {feed.map((update, index) => (
            <FeedRow key={update.key} update={update} tabbable={index === 0} />
          ))}
        </VStack>
      </ScrollableArea>
      <Divider />
      <button type="button" className="ah-utility" onClick={() => navigate({ name: 'conversations' })}>
        <I.MessagesSquare size={15} />
        <span className="ah-grow">Conversations</span>
        {unread > 0 && <span className="ah-utility-count">{unread}</span>}
      </button>
    </VStack>
  )
}

function ProjectRow({
  project,
  selected,
  active,
  onAppearance,
}: {
  project: Project
  selected: boolean
  active: boolean
  onAppearance: (project: string) => void
}) {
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
        {
          label: 'Open folder',
          icon: <Icon icon={I.FolderOpen} size="sm" />,
          onClick: () => void window.hub.showInFolder(project.path),
        },
      ]}
    >
      <button
        type="button"
        className="ah-project-row"
        data-selected={selected || undefined}
        style={{ ['--ah-project' as string]: color }}
        onClick={() => navigate({ name: 'project', project: project.name })}
      >
        {selected && <span className="ah-row-mark" />}
        <ProjectCode project={project.name} />
        <span className="ah-project-name">{name}</span>
        {active && <I.Star size={11} fill="currentColor" aria-label="Active hub project" />}
      </button>
    </ContextMenu>
  )
}

function moveInFeed(event: React.KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('.ah-feed-row')]
  const index = rows.indexOf(document.activeElement as HTMLElement)
  if (index < 0) return
  rows[Math.min(Math.max(index + (event.key === 'ArrowDown' ? 1 : -1), 0), rows.length - 1)]?.focus()
  event.preventDefault()
  event.stopPropagation()
}

function FeedRow({ update, tabbable }: { update: FeedUpdate; tabbable: boolean }) {
  const tag = useApp((s) => projectTag(s, update.project))
  const color = useApp((s) => colorOf(s, update.project))
  const today = todayKey()
  const stamp = update.observedAt
    ? formatTime(update.observedAt)
    : update.day === today
      ? update.time
      : [formatDay(update.day).split(' ').slice(0, 2).join(' '), update.time].filter(Boolean).join(' · ')
  return (
    <button type="button" className="ah-feed-row" tabIndex={tabbable ? 0 : -1} onClick={() => openLocation(update.location)} title={update.title}>
      <HStack gap={1} align="center">
        <span className="ah-feed-tag" style={{ ['--ah-project' as string]: color }}>
          {tag}
        </span>
        <span className="ah-grow" />
        <Text size="xsm" color="secondary" hasTabularNumbers>
          {stamp}
        </Text>
      </HStack>
      <Text size="sm" className="ah-clamp-2">
        <Inline>{update.title}</Inline>
      </Text>
    </button>
  )
}

