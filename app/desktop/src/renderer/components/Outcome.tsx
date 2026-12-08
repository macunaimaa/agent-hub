import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import type { Item, Project } from '@shared/model'
import { outcomeOf, type DecisionBlock } from '../domain/outcomes'
import { openLocation } from '../state/store'
import * as I from './icons'
import { Inline } from './Inline'
import { GlobalId, KindMarker } from './Primitives'
import { Prose } from './Prose'

/** Under a decision: the results that answer it, or "Pending" while none does. */
export function Outcome({ project, block, state, today, detailed = false }: { project: Project; block: DecisionBlock; state: string; today?: string; detailed?: boolean }) {
  const outcome = outcomeOf(block, state)
  if (outcome === 'closed') return null
  if (outcome === 'pending') {
    return (
      <div className="ah-outcome" data-pending="">
        <span className="ah-outcome-pending">
          <I.Hourglass size={14} />
          Pending · no result yet
        </span>
      </div>
    )
  }
  return (
    <div className="ah-outcome">
      {block.results.map((result) => (
        <ResultRow key={result.id} project={project} result={result} isToday={today !== undefined && result.date === today} detailed={detailed} />
      ))}
    </div>
  )
}

function ResultRow({ project, result, isToday, detailed }: { project: Project; result: Item; isToday: boolean; detailed: boolean }) {
  const value = result.sensitive ? '' : (result.fields['value'] ?? '')
  return (
    <button type="button" className="ah-outcome-row" onClick={() => openLocation({ project: project.name, itemId: result.id })}>
      <KindMarker kind="result" size={22} />
      <VStack gap={0.5} className="ah-grow ah-min0 ah-start">
        <HStack gap={2} align="center" wrap="wrap">
          <GlobalId gid={result.gid} kind="result" size="xsm" />
          <Text size="xsm" color="secondary">
            {isToday ? 'today' : result.date}
          </Text>
        </HStack>
        <Text size="base" weight="semibold">
          <Inline>{result.title}</Inline>
        </Text>
        {value && (detailed ? <Prose text={value} size="sm" className="ah-soft" /> : (
          <Text size="sm" className="ah-soft ah-clamp-2">
            <Inline>{value}</Inline>
          </Text>
        ))}
      </VStack>
    </button>
  )
}
