import { Collapsible } from '@astryxdesign/core/Collapsible'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import type { Item, Project } from '@shared/model'
import { plural } from '../domain/format'
import { outcomeOf, type DecisionBlock } from '../domain/outcomes'
import { openLocation } from '../state/store'
import * as I from './icons'
import { Inline } from './Inline'
import { GlobalId, KindMarker } from './Primitives'
import { Prose } from './Prose'

/**
 * Under a decision: the results that answer it, or "Pending" while none does. With `day`, only that day's results
 * show and the earlier ones fold into a history line.
 */
export function Outcome({
  project,
  block,
  state,
  today,
  day,
  detailed = false,
  highlight,
}: {
  project: Project
  block: DecisionBlock
  state: string
  today?: string
  day?: string
  detailed?: boolean
  highlight?: (result: Item) => boolean
}) {
  const outcome = outcomeOf(block, state)
  if (outcome === 'closed') return null
  if (outcome === 'pending') {
    return (
      <div className="ah-outcome" data-pending="">
        <span className="ah-outcome-pending">
          <I.Hourglass size={14} />
          Pending: no result recorded yet
        </span>
      </div>
    )
  }
  const shown = day ? block.results.filter((r) => r.date === day) : block.results
  const earlier = day ? block.results.filter((r) => r.date !== day) : []
  const row = (result: Item) => (
    <ResultRow key={result.id} project={project} result={result} isToday={today !== undefined && result.date === today} detailed={detailed} highlighted={highlight?.(result) ?? false} />
  )
  return (
    <div className="ah-outcome">
      {(shown.length > 0 ? shown : block.results).map(row)}
      {shown.length > 0 && earlier.length > 0 && (
        <Collapsible defaultIsOpen={false} chevronPosition="start" trigger={<Text size="sm" color="secondary">{plural(earlier.length, 'earlier result', 'earlier results')}</Text>}>
          <VStack gap={0}>{earlier.map(row)}</VStack>
        </Collapsible>
      )}
    </div>
  )
}

function ResultRow({ project, result, isToday, detailed, highlighted }: { project: Project; result: Item; isToday: boolean; detailed: boolean; highlighted: boolean }) {
  const value = result.sensitive ? '' : (result.fields['value'] ?? '')
  return (
    <button type="button" className="ah-outcome-row" data-highlight={highlighted || undefined} onClick={() => openLocation({ project: project.name, itemId: result.id })}>
      <KindMarker kind="result" size={22} />
      <VStack gap={0.5} className="ah-grow ah-min0 ah-start">
        <Text size="base" weight="semibold">
          <Inline>{result.title}</Inline>
        </Text>
        {value &&
          (detailed ? (
            <Prose text={value} size="sm" className="ah-soft" />
          ) : (
            <Text size="sm" className="ah-soft ah-clamp-2">
              <Inline>{value}</Inline>
            </Text>
          ))}
        <HStack gap={2} align="center" wrap="wrap">
          <GlobalId gid={result.gid} kind="result" size="xsm" />
          <Text size="xsm" color="secondary">
            {isToday ? 'today' : result.date}
          </Text>
        </HStack>
      </VStack>
    </button>
  )
}
