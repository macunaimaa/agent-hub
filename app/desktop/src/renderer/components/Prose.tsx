import { Text } from '@astryxdesign/core/Text'
import { proseParts } from '../domain/format'
import { Inline } from './Inline'

type Size = 'sm' | 'base' | 'lg'

/** A record field as readable text: lists become bullets, long runs of sentences become short paragraphs. */
export function Prose({ text, size = 'base', weight, className }: { text: string; size?: Size; weight?: 'normal' | 'medium'; className?: string }) {
  const parts = proseParts(text)
  if (parts.kind === 'list') {
    return (
      <ul className={['ah-prose-list', className].filter(Boolean).join(' ')}>
        {parts.items.map((item, i) => (
          <li key={i}>
            <Text size={size} weight={weight}>
              <Inline>{item}</Inline>
            </Text>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <div className={['ah-prose', className].filter(Boolean).join(' ')}>
      {parts.items.map((paragraph, i) => (
        <Text key={i} as="p" size={size} weight={weight}>
          <Inline>{paragraph}</Inline>
        </Text>
      ))}
    </div>
  )
}
