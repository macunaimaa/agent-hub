import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { useState } from 'react'
import type { DayBar } from '../domain/bars'
import { dayHeader } from '../domain/format'

/** One thin bar per day. Hovering dims the others to 35%, scales the active bar 1.08 and opens a springy tooltip. */
export function StatusBars({ bars, height = 32, today }: { bars: DayBar[]; height?: number; today: string }) {
  const [hovered, setHovered] = useState<string | null>(null)
  const last = bars[bars.length - 1]?.id
  const tooltipSide = (index: number) => (index < 4 ? 'left' : index > bars.length - 5 ? 'right' : 'center')
  return (
    <div className="ah-bars" style={{ height }} role="list" onMouseLeave={() => setHovered(null)}>
      {bars.map((bar, index) => {
        const hot = hovered === bar.id
        return (
          <div
            key={bar.id}
            role="listitem"
            aria-label={`${dayHeader(bar.id, today)}: ${bar.summary.join(', ')}`}
            className="ah-bar"
            data-status={bar.status}
            data-hot={hot || undefined}
            data-dim={hovered !== null && !hot ? '' : undefined}
            data-today={bar.id === last && bar.status !== 'none' ? '' : undefined}
            onMouseEnter={() => setHovered(bar.id)}
          >
            <span className="ah-bar-fill" />
            {bar.id === last && bar.status !== 'none' && <span className="ah-bar-ping" />}
            {hot && (
              <VStack gap={0.5} className="ah-bar-tip" data-side={tooltipSide(index)}>
                <Text size="xsm" weight="bold">
                  {dayHeader(bar.id, today)}
                </Text>
                {bar.summary.map((line) => (
                  <Text key={line} size="xsm" color="secondary">
                    {line}
                  </Text>
                ))}
              </VStack>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function StatusBarsLegend({ trailing }: { trailing?: string }) {
  const item = (cls: string, text: string) => (
    <HStack gap={1} align="center">
      <span className={`ah-legend-swatch ${cls}`} />
      <Text size="xsm" color="secondary">
        {text}
      </Text>
    </HStack>
  )
  return (
    <HStack gap={3} align="center" className="ah-legend">
      {item('ah-ok', 'Recorded')}
      {item('ah-awaiting', 'Waiting for you')}
      {item('ah-alert', 'Unlogged or expired')}
      {trailing && (
        <Text size="xsm" color="secondary" className="ah-legend-end">
          {trailing}
        </Text>
      )}
    </HStack>
  )
}
