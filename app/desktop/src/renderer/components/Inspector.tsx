import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { Divider } from '@astryxdesign/core/Divider'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { Theme } from '@astryxdesign/core/theme'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useRef, useState } from 'react'
import type { Item, Project, RecordState } from '@shared/model'
import { dueLabel, fieldLabel, formatDay, todayKey } from '../domain/format'
import { findItem, type HubLocation } from '../domain/location'
import {
  contextOf,
  effectiveState,
  explanationPage,
  KIND_LABEL,
  leadsWithSummary,
  whyMissing,
} from '../domain/records'
import { recordIds } from '../domain/turn'
import { projectThreads, threadsFor } from '../domain/threads'
import { useDecide } from '../state/hooks'
import { answerQuestion, openLocation, useApp } from '../state/store'
import { acceptTheme } from '../theme'
import { Inline } from './Inline'
import { Outcome } from './Outcome'
import { Prose } from './Prose'
import { outcomesFor } from '../domain/outcomes'
import * as I from './icons'
import { SessionStory } from './SessionStory'
import { Composer, ThreadList } from './Threads'
import {
  DecisionBadges,
  DecisionSummary,
  ExpiredBadge,
  ExplanationButton,
  GapNote,
  GlobalId,
  KIND_COLOR,
  KindMarker,
  MetaChip,
  RecordChip,
  StateBadge,
} from './Primitives'
import { projectTag, colorOf } from '../state/store'

/** Right-hand panel: the selected record (or the project's notes) and its comments, with a fixed composer. */
export function Inspector({ project, itemId, turn, onClose }: { project: Project; itemId: string | undefined; turn: number | undefined; onClose?: () => void }) {
  const item = findItem(project, itemId)
  const threads = item ? threadsFor(project, item) : projectThreads(project)
  const scroller = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // Opening a record moves keyboard focus into the panel; closing it returns focus to the record's row or card.
  useEffect(() => {
    panel.current?.focus({ preventScroll: true })
  }, [project.name, itemId])
  const close = onClose
    ? () => {
        const entry = `${project.name}/${itemId ?? ''}`
        onClose()
        requestAnimationFrame(() =>
          document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entry)}"] button, [data-need="${CSS.escape(item?.gid ?? '')}"] button`)?.focus(),
        )
      }
    : undefined
  useEffect(() => {
    if (turn === undefined) return
    scroller.current?.querySelector(`[data-turn="${turn}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [turn, itemId])
  const target = item
    ? {
        type: item.kind === 'session' ? ('session' as const) : item.kind === 'viz' ? ('viz' as const) : ('item' as const),
        id: item.kind === 'session' || item.kind === 'viz' ? '' : item.id,
        file: item.kind === 'session' || item.kind === 'viz' ? item.file : '',
        exact: '',
        prefix: '',
        suffix: '',
      }
    : { type: 'project' as const, id: '', file: '', exact: '', prefix: '', suffix: '' }

  return (
    <VStack gap={0} className="ah-inspector" key={`${project.name}|${item?.id ?? ''}`} ref={panel} tabIndex={-1} aria-label={item ? `Details of ${item.gid}` : 'Project notes'}>
      {close && (
        <HStack hAlign="end" className="ah-inspector-close">
          <Button variant="ghost" size="sm" label="Back to the list" icon={<Icon icon={I.ArrowLeft} size="sm" />} onClick={close} />
        </HStack>
      )}
      <div className="ah-inspector-scroll" ref={scroller}>
        <VStack gap={4} className="ah-inspector-body">
          {item ? (
            <>
              <ItemHeader project={project} item={item} />
              {item.kind === 'question' && item.done !== true && <AnswerBox item={item} />}
              {item.kind !== 'viz' && <ItemFields project={project} item={item} turn={turn} />}
            </>
          ) : (
            <VStack gap={1}>
              <Text size="xsm" color="secondary">
                {project.name}
              </Text>
              <Text as="h2" size="xl" weight="bold">
                Project notes
              </Text>
            </VStack>
          )}
          <Divider />
          <ThreadList
            project={project}
            threads={threads}
            emptyText={
              item
                ? 'Comment, mark that you understood, or ask the agent: the question joins the next conversation in the project.'
                : 'General notes about the project. Use "Ask the agent" so the next conversation answers.'
            }
          />
        </VStack>
      </div>
      <Composer project={project.name} target={target} placeholder={item ? 'Write a comment' : 'Write a project note'} />
    </VStack>
  )
}

function ItemHeader({ project, item }: { project: Project; item: Item }) {
  const optimistic = useApp((s) => s.optimistic)
  const tag = useApp((s) => projectTag(s, project.name))
  const color = useApp((s) => colorOf(s, project.name))
  const state = effectiveState(item, optimistic)
  const demoted = leadsWithSummary(item) && !item.sensitive
  const isRecord = !item.id.startsWith('S:') && !item.id.startsWith('V:')
  const statusChip =
    item.done === true ? (
      <MetaChip glyph={I.Check} text="done" />
    ) : !state && item.status ? (
      <MetaChip glyph={I.Tag} text={item.status} />
    ) : !state && item.done === false && !item.answer ? (
      <MetaChip glyph={I.Clock} text="Open" />
    ) : null
  const openFile = () => void window.hub.openPath(item.path || `${project.path}/${item.file}`)
  return (
    <VStack gap={3}>
      <HStack gap={2} align="center">
        <KindMarker kind={item.kind} size={26} />
        <Text size="sm" weight="semibold" style={{ color: `var(--color-text-${KIND_COLOR[item.kind]})` }}>
          {KIND_LABEL[item.kind].singular}
        </Text>
        <span className="ah-grow" />
        <span className="ah-feed-tag" style={{ ['--ah-project' as string]: color }}>
          {tag}
        </span>
      </HStack>
      {(isRecord || state || item.expired || item.overdue) && (
        <HStack gap={2} wrap="wrap" align="center">
          {isRecord && <GlobalId gid={item.gid} kind={item.kind} size="sm" />}
          {state && <StateBadge state={state} />}
          {item.expired ? <ExpiredBadge /> : item.overdue ? <ExpiredBadge text="Overdue" /> : null}
          {!item.sensitive && <DecisionBadges item={item} />}
        </HStack>
      )}
      <Text as="h2" size={demoted ? 'lg' : '2xl'} weight={demoted ? 'semibold' : 'bold'} className={demoted ? 'ah-soft' : undefined}>
        {item.title || item.file}
      </Text>
      <HStack gap={1.5} wrap="wrap">
        <MetaChip glyph={I.Calendar} text={formatDay(item.date)} />
        {statusChip}
        <MetaChip
          glyph={item.kind === 'viz' ? I.Globe : I.FileText}
          text={item.file}
          onClick={openFile}
          title={item.kind === 'viz' ? 'Open with the system app' : 'Open the file in the default editor'}
        />
      </HStack>
    </VStack>
  )
}

function LabeledSection({ glyph, title, children }: { glyph: React.ComponentType<React.SVGProps<SVGSVGElement>>; title: string; children: React.ReactNode }) {
  return (
    <VStack gap={1} className="ah-section">
      <HStack gap={1} align="center">
        <Icon icon={glyph} size="xsm" color="secondary" />
        <Text size="sm" weight="bold" color="secondary">
          {title}
        </Text>
      </HStack>
      {children}
    </VStack>
  )
}

/** An open question: the owner answers here, and the agent applies the answer and closes it next session. */
function AnswerBox({ item }: { item: Item }) {
  const [text, setText] = useState(item.answer)
  const [sending, setSending] = useState(false)
  const send = async () => {
    if (!text.trim()) return
    setSending(true)
    await answerQuestion(item.gid, text.trim())
    setSending(false)
  }
  return (
    <Card padding={4} className="ah-card ah-card-bar" style={{ ['--ah-bar' as string]: 'var(--color-border-pink)' }}>
      <VStack gap={2}>
        <Text size="base" weight="bold">
          Your answer
        </Text>
        <Text size="sm" className="ah-soft">
          {item.answer
            ? 'The agent applies it in the next conversation and closes the question. You can change it until then.'
            : 'Answer here. The agent applies it in the next conversation and closes the question.'}
        </Text>
        <TextArea
          label="Your answer"
          isLabelHidden
          value={text}
          onChange={setText}
          placeholder="Write your answer"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send()
          }}
        />
        <HStack>
          <Button variant="primary" label={item.answer ? 'Update answer' : 'Send answer'} icon={<Icon icon={I.Send} size="sm" />} isLoading={sending} isDisabled={!text.trim() || text.trim() === item.answer} onClick={() => void send()} />
        </HStack>
      </VStack>
    </Card>
  )
}

const STATE_OPTIONS: Array<{ state: RecordState; label: string; verb: string }> = [
  { state: 'accepted', label: 'Approve', verb: 'approved' },
  { state: 'pending', label: 'Postpone', verb: 'postponed' },
  { state: 'proposed', label: 'Back to proposed', verb: 'back to proposed' },
  { state: 'unverified', label: 'Mark as unverified', verb: 'marked unverified' },
]

/** The action strip on a proposed decision (or an unverified result), and the state menu once decided. */
function DecisionActions({ project, item }: { project: Project; item: Item }) {
  const optimistic = useApp((s) => s.optimistic)
  const { decide } = useDecide()
  const [busy, setBusy] = useState(false)
  const state = effectiveState(item, optimistic)
  const run = async (target: RecordState, verb: string) => {
    setBusy(true)
    await decide(item.gid, target, verb)
    setBusy(false)
  }
  void project
  if (item.kind === 'decision' && state === 'proposed') {
    return (
      <Card padding={4} className="ah-card ah-card-bar" style={{ ['--ah-bar' as string]: 'var(--color-border-purple)' }}>
        <VStack gap={3}>
          <HStack gap={1.5} align="center" className="ah-kind-text-decision">
            <Icon icon={I.Sparkle} size="sm" color="inherit" />
            <Text size="base" weight="bold" color="inherit">
              The agent proposed this decision
            </Text>
          </HStack>
          <Text size="sm" className="ah-soft">
            It only holds once you approve it. If you postpone it, it leaves your queue and stays recorded.
          </Text>
          {item.explain.fallback && (
            <HStack gap={1.5} align="center">
              <Icon icon={I.CornerDownRight} size="sm" color="secondary" />
              <Text size="sm" weight="semibold" className="ah-soft">
                If you don't answer: {item.explain.fallback}
              </Text>
            </HStack>
          )}
          <HStack gap={2} wrap="wrap">
            <Theme theme={acceptTheme()}>
              <Button variant="primary" label="Approve" icon={<Icon icon={I.Check} size="sm" />} isDisabled={busy} onClick={() => void run('accepted', 'approved')} />
            </Theme>
            <Button label="Postpone" icon={<Icon icon={I.Hourglass} size="sm" />} isDisabled={busy} onClick={() => void run('pending', 'postponed')} />
          </HStack>
        </VStack>
      </Card>
    )
  }
  if (item.kind === 'decision' && state) {
    return (
      <HStack gap={2} align="center">
        <StateBadge state={state} />
        <span className="ah-grow" />
        <DropdownMenu
          button={{ label: 'Change state', variant: 'ghost', size: 'sm', isDisabled: busy || state === 'superseded' }}
          items={STATE_OPTIONS.filter((o) => o.state !== state).map((o) => ({ label: o.label, onClick: () => void run(o.state, o.verb) }))}
        />
      </HStack>
    )
  }
  if (item.kind === 'result' && state === 'unverified') {
    return (
      <Card padding={3} className="ah-card ah-card-bar" style={{ ['--ah-bar' as string]: 'var(--color-border-blue)' }}>
        <HStack gap={2} align="center">
          <Text size="base" weight="semibold" className="ah-grow">
            This result has not been verified yet
          </Text>
          <Theme theme={acceptTheme()}>
            <Button label="Mark as verified" icon={<Icon icon={I.Check} size="sm" />} isDisabled={busy} onClick={() => void run('accepted', 'verified')} />
          </Theme>
        </HStack>
      </Card>
    )
  }
  return null
}

const EXPLAINED = new Set(['alternatives', 'source', 'deadline', 'expires', 'fallback', 'accountable', 'agent', 'why', 'assumption', 'assumptions', 'status', 'project', 'decision', 'value', 'request'])
const DECISION_LEAD = new Set(['context', 'summary', 'impact', 'explanation'])
const ORDER = ['decision', 'context', 'source', 'evidence', 'revisit if', 'alternatives', 'supersedes', 'value', 'assumption', 'if wrong', 'owner', 'blocks', 'resolved', 'request', 'agent', 'task', 'conversation', 'session']

function ItemFields({ project, item, turn }: { project: Project; item: Item; turn: number | undefined }) {
  const [revealed, setRevealed] = useState(false)
  const [more, setMore] = useState(false)
  const snapshot = useApp((s) => s.snapshot)
  const today = todayKey()
  const openItem = (l: HubLocation) => openLocation(l)

  if (item.kind === 'session') return <SessionStory project={project} item={item} selectedTurn={turn} open={openItem} />

  const e = item.explain
  const lead =
    item.kind === 'decision' ? ['Decision', item.fields['decision']] : item.kind === 'result' ? ['Value', item.fields['value']] : undefined
  const hasExplain = Boolean(e.summary || e.why || e.source || e.alternatives || e.assumptions || e.deadline || e.fallback || e.accountable || e.agent)
  const covered = hasExplain ? new Set([...EXPLAINED, ...(item.kind === 'decision' ? DECISION_LEAD : [])]) : new Set<string>()
  if (lead?.[1]) covered.add(item.kind === 'result' ? 'value' : 'decision')
  const fields = Object.entries(item.fields)
    .filter(([k, v]) => v && !covered.has(k) && k !== 'status')
    .sort(([a], [b]) => {
      const ia = ORDER.indexOf(a)
      const ib = ORDER.indexOf(b)
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b)
    })
  const page = item.kind === 'decision' ? explanationPage(project, item) : undefined
  const context = contextOf(item)
  const due = dueLabel(e.expires, today)
  const outcomeBlock = item.kind === 'decision' ? outcomesFor(project).blocks.get(item.id) : undefined
  const refs = recordIds(item.text).filter((r) => r !== item.id && !r.endsWith('/' + item.id))

  const content = (
    <VStack gap={4}>
      {item.kind === 'decision' && (
        <>
          <DecisionSummary item={item} size="2xl" />
          {page ? (
            <Card padding={4} className="ah-card ah-card-bar" style={{ ['--ah-bar' as string]: 'var(--color-border-cyan)' }}>
              <VStack gap={2}>
                <HStack>
                  <ExplanationButton onClick={() => openItem({ project: project.name, itemId: page.id })} />
                </HStack>
                <Text size="sm" className="ah-soft">
                  Before and after, flow and how to undo, on one page.
                </Text>
                {item.explanationState === 'draft' && (
                  <GapNote compact title="Draft: the agent has not finished filling in this page." />
                )}
              </VStack>
            </Card>
          ) : (
            item.explanationState === 'missing' && (
              <GapNote
                title="Visual explanation missing"
                detail="This decision has high impact and the agent has not created the page that explains it. Ask in the comments."
              />
            )
          )}
          {context && (
            <LabeledSection glyph={I.TextQuote} title="Context">
              <Prose text={context} />
            </LabeledSection>
          )}
        </>
      )}
      {lead?.[1] && (
        <LabeledSection glyph={I.BadgeCheck} title={lead[0]!}>
          <Prose text={lead[1]} size={item.kind === 'decision' ? 'lg' : 'base'} weight={item.kind === 'decision' ? 'medium' : 'normal'} />
        </LabeledSection>
      )}
      {item.kind === 'decision' && outcomeBlock && (
        <LabeledSection glyph={I.BadgeCheck} title="Results">
          <Outcome project={project} block={outcomeBlock} state={item.state} today={today} detailed />
        </LabeledSection>
      )}
      <DecisionActions project={project} item={item} />
      {item.answer && (item.kind !== 'question' || item.done === true) && (
        <LabeledSection glyph={I.CornerUpLeft} title="Your answer">
          <Text size="base">
            <Inline>{item.answer}</Inline>
          </Text>
        </LabeledSection>
      )}
      {whyMissing(item) ? (
        <GapNote title="why not recorded" detail="The agent did not explain the reason for this decision. Ask it in the comments." />
      ) : (
        e.why && (
          <LabeledSection glyph={I.HelpCircle} title="Why">
            <Prose text={e.why} />
          </LabeledSection>
        )
      )}
      {e.alternatives && (
        <LabeledSection glyph={I.ArrowLeftRight} title="Alternatives">
          <Prose text={e.alternatives} />
        </LabeledSection>
      )}
      {e.assumptions && (
        <LabeledSection glyph={I.Lightbulb} title="Assumptions">
          <Prose text={e.assumptions} />
        </LabeledSection>
      )}
      {e.source && (
        <LabeledSection glyph={I.Globe} title="Source">
          <Prose text={e.source} />
        </LabeledSection>
      )}
      {(e.deadline || due) && (
        <LabeledSection glyph={I.Calendar} title="Deadline">
          <Text size="base">{[e.deadline, due?.text].filter(Boolean).join(' · ')}</Text>
        </LabeledSection>
      )}
      {e.fallback && (
        <LabeledSection glyph={I.CornerDownRight} title="If you don't answer">
          <Prose text={e.fallback} />
        </LabeledSection>
      )}
      {e.accountable && (
        <LabeledSection glyph={I.User} title="Accountable">
          <Text size="base">{e.accountable}</Text>
        </LabeledSection>
      )}
      {e.agent && (
        <LabeledSection glyph={I.Sparkles} title="Agent">
          <Text size="base">{fieldLabel(e.agent)}</Text>
        </LabeledSection>
      )}
      {item.commits.length > 0 && (
        <LabeledSection glyph={I.GitCommitHorizontal} title="Commits">
          <VStack gap={1.5}>
            {item.commits.map((c) => (
              <HStack key={c.hash} gap={2} className="ah-baseline" as="div">
                <button type="button" className="ah-hash" title="Copy the hash" onClick={() => void navigator.clipboard.writeText(c.hash)}>
                  {c.hash.slice(0, 7)}
                </button>
                <VStack gap={0}>
                  <Text size="base">{c.title}</Text>
                  <Text size="xsm" color="secondary">
                    {[c.date, c.repo.split(/[\\/]/).pop()].filter(Boolean).join(' · ')}
                  </Text>
                </VStack>
              </HStack>
            ))}
          </VStack>
        </LabeledSection>
      )}
      {fields.length > 0 &&
        (hasExplain ? (
          <Collapsible trigger={<Text size="sm" weight="semibold">More details</Text>} isOpen={more} onOpenChange={setMore} defaultIsOpen={false}>
            <VStack gap={3} className="ah-more">
              {fields.map(([k, v]) => (
                <LabeledSection key={k} glyph={I.Tag} title={fieldLabel(k)}>
                  <Prose text={v} />
                </LabeledSection>
              ))}
            </VStack>
          </Collapsible>
        ) : (
          fields.map(([k, v]) => (
            <LabeledSection key={k} glyph={I.Tag} title={fieldLabel(k)}>
              <Prose text={v} />
            </LabeledSection>
          ))
        ))}
      {fields.length === 0 && !lead?.[1] && !hasExplain && item.text && (
        <Text size="base" className="ah-pre">
          <Inline>{item.text}</Inline>
        </Text>
      )}
      {refs.length > 0 && (
        <LabeledSection glyph={I.ArrowUpRight} title="Mentions">
          <HStack gap={1.5} wrap="wrap">
            {refs.map((ref) => {
              const slash = ref.indexOf('/')
              const proj = slash >= 0 ? ref.slice(0, slash) : project.name
              const id = slash >= 0 ? ref.slice(slash + 1) : ref
              const found = findItem(snapshot?.projects.find((p) => p.name === proj), id)
              return (
                <RecordChip key={ref} kind={found?.kind ?? null} label={ref} enabled={found !== undefined} onClick={() => openItem({ project: proj, itemId: id })} />
              )
            })}
          </HStack>
        </LabeledSection>
      )}
    </VStack>
  )

  if (item.sensitive && !revealed) {
    return (
      <div className="ah-sensitive">
        <div className="ah-blur" aria-hidden>
          {content}
        </div>
        <VStack gap={2} align="center" className="ah-sensitive-overlay">
          <I.Lock size={22} strokeWidth={2.4} />
          <Text size="lg" weight="semibold">
            Sensitive content
          </Text>
          <Button variant="primary" label="Show" icon={<Icon icon={I.Eye} size="sm" />} onClick={() => setRevealed(true)} />
        </VStack>
      </div>
    )
  }
  return content
}
