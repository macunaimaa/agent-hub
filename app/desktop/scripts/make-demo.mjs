#!/usr/bin/env node
// Builds a demo hub (on-disk, contract v0.2 names) and a matching snapshot-v3 fixture, with dates relative to today.
//   node scripts/make-demo.mjs <outDir> [--cli]   (--cli copies hub.py + _template so the real CLI can run on it)
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = resolve(process.argv[2] ?? './demo')
const withCli = process.argv.includes('--cli')
const hubDir = join(out, 'hub')

const pad = (n) => String(n).padStart(2, '0')
const now = new Date()
const day = (ago) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const stamp = (ago, time) => `${day(ago)}T${time}:00`

// ---- data -------------------------------------------------------------------------------------------
const OWNER = 'Ana'

const atlas = {
  name: 'atlas',
  now: {
    updated: `${day(0)} · claude`,
    goal: 'show route latency by region so the team can choose a cache policy',
    'left off': 'latency map built; two cache decisions wait for review',
    'next step': 'measure the cache again with real load after Ana decides the validity',
    'blocked by': 'nothing',
  },
  decisions: [
    {
      n: 1, ago: 12, status: 'accepted', title: 'Keep the route cache in memory, per instance', task: 'cache',
      summary: 'Each server keeps its own route cache, so a restart only costs a few slow requests.',
      context: 'Routes were recomputed on every request and latency doubled at peak hours.',
      decision: 'in-memory cache per instance with a 5 minute validity', why: 'simple to operate and easy to undo', alternatives: 'shared Redis cache: one more service to run',
      agent: 'claude', accountable: 'Ana', impact: 'medium',
    },
    {
      n: 2, ago: 9, status: 'accepted', title: 'Measure latency per region, not per city', task: 'latency-map',
      summary: 'The latency map groups cities into six regions so the numbers are large enough to trust.',
      context: 'Per-city samples had fewer than 30 requests on most days.',
      decision: 'aggregate by the six regions defined in regions.md', why: 'samples per city were too small to compare', alternatives: 'keep cities and show confidence bars',
      agent: 'claude', accountable: 'Ana', impact: 'low',
    },
    {
      n: 3, ago: 0, status: 'proposed', title: '15-minute cache validity at peak hours', task: 'cache',
      summary: 'During peak hours, routes stay cached for 15 minutes instead of 5, cutting slow requests by about a third.',
      context: 'Peak hours concentrate roadworks and accidents, which invalidate routes. A longer validity trades freshness for speed.',
      decision: '15 minutes between 07:00-09:30 and 17:00-19:30, 5 minutes otherwise',
      why: 'the 1,000-query comparison shows the hit rate rises from 61% to 84% at peak',
      alternatives: 'keep 5 minutes everywhere: simpler, but 3x more recomputation at peak',
      assumptions: 'peak hours stay the same across seasons', source: 'R-001 · 1,000-query comparison with and without cache',
      deadline: day(-3), fallback: 'I keep one hour and record it as pending', accountable: 'Ana', agent: 'claude', impact: 'high',
      explanation: `viz/${day(0)}_D-003-cache-validity.html`,
      commits: [{ hash: '3f9c2a41b7d0', title: 'cache: peak-hours validity behind a flag', date: day(0), repo: '/work/atlas' }],
    },
    {
      n: 4, ago: 0, status: 'proposed', title: 'Swap the heat map for a line map', task: 'latency-map',
      summary: '',
      context: '', decision: 'draw routes as lines colored by latency instead of a heat map of points', why: 'why not recorded',
      agent: 'claude', accountable: 'Ana', impact: 'medium',
    },
  ],
  results: [
    { n: 1, ago: 0, title: 'Route comparison with and without cache over 1,000 queries', value: 'hit rate 61% → 84% at peak, p95 latency 840 ms → 310 ms', source: 'bench/cache_compare.py, seed 7', task: 'cache', status: 'unverified' },
    { n: 2, ago: 8, title: 'Latency by region, last 7 days', value: 'median 120-260 ms; the south region is the slowest', source: 'logs/latency-2.parquet', task: 'latency-map', status: '' },
  ],
  questions: [
    { n: 1, ago: 2, title: 'When do we revisit the cache?', assumption: 'every quarter', ifWrong: 'stale policy for up to three months', answer: '', done: false },
  ],
  needs: [],
  sessions: [
    {
      file: `${day(0)}_claude-7c1e9a02.md`, ago: 0, agent: 'claude', request: 'compare the routes with and without cache and propose a validity for peak hours', task: 'cache',
      turns: [
        { time: '09:40', done: 'compared the routes with and without cache over 1,000 queries; hit rate rose from 61% to 84% at peak', files: 'bench/cache_compare.py — new script', records: 'R-001' },
        { time: '10:15', done: 'found the peak hours and proposed a 15-minute cache for them', files: 'atlas/cache.py — peak window, config/cache.yaml', records: 'D-003' },
        { time: '14:49', done: 'built the latency map by region for review', files: 'viz/latency-map.html', records: 'D-004, R-002' },
      ],
    },
    {
      file: `${day(9)}_claude-1a2b3c4d.md`, ago: 9, agent: 'claude', request: 'group the latency samples so they are large enough to compare', task: 'latency-map',
      turns: [{ time: '16:20', done: 'grouped the cities into six regions and rebuilt the latency numbers', files: 'regions.md, atlas/latency.py', records: 'D-002' }],
    },
  ],
  unlogged: [{ session: 'a41f09', agent: 'codex', ago: 1, time: '18:02', cwd: '/Users/ana/work/atlas', worked: true }],
  viz: [
    { file: `${day(0)}_D-003-cache-validity.html`, ago: 0, title: 'D-003 · 15-minute cache at peak hours', kind: 'explain' },
    { file: 'latency-map.html', ago: 0, title: 'Latency by region', kind: 'map' },
    { file: `${day(9)}_regions-overview.html`, ago: 9, title: 'The six regions', kind: 'plain' },
  ],
  threads: [
    {
      id: 'A-demo-1', ago: 0, time: '11:05', author: 'owner', type: 'ask_agent', target: { type: 'item', id: 'D-003' }, text: 'What happens if a road closes while the route is cached?', state: 'answered',
      replies: [{ id: 'R-demo-1', time: '11:20', author: 'agent:claude', text: 'The cache entry expires with the road alert: closures invalidate the affected routes immediately, so the 15 minutes only apply to routes with no alert.' }],
    },
  ],
}

const workshop = {
  name: 'workshop',
  now: {
    updated: `${day(1)} · claude`,
    goal: 'standardize the test reports',
    'left off': 'report template approved and applied to the first report',
    'next step': 'apply the template to the remaining three reports',
    'blocked by': 'integration environment access',
  },
  decisions: [
    {
      n: 1, ago: 4, status: 'accepted', title: 'One report template for every test run', task: 'reports',
      summary: 'Every test run produces the same one-page report, so reviewers always know where to look.',
      context: 'Three different report layouts were in use.', decision: 'adopt the template in reports/template.md', why: 'reviewers compare runs side by side', agent: 'claude', accountable: 'Ana', impact: 'low',
    },
    {
      n: 2, ago: 3, status: 'proposed', title: 'Customer names in the report header', task: 'reports', sensitive: true,
      summary: 'Reports would show the customer name in the header, taken from the signed contract.',
      context: 'Customer names come from the contract file and are personal data.', decision: 'show the customer name only in the PDF, never in the web view',
      why: 'the contract allows it for delivery documents only', agent: 'claude', accountable: 'Ana', impact: 'medium',
    },
  ],
  results: [],
  questions: [],
  needs: [{ n: 1, ago: 5, title: 'Access to the integration environment', owner: 'Ana', blocks: 'reports-3' }],
  sessions: [
    {
      file: `${day(1)}_claude-5d6e7f80.md`, ago: 1, agent: 'claude', request: 'apply the approved report template to the first report', task: 'reports',
      turns: [{ time: '15:30', done: 'applied the template to the first report and fixed the header spacing', files: 'reports/report-1.md — rewritten with the template', records: 'D-001' }],
    },
  ],
  unlogged: [],
  viz: [{ file: `${day(4)}_report-template.html`, ago: 4, title: 'Report template preview', kind: 'plain' }],
  threads: [],
}

const projects = [atlas, workshop]

// ---- html pages -------------------------------------------------------------------------------------
function page(kind, title) {
  const base = 'font-family:system-ui,sans-serif;margin:0;color:#1d1d1f'
  if (kind === 'explain') {
    return `<!doctype html><meta charset=utf-8><title>${title}</title><body style="${base};background:#f4f7f6"><header style="background:#00707b;color:#fff;padding:36px 48px"><small>DECISION D-003 · HIGH IMPACT</small><h1 style="margin:6px 0 0;font-size:34px">Routes stay cached for 15 minutes at peak hours</h1></header><main style="padding:32px 48px;display:grid;grid-template-columns:1fr 1fr;gap:24px"><section style="background:#fff;border-radius:14px;padding:22px"><h2>Before</h2><p style="font-size:44px;margin:0">61%</p><p>of requests hit the cache</p></section><section style="background:#fff;border-radius:14px;padding:22px"><h2>After</h2><p style="font-size:44px;margin:0;color:#147a3d">84%</p><p>of requests hit the cache at peak</p></section><section style="grid-column:1/3;background:#fff;border-radius:14px;padding:22px"><h2>How to undo</h2><p>Set <code>peak_validity</code> to 5 minutes in config/cache.yaml.</p></section></main>`
  }
  if (kind === 'map') {
    const cells = Array.from({ length: 24 }, (_, i) => `<i style="display:block;border-radius:10px;height:70px;background:hsl(${140 - ((i * 37) % 120)} 65% 55%)"></i>`).join('')
    return `<!doctype html><meta charset=utf-8><title>${title}</title><body style="${base};padding:32px 48px;background:#fbf6ee"><h1>${title}</h1><p>Median latency, last 7 days</p><div style="display:grid;grid-template-columns:repeat(6,1fr);gap:10px">${cells}</div>`
  }
  return `<!doctype html><meta charset=utf-8><title>${title}</title><body style="${base};padding:40px 48px;background:#f5f3ff"><h1>${title}</h1><p style="max-width:560px;line-height:1.5">A short illustrated note kept with the project so the next conversation can pick it up.</p><div style="height:120px;border-radius:14px;background:linear-gradient(120deg,#735ccc,#298cbf)"></div>`
}

// ---- on-disk hub ------------------------------------------------------------------------------------
const kv = (key, value) => (value ? `- ${key}: ${value}\n` : '')

function decisionsMd(p) {
  let s = `# Decisions — ${p.name}\n<!-- append-only. Format in ~/hub/PROTOCOL.md. New entries go at the END. -->\n`
  for (const d of p.decisions) {
    s += `\n## D-${pad(d.n).padStart(3, '0')} · ${day(d.ago)} · ${d.title}\n`
    s += kv('status', d.status) + kv('task', d.task) + kv('summary', d.summary || 'summary not recorded') + kv('context', d.context) + kv('decision', d.decision)
    s += kv('why', d.why) + kv('alternatives', d.alternatives) + kv('assumptions', d.assumptions) + kv('source', d.source) + kv('deadline', d.deadline)
    s += kv('fallback', d.fallback) + kv('accountable', d.accountable) + kv('agent', d.agent) + kv('impact', d.impact) + kv('explanation', d.explanation)
    s += d.sensitive ? kv('sensitive', 'yes') : ''
  }
  return s
}
const resultsMd = (p) =>
  `# Results — ${p.name}\n<!-- append-only. Always with a reproducible source. -->\n` +
  p.results.map((r) => `\n## R-${String(r.n).padStart(3, '0')} · ${day(r.ago)} · ${r.title}\n${kv('status', r.status)}${kv('value', r.value)}${kv('source', r.source)}${kv('task', r.task)}`).join('')
const needsMd = (p) =>
  `# Needs / dependencies — ${p.name}\n<!-- one line per item: - [ ] N-001 · date · what — owner: X — blocks: Y -->\n` +
  p.needs.map((n) => `- [ ] N-${String(n.n).padStart(3, '0')} · ${day(n.ago)} · ${n.title} — owner: ${n.owner} — blocks: ${n.blocks}\n`).join('')
const questionsMd = (p) =>
  `# Agent questions — ${p.name}\n<!-- Project owner: answer by writing after the →. The agent applies it and marks [x]. -->\n` +
  p.questions.map((q) => `- [ ] Q-${String(q.n).padStart(3, '0')} · ${day(q.ago)} · ${q.title}\n  - assumption: ${q.assumption}\n  - if wrong: ${q.ifWrong}\n`).join('')
const nowMd = (p) => `# NOW — ${p.name}\n${Object.entries(p.now).map(([k, v]) => `${k}: ${v}`).join('\n')}\n`
const sessionMd = (p, s) =>
  `# ${day(s.ago)} · ${p.name}\n- agent: ${s.agent}\n- conversation: ${s.file.split('_')[1].replace('.md', '')}\n- task: ${s.task}\n- project: ${p.name}\n- request: ${s.request}\n` +
  s.turns.map((t) => `\n### ${t.time}\n- done: ${t.done}\n- files: ${t.files}\n- records: ${t.records}\n`).join('')

mkdirSync(hubDir, { recursive: true })
writeFileSync(join(hubDir, '.config.json'), JSON.stringify({ owner: OWNER }, null, 2))
if (withCli) {
  const repo = resolve(here, '../../../hub')
  for (const name of ['hub.py', '_template']) if (existsSync(join(repo, name))) cpSync(join(repo, name), join(hubDir, name), { recursive: true })
}
for (const p of projects) {
  const dir = join(hubDir, p.name)
  mkdirSync(join(dir, 'sessions'), { recursive: true })
  mkdirSync(join(dir, 'viz'), { recursive: true })
  writeFileSync(join(dir, 'NOW.md'), nowMd(p))
  writeFileSync(join(dir, 'decisions.md'), decisionsMd(p))
  writeFileSync(join(dir, 'results.md'), resultsMd(p))
  writeFileSync(join(dir, 'needs.md'), needsMd(p))
  writeFileSync(join(dir, 'questions.md'), questionsMd(p))
  for (const s of p.sessions) writeFileSync(join(dir, 'sessions', s.file), sessionMd(p, s))
  for (const v of p.viz) writeFileSync(join(dir, 'viz', v.file), page(v.kind, v.title))
  if (p.threads.length) {
    writeFileSync(
      join(dir, 'annotations.jsonl'),
      p.threads
        .flatMap((t) => [
          { id: t.id, t: stamp(t.ago, t.time), author: t.author, type: t.type, target: t.target, text: t.text },
          ...t.replies.map((r) => ({ id: r.id, t: stamp(t.ago, '11:20'), author: r.author, type: 'reply', parent: t.id, text: r.text })),
        ])
        .map((l) => JSON.stringify(l))
        .join('\n') + '\n',
    )
  }
}

// ---- snapshot v3 fixture ----------------------------------------------------------------------------
const gid = (p, id) => `${p.name}/${id}`
const emptyExplain = { summary: '', impact: '', explanation: '', why: '', alternatives: '', assumptions: '', source: '', deadline: '', fallback: '', accountable: '', agent: '', expires: '' }

function items(p) {
  const list = []
  const base = (o) => ({
    gid: gid(p, o.id), date: '', fields: {}, status: '', state: '', file: '', text: '', order: 0, done: null, answer: '', owner: '', project: p.name, project_explicit: true,
    sensitive: false, expired: false, overdue: false, commits: [], explain: emptyExplain, explanation_state: '', turns: [], path: '', mtime: '', ...o,
  })
  for (const d of p.decisions) {
    const id = `D-${String(d.n).padStart(3, '0')}`
    const highNoPage = d.impact === 'high' && !d.explanation
    list.push(base({
      id, kind: 'decision', date: day(d.ago), title: d.title, status: d.status, state: d.status, file: 'decisions.md', order: d.n, sensitive: Boolean(d.sensitive), commits: d.commits ?? [],
      fields: Object.fromEntries(Object.entries({ status: d.status, task: d.task, summary: d.summary || 'summary not recorded', context: d.context, decision: d.decision, why: d.why, alternatives: d.alternatives, impact: d.impact, explanation: d.explanation }).filter(([, v]) => v)),
      explain: { ...emptyExplain, summary: d.summary || 'summary not recorded', impact: d.impact ?? '', explanation: d.explanation ?? '', why: d.why ?? '', alternatives: d.alternatives ?? '', assumptions: d.assumptions ?? '', source: d.source ?? '', deadline: d.deadline ?? '', fallback: d.fallback ?? '', accountable: d.accountable ?? '', agent: d.agent ?? '' },
      explanation_state: d.explanation ? 'ready' : highNoPage ? 'missing' : '',
    }))
  }
  for (const r of p.results) {
    const id = `R-${String(r.n).padStart(3, '0')}`
    list.push(base({ id, kind: 'result', date: day(r.ago), title: r.title, status: r.status, state: r.status, file: 'results.md', order: r.n, fields: { value: r.value, source: r.source, task: r.task, ...(r.status ? { status: r.status } : {}) } }))
  }
  for (const q of p.questions) {
    list.push(base({ id: `Q-${String(q.n).padStart(3, '0')}`, kind: 'question', date: day(q.ago), title: q.title, file: 'questions.md', order: q.n, done: q.done, state: q.done ? 'answered' : 'pending', fields: { assumption: q.assumption, 'if wrong': q.ifWrong } }))
  }
  for (const n of p.needs) {
    list.push(base({ id: `N-${String(n.n).padStart(3, '0')}`, kind: 'need', date: day(n.ago), title: n.title, file: 'needs.md', order: n.n, done: false, owner: n.owner, state: 'pending', fields: { owner: n.owner, blocks: n.blocks } }))
  }
  for (const s of p.sessions) {
    list.push(base({
      id: `S:${s.file}`, kind: 'session', date: day(s.ago), title: `${day(s.ago)} · ${p.name}`, file: `sessions/${s.file}`, mtime: stamp(s.ago, s.turns.at(-1).time),
      fields: { agent: s.agent, task: s.task, request: s.request, project: p.name },
      turns: s.turns.map((t) => ({ time: t.time, text: `- done: ${t.done}\n- files: ${t.files}\n- records: ${t.records}` })),
    }))
  }
  for (const v of p.viz) {
    list.push(base({ id: `V:${v.file}`, kind: 'viz', date: day(v.ago), title: v.title, file: `viz/${v.file}`, path: join(hubDir, p.name, 'viz', v.file), mtime: stamp(v.ago, '13:30') }))
  }
  return list
}

function threads(p) {
  return p.threads.map((t) => ({
    id: t.id, t: stamp(t.ago, t.time), author: t.author, type: t.type,
    target: { type: t.target.type, id: t.target.id ?? '', file: '', exact: '', prefix: '', suffix: '' }, text: t.text,
    replies: t.replies.map((r) => ({ id: r.id, t: stamp(t.ago, '11:20'), author: r.author, type: 'reply', text: r.text, parent: t.id })),
    state: t.state, promoted: false, last_t: stamp(t.ago, '11:20'), last_author: t.replies.at(-1)?.author ?? t.author,
  }))
}

const snapshotProjects = projects.map((p) => {
  const its = items(p)
  const pending = its.filter((i) => (i.kind === 'decision' && i.state === 'proposed') || ((i.kind === 'question' || i.kind === 'need') && i.done === false))
  const signals = []
  if (p.name === 'atlas') {
    signals.push({ kind: 'review', title: 'Two decisions wait for review', reason: 'D-003 and D-004 were proposed today and still need your answer.', sources: ['D-003', 'D-004'] })
    signals.push({ kind: 'pending', title: 'An open question has an assumption', reason: 'Q-001 asks when to revisit the cache; the agent assumed every quarter.', sources: ['Q-001'] })
  } else {
    signals.push({ kind: 'blocker', title: 'Blocked by environment access', reason: 'N-001 blocks the third report until the integration environment is available.', sources: ['NOW.md', 'N-001'] })
  }
  return {
    name: p.name, path: join(hubDir, p.name), now: p.now, now_text: nowMd(p), activity: stamp(0, '14:49'), items: its,
    annotations: threads(p), agent_queue: [], overview: { signals, decision: p.decisions.find((d) => d.status === 'accepted') ? `D-${pad(p.decisions.find((d) => d.status === 'accepted').n).padStart(3, '0')}` : '', result: p.results.at(-1) ? `R-${String(p.results.at(-1).n).padStart(3, '0')}` : '' },
    unlogged_sessions: p.unlogged.map((u) => ({ session: u.session, agent: u.agent, started: stamp(u.ago, u.time), cwd: u.cwd, worked: u.worked, file: '' })),
    counts: { decisions: p.decisions.length, results: p.results.length, open_questions: p.questions.filter((q) => !q.done).length, open_needs: p.needs.length, viz: p.viz.length, sessions: p.sessions.length },
    _pending: pending,
  }
})

const snapshot = {
  version: 3, generated: stamp(0, '15:10'), hub: hubDir, owner: OWNER, active: 'atlas',
  projects: snapshotProjects.map(({ _pending, ...p }) => p),
  needs_you: snapshotProjects.flatMap((p) => p._pending.map((i) => ({
    gid: i.gid, project: p.name, id: i.id, kind: i.kind, state: i.state,
    title: i.title, deadline: i.explain.deadline, expires: '', fallback: i.explain.fallback, accountable: i.explain.accountable,
    overdue: false, expired: false, answer: '', sensitive: i.sensitive, assumption: i.fields.assumption ?? '',
  }))),
  health: [{ project: 'workshop', severity: 'warning', message: 'D-002 is marked sensitive but has no source recorded' }],
  stats: { days: 14 },
}
writeFileSync(join(out, 'snapshot.json'), JSON.stringify(snapshot, null, 2))
console.log(`demo hub: ${hubDir}\nfixture:  ${join(out, 'snapshot.json')}`)
