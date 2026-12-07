// Typed domain model of `hub snapshot` (contract v0.2, snapshot version 3).
// Only `parse.ts` builds these values from JSON; everything else trusts the types.

export type Gid = string & { readonly __brand: 'Gid' }

export const ITEM_KINDS = ['decision', 'result', 'need', 'question', 'session', 'viz'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]

export const RECORD_STATES = [
  'proposed',
  'accepted',
  'superseded',
  'pending',
  'unverified',
  'answered',
  'resolved',
] as const
export type RecordState = (typeof RECORD_STATES)[number]

export type ExplanationState = '' | 'missing' | 'draft' | 'ready'
export type Impact = 'high' | 'medium' | 'low' | ''

export interface Commit {
  hash: string
  title: string
  date: string
  repo: string
}

export interface Explanation {
  summary: string
  impact: Impact
  explanation: string
  why: string
  alternatives: string
  assumptions: string
  source: string
  deadline: string
  fallback: string
  accountable: string
  agent: string
  expires: string
}

export interface Turn {
  time: string
  text: string
}

export interface Item {
  id: string
  gid: Gid
  kind: ItemKind
  date: string
  title: string
  fields: Record<string, string>
  status: string
  state: RecordState | ''
  file: string
  text: string
  order: number
  done: boolean | null
  answer: string
  owner: string
  project: string
  projectExplicit: boolean
  sensitive: boolean
  expired: boolean
  overdue: boolean
  commits: Commit[]
  explain: Explanation
  explanationState: ExplanationState
  turns: Turn[]
  /** Absolute path of an HTML page (viz only). */
  path: string
  mtime: string
}

export type AnnotationType =
  | 'comment'
  | 'later'
  | 'ask_agent'
  | 'understood'
  | 'unclear'
  | 'reply'
  | 'promote'
  | 'archive'

export type TargetType = 'item' | 'viz' | 'session' | 'project'

export interface AnnotationTarget {
  type: TargetType
  id: string
  file: string
  exact: string
  prefix: string
  suffix: string
}

export type ThreadState = 'queued' | 'answered' | 'later' | 'note' | 'archived'

export interface ThreadMessage {
  id: string
  t: string
  author: string
  type: string
  text: string
  parent: string
}

export interface Thread {
  id: string
  t: string
  author: string
  type: AnnotationType
  target: AnnotationTarget
  text: string
  replies: ThreadMessage[]
  state: ThreadState
  promoted: boolean
  lastT: string
  lastAuthor: string
}

export type SignalKind = 'review' | 'blocker' | 'pending' | 'context'

export interface Signal {
  kind: SignalKind
  title: string
  reason: string
  sources: string[]
}

export interface Overview {
  signals: Signal[]
  decision: string
  result: string
}

export interface UnloggedSession {
  session: string
  agent: string
  started: string
  cwd: string
  worked: boolean
  file: string
}

export interface Counts {
  decisions: number
  results: number
  openQuestions: number
  openNeeds: number
  viz: number
  sessions: number
}

export interface Project {
  name: string
  path: string
  now: Record<string, string>
  nowText: string
  activity: string
  items: Item[]
  threads: Thread[]
  agentQueue: string[]
  overview: Overview
  unloggedSessions: UnloggedSession[]
  counts: Counts
}

export interface Pending {
  gid: Gid
  project: string
  id: string
  kind: ItemKind
  state: RecordState | ''
  title: string
  deadline: string
  expires: string
  fallback: string
  accountable: string
  overdue: boolean
  expired: boolean
  answer: string
  sensitive: boolean
  assumption: string
}

export type Severity = 'error' | 'warning' | 'info'

export interface HealthIssue {
  project: string
  severity: Severity
  message: string
}

export interface Snapshot {
  version: 3
  generated: string
  hub: string
  owner: string
  active: string | null
  projects: Project[]
  needsYou: Pending[]
  health: HealthIssue[]
}

export interface StatusReply {
  gid: string
  state: string
  /** Raw status label written before the change, exactly as in the markdown. */
  previous: string
}
