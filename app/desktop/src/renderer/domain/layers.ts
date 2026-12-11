// Agent text read in layers, like an onion: a headline for lists and the sidebar, a gist one expansion away, and
// the detail after that. Agents may write Markdown (a first line, then indented bullets); plain text is layered by
// sentence and clause.
import { leadAndRest, sentenceSplit } from './format'

export interface Layers {
  /** At most HEADLINE_MAX characters: what happened, nothing else. */
  headline: string
  /** One or two sentences that say what it means; empty when the headline already says everything. */
  gist: string
  /** The rest, as Markdown or plain prose; empty when there is nothing more. */
  detail: string
}

export const HEADLINE_MAX = 80
const GIST_MAX = 260
/** Where a long first sentence can break into a headline: a colon, a dash, a semicolon, then a comma. */
const CLAUSE_BREAKS = [': ', ' — ', ' – ', '; ', ', ']

/** The last joining word inside the headline budget (English and Portuguese). */
const JOINT_AT_END = / (?:and|with|for|to|because|but|e|com|para|porque|mas|que)(?= )(?!.* (?:and|with|for|to|because|but|e|com|para|porque|mas|que) )/

const stripMarks = (line: string) => line.replace(/^\s*(?:#{1,6}\s+|[-*]\s+)/, '').replace(/^\*\*(.+)\*\*$/, '$1').trim()

function shorten(sentence: string): { headline: string; cut: boolean } {
  if (sentence.length <= HEADLINE_MAX) return { headline: sentence, cut: false }
  for (const mark of CLAUSE_BREAKS) {
    const at = sentence.lastIndexOf(mark, HEADLINE_MAX)
    if (at >= 24) return { headline: sentence.slice(0, at).replace(/[,;:]$/, ''), cut: true }
  }
  // Before a joining word the first part still reads as a whole claim: "… a risk badge | and the chance of …".
  const joint = sentence.slice(0, HEADLINE_MAX).search(JOINT_AT_END)
  if (joint >= 24) return { headline: sentence.slice(0, joint), cut: true }
  const space = sentence.lastIndexOf(' ', HEADLINE_MAX - 1)
  return { headline: sentence.slice(0, space > 24 ? space : HEADLINE_MAX - 1) + '…', cut: true }
}

export function layersOf(text: string): Layers {
  const lines = text.trim().split(/\r?\n/)
  const first = stripMarks(lines[0] ?? '')
  // Plain lines right under the headline are its gist; bullets and anything after them are the detail.
  const firstBullet = lines.findIndex((l, i) => i > 0 && /^\s*(?:[-*]|\d+\.)\s/.test(l))
  const plainEnd = firstBullet < 0 ? lines.length : firstBullet
  const plainBelow = lines.slice(1, plainEnd).join(' ').trim()
  const below = lines.slice(plainEnd).join('\n').trim()
  const { lead, rest: restOfLine } = leadAndRest(first)
  const rest = [restOfLine, plainBelow].filter(Boolean).join(' ')
  const { headline, cut } = shorten(lead)
  const sentences = rest ? sentenceSplit(rest) : []
  // The gist opens with the whole first sentence when the headline had to cut it.
  const gistParts: string[] = cut ? [lead] : []
  while (sentences.length > 0 && (gistParts.length === 0 || gistParts.join(' ').length + sentences[0]!.length <= GIST_MAX)) {
    gistParts.push(sentences.shift()!)
    if (gistParts.length >= 2) break
  }
  const detail = [sentences.join(' '), below].filter(Boolean).join('\n\n')
  return { headline, gist: gistParts.join(' '), detail }
}
