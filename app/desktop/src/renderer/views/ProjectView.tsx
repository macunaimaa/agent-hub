import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useMemo, useState } from 'react'
import type { Item, ItemKind, Project } from '@shared/model'
import {
  entryMatches,
  groupByDay,
  itemMatches,
  timelineEntries,
  type ActivityEntry,
  type Block,
  type Day,
} from '../domain/activity'
import { dayBars } from '../domain/bars'
import { outcomesFor, type Outcomes } from '../domain/outcomes'
import { dayHeader, plural, todayKey } from '../domain/format'
import { resolveRecord } from '../domain/location'
import {
  contextOf,
  effectiveState,
  isPlaceholder,
  KIND_LABEL,
  KIND_ORDER,
  leadsWithSummary,
  summaryMissing,
  whyMissing,
} from '../domain/records'
import { recordIds } from '../domain/turn'
import { threadsFor, isUnread } from '../domain/threads'
import { activate, colorOf, displayName, goHome, navigate, openLocation, useApp } from '../state/store'
import * as I from '../components/icons'
import { Inline } from '../components/Inline'
import { Outcome } from '../components/Outcome'
import { GhostSessionRow, SessionHeader } from '../components/SessionStory'
import { StatusBars, StatusBarsLegend } from '../components/StatusBars'
import {
  DecisionBadges,
  DecisionSummary,
  EmptyHint,
  ExpiredBadge,
  GapNote,
  GlobalId,
  KIND_COLOR,
  KindMarker,
  ProjectCode,
  RecordChip,
  StateBadge,
} from '../components/Primitives'

/** Project timeline: days, tasks and, in each, records and sessions told as a story. */
export function ProjectView({ project, selectedId, selectedTurn, onAppearance }: { project: Project; selectedId: string | undefined; selectedTurn: number | undefined; onAppearance: (project: string) => void }) {
  const name = useApp((s) => displayName(s, project.name))
  const active = useApp((s) => s.snapshot?.active === project.name)
  const waiting = useApp((s) => s.snapshot?.needsYou.filter((p) => p.project === project.name).length ?? 0)
  const [kind, setKind] = useState<ItemKind | null>(null)
  const [query, setQuery] = useState('')
  const today = todayKey()
  const todayOnly = useApp((s) => s.todayOnly)
  const outcomes = useMemo(() => outcomesFor(project), [project])
  const entries = useMemo(() => timelineEntries(project, outcomes, today, todayOnly), [project, outcomes, today, todayOnly])
  const bars = useMemo(() => dayBars(project), [project])
  const trimmed = query.trim()
  // A decision also matches through the results shown inside it, so "R-011" finds its block.
  const resultHit = (e: (typeof entries)[number]) =>
    e.item.kind === 'decision' && (outcomes.blocks.get(e.item.id)?.results.some((r) => itemMatches(r, trimmed)) ?? false)
  const filtered = entries.filter(
    (e) =>
      (kind === null || e.item.kind === kind || (kind === 'result' && e.item.kind === 'decision' && (outcomes.blocks.get(e.item.id)?.results.length ?? 0) > 0)) &&
      (trimmed === '' || entryMatches(e, trimmed) || resultHit(e)),
  )
  const ghosts = !todayOnly && (kind === null || kind === 'session') && trimmed === '' ? project.unloggedSessions : []
  const days = useMemo(() => groupByDay(filtered, ghosts), [filtered, ghosts])
  // Results inside decision blocks count too: the Results chip shows every result on screen.
  const shownItems = new Set(entries.flatMap((e) => [e.item, ...(e.item.kind === 'decision' ? (outcomes.blocks.get(e.item.id)?.results ?? []) : [])]))
  const counts = Map.groupBy(shownItems, (i) => i.kind)
  const total = [...counts.values()].reduce((n, list) => n + list.length, 0)
  const activeDays = bars.filter((b) => b.status !== 'none').length

  // Arrow keys walk the visible entries.
  const visible = days.flatMap((d) => d.groups.flatMap((g) => g.blocks.flatMap((b) => (b.kind === 'entry' ? [b.entry] : b.kind === 'session' ? b.entries : []))))
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      if ((event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]')) return
      if (visible.length === 0) return
      const index = visible.findIndex((e) => e.item.id === selectedId && (selectedTurn === undefined || e.turnIndex === selectedTurn))
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const next = visible[index < 0 ? (delta > 0 ? 0 : visible.length - 1) : Math.min(Math.max(index + delta, 0), visible.length - 1)]!
      openLocation({ project: project.name, itemId: next.item.id, ...(next.turnIndex === null ? {} : { turn: next.turnIndex }) })
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    if (selectedId) document.querySelector(`[data-entry="${CSS.escape(project.name + '/' + selectedId)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedId, project.name])

  return (
    <div className="ah-scroll">
      <VStack gap={0} className="ah-column ah-pb-12" key={project.name}>
        <HStack gap={3} align="center" className="ah-project-header">
          <ProjectCode project={project.name} />
          <Heading level={1} className="ah-project-title ah-grow">
            {name}
          </Heading>
          <HStack gap={2} align="center">
            <Button label="HTML files" icon={<Icon icon={I.Presentation} size="sm" />} onClick={() => navigate({ name: 'library', project: project.name })} />
            <Button label="Notes" icon={<Icon icon={I.MessageSquareText} size="sm" />} tooltip="General notes about the project" onClick={() => navigate({ name: 'project', project: project.name, notes: true })} />
            <DropdownMenu
              button={{ label: 'Project options', isIconOnly: true, icon: <Icon icon={I.MoreHorizontal} size="sm" /> }}
              hasChevron={false}
              placement="below"
              alignment="end"
              items={[
                { label: 'Name and color…', onClick: () => onAppearance(project.name) },
                { type: 'divider' },
                active
                  ? { label: 'Stop being the active project', onClick: () => void activate(null) }
                  : { label: 'Make active project', onClick: () => void activate(project.name) },
                { type: 'divider' },
                { label: 'Open folder', onClick: () => void window.hub.showInFolder(project.path) },
              ]}
            />
          </HStack>
        </HStack>

        <VStack gap={3} className="ah-pt-4">
          <HStack gap={2} className="ah-baseline">
            <Text size="base" weight="semibold">
              Activity
            </Text>
            <Text size="sm" color="secondary">
              {activeDays === 0 ? 'no day with records' : `${activeDays} of ${bars.length} days with records`}
            </Text>
          </HStack>
          <StatusBars bars={bars} height={30} today={today} />
          <StatusBarsLegend trailing={`last ${bars.length} days`} />
        </VStack>

        <NowCard project={project} waiting={waiting} />

        <VStack gap={3} className="ah-pt-7">
          <HStack gap={3} align="center">
            <Text as="h2" size="xl" weight="bold" className="ah-grow">
              {todayOnly ? 'Today' : 'Timeline'}
            </Text>
            {(entries.length > 0 || kind !== null || query !== '') && (
              <div className="ah-filter-input">
                <TextInput label="Filter" isLabelHidden placeholder="Filter" size="sm" value={query} onChange={setQuery} startIcon="search" hasClear />
              </div>
            )}
          </HStack>
          <HStack gap={2} wrap="wrap">
            <KindChip title="All" count={total} selected={kind === null} onClick={() => setKind(null)} />
            {KIND_ORDER.filter((k) => counts.has(k)).map((k) => (
              <KindChip key={k} kind={k} title={KIND_LABEL[k].plural} count={counts.get(k)!.length} selected={kind === k} onClick={() => setKind(kind === k ? null : k)} />
            ))}
          </HStack>
        </VStack>

        {days.length === 0 && (
          <EmptyHint
            glyph={trimmed || kind ? I.Search : I.Clock}
            title={trimmed || kind ? 'No results' : todayOnly ? 'Nothing decided or done today yet' : 'No activity recorded'}
            message={
              trimmed || kind
                ? 'Change the search or clear the filters.'
                : todayOnly
                  ? 'Decisions and results recorded today show up here. Turn off Today to see earlier days.'
                  : 'When an agent works on this project, what it did shows up here, day by day.'
            }
          >
            {(trimmed || kind) && <Button label="Clear filters" onClick={() => (setKind(null), setQuery(''))} />}
          </EmptyHint>
        )}
        {days.map((day) => (
          <DaySection key={day.id} day={day} project={project} outcomes={outcomes} today={today} query={trimmed} selectedId={selectedId} selectedTurn={selectedTurn} />
        ))}
      </VStack>
    </div>
  )
}

function KindChip({ kind, title, count, selected, onClick }: { kind?: ItemKind; title: string; count: number; selected: boolean; onClick: () => void }) {
  const color = kind ? KIND_COLOR[kind] : undefined
  return (
    <button
      type="button"
      className="ah-kind-chip"
      data-selected={selected || undefined}
      onClick={onClick}
      style={color ? { ['--ah-chip' as string]: `var(--color-text-${color})`, ['--ah-chip-bg' as string]: `var(--color-background-${color})`, ['--ah-chip-border' as string]: `var(--color-border-${color})` } : undefined}
    >
      <span>{title}</span>
      <span className="ah-chip-count">{count}</span>
    </button>
  )
}

function NowCard({ project, waiting }: { project: Project; waiting: number }) {
  const color = useApp((s) => colorOf(s, project.name))
  const [open, setOpen] = useState(false)
  const value = (key: string) => {
    const v = (project.now[key] ?? '').trim()
    return v && !isPlaceholder(v) ? v : ''
  }
  const next = value('next step')
  const blockerRaw = value('blocked by')
  const blocker = blockerRaw.toLowerCase() === 'nothing' || blockerRaw.toLowerCase() === 'nada' ? '' : blockerRaw
  if (!next && !blocker && waiting === 0 && !value('goal')) return null
  const line = (glyph: React.ComponentType<React.SVGProps<SVGSVGElement>>, label: string, text: string, danger = false) => (
    <HStack gap={2} align="start" className={danger ? 'ah-expired' : undefined}>
      <Icon icon={glyph} size="sm" color={danger ? 'inherit' : 'secondary'} />
      <Text size="base" color="inherit">
        <strong>{label}: </strong>
        <Inline>{text}</Inline>
      </Text>
    </HStack>
  )
  return (
    <div className="ah-pt-4">
      <Card padding={4} className="ah-card ah-card-bar" style={{ ['--ah-bar' as string]: color }}>
        <VStack gap={3}>
          {waiting > 0 && (
            <HStack>
              <Button variant="primary" label={`${plural(waiting, 'item waits', 'items wait')} for you in this project`} icon={<Icon icon={I.ArrowRight} size="sm" />} onClick={() => goHome(project.name)} />
            </HStack>
          )}
          {next && line(I.ArrowRight, 'Next step', next)}
          {blocker && line(I.Hand, 'Blocked by', blocker, true)}
          <Collapsible isOpen={open} onOpenChange={setOpen} defaultIsOpen={false} chevronPosition="start" trigger={<Text size="sm">See full state</Text>}>
            <VStack gap={3} className="ah-pt-2">
              {value('goal') && line(I.Target, 'Goal', value('goal'))}
              {value('left off') && line(I.PauseCircle, 'Left off', value('left off'))}
              {value('updated') && line(I.Clock, 'Updated', value('updated'))}
              <HStack>
                <Button variant="ghost" size="sm" label="Open NOW.md" onClick={() => void window.hub.openPath(`${project.path}/NOW.md`)} />
              </HStack>
            </VStack>
          </Collapsible>
        </VStack>
      </Card>
    </div>
  )
}

function DaySection({ day, project, outcomes, today, query, selectedId, selectedTurn }: { day: Day; project: Project; outcomes: Outcomes; today: string; query: string; selectedId: string | undefined; selectedTurn: number | undefined }) {
  const [head, ...rest] = dayHeader(day.id, today).split(' · ')
  return (
    <VStack gap={0}>
      <VStack gap={2} className="ah-day-head">
        <HStack gap={3} className="ah-baseline">
          <Text as="h3" size="2xl" weight="bold" className="ah-serif">
            {head}
          </Text>
          {rest[0] && (
            <Text size="base" color="secondary">
              {rest[0]}
            </Text>
          )}
          <span className="ah-grow" />
          <Text size="sm" color="secondary">
            {plural(day.count, 'item', 'items')}
          </Text>
        </HStack>
        <span className="ah-rule" />
      </VStack>
      {day.groups.map((group) => (
        <VStack key={group.id} gap={0}>
          {group.header && (
            <HStack gap={1.5} align="center" className="ah-context-head">
              <Icon icon={I.Tag} size="xsm" color="secondary" />
              <Text size="sm" weight="semibold" className="ah-soft">
                {group.header}
              </Text>
            </HStack>
          )}
          {group.blocks.map((block) => (
            <BlockRow key={blockKey(block)} block={block} project={project} outcomes={outcomes} today={today} query={query} selectedId={selectedId} selectedTurn={selectedTurn} />
          ))}
        </VStack>
      ))}
    </VStack>
  )
}

const blockKey = (b: Block): string => (b.kind === 'entry' ? b.entry.key : b.kind === 'session' ? 's/' + b.entries[0]!.key : 'g/' + b.ghost.session)

function BlockRow({ block, project, outcomes, today, query, selectedId, selectedTurn }: { block: Block; project: Project; outcomes: Outcomes; today: string; query: string; selectedId: string | undefined; selectedTurn: number | undefined }) {
  if (block.kind === 'ghost') {
    return (
      <div className="ah-row-gap">
        <GhostSessionRow session={block.ghost} project={project.name} />
      </div>
    )
  }
  if (block.kind === 'session') return <SessionCard entries={block.entries} project={project} selected={selectedId === block.entries[0]!.item.id} selectedTurn={selectedTurn} />
  return <ItemRow entry={block.entry} project={project} outcomes={outcomes} today={today} query={query} selected={selectedId === block.entry.item.id} />
}

function ItemRow({ entry, project, outcomes, today, query, selected }: { entry: ActivityEntry; project: Project; outcomes: Outcomes; today: string; query: string; selected: boolean }) {
  const { item } = entry
  const optimistic = useApp((s) => s.optimistic)
  const readMarks = useApp((s) => s.readMarks)
  const state = effectiveState(item, optimistic)
  const threads = threadsFor(project, item).filter((t) => t.state !== 'archived')
  const unread = threads.some((t) => isUnread(t, readMarks))
  const attention = unread || threads.some((t) => t.state === 'queued')
  const isRecord = !item.id.startsWith('S:') && !item.id.startsWith('V:')
  const readsSummary = leadsWithSummary(item) && !item.sensitive
  const struck = item.done === true || state === 'superseded'
  const decisionBlock = item.kind === 'decision' ? outcomes.blocks.get(item.id) : undefined
  return (
    <div className="ah-row-gap" data-entry={`${project.name}/${item.id}`}>
      <button
        type="button"
        className="ah-row"
        data-selected={selected || undefined}
        onClick={() => openLocation({ project: project.name, itemId: item.id })}
        onContextMenu={(e) => {
          e.preventDefault()
          void window.hub.openPath(item.path || `${project.path}/${item.file}`)
        }}
      >
        <KindMarker kind={item.kind} size={32} />
        <VStack gap={1} className="ah-grow ah-min0 ah-start">
          <HStack gap={2} align="center" wrap="wrap">
            {isRecord ? (
              <GlobalId gid={item.gid} kind={item.kind} size="sm" />
            ) : (
              <Text size="sm" weight="semibold" style={{ color: `var(--color-text-${KIND_COLOR[item.kind]})` }}>
                {KIND_LABEL[item.kind].chip}
              </Text>
            )}
            {state && <StateBadge state={state} />}
            {item.expired ? <ExpiredBadge /> : item.overdue ? <ExpiredBadge text="Overdue" /> : null}
            {!item.sensitive && <DecisionBadges item={item} />}
            <span className="ah-grow" />
            {threads.length > 0 && (
              <span className="ah-row-comments" data-attention={attention || undefined} title={attention ? 'Comment in the agent queue or unread reply' : 'Comments'}>
                {unread && <span className="ah-dot" />}
                <I.MessageCircle size={13} />
                {threads.length}
              </span>
            )}
            {entry.time && (
              <Text size="sm" color="secondary" className="ah-mono">
                {entry.time}
              </Text>
            )}
          </HStack>
          <Text
            size={readsSummary ? 'base' : 'lg'}
            weight="semibold"
            hasStrikethrough={struck}
            color={struck || readsSummary ? 'secondary' : 'primary'}
            maxLines={readsSummary ? 1 : 3}
          >
            <Inline>{entry.title}</Inline>
          </Text>
          <RowDetail item={item} />
        </VStack>
      </button>
      {decisionBlock && <Outcome project={project} block={decisionBlock} state={state} today={today} {...(query ? { highlight: (r: Item) => itemMatches(r, query) } : {})} />}
    </div>
  )
}

function RowDetail({ item }: { item: Item }) {
  if (item.sensitive) {
    return (
      <HStack gap={1.5} align="center">
        <Icon icon={I.Lock} size="sm" color="secondary" />
        <Text size="sm" color="secondary">
          Sensitive content. Open the record and click Show.
        </Text>
      </HStack>
    )
  }
  if (item.kind === 'decision' && (leadsWithSummary(item) || summaryMissing(item))) {
    const context = contextOf(item)
    return (
      <VStack gap={1}>
        <DecisionSummary item={item} size="lg" compact />
        {context && (
          <Text size="sm" className="ah-soft ah-clamp-2">
            <strong>Context: </strong>
            <Inline>{context}</Inline>
          </Text>
        )}
      </VStack>
    )
  }
  if (item.kind === 'decision' && whyMissing(item)) return <GapNote compact title="why not recorded" />
  const f = item.fields
  const first = (t: string) => t.split('\n').find((l) => l.trim())?.trim() ?? ''
  let detail = ''
  switch (item.kind) {
    case 'decision':
      detail = item.explain.why ? 'Why: ' + first(item.explain.why) : first(f['decision'] ?? f['context'] ?? '')
      break
    case 'result':
      detail = first(f['value'] ?? '')
      break
    case 'question':
      detail = first(item.answer) || first(f['if wrong'] ?? f['assumption'] ?? '')
      break
    case 'need':
      detail = [item.owner && `Owner: ${item.owner}`, f['blocks'] && `Blocks: ${f['blocks']}`].filter(Boolean).join(' · ')
      break
    case 'viz':
      detail = item.file
      break
    default:
      break
  }
  return detail ? (
    <Text size="base" className="ah-soft ah-clamp-2">
      <Inline>{detail}</Inline>
    </Text>
  ) : null
}

function SessionCard({ entries, project, selected, selectedTurn }: { entries: ActivityEntry[]; project: Project; selected: boolean; selectedTurn: number | undefined }) {
  const snapshot = useApp((s) => s.snapshot)!
  const first = entries[0]!
  const { item } = first
  const request = item.fields['request'] ?? ''
  const refs = [...new Set(entries.flatMap((e) => recordIds(e.turnIndex === null ? '' : (item.turns[e.turnIndex]?.text ?? ''))))]
  const VISIBLE = 4
  const open = (turn?: number) => openLocation({ project: project.name, itemId: item.id, ...(turn === undefined ? {} : { turn }) })
  return (
    <div className="ah-row-gap" data-entry={`${project.name}/${item.id}`}>
      <VStack gap={3} className="ah-session-card" data-selected={selected || undefined}>
        <button type="button" className="ah-card-head" onClick={() => open()}>
          <span className="ah-grow ah-start">
            <SessionHeader item={item} turnCount={entries.length} />
          </span>
          <I.ChevronRight size={14} className="ah-chevron" />
        </button>
        {request && (
          <HStack gap={2} align="start">
            <Icon icon={I.TextQuote} size="xsm" color="accent" />
            <Text size="base" weight="medium" className="ah-clamp-3">
              <Inline>{request}</Inline>
            </Text>
          </HStack>
        )}
        <VStack gap={0.5}>
          {entries.slice(0, VISIBLE).map((entry, index) => (
            <button key={entry.key} type="button" className="ah-step-line-btn" data-selected={selected && selectedTurn === entry.turnIndex ? '' : undefined} onClick={() => open(entry.turnIndex ?? 0)}>
              <span className="ah-step-mini">{index + 1}</span>
              <span className="ah-mono ah-step-time">{entry.time}</span>
              <Text size="base" className="ah-soft ah-clamp-2 ah-grow ah-start">
                <Inline>{entry.title}</Inline>
              </Text>
            </button>
          ))}
          {entries.length > VISIBLE && (
            <Button variant="ghost" size="sm" label={`See the other ${entries.length - VISIBLE} steps`} onClick={() => open()} />
          )}
        </VStack>
        {refs.length > 0 && (
          <HStack gap={2} align="center" wrap="wrap">
            <Text size="xsm" weight="bold" color="secondary">
              Records
            </Text>
            {refs.map((ref) => {
              const found = resolveRecord(snapshot, project, ref)
              return <RecordChip key={ref} kind={found?.item.kind ?? null} label={ref} enabled={found !== undefined} onClick={() => found && openLocation({ project: found.project.name, itemId: found.item.id })} />
            })}
          </HStack>
        )}
      </VStack>
    </div>
  )
}

