// Date and text formatting used across the UI (English, local time).

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const pad = (n: number) => String(n).padStart(2, '0')

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export const todayKey = (now = new Date()) => dayKey(now)

/** The calendar day before "YYYY-MM-DD", in local time. */
export function dayBefore(day: string): string {
  const date = parseDay(day)
  if (!date) return day
  date.setDate(date.getDate() - 1)
  return dayKey(date)
}

/** Local midnight for "YYYY-MM-DD" (never UTC, so day arithmetic matches the owner's calendar). */
export function parseDay(day: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day)
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

/** The hub writes ISO timestamps without a zone (local time), sometimes with one. */
export function parseIso(iso: string): Date | null {
  if (!iso) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return parseDay(iso)
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

export function daysBetween(from: Date, to: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime()
  return Math.round((b - a) / 86_400_000)
}

/** "2026-11-19" -> "19 Nov 2026". Invalid input comes back as it was. */
export function formatDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day)
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined
  if (!m || !month) return day || 'No date'
  return `${Number(m[3])} ${month} ${m[1]}`
}

export function formatTime(iso: string): string {
  const date = parseIso(iso)
  return date && iso.includes('T') ? `${pad(date.getHours())}:${pad(date.getMinutes())}` : ''
}

/** "5 min ago", "2 h ago", "yesterday", "3 days ago", or the date. */
export function relative(iso: string, now = new Date()): string {
  const date = parseIso(iso)
  if (!date) return ''
  const seconds = (now.getTime() - date.getTime()) / 1000
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  return formatDay(dayKey(date))
}

/** "Today · Thu, Nov 19", "Yesterday · Wed, Nov 18", "Tue, Nov 3" (year added when it differs). */
export function dayHeader(day: string, today: string): string {
  const date = parseDay(day)
  const ref = parseDay(today)
  if (!date || !ref) return formatDay(day)
  const base = `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`
  const label = day.slice(0, 4) === today.slice(0, 4) ? base : `${base}, ${date.getFullYear()}`
  const ago = daysBetween(date, ref)
  if (ago === 0) return `Today · ${label}`
  if (ago === 1) return `Yesterday · ${label}`
  return label
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

export function greeting(owner: string, now = new Date()): string {
  const hour = now.getHours()
  const base = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  return owner ? `${base}, ${owner}.` : `${base}.`
}

export interface DueLabel {
  text: string
  overdue: boolean
}

/** "due today", "due in 3 days", "overdue by 2 days" from an ISO date. */
export function dueLabel(iso: string, today: string): DueLabel | null {
  const due = parseDay(iso)
  const ref = parseDay(today)
  if (!due || !ref) return null
  const days = daysBetween(ref, due)
  if (days < -1) return { text: `overdue by ${-days} days`, overdue: true }
  if (days === -1) return { text: 'was due yesterday', overdue: true }
  if (days === 0) return { text: 'due today', overdue: false }
  if (days === 1) return { text: 'due tomorrow', overdue: false }
  return { text: `due in ${days} days`, overdue: false }
}

export function firstLine(text: string, limit = 140): string {
  const line = text
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0)
  if (!line) return ''
  return line.length > limit ? line.slice(0, limit) + '…' : line
}

export function fieldLabel(key: string): string {
  return key ? key.charAt(0).toUpperCase() + key.slice(1) : key
}

export function sentenceCase(text: string): string {
  const first = text.charAt(0)
  return first && first !== first.toUpperCase() ? first.toUpperCase() + text.slice(1) : text
}

export const authorLabel = (author: string): string => {
  if (author === 'owner') return 'You'
  if (author === 'agent') return 'Agent'
  if (author.startsWith('agent:')) return `Agent (${author.slice(6)})`
  return author
}

export const isAgent = (author: string) => author.startsWith('agent')

export function clockTime(value: string): string {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)(?=$|\s)/.exec(value.trim())
  return m ? `${m[1]!.padStart(2, '0')}:${m[2]}` : ''
}

/** Diacritic- and case-insensitive form used for matching. */
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

export type ProseParts = { kind: 'list'; items: string[] } | { kind: 'paragraphs'; items: string[] }

/** Splits text on `sep` outside `code spans`. */
function splitOutsideCode(text: string, sep: RegExp): string[] {
  const parts: string[] = []
  let start = 0
  let inCode = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '`') inCode = !inCode
    if (inCode) continue
    sep.lastIndex = i
    const m = sep.exec(text)
    if (m && m.index === i) {
      parts.push(text.slice(start, i))
      start = i + m[0].length
      i = start - 1
    }
  }
  parts.push(text.slice(start))
  return parts.map((p) => p.trim()).filter(Boolean)
}

// A quote mark that opens or closes a quotation: double quotes, and a single quote not inside a word (so "today's"
// is not a quote).
const QUOTE_MARK = /["“”]|(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/gu
const leavesQuoteOpen = (text: string): boolean => (text.match(QUOTE_MARK)?.length ?? 0) % 2 === 1

/** Rejoins pieces split inside a quotation: "use '; ' as separator" stays one item. */
function keepQuotesWhole(parts: string[], separator: string): string[] {
  const out: string[] = []
  let open: string | null = null
  for (const part of parts) {
    if (open !== null) {
      open += separator + part
      if (leavesQuoteOpen(part)) {
        out.push(open)
        open = null
      }
    } else if (leavesQuoteOpen(part)) {
      open = part
    } else {
      out.push(part)
    }
  }
  if (open !== null) out.push(open)
  return out
}

const SENTENCE_END = /(?<=[.!?])\s+(?=[\p{Lu}\p{N}`"(])/uy

/**
 * A record field as readable pieces: "a; b; c" becomes a bullet list; a long run of sentences becomes short
 * paragraphs of two sentences; anything else stays one paragraph.
 */
export function proseParts(text: string): ProseParts {
  const clean = text.trim()
  const items = keepQuotesWhole(splitOutsideCode(clean, /;\s+/y), '; ').filter((i) => /[\p{L}\p{N}]/u.test(i))
  if (items.length >= 2) return { kind: 'list', items: items.map(capitalizeProse) }
  if (clean.length < 240) return { kind: 'paragraphs', items: clean ? [capitalizeProse(clean)] : [] }
  const sentences = splitOutsideCode(clean, SENTENCE_END)
  const paragraphs: string[] = []
  for (let i = 0; i < sentences.length; i += 2) paragraphs.push(sentences.slice(i, i + 2).join(' '))
  return { kind: 'paragraphs', items: paragraphs.map(capitalizeProse) }
}

/** Capitalizes prose, not code: "pending() …", "app/desktop …" and `code` keep their case. */
function capitalizeProse(text: string): string {
  const word = text.split(/\s/, 1)[0] ?? ''
  return /[`()/._:=]/.test(word) ? text : sentenceCase(text)
}

/** The first sentence, to read as a headline, and what follows it. Code spans never split. */
export function leadAndRest(text: string): { lead: string; rest: string } {
  const sentences = splitOutsideCode(text.trim(), SENTENCE_END)
  return { lead: capitalizeProse(sentences[0] ?? ''), rest: sentences.slice(1).join(' ') }
}

/** Sentences of prose; code spans never split. */
export const sentenceSplit = (text: string): string[] => splitOutsideCode(text.trim(), SENTENCE_END)
