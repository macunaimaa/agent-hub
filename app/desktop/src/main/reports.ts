// Daily project reports written by Claude (`claude -p`) from the project's recent sessions, commits and hub NOW.
// One report per project per day, saved as JSON under userData/reports; the same call names each recent session.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FolderProject, Report, ReportSize, ReportState } from '@shared/workspace'
import { askClaude, run } from './claude'
import type { SessionStore } from './sessions'
import type { UsageLedger } from './usage'
import { localDay } from './transcript'

const SIZE_GUIDE: Record<ReportSize, string> = {
  short: 'About 80 words: one sentence on where the project stands, then 3 to 4 bullets.',
  medium: 'About 200 words, with the three sections below, 2 to 4 bullets each.',
  long: 'About 450 words, with the three sections below; name the sessions and files that matter.',
}

function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

const today = () => localDay(new Date().toISOString())

const clip = (text: string, limit: number) => (text.length > limit ? text.slice(0, limit) + '…' : text)

/** Characters of session text each size may send (about 4 per token). */
const CONTEXT_BUDGET: Record<ReportSize, number> = { short: 14_000, medium: 28_000, long: 56_000 }

/**
 * The sessions a report reads. After a recent report, only what happened since it: the previous report carries
 * the rest, so a daily report reads one day of work instead of seven.
 */
function sessionsContext(project: FolderProject, store: SessionStore, size: ReportSize, since: string): string {
  const chosen = project.sessions.filter((s) => s.ended > since).slice(0, 14)
  let budget = CONTEXT_BUDGET[size]
  const parts: string[] = []
  for (const summary of chosen) {
    const state = store.get(summary.file)
    if (!state) continue
    const fresh = state.turns.filter((t) => t.end > since)
    const turns = fresh.length > 10 ? [...fresh.slice(0, 2), ...fresh.slice(-8)] : fresh
    const lines = [
      `### Session ${summary.id}`,
      `title: ${summary.title}`,
      `when: ${summary.started.slice(0, 16)} → ${summary.ended.slice(0, 16)} · ${summary.prompts} prompts · branch ${summary.branch || '-'}`,
      `files changed: ${summary.files.slice(0, 12).join(', ') || 'none'}`,
      ...turns.map((t) => `- [${t.time.slice(0, 16)}] owner: ${clip(t.prompt.replace(/\s+/g, ' '), 300)}\n  agent: ${clip(t.reply.replace(/\s+/g, ' '), 400)}`),
    ]
    const block = lines.join('\n')
    if (block.length > budget) {
      if (parts.length === 0) parts.push(block.slice(0, budget))
      break
    }
    budget -= block.length
    parts.push(block)
  }
  return parts.join('\n\n')
}

async function gitLog(path: string, since: string): Promise<string> {
  if (!existsSync(join(path, '.git'))) return ''
  try {
    return clip(await run('git', ['log', `--since=${since}`, '--date=short', '--pretty=%ad %h %s', '-n', '40'], { cwd: path, timeout: 8000 }), 4000)
  } catch {
    return ''
  }
}

function buildPrompt(project: FolderProject, size: ReportSize, sessions: string, git: string, now: string, previous: Report | null): string {
  return `You write the daily status report of one software project for its owner, who opens a dashboard and wants to know, in plain text, what is happening.

Project: ${project.name} (${project.path})
Today: ${today()}

Write the report in the language the owner uses in the prompts below.
Length: ${SIZE_GUIDE[size]}
Sections (Markdown, level-3 headings; the short size uses no headings):
### Where it stands — the state of the project today, in one or two sentences.
### What moved — what was done, most recent first; name the day.
### Open — what is unfinished, blocked or waiting on the owner.

Rules: plain, concrete sentences; start bullets with a verb; no praise, no filler, no emoji; never invent facts that are not in the material; say "no activity" if there is none.

Also write one line (at most 14 words, verb first, in the same language) describing what each listed session did.

Answer with JSON only, no code fence: {"report": "<markdown>", "sessions": {"<session id>": "<one line>"}}

## Previous report${previous ? ` (${previous.day}; the sessions below are only those since it — carry forward what is still true)` : ''}
${previous ? previous.text : '(none)'}

## Hub NOW (the agents' own status note)
${now || '(none)'}

## Commits since the previous report (or the last 7 days)
${git || '(none)'}

## Claude Code sessions
${sessions || '(none)'}
`
}

function parseAnswer(raw: string): { report: string; sessions: Record<string, string> } {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const value = JSON.parse(raw.slice(start, end + 1)) as { report?: unknown; sessions?: unknown }
      if (typeof value.report === 'string') {
        const sessions = value.sessions && typeof value.sessions === 'object' ? (value.sessions as Record<string, unknown>) : {}
        return { report: value.report.trim(), sessions: Object.fromEntries(Object.entries(sessions).filter((e): e is [string, string] => typeof e[1] === 'string')) }
      }
    } catch {
      // fall through: keep the text as written
    }
  }
  return { report: raw.trim(), sessions: {} }
}

export interface ReportOptions {
  model: string
  claudePath: string
}

/** A report older than this is not built on: the next one reads the full week again. */
const CARRY_DAYS = 7

export class Reports {
  private states = new Map<string, ReportState>()
  private descriptions: Record<string, string>

  constructor(
    private readonly ledger: UsageLedger,
    private readonly dir: string,
    private readonly onChange: (project: string, state: ReportState) => void,
    private readonly onDescriptions: () => void,
  ) {
    this.descriptions = this.readJson(join(dir, 'descriptions.json'), {})
  }

  get sessionDescriptions(): Record<string, string> {
    return this.descriptions
  }

  private readJson<T>(path: string, fallback: T): T {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as T
    } catch {
      return fallback
    }
  }

  private folder(project: string): string {
    return join(this.dir, createHash('sha1').update(project).digest('hex').slice(0, 16))
  }

  latest(project: string): Report | null {
    const folder = this.folder(project)
    if (!existsSync(folder)) return null
    const last = readdirSync(folder).filter((f) => f.endsWith('.json')).sort().pop()
    return last ? this.readJson<Report | null>(join(folder, last), null) : null
  }

  state(project: string): ReportState {
    return this.states.get(project) ?? { kind: 'idle', report: this.latest(project) }
  }

  private set(project: string, state: ReportState): void {
    this.states.set(project, state)
    this.onChange(project, state)
  }

  /**
   * The first opening of an active project on a new day writes that day's report, unless nothing happened since
   * the last one (it would say the same thing) or today's cap on automatic spending is reached.
   */
  ensureToday(project: FolderProject, store: SessionStore, hubDir: string, size: ReportSize, options: ReportOptions, capUsd: number): void {
    const state = this.state(project.path)
    if (state.kind === 'running' || state.kind === 'error' || state.report?.day === today()) return
    const last = project.sessions[0]
    if (!last || (state.report && last.ended <= state.report.generated)) return
    if (!this.ledger.allowsAutomatic(capUsd)) return
    void this.generate(project, store, hubDir, size, options)
  }

  async generate(project: FolderProject, store: SessionStore, hubDir: string, size: ReportSize, options: ReportOptions): Promise<void> {
    const previous = this.state(project.path)
    if (previous.kind === 'running') return
    this.set(project.path, { kind: 'running', report: previous.report, size })
    try {
      const weekAgo = new Date(Date.now() - CARRY_DAYS * 86400_000).toISOString()
      const base = previous.report && previous.report.generated > weekAgo ? previous.report : null
      const since = base?.generated ?? weekAgo
      const sessions = sessionsContext(project, store, size, since)
      const now = project.hubProject ? clip(readText(join(hubDir, project.hubProject, 'NOW.md')), 2000) : ''
      const prompt = buildPrompt(project, size, sessions, await gitLog(project.path, since), now, base)
      const model = options.model || 'sonnet'
      const { text: raw, usage } = await askClaude(prompt, { model, claudePath: options.claudePath, kind: 'report', project: project.path }, this.ledger)
      const answer = parseAnswer(raw)
      const report: Report = {
        project: project.path,
        day: today(),
        size,
        generated: new Date().toISOString(),
        text: answer.report,
        model,
        usage,
      }
      const folder = this.folder(project.path)
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, `${report.day}.json`), JSON.stringify(report, null, 2))
      if (Object.keys(answer.sessions).length) {
        this.descriptions = { ...this.descriptions, ...answer.sessions }
        writeFileSync(join(this.dir, 'descriptions.json'), JSON.stringify(this.descriptions))
        this.onDescriptions()
      }
      this.set(project.path, { kind: 'idle', report })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.set(project.path, { kind: 'error', report: previous.report, message: /ENOENT/.test(message) ? 'Claude Code was not found. Install it, or set its path in Settings.' : clip(message, 400) })
    }
  }
}
