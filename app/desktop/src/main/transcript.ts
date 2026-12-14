// Reads a Claude Code transcript (~/.claude/projects/<dir>/<session>.jsonl) line by line into prompts and actions.
// The state is plain JSON so a scan can stop at any line and continue later from the same byte offset.
import { relative, isAbsolute } from 'node:path'
import type { PromptTurn, SessionDetail, SessionSummary } from '@shared/workspace'

export interface TranscriptState {
  id: string
  file: string
  /** Bytes of the file already read (always at a line boundary). */
  offset: number
  size: number
  mtimeMs: number
  cwd: string
  branch: string
  aiTitle: string
  customTitle: string
  started: string
  ended: string
  turns: PromptTurn[]
}

const WANTED = new Set(['user', 'assistant', 'ai-title', 'custom-title', 'summary'])
const PROMPT_LIMIT = 4000
const REPLY_LIMIT = 3000
const TARGET_LIMIT = 180
const ACTIONS_PER_TURN = 300
const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

export function emptyTranscript(id: string, file: string): TranscriptState {
  return { id, file, offset: 0, size: 0, mtimeMs: 0, cwd: '', branch: '', aiTitle: '', customTitle: '', started: '', ended: '', turns: [] }
}

const clip = (text: string, limit: number) => (text.length > limit ? text.slice(0, limit - 1).trimEnd() + '…' : text)

/** Text the owner typed, without injected reminders; slash commands read as "/name args". */
/**
 * T3 Code hands a thread from one agent to another by sending the whole history as one prompt; the owner's own
 * words are at its end, after "User message:". Null when `raw` is not a handoff.
 */
export function handoffMessage(raw: string): string | null {
  if (!/^\s*Context handoff \(/.test(raw)) return null
  for (const marker of ['User message:', 'ARGUMENTS:']) {
    const at = raw.lastIndexOf(marker)
    if (at >= 0) return promptText(raw.slice(at + marker.length)) || '(handoff without a message)'
  }
  return '(handoff without a message)'
}

export function promptText(raw: string): string {
  let text = raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
  const command = /<command-name>([^<]*)<\/command-name>/.exec(text)
  if (command) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim() ?? ''
    return [command[1]!.trim(), args].filter(Boolean).join(' ')
  }
  if (/^\s*<(local-command-stdout|local-command-stderr|bash-stdout|bash-stderr|task-notification)>/.test(text)) return ''
  if (/^\s*(Caveat: The messages below|\[Request interrupted)/.test(text)) return ''
  text = text.replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/g, '[pasted text]')
  return text.trim()
}

function actionTarget(input: Record<string, unknown>): string {
  for (const key of ['file_path', 'notebook_path', 'path', 'command', 'url', 'pattern', 'query', 'skill', 'description', 'prompt']) {
    const value = input[key]
    if (typeof value === 'string' && value.trim()) return clip(value.trim().split('\n')[0]!, TARGET_LIMIT)
  }
  return ''
}

/** Path relative to the session folder, or null when the file lives elsewhere (scratchpads, memory, other repos). */
function relativeTo(cwd: string, path: string): string | null {
  if (!isAbsolute(path)) return path
  if (!cwd) return null
  const rel = relative(cwd, path)
  // Shown with forward slashes on every system, so Windows paths read like the rest ("src/a.ts").
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.replace(/\\/g, '/') : null
}

/** Session-level entries start with their type; skipping them unparsed avoids the multi-megabyte request lines. */
function prefixType(line: string): string | null {
  return line.startsWith('{"type":"') ? line.slice(9, line.indexOf('"', 9)) : null
}

interface Block {
  type?: string
  text?: string
  name?: string
  input?: Record<string, unknown>
}

interface Entry {
  type?: string
  isMeta?: boolean
  isSidechain?: boolean
  isCompactSummary?: boolean
  timestamp?: string
  cwd?: string
  gitBranch?: string
  aiTitle?: string
  customTitle?: string
  summary?: string
  message?: { content?: string | Block[] }
}

export function readLine(state: TranscriptState, line: string): void {
  if (!line) return
  const type = prefixType(line)
  if (type !== null && !WANTED.has(type)) return
  // Tool results are most of a transcript's bytes; only their time matters.
  if (type === null && line.includes('"toolUseResult"')) {
    const at = line.lastIndexOf('"timestamp":"')
    if (at >= 0) touch(state, line.slice(at + 13, line.indexOf('"', at + 13)))
    return
  }
  let entry: Entry
  try {
    entry = JSON.parse(line) as Entry
  } catch {
    return
  }
  switch (entry.type) {
    case 'ai-title':
      if (entry.aiTitle) state.aiTitle = entry.aiTitle
      return
    case 'custom-title':
      if (entry.customTitle) state.customTitle = entry.customTitle
      return
    case 'summary':
      if (entry.summary && !state.aiTitle) state.aiTitle = entry.summary
      return
    case 'user':
    case 'assistant':
      break
    default:
      return
  }
  if (entry.isSidechain) return
  // The folder the session started in; a later `cd` inside the session does not move it.
  if (entry.cwd && !state.cwd) state.cwd = entry.cwd
  if (entry.gitBranch) state.branch = entry.gitBranch
  const time = entry.timestamp ?? ''
  if (time) touch(state, time)
  const content = entry.message?.content
  if (entry.type === 'user') {
    if (entry.isMeta || entry.isCompactSummary) return
    const raw = typeof content === 'string' ? content : Array.isArray(content) && content.every((b) => b.type === 'text' || b.type === 'image') ? content.map((b) => b.text ?? '').join('\n') : null
    if (raw === null) return
    const handoff = handoffMessage(raw)
    const prompt = handoff ?? promptText(raw)
    if (!prompt) return
    state.turns.push({ time, end: time, prompt: clip(prompt, PROMPT_LIMIT), reply: '', actions: [], files: [], ...(handoff === null ? {} : { handoff: true }) })
    return
  }
  const turn = state.turns[state.turns.length - 1]
  if (!turn || !Array.isArray(content)) return
  if (time) turn.end = time
  for (const block of content) {
    if (block.type === 'text' && block.text?.trim()) turn.reply = clip(block.text.trim(), REPLY_LIMIT)
    else if (block.type === 'tool_use' && block.name) {
      const input = block.input ?? {}
      if (turn.actions.length < ACTIONS_PER_TURN) turn.actions.push({ tool: block.name, target: actionTarget(input), time })
      const path = typeof input['file_path'] === 'string' ? input['file_path'] : typeof input['notebook_path'] === 'string' ? input['notebook_path'] : ''
      if (FILE_TOOLS.has(block.name) && path && !turn.files.includes(path)) turn.files.push(path)
    }
  }
}

function touch(state: TranscriptState, time: string): void {
  if (!state.started || time < state.started) state.started = time
  if (!state.ended || time > state.ended) state.ended = time
}

/** Local calendar day of an ISO time ("2026-12-11"). */
export function localDay(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Some tools title a session with the prompt's opening words cut short ("Cara, eu gostei do ..."); that is no title. */
function echoesPrompt(title: string, prompt: string): boolean {
  const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase()
  const head = norm(title).replace(/\s*(\.\.\.|…)$/, '')
  return head.length > 0 && norm(prompt).startsWith(head)
}

const firstLine = (text: string, limit: number) => clip(text.split('\n').find((l) => l.trim())?.trim() ?? '', limit)

/** Brief description of a prompt, or '' when none is known yet. */
export type Brief = (prompt: string) => string
const noBrief: Brief = () => ''

export function summarize(state: TranscriptState, description = '', brief: Brief = noBrief): SessionSummary {
  const files: string[] = []
  const pages: string[] = []
  let actions = 0
  let commands = 0
  const days: Record<string, number> = {}
  for (const turn of [...state.turns].reverse()) {
    actions += turn.actions.length
    commands += turn.actions.filter((a) => a.tool === 'Bash').length
    for (const file of [...turn.files].reverse()) {
      const shown = relativeTo(state.cwd, file)
      if (shown === null) continue
      if (/\.html?$/i.test(file) && !pages.includes(file)) pages.push(file)
      if (!files.includes(shown)) files.push(shown)
    }
  }
  const daily: NonNullable<SessionSummary['daily']> = {}
  for (const [index, turn] of state.turns.entries()) {
    const day = localDay(turn.time)
    if (!day) continue
    const summary = firstLine(turn.reply || turn.prompt, 160).replace(/^[#>* -]+/, '').replaceAll('**', '')
    daily[day] = { time: turn.time, turn: index, summary }
    days[day] = (days[day] ?? 0) + 1
  }
  const first = state.turns[0]?.prompt ?? ''
  const last = state.turns[state.turns.length - 1]
  return {
    id: state.id,
    file: state.file,
    cwd: state.cwd,
    branch: state.branch,
    title: [state.customTitle, state.aiTitle].find((t) => t && !echoesPrompt(t, first)) || (first && brief(first)) || firstLine(first, 90) || 'Untitled session',
    description,
    firstPrompt: clip(first, 600),
    lastPrompt: clip(last?.prompt ?? '', 600),
    lastReply: clip(last?.reply ?? '', 900),
    started: state.started,
    ended: state.ended,
    prompts: state.turns.length,
    actions,
    files: files.slice(0, 60),
    pages,
    commands,
    days,
    daily,
  }
}

export function detail(state: TranscriptState, description = '', brief: Brief = noBrief): SessionDetail {
  return {
    ...summarize(state, description, brief),
    turns: state.turns.map((t) => ({ ...t, brief: brief(t.prompt), files: t.files.map((f) => relativeTo(state.cwd, f) ?? f) })),
  }
}

