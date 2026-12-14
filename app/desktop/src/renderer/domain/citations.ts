// A report's citations ("[S2.5]", "[a1b2c3d]") become links to the prompt or plain commit hashes.
// Only labels the app really sent to Claude count; a label-shaped one it did not send is dropped, never linked.
// Other brackets ("[WIP]", "foo[10]") and code are left exactly as written.
import type { ReportSource } from '@shared/workspace'

export const SOURCE_SCHEME = 'hubsrc:'

const CITATION = /[ \t]*\[(S\d+\.\d+|[0-9a-f]{7,40})\](?!\()/g
const CODE = /(```[\s\S]*?```|`[^`\n]*`)/

export function linkCitations(text: string, sources: Record<string, ReportSource> | undefined): string {
  if (!sources) return text
  return text
    .split(CODE)
    .map((part, i) => {
      if (i % 2 === 1) return part
      return part
        .replace(CITATION, (_match, label: string) => {
          if (!Object.hasOwn(sources, label)) return ''
          // Each citation keeps its own space, so two commits side by side stay two code spans.
          const source = sources[label]!
          return source.kind === 'prompt' ? ` [View prompt ${source.turn + 1}](${SOURCE_SCHEME}${encodeURIComponent(label)})` : ` \`${label}\``
        })
        .replace(/\(inference\)/g, '*(inference)*')
    })
    .join('')
}
