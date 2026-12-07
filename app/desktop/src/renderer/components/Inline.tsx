import { Markdown } from '@astryxdesign/core/Markdown'

/** Inline markdown (bold, code, links), with links leaving for the system browser. "~" stays a tilde. */
export function Inline({ children }: { children: string }) {
  return (
    <Markdown
      display="inline"
      autolink="gfm"
      onLinkClick={(href, event) => {
        event.preventDefault()
        void window.hub.openExternal(href)
        return false
      }}
    >
      {children.replace(/~/g, '\\~')}
    </Markdown>
  )
}
