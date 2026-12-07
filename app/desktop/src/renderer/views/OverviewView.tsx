import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { VStack } from '@astryxdesign/core/VStack'
import { Token } from '@astryxdesign/core/Token'
import { useState } from 'react'
import type { Project, Signal, SignalKind } from '@shared/model'
import { formatDay } from '../domain/format'
import { isPlaceholder } from '../domain/records'
import { annotate, colorOf, displayName, nameIn, navigate, openLocation, useApp } from '../state/store'
import * as I from '../components/icons'
import { EmptyHint, ProjectCode } from '../components/Primitives'

type Filter = 'all' | SignalKind

const FILTERS: Array<{ id: Filter; title: string }> = [
  { id: 'all', title: 'All' },
  { id: 'review', title: 'Review' },
  { id: 'blocker', title: 'Blockers' },
  { id: 'pending', title: 'Pending' },
  { id: 'context', title: 'Missing context' },
]

const SIGNAL_GLYPH = { review: I.RefreshCw, blocker: I.Hand, pending: I.MessageCircle, context: I.FileText } as const
const PRIORITY: Filter[] = ['review', 'blocker', 'pending', 'context']

/** Overview ("Panorama"): every project's signals; open one to see sources and ask the agent. */
export function OverviewView() {
  const snapshot = useApp((s) => s.snapshot)!
  const [filter, setFilter] = useState<Filter>('all')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [question, setQuestion] = useState<{ project: Project; signal: Signal } | null>(null)
  const [receipt, setReceipt] = useState<string | null>(null)
  const appearances = useApp((s) => s.appearances)
  const name = (project: string) => nameIn(appearances, project)
  const matches = (p: Project) => filter === 'all' || p.overview.signals.some((s) => s.kind === filter)
  const priority = (p: Project) => {
    const first = p.overview.signals[0]
    return first ? PRIORITY.indexOf(first.kind) : 9
  }
  const projects = [...snapshot.projects].sort((a, b) => priority(a) - priority(b) || a.name.localeCompare(b.name))
  const visible = projects.filter(matches)

  return (
    <VStack gap={0}>
      <VStack gap={3} className="ah-pt-4">
        <Text size="base" color="secondary">
          Select a project to check its signals and their sources.
        </Text>
        <HStack gap={1.5} wrap="wrap">
          {FILTERS.map((f) => {
            const count = projects.filter((p) => f.id === 'all' || p.overview.signals.some((s) => s.kind === f.id)).length
            return (
              <button key={f.id} type="button" className="ah-filter-pill" data-selected={filter === f.id || undefined} onClick={() => setFilter(f.id)}>
                {f.title} <strong>{count}</strong>
              </button>
            )
          })}
        </HStack>
      </VStack>
      {receipt && (
        <HStack gap={1.5} align="center" className="ah-pt-3">
          <Icon icon={I.Send} size="sm" />
          <Text size="base">{receipt}</Text>
        </HStack>
      )}
      <VStack gap={4} className="ah-pt-4 ah-pb-8">
        {visible.length === 0 && <EmptyHint glyph={I.Archive} title="No project in this filter" message="Choose All to see the projects being followed." />}
        {visible.map((project) => (
          <ProjectCard
            key={project.name}
            project={project}
            filter={filter}
            isOpen={expanded === project.name}
            toggle={() => setExpanded(expanded === project.name ? null : project.name)}
            ask={(signal) => setQuestion({ project, signal })}
            label={name(project.name)}
          />
        ))}
      </VStack>
      {question && (
        <AskDialog
          project={question.project}
          signal={question.signal}
          onClose={() => setQuestion(null)}
          onSent={() => setReceipt(`Question queued for the next conversation in ${name(question.project.name)}`)}
        />
      )}
    </VStack>
  )
}

function ProjectCard({
  project,
  filter,
  isOpen,
  toggle,
  ask,
  label,
}: {
  project: Project
  filter: Filter
  isOpen: boolean
  toggle: () => void
  ask: (signal: Signal) => void
  label: string
}) {
  const color = useApp((s) => colorOf(s, project.name))
  const signals = project.overview.signals.filter((s) => filter === 'all' || s.kind === filter)
  const first = signals[0]
  const next = project.now['next step'] ?? ''
  const updated = project.now['updated'] ?? ''
  const brief = [project.overview.decision, project.overview.result].filter(Boolean)
  return (
    <Card padding={4} className="ah-card ah-card-bar" style={{ ['--ah-bar' as string]: color }}>
      <VStack gap={3}>
        <button type="button" className="ah-card-head" onClick={toggle} aria-label={`${isOpen ? 'Collapse' : 'Inspect'} ${label}`}>
          <ProjectCode project={project.name} />
          <Text as="h3" size="xl" weight="semibold" className="ah-serif ah-grow ah-start">
            {label}
          </Text>
          {updated && (
            <span title="Date recorded in NOW.md">
              <Text size="xsm" color="secondary">
                {formatDay(updated.slice(0, 10))}
              </Text>
            </span>
          )}
          <I.ChevronRight size={16} style={{ transform: isOpen ? 'rotate(-90deg)' : 'rotate(90deg)' }} />
        </button>
        {first && !isOpen ? (
          <VStack gap={0.5}>
            <HStack gap={1.5} align="center">
              <Icon icon={SIGNAL_GLYPH[first.kind]} size="sm" />
              <Text size="lg" weight="semibold">
                {first.title}
              </Text>
            </HStack>
            <Text size="base" color="secondary" className="ah-clamp-2">
              {first.reason}
            </Text>
          </VStack>
        ) : (
          signals.length === 0 && (
            <Text size="base" color="secondary">
              No signals under the overview rules.
            </Text>
          )
        )}
        {next && !isPlaceholder(next) && (
          <Text size="base" className={isOpen ? undefined : 'ah-clamp-2'}>
            Next step · {next}
          </Text>
        )}
        {isOpen && (
          <VStack gap={3}>
            {signals.map((signal) => (
              <VStack key={signal.kind + signal.title} gap={1.5} className="ah-signal">
                <HStack gap={1.5} align="center">
                  <Icon icon={SIGNAL_GLYPH[signal.kind]} size="sm" />
                  <Text size="lg" weight="semibold">
                    {signal.title}
                  </Text>
                </HStack>
                <Text size="base">{signal.reason}</Text>
                <HStack gap={2} align="center" wrap="wrap">
                  {signal.sources.map((source) => (
                    <Token
                      key={source}
                      label={source}
                      color="gray"
                      onClick={() =>
                        source === 'NOW.md' || source === 'AGORA.md'
                          ? navigate({ name: 'project', project: project.name })
                          : openLocation({ project: project.name, itemId: source })
                      }
                    />
                  ))}
                  <span className="ah-grow" />
                  <Button size="sm" label="Ask the agent…" icon={<Icon icon={I.Send} size="sm" />} onClick={() => ask(signal)} />
                </HStack>
              </VStack>
            ))}
            {brief.map((id) => {
              const item = project.items.find((i) => i.id === id)
              return item ? (
                <Button
                  key={id}
                  variant="ghost"
                  label={`${item.kind === 'decision' ? 'Accepted decision' : 'Latest result'} · ${id} · ${item.title}`}
                  onClick={() => openLocation({ project: project.name, itemId: id })}
                />
              ) : null
            })}
            <HStack>
              <Button label="Open timeline" onClick={() => navigate({ name: 'project', project: project.name })} />
            </HStack>
          </VStack>
        )}
      </VStack>
    </Card>
  )
}

function AskDialog({ project, signal, onClose, onSent }: { project: Project; signal: Signal; onClose: () => void; onSent: () => void }) {
  const label = useApp((s) => displayName(s, project.name))
  const sources = signal.sources.filter((s) => s !== 'NOW.md' && s !== 'AGORA.md')
  const [text, setText] = useState(`${signal.reason}\n\nWhat is the next step considering ${signal.sources.join(' and ')}?`)
  const [sending, setSending] = useState(false)
  const send = async () => {
    setSending(true)
    const first = sources[0]
    const ok = await annotate({
      project: project.name,
      type: 'ask_agent',
      text,
      target: first ? { type: 'item', id: first, file: '', exact: '', prefix: '', suffix: '' } : { type: 'project', id: '', file: '', exact: '', prefix: '', suffix: '' },
    })
    setSending(false)
    if (ok) {
      onSent()
      onClose()
    }
  }
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={520} purpose="form">
      <DialogHeader title="Ask the agent" subtitle={`Next conversation in ${label}`} onOpenChange={(o) => !o && onClose()} />
      <VStack gap={3} padding={4}>
        <Text size="sm" className="ah-mono">
          {signal.sources.join(' · ')}
        </Text>
        <TextArea label="Question" value={text} onChange={setText} />
        <HStack gap={2} hAlign="end">
          <Button variant="ghost" label="Cancel" onClick={onClose} isDisabled={sending} />
          <Button variant="primary" label={sending ? 'Sending…' : 'Send question'} onClick={() => void send()} isDisabled={sending || !text.trim()} />
        </HStack>
      </VStack>
    </Dialog>
  )
}
