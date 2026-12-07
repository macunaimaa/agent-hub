// The only place that turns CLI JSON into typed values (boundary discipline: parse once, trust types after).
import {
  ITEM_KINDS,
  RECORD_STATES,
  type AnnotationTarget,
  type AnnotationType,
  type Commit,
  type Counts,
  type Explanation,
  type ExplanationState,
  type Gid,
  type HealthIssue,
  type Impact,
  type Item,
  type ItemKind,
  type Overview,
  type Pending,
  type Project,
  type RecordState,
  type Severity,
  type Signal,
  type SignalKind,
  type Snapshot,
  type StatusReply,
  type Thread,
  type ThreadMessage,
  type ThreadState,
  type TargetType,
  type Turn,
  type UnloggedSession,
} from './model'

export class ParseError extends Error {
  constructor(path: string, expected: string) {
    super(`Unexpected hub output at ${path}: expected ${expected}`)
    this.name = 'ParseError'
  }
}

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function obj(v: unknown, path: string): Obj {
  if (!isObj(v)) throw new ParseError(path, 'an object')
  return v
}

function list(v: unknown, path: string): unknown[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) throw new ParseError(path, 'an array')
  return v
}

/** The CLI sends "" or null where there is no value; both become "". */
function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return fallback
}

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const bool = (v: unknown): boolean => v === true
const optBool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
}

function strMap(v: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!isObj(v)) return out
  for (const [key, value] of Object.entries(v)) out[key] = str(value)
  return out
}

function parseExplanation(v: unknown): Explanation {
  const e = isObj(v) ? v : {}
  return {
    summary: str(e['summary']),
    impact: oneOf<Impact>(e['impact'], ['high', 'medium', 'low', ''], ''),
    explanation: str(e['explanation']),
    why: str(e['why']),
    alternatives: str(e['alternatives']),
    assumptions: str(e['assumptions']),
    source: str(e['source']),
    deadline: str(e['deadline']),
    fallback: str(e['fallback']),
    accountable: str(e['accountable']),
    agent: str(e['agent']),
    expires: str(e['expires']),
  }
}

function parseCommit(v: unknown): Commit {
  const c = obj(v, 'commit')
  return { hash: str(c['hash']), title: str(c['title']), date: str(c['date']), repo: str(c['repo']) }
}

function parseTurn(v: unknown): Turn {
  const t = obj(v, 'turn')
  return { time: str(t['time']), text: str(t['text']) }
}

const STATE_OR_EMPTY = ['', ...RECORD_STATES] as const
const EXPLANATION_STATES = ['', 'missing', 'draft', 'ready'] as const

function parseItem(v: unknown, project: string): Item {
  const i = obj(v, `projects[${project}].items[]`)
  const id = str(i['id'])
  const itemProject = str(i['project'], project)
  return {
    id,
    gid: str(i['gid'], `${itemProject}/${id}`) as Gid,
    kind: oneOf<ItemKind>(i['kind'], ITEM_KINDS, 'result'),
    date: str(i['date']),
    title: str(i['title']),
    fields: strMap(i['fields']),
    status: str(i['status']),
    state: oneOf<RecordState | ''>(i['state'], STATE_OR_EMPTY, ''),
    file: str(i['file']),
    text: str(i['text']),
    order: num(i['order']),
    done: optBool(i['done']),
    answer: str(i['answer']),
    owner: str(i['owner']),
    project: itemProject,
    projectExplicit: bool(i['project_explicit']),
    sensitive: bool(i['sensitive']),
    expired: bool(i['expired']),
    overdue: bool(i['overdue']),
    commits: list(i['commits'], 'commits').map(parseCommit),
    explain: parseExplanation(i['explain']),
    explanationState: oneOf<ExplanationState>(i['explanation_state'], EXPLANATION_STATES, ''),
    turns: list(i['turns'], 'turns').map(parseTurn),
    path: str(i['path']),
    mtime: str(i['mtime']),
  }
}

const TARGET_TYPES = ['item', 'viz', 'session', 'project'] as const
const ANNOTATION_TYPES = [
  'comment',
  'later',
  'ask_agent',
  'understood',
  'unclear',
  'reply',
  'promote',
  'archive',
] as const
const THREAD_STATES = ['queued', 'answered', 'later', 'note', 'archived'] as const

function parseTarget(v: unknown): AnnotationTarget {
  const t = isObj(v) ? v : {}
  return {
    type: oneOf<TargetType>(t['type'], TARGET_TYPES, 'project'),
    id: str(t['id']),
    file: str(t['file']),
    exact: str(t['exact']),
    prefix: str(t['prefix']),
    suffix: str(t['suffix']),
  }
}

function parseMessage(v: unknown): ThreadMessage {
  const m = obj(v, 'reply')
  return {
    id: str(m['id']),
    t: str(m['t']),
    author: str(m['author']),
    type: str(m['type']),
    text: str(m['text']),
    parent: str(m['parent']),
  }
}

function parseThread(v: unknown): Thread {
  const t = obj(v, 'thread')
  const replies = list(t['replies'], 'replies').map(parseMessage)
  const last = replies[replies.length - 1]
  return {
    id: str(t['id']),
    t: str(t['t']),
    author: str(t['author']),
    type: oneOf<AnnotationType>(t['type'], ANNOTATION_TYPES, 'comment'),
    target: parseTarget(t['target']),
    text: str(t['text']),
    replies,
    state: oneOf<ThreadState>(t['state'], THREAD_STATES, 'note'),
    promoted: bool(t['promoted']),
    lastT: str(t['last_t'], last?.t ?? str(t['t'])),
    lastAuthor: str(t['last_author'], last?.author ?? str(t['author'])),
  }
}

const SIGNAL_KINDS = ['review', 'blocker', 'pending', 'context'] as const

function parseOverview(v: unknown): Overview {
  const o = isObj(v) ? v : {}
  const signals: Signal[] = list(o['signals'], 'overview.signals').map((raw) => {
    const s = obj(raw, 'signal')
    return {
      kind: oneOf<SignalKind>(s['kind'], SIGNAL_KINDS, 'context'),
      title: str(s['title']),
      reason: str(s['reason']),
      sources: list(s['sources'], 'sources').map((x) => str(x)),
    }
  })
  return { signals, decision: str(o['decision']), result: str(o['result']) }
}

function parseUnlogged(v: unknown): UnloggedSession {
  const u = obj(v, 'unlogged session')
  return {
    session: str(u['session']),
    agent: str(u['agent']),
    started: str(u['started']),
    cwd: str(u['cwd']),
    worked: bool(u['worked']),
    file: str(u['file']),
  }
}

function parseCounts(v: unknown): Counts {
  const c = isObj(v) ? v : {}
  return {
    decisions: num(c['decisions']),
    results: num(c['results']),
    openQuestions: num(c['open_questions']),
    openNeeds: num(c['open_needs']),
    viz: num(c['viz']),
    sessions: num(c['sessions']),
  }
}

function parseProject(v: unknown): Project {
  const p = obj(v, 'projects[]')
  const name = str(p['name'])
  return {
    name,
    path: str(p['path']),
    now: strMap(p['now']),
    nowText: str(p['now_text']),
    activity: str(p['activity']),
    items: list(p['items'], `projects[${name}].items`).map((raw) => parseItem(raw, name)),
    threads: list(p['annotations'], `projects[${name}].annotations`).map(parseThread),
    agentQueue: list(p['agent_queue'], 'agent_queue').map((x) => str(x)),
    overview: parseOverview(p['overview']),
    unloggedSessions: list(p['unlogged_sessions'], 'unlogged_sessions').map(parseUnlogged),
    counts: parseCounts(p['counts']),
  }
}

function parsePending(v: unknown): Pending {
  const p = obj(v, 'needs_you[]')
  const project = str(p['project'])
  const id = str(p['id'])
  return {
    gid: str(p['gid'], `${project}/${id}`) as Gid,
    project,
    id,
    kind: oneOf<ItemKind>(p['kind'], ITEM_KINDS, 'question'),
    state: oneOf<RecordState | ''>(p['state'], STATE_OR_EMPTY, ''),
    title: str(p['title']),
    deadline: str(p['deadline']),
    expires: str(p['expires']),
    fallback: str(p['fallback']),
    accountable: str(p['accountable']),
    overdue: bool(p['overdue']),
    expired: bool(p['expired']),
    answer: str(p['answer']),
    sensitive: bool(p['sensitive']),
    assumption: str(p['assumption']),
  }
}

const SEVERITIES = ['error', 'warning', 'info'] as const

function parseHealth(v: unknown): HealthIssue {
  const h = obj(v, 'health[]')
  return {
    project: str(h['project']),
    severity: oneOf<Severity>(h['severity'], SEVERITIES, 'info'),
    message: str(h['message']),
  }
}

export function parseSnapshotValue(value: unknown): Snapshot {
  const root = obj(value, 'snapshot')
  const version = num(root['version'])
  if (version !== 3) {
    throw new Error(
      `This Agent Hub needs a hub that emits snapshot version 3 (found ${version || 'none'}). ` +
        'Update the hub CLI and run `hub migrate`.',
    )
  }
  const active = root['active']
  return {
    version: 3,
    generated: str(root['generated']),
    hub: str(root['hub']),
    owner: str(root['owner']),
    active: typeof active === 'string' && active ? active : null,
    projects: list(root['projects'], 'projects').map(parseProject),
    needsYou: list(root['needs_you'], 'needs_you').map(parsePending),
    health: list(root['health'], 'health').map(parseHealth),
  }
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('The hub CLI did not return JSON: ' + text.slice(0, 200).trim())
  }
}

export const parseSnapshot = (text: string): Snapshot => parseSnapshotValue(parseJson(text))

export function parseStatusReply(text: string): StatusReply {
  const r = obj(parseJson(text), 'status reply')
  return { gid: str(r['gid']), state: str(r['state']), previous: str(r['previous']) }
}
