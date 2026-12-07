import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import type { Item, Project, UnloggedSession } from '@shared/model'
import { fieldLabel, formatDay, formatTime, plural, relative } from '../domain/format'
import { resolveRecord, type HubLocation } from '../domain/location'
import { isPlaceholder } from '../domain/records'
import { parseTurn } from '../domain/turn'
import { displayName, getApp, useApp } from '../state/store'
import { Inline } from './Inline'
import * as I from './icons'
import { FileChip, RecordChip } from './Primitives'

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
  const label = (t: string) => (
    <Text size="xsm" weight="bold" color="secondary">
      {t}
    </Text>
  )
  return (
    <HStack gap={3} align="start" className="ah-step" data-selected={selected || undefined} data-turn={number - 1}>
      <VStack gap={0} align="center" className="ah-step-rail">
        <span className="ah-step-number" data-selected={selected || undefined}>
          {number}
        </span>
        {!isLast && <span className="ah-step-line" />}
      </VStack>
      <VStack gap={2} className="ah-grow ah-step-body" data-last={isLast || undefined}>
        <Text size="sm" weight="semibold" color="secondary" className="ah-mono">
          {time}
        </Text>
        {step.done && (
          <VStack gap={0.5}>
            {label('Done')}
            <Text size="base">
              <Inline>{step.done}</Inline>
            </Text>
          </VStack>
        )}
        {step.other.map((line) => (
          <Text key={line} size="sm" className="ah-soft">
            <Inline>{line}</Inline>
          </Text>
        ))}
        {step.tests && (
          <VStack gap={0.5}>
            {label('Tests')}
            <Text size="sm" className="ah-soft">
              <Inline>{step.tests}</Inline>
            </Text>
          </VStack>
        )}
        {step.toVerify && (
          <VStack gap={0.5}>
            {label('Still to verify')}
            <Text size="sm" className="ah-soft">
              <Inline>{step.toVerify}</Inline>
            </Text>
          </VStack>
        )}
        {step.files.length > 0 && (
          <VStack gap={1}>
            {label('Files')}
            <HStack gap={1} wrap="wrap">
              {step.files.map((f) => (
                <FileChip key={f} name={f} />
              ))}
            </HStack>
          </VStack>
        )}
        {step.records.length > 0 && snapshot && (
          <VStack gap={1}>
            {label('Records created or cited')}
            <HStack gap={1.5} wrap="wrap">
              {step.records.map((ref) => {
                const found = resolveRecord(snapshot, project, ref)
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
            </HStack>
          </VStack>
        )}
      </VStack>
    </HStack>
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
