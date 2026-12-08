import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'
import { Theme } from '@astryxdesign/core/theme'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useMemo, useState } from 'react'
import { dayBars } from '../domain/bars'
import { dueLabel, greeting, plural, todayKey } from '../domain/format'
import { buildNeeds, type Need } from '../domain/needs'
import {
  contextOf,
  explanationPage,
  leadsWithSummary,
  whyMissing,
} from '../domain/records'
import { useDecide } from '../state/hooks'
import {
  colorOf,
  dismissWelcome,
  displayName,
  goHome,
  navigate,
  openLocation,
  setHomeProject,
  useApp,
  type HomeTab,
} from '../state/store'
import { acceptTheme } from '../theme'
import { Inline } from '../components/Inline'
import * as I from '../components/icons'
import { GhostSessionRow } from '../components/SessionStory'
import { StatusBars, StatusBarsLegend } from '../components/StatusBars'
import {
  DecisionBadges,
  DecisionSummary,
  ExpiredBadge,
  ExplanationButton,
  GlobalId,
  KIND_COLOR,
  KeyHint,
  KindMarker,
  ProjectCode,
  ProjectLabel,
  SectionTitle,
  StateBadge,
} from '../components/Primitives'
import { OverviewView } from './OverviewView'
import { TodayView } from './TodayView'

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(prefersReducedMotion() ? value : 0)
  useEffect(() => {
    if (prefersReducedMotion() || shown === value) return setShown(value)
    const from = shown
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700)
      setShown(Math.round(from + (value - from) * (1 - (1 - t) ** 3)))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return <span className="ah-count-up">{shown}</span>
}

export function HomeView({ tab }: { tab: HomeTab }) {
  const todayOnly = useApp((s) => s.todayOnly)
  return todayOnly ? <TodayView /> : <EverythingView tab={tab} />
}

function EverythingView({ tab }: { tab: HomeTab }) {
  const snapshot = useApp((s) => s.snapshot)!
  const optimistic = useApp((s) => s.optimistic)
  const homeProject = useApp((s) => s.homeProject)
  const welcomed = useApp((s) => s.welcomed)
  const appearances = useApp((s) => s.appearances)
  const { decide } = useDecide()
  const today = todayKey()
  const needs = useMemo(() => buildNeeds(snapshot, optimistic, homeProject, today), [snapshot, optimistic, homeProject, today])
  const [focused, setFocused] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)

  const featured = needs.filter((n) => n.isProposal || n.urgency <= 1)
  const rest = needs.filter((n) => !featured.includes(n))

  const advance = (need: Need) => {
    const index = needs.findIndex((n) => n.gid === need.gid)
    const next = needs[index + 1] ?? needs[index - 1]
    setFocused(next?.gid ?? null)
  }
  const accept = (need: Need) => {
    advance(need)
    void decide(need.gid, 'accepted', 'approved')
  }
  const leavePending = (need: Need) => {
    advance(need)
    void decide(need.gid, 'pending', 'postponed')
  }
  const open = (need: Need) => openLocation({ project: need.project, itemId: need.pending.id })

  useEffect(() => {
    if (tab !== 'needs') return
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || needs.length === 0) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"], [role="menu"]')) return
      const index = focused ? needs.findIndex((n) => n.gid === focused) : -1
      const move = (delta: number) => {
        const next = index < 0 ? (delta > 0 ? 0 : needs.length - 1) : Math.min(Math.max(index + delta, 0), needs.length - 1)
        setFocused(needs[next]!.gid)
        event.preventDefault()
      }
      if (event.key === 'ArrowDown') return move(1)
      if (event.key === 'ArrowUp') return move(-1)
      const current = index >= 0 ? needs[index] : undefined
      if (event.key === 'Enter') {
        // A focused button or link handles its own Enter (the Today button, a sidebar entry).
        if (target?.closest('button, a, [role="button"]')) return
        if (!current) return move(1)
        open(current)
        event.preventDefault()
      } else if (current?.isProposal && event.key.toLowerCase() === 'a') {
        accept(current)
        event.preventDefault()
      } else if (current?.isProposal && event.key.toLowerCase() === 'p') {
        leavePending(current)
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab, needs, focused])

  useEffect(() => {
    if (focused) document.querySelector(`[data-need="${CSS.escape(focused)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focused])

  const items = snapshot.projects.flatMap((p) => p.items).filter((i) => i.date === today)
  const records = items.filter((i) => i.kind !== 'session' && i.kind !== 'viz').length
  const sessions = items.filter((i) => i.kind === 'session').length
  const summary =
    plural(snapshot.projects.length, 'project followed', 'projects followed') +
    (items.length === 0 ? '. No records yet today.' : `. Today: ${plural(records, 'record', 'records')} and ${plural(sessions, 'session', 'sessions')}.`)

  const ghosts = snapshot.projects
    .flatMap((p) => p.unloggedSessions.map((session) => ({ project: p.name, session })))
    .filter((g) => !homeProject || g.project === homeProject)
    .sort((a, b) => b.session.started.localeCompare(a.session.started))

  const projects = snapshot.projects
    .filter((p) => !homeProject || p.name === homeProject)
    .sort((a, b) => (appearances[a.name]?.number ?? 0) - (appearances[b.name]?.number ?? 0))

  const tabs = (
    <HStack gap={2} align="center" className="ah-tabs">
      <TabList value={tab} onChange={(v) => goHome(homeProject, v as HomeTab)} size="md">
        <Tab value="needs" label="Needs you" endContent={needs.length > 0 ? <Badge variant="neutral" label={String(needs.length)} /> : undefined} />
        <Tab value="overview" label="Overview" />
      </TabList>
      <span className="ah-grow" />
      {homeProject && <ProjectFilterChip project={homeProject} />}
    </HStack>
  )

  if (tab === 'overview') {
    return (
      <div className="ah-scroll">
        <VStack gap={0} className="ah-column">
          <div className="ah-pt-6">{tabs}</div>
          <OverviewView />
        </VStack>
      </div>
    )
  }

  return (
    <div className="ah-scroll">
      <VStack gap={0} className="ah-column ah-pb-11">
        <VStack gap={3} className="ah-hero">
          <Heading level={1} className="ah-greeting">
            {greeting(snapshot.owner)}
          </Heading>
          <HStack gap={3} className="ah-baseline">
            {needs.length > 0 ? (
              <>
                <CountUp value={needs.length} />
                <Text size="2xl" weight="medium">
                  {needs.length === 1 ? 'thing is waiting for you' : 'things are waiting for you'}
                </Text>
              </>
            ) : (
              <HStack gap={1.5} align="center" className="ah-all-good">
                <Icon icon={I.CheckCircle2} size="lg" color="inherit" />
                <Text size="2xl" weight="semibold" color="inherit">
                  All caught up
                </Text>
              </HStack>
            )}
          </HStack>
          <Text size="base" color="secondary">
            {summary}
          </Text>
        </VStack>

        {!welcomed && (
          <HStack gap={4} align="center" className="ah-welcome-banner ah-enter">
            <Icon icon={I.Sparkles} size="md" color="accent" />
            <VStack gap={0.5} className="ah-grow">
              <Text size="base" weight="bold">
                New here?
              </Text>
              <Text size="sm" className="ah-soft">
                Decide with one click. Read each session as a story. Comment on anything and the agent answers.
              </Text>
            </VStack>
            <Button variant="primary" label="Got it" onClick={dismissWelcome} />
          </HStack>
        )}

        <div className="ah-pt-6">{tabs}</div>

        {needs.length === 0 ? (
          <VStack gap={3} align="center" className="ah-all-clear ah-enter">
            <span className="ah-ping-wrap">
              <span className="ah-ping" />
              <span className="ah-all-clear-check">
                <I.Check size={30} strokeWidth={3.2} />
              </span>
            </span>
            <Text size="xl" weight="semibold">
              Nothing is waiting for you
            </Text>
            <Text size="base" color="secondary" justify="center" className="ah-empty-text">
              When an agent proposes a decision or has a question only you can answer, it shows up here, at the top.
            </Text>
          </VStack>
        ) : (
          <>
            <VStack gap={3} className="ah-pt-4">
              {featured.map((need, index) => (
                <NeedCard
                  key={need.gid}
                  need={need}
                  index={index}
                  focused={focused === need.gid}
                  onFocus={() => setFocused(need.gid)}
                  onOpen={() => open(need)}
                  onAccept={() => accept(need)}
                  onPending={() => leavePending(need)}
                />
              ))}
            </VStack>
            {rest.length > 0 && (
              <>
                <SectionTitle title="Questions and needs" subtitle={`${rest.length} wait for an answer from you. Open one to reply.`} />
                <VStack gap={1.5} className="ah-pt-2">
                  {(showAll ? rest : rest.slice(0, 6)).map((need) => (
                    <NeedRow key={need.gid} need={need} focused={focused === need.gid} onFocus={() => setFocused(need.gid)} onOpen={() => open(need)} />
                  ))}
                  {rest.length > 6 && (
                    <Button variant="ghost" size="sm" label={showAll ? 'Show fewer' : `Show the other ${rest.length - 6}`} onClick={() => setShowAll((v) => !v)} />
                  )}
                </VStack>
              </>
            )}
          </>
        )}

        {ghosts.length > 0 && (
          <>
            <SectionTitle title="Unlogged sessions" subtitle="The agent worked but left no conversation log." />
            <VStack gap={2} className="ah-pt-2">
              {ghosts.slice(0, 5).map((g) => (
                <GhostSessionRow key={g.session.session} session={g.session} project={g.project} showProject />
              ))}
              {ghosts.length > 5 && (
                <Text size="sm" color="secondary">
                  and {ghosts.length - 5} more in the projects
                </Text>
              )}
            </VStack>
          </>
        )}

        <SectionTitle title="Project activity" subtitle="Each bar is a day, over the last 30." />
        <StatusBarsLegend />
        <VStack gap={2} className="ah-pt-2">
          {projects.map((project, index) => (
            <ProjectPulse key={project.name} projectName={project.name} index={index} today={today} waiting={snapshot.needsYou.filter((p) => p.project === project.name).length} />
          ))}
        </VStack>

        {snapshot.health.length > 0 && (
          <div className="ah-pt-7">
            <Collapsible defaultIsOpen={false} chevronPosition="start" trigger={<Text size="base" weight="semibold">Hub health ({snapshot.health.length})</Text>}>
              <VStack gap={2} className="ah-pt-2">
                {snapshot.health.map((issue, i) => (
                  <HStack key={i} gap={2} align="start">
                    <Icon icon={issue.severity === 'error' ? I.XCircle : I.AlertTriangle} size="sm" color={issue.severity === 'error' ? 'error' : 'secondary'} />
                    <Text size="sm" className="ah-grow">
                      {issue.message}
                    </Text>
                    <Text size="xsm" color="secondary">
                      {issue.project}
                    </Text>
                  </HStack>
                ))}
              </VStack>
            </Collapsible>
          </div>
        )}

        <HStack gap={4} align="center" className="ah-footer-hints">
          <KeyHint keys="↑ ↓" label="navigate" />
          <KeyHint keys="A" label="approve" />
          <KeyHint keys="P" label="postpone" />
          <KeyHint keys="↩" label="open" />
          <KeyHint keys="T" label="today" />
          <KeyHint keys={navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K'} label="search" />
        </HStack>
      </VStack>
    </div>
  )
}

function ProjectFilterChip({ project }: { project: string }) {
  const name = useApp((s) => displayName(s, project))
  const color = useApp((s) => colorOf(s, project))
  return (
    <button type="button" className="ah-filter-chip" style={{ ['--ah-project' as string]: color }} onClick={() => setHomeProject(null)} title="Show all projects">
      {name}
      <I.XCircle size={14} />
    </button>
  )
}

function NeedCard({
  need,
  index,
  focused,
  onFocus,
  onOpen,
  onAccept,
  onPending,
}: {
  need: Need
  index: number
  focused: boolean
  onFocus: () => void
  onOpen: () => void
  onAccept: () => void
  onPending: () => void
}) {
  const snapshot = useApp((s) => s.snapshot)!
  const today = todayKey()
  const { item, pending } = need
  const project = snapshot.projects.find((p) => p.name === need.project)
  const sensitive = item?.sensitive === true
  const due = dueLabel(pending.expires || item?.explain.expires || '', today)
  const expired = item?.expired === true || pending.expired || due?.overdue === true
  const overdue = pending.overdue || item?.overdue === true
  const deadline = pending.deadline || item?.explain.deadline || ''
  const demoted = item ? leadsWithSummary(item) && !sensitive : false
  const page = item && project ? explanationPage(project, item) : undefined
  const context = item ? contextOf(item) : ''
  const decision = item?.kind === 'decision' ? (item.fields['decision'] ?? '') : ''
  const assumption = pending.assumption
  const fallback = pending.fallback || item?.explain.fallback || ''
  const line = (label: string, text: string) => (
    <Text size="base" className="ah-soft ah-clamp-3" key={label}>
      <strong>{label}: </strong>
      <Inline>{text}</Inline>
    </Text>
  )
  return (
    <div className="ah-enter" style={{ ['--i' as string]: Math.min(index, 8) }} data-need={need.gid} onClick={onFocus}>
      <Card padding={5} className="ah-card ah-card-bar" style={{ ['--ah-bar' as string]: `var(--color-border-${KIND_COLOR[pending.kind]})` }} data-focused={focused || undefined}>
        <VStack gap={3}>
          <HStack gap={3} align="center">
            <KindMarker kind={pending.kind} size={28} />
            <GlobalId gid={need.gid} kind={pending.kind} size="sm" />
            {need.state && (need.isProposal || need.state !== 'pending') && <StateBadge state={need.state} />}
            {expired ? <ExpiredBadge /> : overdue ? <ExpiredBadge text="Overdue" /> : null}
            <span className="ah-grow" />
            <ProjectLabel project={need.project} />
          </HStack>
          {item && !sensitive && item.kind === 'decision' && (
            <HStack gap={2} wrap="wrap">
              <DecisionBadges item={item} />
            </HStack>
          )}
          <Text as="h3" size={demoted ? 'base' : 'xl'} weight="semibold" className={demoted ? 'ah-soft' : undefined}>
            <Inline>{pending.title}</Inline>
          </Text>
          {item && !sensitive && <DecisionSummary item={item} size="2xl" />}
          <VStack gap={1.5}>
            {sensitive ? (
              <HStack gap={1.5} align="center">
                <Icon icon={I.Lock} size="sm" color="secondary" />
                <Text size="base" color="secondary">
                  Sensitive content. Open the record and click Show.
                </Text>
              </HStack>
            ) : (
              <>
                {context && line('Context', context)}
                {decision && line('How', decision)}
                {item && whyMissing(item) ? (
                  <HStack gap={1.5} align="center" className="ah-warning">
                    <Icon icon={I.AlertTriangle} size="sm" color="inherit" />
                    <Text size="sm" color="inherit">
                      why not recorded
                    </Text>
                  </HStack>
                ) : (
                  item?.explain.why && line('Why', item.explain.why)
                )}
                {assumption && line('The agent assumed', assumption)}
                {fallback && line("If you don't answer", fallback)}
              </>
            )}
            {due ? (
              <HStack gap={1.5} align="center" className={due.overdue ? 'ah-expired' : 'ah-soft'}>
                <Icon icon={I.Calendar} size="sm" color="inherit" />
                <Text size="sm" weight="semibold" color="inherit">
                  {deadline ? `Deadline ${deadline} · ${due.text}` : due.text}
                </Text>
              </HStack>
            ) : (
              deadline && (
                <HStack gap={1.5} align="center" className="ah-soft">
                  <Icon icon={I.Calendar} size="sm" color="inherit" />
                  <Text size="sm" weight="semibold" color="inherit">
                    Deadline: {deadline}
                  </Text>
                </HStack>
              )
            )}
          </VStack>
          <HStack gap={3} align="center" wrap="wrap" className="ah-card-actions">
            {page && <ExplanationButton onClick={() => openLocation({ project: need.project, itemId: page.id })} />}
            {need.isProposal ? (
              <>
                <Theme theme={acceptTheme()}>
                  <Button variant="primary" label="Approve" icon={<Icon icon={I.Check} size="sm" />} onClick={onAccept} />
                </Theme>
                <Button label="Postpone" icon={<Icon icon={I.Hourglass} size="sm" />} onClick={onPending} />
                <Button variant="ghost" label="Details" onClick={onOpen} />
              </>
            ) : (
              <Button
                variant="primary"
                label={pending.kind === 'question' ? 'Open and answer' : 'Open'}
                icon={<Icon icon={I.ArrowRight} size="sm" />}
                onClick={onOpen}
              />
            )}
            <span className="ah-grow" />
            {focused && need.isProposal && (
              <HStack gap={2}>
                <KeyHint keys="A" />
                <KeyHint keys="P" />
                <KeyHint keys="↩" />
              </HStack>
            )}
          </HStack>
        </VStack>
      </Card>
    </div>
  )
}

function NeedRow({ need, focused, onFocus, onOpen }: { need: Need; focused: boolean; onFocus: () => void; onOpen: () => void }) {
  const name = useApp((s) => displayName(s, need.project))
  const { pending, item } = need
  return (
    <button
      type="button"
      className="ah-need-row"
      data-need={need.gid}
      data-focused={focused || undefined}
      onClick={() => {
        onFocus()
        onOpen()
      }}
    >
      <KindMarker kind={pending.kind} size={28} />
      <VStack gap={0.5} className="ah-grow ah-min0 ah-start">
        <HStack gap={2} align="center">
          <GlobalId gid={need.gid} kind={pending.kind} size="xsm" />
          {(pending.expired || item?.expired) && <ExpiredBadge />}
          <span className="ah-grow" />
          <Text size="sm" color="secondary">
            {name}
          </Text>
        </HStack>
        <Text size="base" weight="semibold" className="ah-clamp-2">
          <Inline>{pending.title}</Inline>
        </Text>
        {!item?.sensitive && pending.assumption && (
          <Text size="sm" className="ah-soft ah-clamp-1">
            <Inline>{`The agent assumed: ${pending.assumption}`}</Inline>
          </Text>
        )}
      </VStack>
      <I.ChevronRight size={14} className="ah-chevron" />
    </button>
  )
}

function ProjectPulse({ projectName, index, today, waiting }: { projectName: string; index: number; today: string; waiting: number }) {
  const project = useApp((s) => s.snapshot?.projects.find((p) => p.name === projectName))!
  const name = useApp((s) => displayName(s, projectName))
  const bars = useMemo(() => dayBars(project), [project])
  const next = project.now['next step'] ?? ''
  const subtitle =
    waiting > 0
      ? plural(waiting, 'item waits for you', 'items wait for you')
      : next && next !== '(fill in)' && next !== '(preencher)'
        ? next
        : plural(project.items.length, 'record', 'records')
  return (
    <div className="ah-enter ah-pulse" style={{ ['--i' as string]: Math.min(index, 8), zIndex: 10 - index }}>
      <Card padding={4} className="ah-card">
        <HStack gap={4} align="center">
          <button type="button" className="ah-pulse-name" onClick={() => navigate({ name: 'project', project: projectName })}>
            <HStack gap={2} align="center">
              <ProjectCode project={projectName} />
              <Text size="lg" weight="semibold" maxLines={1}>
                {name}
              </Text>
            </HStack>
            <Text size="sm" color="secondary" maxLines={1}>
              {subtitle}
            </Text>
          </button>
          <div className="ah-grow ah-min0">
            <StatusBars bars={bars} height={32} today={today} />
          </div>
          <I.ChevronRight size={14} className="ah-chevron" />
        </HStack>
      </Card>
    </div>
  )
}

