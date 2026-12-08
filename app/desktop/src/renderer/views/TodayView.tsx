import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { Theme } from '@astryxdesign/core/theme'
import { VStack } from '@astryxdesign/core/VStack'
import { useMemo } from 'react'
import type { Item, Project } from '@shared/model'
import { fold, formatDay, plural, todayKey } from '../domain/format'
import { outcomeOf, todayIn, type DecisionBlock } from '../domain/outcomes'
import { effectiveState, summaryOf, whyMissing } from '../domain/records'
import { useDecide } from '../state/hooks'
import { openLocation, showNeeds, useApp } from '../state/store'
import { acceptTheme } from '../theme'
import * as I from '../components/icons'
import { Inline } from '../components/Inline'
import { Outcome } from '../components/Outcome'
import { Prose } from '../components/Prose'
import {
  DecisionBadges,
  EmptyHint,
  GapNote,
  GlobalId,
  KIND_COLOR,
  KindMarker,
  ProjectLabel,
  SectionTitle,
  StateBadge,
} from '../components/Primitives'

/** Home with "Today" on: what was decided and done today, as decision → result blocks. */
export function TodayView() {
  const snapshot = useApp((s) => s.snapshot)!
  const homeProject = useApp((s) => s.homeProject)
  const optimistic = useApp((s) => s.optimistic)
  const today = todayKey()
  const days = useMemo(
    () => snapshot.projects.filter((p) => !homeProject || p.name === homeProject).map((p) => todayIn(p, today)),
    [snapshot, homeProject, today],
  )
  const blocks = days.flatMap((d) => d.blocks.map((block) => ({ project: d.project, block })))
  const loose = days.flatMap((d) => d.loose.map((result) => ({ project: d.project, result })))
  const needs = days.flatMap((d) => d.needs.map((need) => ({ project: d.project, need })))
  const awaiting = blocks.filter(({ block }) => effectiveState(block.decision, optimistic) === 'proposed').length
  const noResult = blocks.filter(({ block }) => outcomeOf(block, effectiveState(block.decision, optimistic)) === 'pending').length
  const results = blocks.reduce((n, { block }) => n + block.results.filter((r) => r.date === today).length, 0) + loose.length
  // What asks something of the owner first, then the rest.
  const ordered = [...blocks].sort((a, b) => Number(effectiveState(b.block.decision, optimistic) === 'proposed') - Number(effectiveState(a.block.decision, optimistic) === 'proposed'))

  return (
    <div className="ah-scroll">
      <VStack gap={0} className="ah-column ah-pb-11">
        <VStack gap={2} className="ah-hero">
          <Heading level={1} className="ah-greeting">
            Today
          </Heading>
          <Text size="base" color="secondary">
            {formatDay(today)} · {plural(blocks.length, 'decision', 'decisions')} · {plural(results, 'result', 'results')}
          </Text>
          {blocks.length > 0 && (
            <HStack gap={2} wrap="wrap">
              <span className="ah-today-stat" data-tone={awaiting > 0 ? 'ask' : undefined}>
                <I.Hand size={14} />
                {awaiting === 0 ? 'Nothing awaits your approval' : `${awaiting} ${awaiting === 1 ? 'awaits' : 'await'} your approval`}
              </span>
              <span className="ah-today-stat">
                <I.Hourglass size={14} />
                {noResult === 0 ? 'Every decision has a result' : `${plural(noResult, 'decision', 'decisions')} without a result`}
              </span>
            </HStack>
          )}
        </VStack>

        {needs.length > 0 && (
          <div className="ah-pt-4">
            <div className="ah-needs-strip">
              <Collapsible defaultIsOpen={false} chevronPosition="start" trigger={<Text size="sm" weight="semibold">{plural(needs.length, 'need today', 'needs today')}</Text>}>
                <VStack gap={1} className="ah-pt-2">
                  {needs.map(({ project, need }) => (
                    <button key={need.gid} type="button" className="ah-outcome-row" onClick={() => openLocation({ project: project.name, itemId: need.id })}>
                      <KindMarker kind="need" size={22} />
                      <VStack gap={0} className="ah-grow ah-min0 ah-start">
                        <Text size="base">
                          <Inline>{need.title}</Inline>
                        </Text>
                        <Text size="xsm" color="secondary">
                          {[need.owner && `Owner: ${need.owner}`, need.fields['blocks'] && `Blocks: ${need.fields['blocks']}`, project.name].filter(Boolean).join(' · ')}
                        </Text>
                      </VStack>
                    </button>
                  ))}
                </VStack>
              </Collapsible>
            </div>
          </div>
        )}

        {blocks.length === 0 && loose.length === 0 ? (
          <EmptyHint glyph={I.Calendar} title="Nothing decided or done today yet" message="Decisions and the results that answer them show up here as agents record them.">
            <Button label="See what needs you" onClick={showNeeds} />
          </EmptyHint>
        ) : (
          <VStack gap={3} className="ah-pt-5">
            {ordered.map(({ project, block }, index) => (
              <TodayBlock key={block.decision.gid} project={project} block={block} today={today} index={index} />
            ))}
          </VStack>
        )}

        {loose.length > 0 && (
          <>
            <SectionTitle title="Results without a decision" subtitle="Recorded today without saying which decision they answer." />
            <VStack gap={1.5} className="ah-pt-2">
              {loose.map(({ project, result }) => (
                <LooseResult key={result.gid} project={project} result={result} />
              ))}
            </VStack>
          </>
        )}
      </VStack>
    </div>
  )
}

/** Same words, ignoring case and punctuation: a summary that only repeats the title is left out. */
const sameText = (a: string, b: string): boolean => {
  const norm = (t: string) => fold(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return norm(a) === norm(b)
}

function TodayBlock({ project, block, today, index }: { project: Project; block: DecisionBlock; today: string; index: number }) {
  const optimistic = useApp((s) => s.optimistic)
  const { decide } = useDecide()
  const { decision } = block
  const state = effectiveState(decision, optimistic)
  const sensitive = decision.sensitive
  const what = decision.fields['decision'] ?? ''
  const summary = summaryOf(decision)
  const why = whyMissing(decision) ? '' : decision.explain.why
  const answeredToday = block.results.some((r) => r.date === today)
  const open = () => openLocation({ project: project.name, itemId: decision.id })
  return (
    <div className="ah-enter ah-today-block" style={{ ['--i' as string]: Math.min(index, 8) }} data-entry={`${project.name}/${decision.id}`}>
      <Card padding={5} className="ah-card ah-card-bar" style={{ ['--ah-bar' as string]: `var(--color-border-${KIND_COLOR.decision})` }}>
        <VStack gap={3}>
          <HStack gap={2} align="center" wrap="wrap">
            <ProjectLabel project={project.name} />
            {state && <StateBadge state={state} />}
            {!sensitive && <DecisionBadges item={decision} />}
            <span className="ah-grow" />
            <Text size="xsm" color="secondary">
              {decision.date === today ? decision.id : `${decision.id} · decided ${decision.date}`}
            </Text>
          </HStack>
          <button type="button" className="ah-card-head" onClick={open}>
            <Text as="h3" size="xl" weight="semibold">
              <Inline>{decision.title}</Inline>
            </Text>
          </button>
          {sensitive ? (
            <HStack gap={1.5} align="center">
              <Icon icon={I.Lock} size="sm" color="secondary" />
              <Text size="base" color="secondary">
                Sensitive content. Open the record and click Show.
              </Text>
            </HStack>
          ) : (
            summary &&
            !sameText(summary, decision.title) && (
              <Text size="base" className="ah-soft">
                <Inline>{summary}</Inline>
              </Text>
            )
          )}
          <VStack gap={1}>
            <span className="ah-eyebrow">RESULT</span>
            <Outcome project={project} block={block} state={state} today={today} {...(answeredToday ? { day: today } : {})} detailed />
          </VStack>
          <HStack gap={3} align="center" wrap="wrap" className="ah-card-actions">
            {state === 'proposed' && (
              <>
                <Theme theme={acceptTheme()}>
                  <Button variant="primary" label="Approve" icon={<Icon icon={I.Check} size="sm" />} onClick={() => void decide(decision.gid, 'accepted', 'approved')} />
                </Theme>
                <Button label="Postpone" icon={<Icon icon={I.Hourglass} size="sm" />} onClick={() => void decide(decision.gid, 'pending', 'postponed')} />
              </>
            )}
            <Button variant="ghost" label="Details" onClick={open} />
          </HStack>
          {!sensitive && (what || why) && (
            <Collapsible defaultIsOpen={false} chevronPosition="start" trigger={<Text size="sm" color="secondary">How and why</Text>}>
              <VStack gap={3} className="ah-pt-2">
                {what && <Field label="How" text={what} />}
                {why && <Field label="Why" text={why} />}
              </VStack>
            </Collapsible>
          )}
          {!sensitive && whyMissing(decision) && <GapNote compact title="why not recorded" />}
        </VStack>
      </Card>
    </div>
  )
}

function Field({ label, text }: { label: string; text: string }) {
  return (
    <VStack gap={1}>
      <span className="ah-eyebrow">{label.toUpperCase()}</span>
      <Prose text={text} />
    </VStack>
  )
}

function LooseResult({ project, result }: { project: Project; result: Item }) {
  const value = result.sensitive ? '' : (result.fields['value'] ?? '')
  return (
    <button type="button" className="ah-need-row" onClick={() => openLocation({ project: project.name, itemId: result.id })}>
      <KindMarker kind="result" size={28} />
      <VStack gap={0.5} className="ah-grow ah-min0 ah-start">
        <HStack gap={2} align="center">
          <GlobalId gid={result.gid} kind="result" size="xsm" />
          <span className="ah-grow" />
          <ProjectLabel project={project.name} />
        </HStack>
        <Text size="base" weight="semibold">
          <Inline>{result.title}</Inline>
        </Text>
        {value && <Prose text={value} size="sm" className="ah-soft" />}
      </VStack>
      <I.ChevronRight size={14} className="ah-chevron" />
    </button>
  )
}
