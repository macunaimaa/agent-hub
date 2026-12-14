import { Badge } from '@astryxdesign/core/Badge'
import { Icon } from '@astryxdesign/core/Icon'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { Button } from '@astryxdesign/core/Button'
import { Theme } from '@astryxdesign/core/theme'
import type { ComponentType, ReactNode, SVGProps } from 'react'
import type { Item, ItemKind, RecordState } from '@shared/model'
import { colorOf, displayName, useApp } from '../state/store'
import { monogram } from '../domain/colors'
import { STATE_LABEL, isHighImpact, summaryMissing, summaryOf } from '../domain/records'
import { explanationTheme } from '../theme'
import { Inline } from './Inline'
import * as I from './icons'

type Glyph = ComponentType<SVGProps<SVGSVGElement>>

export const KIND_GLYPH: Record<ItemKind, Glyph> = {
  decision: I.BadgeCheck,
  result: I.Hash,
  need: I.Box,
  question: I.MessageSquareText,
  session: I.MessageCircle,
  viz: I.Presentation,
}

/** Kind color name as Astryx knows it (used for tokens `--color-*-<name>`). */
export const KIND_COLOR: Record<ItemKind, string> = {
  decision: 'purple',
  result: 'blue',
  need: 'orange',
  question: 'pink',
  session: 'gray',
  viz: 'cyan',
}

const STATE_BADGE: Record<RecordState, { variant: 'purple' | 'green' | 'neutral' | 'orange' | 'blue' | 'cyan'; glyph: Glyph }> = {
  proposed: { variant: 'purple', glyph: I.Sparkle },
  accepted: { variant: 'green', glyph: I.CheckCircle2 },
  superseded: { variant: 'neutral', glyph: I.ArrowLeftRight },
  pending: { variant: 'orange', glyph: I.Hourglass },
  unverified: { variant: 'blue', glyph: I.CircleHelp },
  answered: { variant: 'cyan', glyph: I.CornerUpLeft },
  resolved: { variant: 'green', glyph: I.BadgeCheck },
}

/** States the owner reads past: the app shows decisions without asking for approval, so these carry no badge. */
const QUIET_STATES = new Set<RecordState>(['proposed', 'accepted'])

export function StateBadge({ state }: { state: RecordState }) {
  if (QUIET_STATES.has(state)) return null
  const meta = STATE_BADGE[state]
  return <Badge variant={meta.variant} label={STATE_LABEL[state]} icon={<Icon icon={meta.glyph} size="xsm" />} />
}

export function ExpiredBadge({ text = 'Expired' }: { text?: string }) {
  return <Badge variant="error" label={text} icon={<Icon icon={I.Clock} size="xsm" />} />
}

export function TagBadge({ glyph, text, variant }: { glyph: Glyph; text: string; variant: 'orange' | 'yellow' | 'red' }) {
  return <Badge variant={variant} label={text} icon={<Icon icon={glyph} size="xsm" />} />
}

/** Round marker for a record kind (the Todoist-style task circle). */
export function KindMarker({ kind, size = 28 }: { kind: ItemKind | null; size?: number }) {
  const color = kind ? KIND_COLOR[kind] : 'gray'
  const Glyph = kind ? KIND_GLYPH[kind] : I.FileText
  return (
    <span
      className="ah-kind"
      style={{
        width: size,
        height: size,
        background: `var(--color-background-${color})`,
        borderColor: `var(--color-border-${color})`,
        color: `var(--color-icon-${color})`,
      }}
    >
      <Glyph width={size * 0.5} height={size * 0.5} strokeWidth={2.4} />
    </span>
  )
}

/** "P1" tile in the project's color. */
/** A project's tag: two letters of its name on its color, the same everywhere the project appears. */
export function ProjectCode({ project, size = 'sm' }: { project: string; size?: 'sm' | 'lg' }) {
  const name = useApp((s) => displayName(s, project))
  const color = useApp((s) => colorOf(s, project))
  const initials = useApp(s => s.appearances[project]?.initials)
  return (
    <span className="ah-project-code" data-size={size} style={{ ['--ah-project' as string]: color }} title={name} aria-hidden>
      {initials || monogram(name)}
    </span>
  )
}

export function ProjectLabel({ project }: { project: string }) {
  const name = useApp((s) => displayName(s, project))
  return (
    <HStack gap={1.5} align="center">
      <ProjectCode project={project} />
      <Text size="sm" weight="medium" color="secondary">
        {name}
      </Text>
    </HStack>
  )
}

/** "project/D-004" with the project in a quieter tone and the id in the kind color. */
export function GlobalId({ gid, kind, size = 'sm' }: { gid: string; kind: ItemKind | null; size?: 'sm' | 'xsm' }) {
  const slash = gid.indexOf('/')
  const color = kind ? KIND_COLOR[kind] : 'gray'
  return (
    <span className={`ah-gid ah-gid-${size}`} title={`Global ID: ${gid}`}>
      {slash >= 0 && <span className="ah-gid-project">{gid.slice(0, slash + 1)}</span>}
      <span style={{ color: `var(--color-text-${color})` }}>{slash >= 0 ? gid.slice(slash + 1) : gid}</span>
    </span>
  )
}

export function KeyHint({ keys, label }: { keys: string; label?: string }) {
  return (
    <HStack gap={1} align="center">
      <kbd className="ah-kbd">{keys}</kbd>
      {label && (
        <Text size="xsm" color="secondary">
          {label}
        </Text>
      )}
    </HStack>
  )
}

export function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <VStack gap={0.5} className="ah-section-title">
      <Text as="h2" size="xl" weight="bold">
        {title}
      </Text>
      {subtitle && (
        <Text size="sm" color="secondary">
          {subtitle}
        </Text>
      )}
    </VStack>
  )
}

/** Amber note for a recording gap ("why not recorded"). */
export function GapNote({ title, detail, compact }: { title: string; detail?: string; compact?: boolean }) {
  if (compact) {
    return (
      <HStack gap={1.5} align="center" className="ah-warning">
        <Icon icon={I.AlertTriangle} size="sm" color="inherit" />
        <Text size="sm" color="inherit">
          {title}
        </Text>
      </HStack>
    )
  }
  return (
    <HStack gap={2} align="start" className="ah-gap-note">
      <Icon icon={I.AlertTriangle} size="md" color="inherit" />
      <VStack gap={0.5}>
        <Text size="base" weight="semibold" color="inherit">
          {title}
        </Text>
        {detail && (
          <Text size="sm" className="ah-soft">
            {detail}
          </Text>
        )}
      </VStack>
    </HStack>
  )
}

/** The one-sentence "In short", in headline size. A gap note takes its place when the agent skipped it. */
export function DecisionSummary({ item, size = 'lg', compact }: { item: Item; size?: 'lg' | 'base'; compact?: boolean }) {
  const summary = summaryOf(item)
  if (summary) {
    return (
      <VStack gap={0.5}>
        <span className="ah-eyebrow ah-kind-text-decision">IN SHORT</span>
        <Text size={size} weight="medium" className={compact ? 'ah-clamp-3' : undefined}>
          <Inline>{summary}</Inline>
        </Text>
      </VStack>
    )
  }
  if (summaryMissing(item)) {
    return (
      <GapNote
        title="summary not recorded"
        {...(compact ? {} : { detail: 'The agent did not write, in one plain sentence, what this decision changes for you. Ask in the comments.' })}
        compact={compact ?? false}
      />
    )
  }
  return null
}

/** Badges specific to a decision: high impact and the state of its visual explanation. */
export function DecisionBadges({ item }: { item: Item }) {
  return (
    <>
      {isHighImpact(item) && <TagBadge glyph={I.Zap} text="Impact high" variant="orange" />}
      {item.explanationState === 'draft' && <TagBadge glyph={I.PencilLine} text="Explanation draft" variant="yellow" />}
      {item.explanationState === 'missing' && <TagBadge glyph={I.FileText} text="Explanation missing" variant="yellow" />}
    </>
  )
}

export function ExplanationButton({ onClick, title = 'Open visual explanation' }: { onClick: () => void; title?: string }) {
  return (
    <Theme theme={explanationTheme()}>
      <Button
        variant="primary"
        label={title}
        icon={<Icon icon={I.Presentation} size="sm" />}
        onClick={onClick}
        tooltip="Opens the page that shows before and after, the flow, and how to undo"
      />
    </Theme>
  )
}

export function RecordChip({
  kind,
  label,
  enabled = true,
  onClick,
}: {
  kind: ItemKind | null
  label: string
  enabled?: boolean
  onClick?: () => void
}) {
  const color = kind ? KIND_COLOR[kind] : 'gray'
  const Glyph = kind ? KIND_GLYPH[kind] : I.HelpCircle
  return (
    <button
      type="button"
      className="ah-chip"
      disabled={!enabled}
      title={enabled ? `Open ${label}` : `${label} (record not found)`}
      onClick={onClick}
      style={{
        color: `var(--color-text-${color})`,
        background: `var(--color-background-${color})`,
        borderColor: `var(--color-border-${color})`,
      }}
    >
      <Glyph width={12} height={12} strokeWidth={2.6} />
      <span className="ah-mono">{label}</span>
      {enabled && <I.ArrowUpRight width={10} height={10} strokeWidth={2.6} />}
    </button>
  )
}

export function FileChip({ name }: { name: string }) {
  return (
    <span className="ah-file-chip" title={name}>
      <I.FileText width={12} height={12} />
      <span className="ah-mono">{name}</span>
    </span>
  )
}

export function MetaChip({ glyph: Glyph, text, onClick, title }: { glyph: Glyph; text: string; onClick?: () => void; title?: string }) {
  const body = (
    <>
      <Glyph width={13} height={13} />
      <span className="ah-meta-text">{text}</span>
    </>
  )
  return onClick ? (
    <button type="button" className="ah-meta-chip" onClick={onClick} title={title}>
      {body}
    </button>
  ) : (
    <span className="ah-meta-chip" title={title}>
      {body}
    </span>
  )
}

export function EmptyHint({ glyph: Glyph, title, message, children }: { glyph: Glyph; title: string; message: string; children?: ReactNode }) {
  return (
    <VStack gap={2} align="center" className="ah-empty">
      <Glyph width={34} height={34} strokeWidth={1.4} className="ah-empty-icon" />
      <Text size="lg" weight="semibold">
        {title}
      </Text>
      <Text size="sm" color="secondary" justify="center" className="ah-empty-text">
        {message}
      </Text>
      {children}
    </VStack>
  )
}

/** Surface card with an optional colored bar on its left edge. */
export function barColorStyle(color: string | undefined) {
  return color ? { ['--ah-bar' as string]: color } : undefined
}

