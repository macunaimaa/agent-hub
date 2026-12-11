import { Markdown } from '@astryxdesign/core/Markdown'
import { Text } from '@astryxdesign/core/Text'
import { proseParts } from '../domain/format'
import { Inline } from './Inline'

type Size = 'sm' | 'base' | 'lg'

/** A record field as readable text: lists become bullets, long runs of sentences become short paragraphs. */
export function Prose({ text, size = 'base', weight, className }: { text: string; size?: Size; weight?: 'normal' | 'medium'; className?: string }) {
  // Text the agent already structured (Markdown over several lines) renders as written.
  if (text.includes('\n')) {
    return (
      <div className={['ah-prose ah-prose-md', className].filter(Boolean).join(' ')} data-size={size}>
        <Markdown
          density="compact"
          headingLevelStart={4}
          onLinkClick={(href, event) => {
            event.preventDefault()
            void window.hub.openExternal(href)
            return false
          }}
        >
          {text.replace(/~/g, '\\~')}
        </Markdown>
      </div>
    )
  }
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
