// Daily project reports written by Claude (`claude -p`) from the project's recent sessions, commits and hub NOW.
// One report per project per day, saved as JSON under userData/reports; the same call names each recent session.
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FolderProject, Report, ReportSize, ReportState } from '@shared/workspace'
import type { SessionStore } from './sessions'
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

function run(command: string, args: string[], options: { cwd: string; input?: string; timeout: number }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: process.env, windowsHide: true, shell: process.platform === 'win32' })
    let out = ''
    let err = ''
    const timer = setTimeout(() => child.kill(), options.timeout)
    child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')))
    child.stderr.on('data', (d: Buffer) => (err += d.toString('utf8')))
    child.on('error', (e) => (clearTimeout(timer), reject(e)))
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve(out)
      else reject(new Error(err.trim() || out.trim() || `${command} exited with ${code}`))
    })
    child.stdin.end(options.input ?? '')
  })
}

/** Apps opened from the Dock do not get the shell's PATH, where `claude` usually lives (nvm, ~/.local/bin). */
let claudeBinary: Promise<string> | null = null
function findClaude(override: string): Promise<string> {
  if (override.trim()) return Promise.resolve(override.trim())
  if (process.platform === 'win32') return Promise.resolve('claude')
  claudeBinary ??= new Promise((resolve) => {
    const shell = process.env['SHELL'] || '/bin/zsh'
    execFile(shell, ['-ilc', 'command -v claude'], { timeout: 8000 }, (error, stdout) => {
      const path = stdout.trim().split('\n').pop()?.trim()
      resolve(!error && path && existsSync(path) ? path : 'claude')
    })
  })
  return claudeBinary
}

const clip = (text: string, limit: number) => (text.length > limit ? text.slice(0, limit) + '…' : text)

function sessionsContext(project: FolderProject, store: SessionStore): string {
  const since = new Date(Date.now() - 7 * 86400_000).toISOString()
  const recent = project.sessions.filter((s) => s.ended >= since)
  const chosen = (recent.length >= 3 ? recent : project.sessions.slice(0, 5)).slice(0, 14)
  let budget = 70_000
  const parts: string[] = []
  for (const summary of chosen) {
    const state = store.get(summary.file)
    if (!state) continue
    const turns = state.turns.length > 12 ? [...state.turns.slice(0, 3), ...state.turns.slice(-9)] : state.turns
    const lines = [
      `### Session ${summary.id}`,
      `title: ${summary.title}`,
      `when: ${summary.started} → ${summary.ended} · ${summary.prompts} prompts · ${summary.actions} actions · branch ${summary.branch || '-'}`,
      `files changed: ${summary.files.slice(0, 15).join(', ') || 'none'}`,
      ...turns.map((t) => `- [${t.time.slice(0, 16)}] owner: ${clip(t.prompt.replace(/\s+/g, ' '), 400)}\n  agent: ${clip(t.reply.replace(/\s+/g, ' '), 500)}`),
    ]
    const block = lines.join('\n')
    if (block.length > budget) break
    budget -= block.length
    parts.push(block)
  }
  return parts.join('\n\n')
}

async function gitLog(path: string): Promise<string> {
  if (!existsSync(join(path, '.git'))) return ''
  try {
    return clip(await run('git', ['log', '--since=7 days ago', '--date=short', '--pretty=%ad %h %s', '-n', '40'], { cwd: path, timeout: 8000 }), 6000)
  } catch {
    return ''
  }
}

function buildPrompt(project: FolderProject, size: ReportSize, sessions: string, git: string, now: string): string {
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

## Hub NOW (the agents' own status note)
${now || '(none)'}

## Commits, last 7 days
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

export class Reports {
  private states = new Map<string, ReportState>()
  private descriptions: Record<string, string>

  constructor(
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

  /** The first opening of an active project on a new day writes that day's report. */
  ensureToday(project: FolderProject, store: SessionStore, hubDir: string, size: ReportSize, options: ReportOptions): void {
    const state = this.state(project.path)
    if (state.kind === 'running' || state.kind === 'error' || state.report?.day === today()) return
    if (project.sessions.length === 0) return
    void this.generate(project, store, hubDir, size, options)
  }

  async generate(project: FolderProject, store: SessionStore, hubDir: string, size: ReportSize, options: ReportOptions): Promise<void> {
    const previous = this.state(project.path)
    if (previous.kind === 'running') return
    this.set(project.path, { kind: 'running', report: previous.report, size })
    try {
      const sessions = sessionsContext(project, store)
      const now = project.hubProject ? clip(readText(join(hubDir, project.hubProject, 'NOW.md')), 3000) : ''
      const prompt = buildPrompt(project, size, sessions, await gitLog(project.path), now)
      const claude = await findClaude(options.claudePath)
      // No settings, hooks, MCP servers or tools: a plain text call that leaves no session behind.
      const raw = await run(
        claude,
        ['-p', '--model', options.model || 'sonnet', '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--no-session-persistence', '--output-format', 'text'],
        { cwd: tmpdir(), input: prompt, timeout: 180_000 },
      )
      const answer = parseAnswer(raw)
      const report: Report = { project: project.path, day: today(), size, generated: new Date().toISOString(), text: answer.report, model: options.model || 'sonnet' }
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
