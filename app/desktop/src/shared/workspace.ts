// Folders and Claude Code sessions: what the owner works on, read from disk by the main process.
// Summaries travel in the workspace snapshot; a session's prompts load only when it is opened.

/** One thing the agent did: edited a file, ran a command, read a page. */
export interface Action {
  tool: string
  /** File path, command or query, trimmed. */
  target: string
  time: string
}

/** One prompt from the owner and everything the agent did until the next prompt. */
export interface PromptTurn {
  time: string
  end: string
  prompt: string
  /** The agent's last text before the next prompt: usually its answer. */
  reply: string
  actions: Action[]
  files: string[]
  /** The prompt came inside a handoff from another agent (T3 Code); `prompt` is the owner's message in it. */
  handoff?: boolean
}

/** A turn as the screen shows it: with a few words that say what was asked. */
export interface DescribedTurn extends PromptTurn {
  /** Brief description of the prompt; '' until Claude has written one. */
  brief: string
}

export interface SessionSummary {
  id: string
  /** Absolute path of the .jsonl transcript. */
  file: string
  cwd: string
  branch: string
  /** The session's title in Claude Code, else a description of its first prompt, else that prompt's first line. */
  title: string
  /** One line written by the daily report, when it described this session. */
  description: string
  firstPrompt: string
  lastPrompt: string
  lastReply: string
  started: string
  ended: string
  prompts: number
  actions: number
  /** Files edited or written, relative to cwd when inside it; most recent first. */
  files: string[]
  /** HTML pages the session wrote: shown inline. */
  pages: string[]
  commands: number
  /** Prompts per local day ("2026-12-11": 4). */
  days: Record<string, number>
  daily?: Record<string, { time: string; turn: number; summary: string }>
}

export interface SessionDetail extends SessionSummary {
  turns: DescribedTurn[]
}

export interface FolderProject {
  /** Absolute path; also the project's key. */
  path: string
  name: string
  /** Name of the root folder it was found in ("work"). */
  group: string
  /** Hub project linked by a `.hub` file or the hub's `.roots`. */
  hubProject: string | null
  sessions: SessionSummary[]
  lastActivity: string
}

export interface WorkspaceGroup {
  root: string
  name: string
  projects: FolderProject[]
}

/** A prompt (or its answer) that contains every searched word. */
export interface SessionHit {
  /** Folder project path. */
  project: string
  projectName: string
  file: string
  sessionTitle: string
  turn: number
  field: 'prompt' | 'reply' | 'report' | 'artifact'
  snippet: string
  time: string
}

/** An open Claude Code process for the session: busy answering, or idle and waiting for the owner. */
export type LiveState = 'working' | 'waiting'

export interface WorkspaceSnapshot {
  generated: string
  groups: WorkspaceGroup[]
  /** Session id → state, only for sessions whose Claude Code process is alive. */
  live: Record<string, LiveState>
  /** False while the first scan of ~/.claude/projects runs. */
  ready: boolean
  scanned: number
  total: number
}

export type ReportSize = 'short' | 'medium' | 'long'

export interface Report {
  project: string
  day: string
  size: ReportSize
  generated: string
  text: string
  model: string
  /** What writing it cost (absent on reports written before costs were kept). */
  usage?: UsageEntry
  /** The labels sent to Claude and what each points to; a citation not in here is never a link. */
  sources?: Record<string, ReportSource>
}

export type ReportSource = { kind: 'prompt'; file: string; turn: number; title: string } | { kind: 'commit' }

/** One Claude call the app made on its own behalf. */
export interface UsageEntry {
  time: string
  kind: 'report' | 'titles'
  model: string
  project: string
  /** New input tokens, cache writes included. */
  inputTokens: number
  outputTokens: number
  /** Input tokens read from the prompt cache (about a tenth of the price). */
  cacheTokens: number
  costUsd: number
  ms: number
}

export interface UsageTotals {
  calls: number
  inputTokens: number
  outputTokens: number
  cacheTokens: number
  costUsd: number
}

export interface UsageSummary {
  today: UsageTotals
  week: UsageTotals
  all: UsageTotals
  byKind: Partial<Record<UsageEntry['kind'], UsageTotals>>
  /** Daily cap on automatic calls in US dollars; 0 means none. */
  capUsd: number
  recent: UsageEntry[]
}

export type ReportState =
  | { kind: 'idle'; report: Report | null }
  | { kind: 'running'; report: Report | null; size: ReportSize }
  | { kind: 'error'; report: Report | null; message: string }
