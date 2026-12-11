import { useState } from 'react'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import type { Item, Project, Snapshot, UnloggedSession } from '@shared/model'
import { fieldLabel, formatDay, formatTime, plural, relative } from '../domain/format'
import { layersOf } from '../domain/layers'
import { resolveRecord, type HubLocation } from '../domain/location'
import { isPlaceholder } from '../domain/records'
import { parseTurn, type StepEntry } from '../domain/turn'
import { displayName, getApp, useApp } from '../state/store'
import { Inline } from './Inline'
import * as I from './icons'
import { FileChip, RecordChip } from './Primitives'
import { Prose } from './Prose'

function AgentAvatar({ size = 30 }: { size?: number }) {
  return (
    <span className="ah-avatar" data-agent style={{ width: size, height: size }}>
      <I.Sparkles size={size * 0.5} strokeWidth={2.4} />
    </span>
  )
}

export function SessionHeader({ item, turnCount }: { item: Item; turnCount: number }) {
  const agent = item.fields['agent'] ? fieldLabel(item.fields['agent']) : 'Agent'
  const hours = item.turns.map((t) => t.time)
  const task = item.fields['task'] ?? ''
  const meta = [
    formatDay(item.date),
    hours.length > 1 ? `${hours[0]}–${hours[hours.length - 1]}` : hours[0],
    turnCount > 0 ? plural(turnCount, 'step', 'steps') : '',
    task && !isPlaceholder(task) ? `task ${task}` : '',
  ].filter(Boolean)
  return (
    <HStack gap={3} align="center">
      <AgentAvatar />
      <VStack gap={0.5}>
        <Text size="lg" weight="semibold">
          {agent}
        </Text>
        <Text size="sm" color="secondary">
          {meta.join(' · ')}
        </Text>
      </VStack>
    </HStack>
  )
}

/** The session told as a story: the request on top, each turn a numbered step on a timeline. */
export function SessionStory({
  project,
  item,
  selectedTurn,
  open,
}: {
  project: Project
  item: Item
  selectedTurn: number | undefined
  open: (location: HubLocation) => void
}) {
  const request = item.fields['request'] ?? ''
  return (
    <VStack gap={4}>
      <SessionHeader item={item} turnCount={item.turns.length} />
      {request && (
        <VStack gap={1.5} className="ah-request">
          <HStack gap={1} align="center">
            <Icon icon={I.TextQuote} size="xsm" color="secondary" />
            <Text size="sm" weight="bold" color="secondary">
              Request
            </Text>
          </HStack>
          <Text size="lg" weight="medium">
            <Inline>{request}</Inline>
          </Text>
        </VStack>
      )}
      {item.turns.length === 0 ? (
        <Text size="base" className="ah-pre">
          <Inline>{item.text}</Inline>
        </Text>
      ) : (
        <VStack gap={0}>
          {item.turns.map((turn, index) => (
            <Step
              key={index}
              number={index + 1}
              isLast={index === item.turns.length - 1}
              time={turn.time}
              text={turn.text}
              project={project}
              selected={selectedTurn === index}
              open={open}
            />
          ))}
        </VStack>
      )}
    </VStack>
  )
}

function Step({
  number,
  isLast,
  time,
  text,
  project,
  selected,
  open,
}: {
  number: number
  isLast: boolean
  time: string
  text: string
  project: Project
  selected: boolean
  open: (location: HubLocation) => void
}) {
  const step = parseTurn(text)
  const snapshot = getApp().snapshot
  return (
    <HStack gap={3} align="start" className="ah-step" data-selected={selected || undefined} data-turn={number - 1}>
      <VStack gap={0} align="center" className="ah-step-rail">
        <span className="ah-step-number" data-selected={selected || undefined}>
          {number}
        </span>
        {!isLast && <span className="ah-step-line" />}
      </VStack>
      <div className="ah-grow ah-step-body" data-last={isLast || undefined}>
        <span className="ah-step-clock">{time}</span>
        {step.entries.map((entry, index) => (
          <StepEntryView key={index} entry={entry} project={project} snapshot={snapshot} open={open} />
        ))}
        {step.other.map((line) => (
          <p key={line} className="ah-entry-rest">
            <Inline>{line}</Inline>
          </p>
        ))}
      </div>
    </HStack>
  )
}

/**
 * One piece of work, read in layers: the headline, then the gist, then the detail with what is left to check and
 * the files and records it touched. Each click goes one layer deeper.
 */
function StepEntryView({
  entry,
  project,
  snapshot,
  open,
}: {
  entry: StepEntry
  project: Project
  snapshot: Snapshot | null
  open: (location: HubLocation) => void
}) {
  const { headline, gist, detail } = layersOf(entry.done)
  const deeper = Boolean(detail) || entry.tests.length > 0 || entry.toVerify.length > 0 || entry.files.length > 0 || entry.records.length > 0
  const depth = gist ? (deeper ? 2 : 1) : deeper ? 1 : 0
  const [level, setLevel] = useState(0)
  const showGist = level >= 1 && Boolean(gist)
  const showDetail = level >= (gist ? 2 : 1)
  return (
    <section className="ah-entry" data-level={level}>
      <button
        type="button"
        className="ah-entry-head"
        aria-expanded={depth > 0 ? level > 0 : undefined}
        disabled={depth === 0}
        onClick={() => setLevel((l) => (l > 0 ? 0 : 1))}
      >
        {depth > 0 && <I.ChevronRight size={12} className="ah-entry-caret" />}
        <span className="ah-entry-lead">
          <Inline>{headline || 'Step without a description'}</Inline>
        </span>
        {entry.toVerify.length > 0 && <span className="ah-entry-flag" title="Something is left to verify">to verify</span>}
        {entry.files.length > 0 && <span className="ah-entry-count">{plural(entry.files.length, 'file', 'files')}</span>}
      </button>
      {showGist && <Prose text={gist} size="sm" className="ah-entry-rest" />}
      {level >= 1 && !showDetail && deeper && (
        <button type="button" className="ah-entry-more" onClick={() => setLevel(depth)}>
          More detail
        </button>
      )}
      {showDetail && (
        <div className="ah-entry-detail">
          {detail && <Prose text={detail} size="sm" className="ah-entry-rest" />}
          {entry.tests.map((t) => (
            <div key={t} className="ah-entry-note">
              <span className="ah-entry-note-label">Tests</span>
              <Prose text={t} size="sm" />
            </div>
          ))}
          {entry.toVerify.map((t) => (
            <div key={t} className="ah-entry-note" data-tone="verify">
              <span className="ah-entry-note-label">To verify</span>
              <Prose text={t} size="sm" />
            </div>
          ))}
          {(entry.files.length > 0 || entry.records.length > 0) && (
            <div className="ah-entry-refs">
              {entry.records.map((ref) => {
                const found = snapshot ? resolveRecord(snapshot, project, ref) : undefined
                return (
                  <RecordChip
                    key={ref}
                    kind={found?.item.kind ?? null}
                    label={ref}
                    enabled={found !== undefined}
                    onClick={() => found && open({ project: found.project.name, itemId: found.item.id })}
                  />
                )
              })}
              {entry.files.map((f) => (
                <FileChip key={f} name={f} />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** A session that left no log: never looks like nothing happened. */
export function GhostSessionRow({ session, project, showProject }: { session: UnloggedSession; project: string; showProject?: boolean }) {
  const name = useApp((s) => displayName(s, project))
  const tone = session.worked ? 'alert' : 'quiet'
  const meta = [
    session.agent ? fieldLabel(session.agent) : '',
    showProject ? relative(session.started) : '',
    formatTime(session.started),
    session.worked ? 'files were changed' : 'no files changed',
  ].filter(Boolean)
  return (
    <HStack gap={3} align="start" className="ah-ghost" data-tone={tone}>
      <span className="ah-ghost-icon">
        <I.FileX size={15} strokeWidth={2.2} />
      </span>
      <VStack gap={0.5} className="ah-grow ah-min0">
        <HStack gap={2} align="center">
          <Text size="base" weight="semibold">
            No log for this session
          </Text>
          {showProject && (
            <Text size="sm" color="secondary">
              {name}
            </Text>
          )}
        </HStack>
        <Text size="sm" className="ah-soft">
          {meta.join(' · ')}
        </Text>
        {session.cwd && (
          <Text size="xsm" color="secondary" className="ah-mono ah-ellipsis">
            {session.cwd}
          </Text>
        )}
      </VStack>
      {session.worked && <span className="ah-ghost-badge">Work without log</span>}
    </HStack>
  )
}
