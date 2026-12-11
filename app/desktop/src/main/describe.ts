// A few words for each prompt ("Add folder projects to Settings"), so lists show what was asked instead of the
// raw text. Written by Claude Haiku in batches, cached on disk by the prompt's hash, never asked twice.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { askClaude } from './claude'
import type { UsageLedger } from './usage'

const BATCH = 15
const MODEL = 'haiku'

const keyOf = (prompt: string) => createHash('sha1').update(prompt).digest('hex').slice(0, 20)

function instructions(prompts: string[]): string {
  // The opening of a prompt says what it asks; the rest is detail the title does not need.
  const list = prompts.map((p, i) => `${i + 1}. ${p.slice(0, 600).replace(/\s+/g, ' ')}`).join('\n')
  return `Below are prompts a person sent to a coding agent. Give each one a short task title that says what the person wants done: at most 8 words, imperative verb first, in the language of the prompt, no quotes, no final period. Name the task itself (for example "Add root folders that import subfolders as projects"); never start with words like ask, request, pedir or solicitar, and never copy greetings or opening words.

Answer with one JSON object only, mapping each prompt number to its title: {"1": "…", "2": "…"}.

${list}
`
}

/** Titles by position; a prompt the answer skipped stays undefined. */
function parseTitles(raw: string, count: number): (string | undefined)[] {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('unreadable answer')
  const value = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
  return Array.from({ length: count }, (_, i) => {
    const title = value[String(i + 1)]
    return typeof title === 'string' && title.trim() ? title.trim().replace(/\.$/, '') : undefined
  })
}

export class PromptDescriptions {
  private cache: Record<string, string>
  private queue = new Map<string, string>()
  private failed = new Set<string>()
  private running = false
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly file: string,
    private readonly claudePath: () => string,
    private readonly onChange: () => void,
    private readonly ledger: UsageLedger,
    /** False once today's cap on automatic spending is reached. */
    private readonly allowed: () => boolean,
  ) {
    try {
      this.cache = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>
    } catch {
      this.cache = {}
    }
  }

  /** The description, or '' after asking for one (the change event fires when it arrives). */
  get(prompt: string): string {
    if (!prompt) return ''
    const key = keyOf(prompt)
    const known = this.cache[key]
    if (known !== undefined) return known
    if (!this.failed.has(key) && !this.queue.has(key)) {
      this.queue.set(key, prompt)
      if (this.timer) clearTimeout(this.timer)
      this.timer = setTimeout(() => void this.flush(), 400)
    }
    return ''
  }

  private async flush(): Promise<void> {
    if (this.running || this.queue.size === 0) return
    if (!this.allowed()) return this.queue.clear()
    this.running = true
    const batch = [...this.queue.entries()].slice(0, BATCH)
    for (const [key] of batch) this.queue.delete(key)
    try {
      const { text: raw } = await askClaude(
        instructions(batch.map(([, p]) => p)),
        { model: MODEL, claudePath: this.claudePath(), kind: 'titles', project: '', timeout: 120_000 },
        this.ledger,
      )
      const titles = parseTitles(raw, batch.length)
      batch.forEach(([key], i) => {
        const title = titles[i]
        if (title) this.cache[key] = title
        else this.failed.add(key)
      })
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(this.file, JSON.stringify(this.cache))
      this.onChange()
    } catch {
      // Claude missing or offline: keep showing the prompt's first line; try again next launch.
      for (const [key] of batch) this.failed.add(key)
    } finally {
      this.running = false
      if (this.queue.size) void this.flush()
    }
  }
}
