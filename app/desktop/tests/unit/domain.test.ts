import { describe, expect, it } from 'vitest'
import type { Snapshot } from '@shared/model'
import { parseSnapshotValue } from '@shared/parse'
import { dayBars } from '@/domain/bars'
import { monogram } from '@/domain/colors'
import { dayBefore, dueLabel, dayHeader, greeting, leadAndRest, proseParts, relative } from '@/domain/format'
import { outcomeOf, outcomesFor, dayIn } from '@/domain/outcomes'
import { buildNeeds } from '@/domain/needs'
import { SearchIndex } from '@/domain/search'
import { summaryOf } from '@/domain/records'
import { layersOf } from '@/domain/layers'
import { parseTurn } from '@/domain/turn'
import { projectColor, readableAccent } from '@/domain/colors'

const snapshot = (over: Record<string, unknown> = {}): Snapshot =>
  parseSnapshotValue({
    version: 3,
    projects: [
      {
        name: 'p',
        items: [
          { id: 'D-001', kind: 'decision', date: '2026-12-07', title: 'A', state: 'proposed', explain: { summary: 'in short' } },
          { id: 'D-002', kind: 'decision', date: '2026-12-06', title: 'B', state: 'pending' },
          { id: 'Q-001', kind: 'question', date: '2026-12-05', title: 'C', state: 'pending', done: false },
        ],
        unlogged_sessions: [{ session: 's', started: '2026-12-07T10:00:00', worked: true }],
      },
    ],
    needs_you: [
      { project: 'p', id: 'D-001', kind: 'decision', state: 'proposed', title: 'A' },
      { project: 'p', id: 'D-002', kind: 'decision', state: 'pending', title: 'B' },
      { project: 'p', id: 'Q-001', kind: 'question', state: 'pending', title: 'C' },
    ],
    ...over,
  })

describe('needs', () => {
  it('asks the owner only questions and today\'s needs, never decisions', () => {
    const needs = buildNeeds(snapshot(), null, '2026-12-07')
    expect(needs.map((n) => n.gid)).toEqual(['p/Q-001'])
  })
})

describe('day bars', () => {
  it('marks today red when an unlogged session changed files, and awaiting when a question is open', () => {
    const bars = dayBars(snapshot().projects[0]!, 30, new Date(2026, 11, 7, 15))
    expect(bars).toHaveLength(30)
    expect(bars.at(-1)!.status).toBe('alert')
    expect(bars.at(-3)!.status).toBe('awaiting') // Q-001 still open, 12-05
    expect(bars.at(-2)!.status).not.toBe('awaiting') // D-002 is a decision: observed, never awaited
    expect(bars[0]!.status).toBe('none')
  })
})

describe('turns', () => {
  it('reads done, files and records (English and legacy Portuguese keys)', () => {
    const step = parseTurn('- done: fixed it\n- files: a.ts, b.{ts,js}\n- records: D-004, atlas/R-003, D-004')
    expect(step.entries).toEqual([{ done: 'fixed it', files: ['a.ts', 'b.{ts,js}'], records: ['D-004', 'atlas/R-003'], tests: [], toVerify: [] }])
    expect(parseTurn('- feito: x\n- registros: N-001').entries[0]!.records).toEqual(['N-001'])
  })

  it('keeps each piece of work in a turn apart, with its own files and checks', () => {
    const step = parseTurn(
      '- done: risk badge on 80 outputs. Cost US$ 0,017.\n- files: ui/review.js\n- verify: thresholds not calibrated\n' +
        '- done: metrics per model.\n- files: jev_metrics.py\n- verify: n=6 scans overlap',
    )
    expect(step.entries.map((e) => [e.done, e.files, e.toVerify])).toEqual([
      ['risk badge on 80 outputs. Cost US$ 0,017.', ['ui/review.js'], ['thresholds not calibrated']],
      ['metrics per model.', ['jev_metrics.py'], ['n=6 scans overlap']],
    ])
    expect(step.other).toEqual([])
  })

  it('reads the first sentence as a headline, also before an accented capital', () => {
    expect(leadAndRest('as 80 saídas têm um selo. É barato: US$ 0,017. O export inclui `a. B`.')).toEqual({
      lead: 'As 80 saídas têm um selo.',
      rest: 'É barato: US$ 0,017. O export inclui `a. B`.',
    })
  })
})

describe('format', () => {
  it('describes deadlines', () => {
    expect(dueLabel('2026-12-07', '2026-12-07')).toEqual({ text: 'due today', overdue: false })
    expect(dueLabel('2026-12-04', '2026-12-07')).toEqual({ text: 'overdue by 3 days', overdue: true })
  })
  it('headers days like the macOS app', () => {
    expect(dayHeader('2026-12-07', '2026-12-07')).toBe('Today · Mon, Dec 7')
    expect(dayHeader('2026-12-06', '2026-12-07')).toBe('Yesterday · Sun, Dec 6')
    expect(dayHeader('2025-11-03', '2026-12-07')).toBe('Mon, Nov 3, 2025')
  })
  it('greets by hour, with or without an owner', () => {
    expect(greeting('Ana', new Date(2026, 0, 1, 15))).toBe('Good afternoon, Ana.')
    expect(greeting('', new Date(2026, 0, 1, 8))).toBe('Good morning.')
  })
  it('says how long ago', () => {
    expect(relative('2026-12-07T10:00:00', new Date(2026, 11, 7, 12))).toBe('2 h ago')
  })
})

describe('records and colors', () => {
  it('ignores the "summary not recorded" sentinel', () => {
    const item = snapshot().projects[0]!.items[0]!
    expect(summaryOf(item)).toBe('In short')
    expect(summaryOf({ ...item, explain: { ...item.explain, summary: 'summary not recorded' } })).toBe('')
  })
  it('keeps a project color stable and readable', () => {
    expect(projectColor('atlas')).toBe(projectColor('atlas'))
    expect(readableAccent('#DB4D3D', 'light')).not.toBe('#DB4D3D')
  })
})

describe('decisions and their results', () => {
  const project = () =>
    parseSnapshotValue({
      version: 3,
      projects: [
        {
          name: 'p',
          items: [
            { id: 'D-001', kind: 'decision', date: '2026-12-01', title: 'Old decision', state: 'accepted' },
            { id: 'D-002', kind: 'decision', date: '2026-12-08', title: 'Today, no result', state: 'proposed' },
            { id: 'D-003', kind: 'decision', date: '2026-12-02', title: 'Replaced', state: 'superseded' },
            { id: 'R-001', kind: 'result', date: '2026-12-08', title: 'Answers D-001', fields: { 'refers to': 'p/D-001' } },
            { id: 'R-002', kind: 'result', date: '2026-12-08', title: 'Loose' },
            { id: 'R-003', kind: 'result', date: '2026-12-08', title: 'Other project', fields: { 'refers to': 'q/D-002' } },
            { id: 'N-001', kind: 'need', date: '2026-12-08', title: 'Access today', done: false },
            { id: 'N-002', kind: 'need', date: '2026-12-01', title: 'Access long ago', done: false },
          ],
        },
      ],
    }).projects[0]!

  it('attaches a result to the decision it refers to and leaves the rest loose', () => {
    const { blocks, attached } = outcomesFor(project())
    expect(blocks.get('D-001')!.results.map((r) => r.id)).toEqual(['R-001'])
    expect(blocks.get('D-001')!.day).toBe('2026-12-08')
    expect([...attached]).toEqual(['R-001'])
  })

  it('calls a decision without results pending, unless it was superseded', () => {
    const { blocks } = outcomesFor(project())
    expect(outcomeOf(blocks.get('D-001')!, 'accepted')).toBe('answered')
    expect(outcomeOf(blocks.get('D-002')!, 'proposed')).toBe('pending')
    expect(outcomeOf(blocks.get('D-003')!, 'superseded')).toBe('closed')
  })

  it('today holds decisions made or answered today, loose results and only today\'s needs', () => {
    const today = dayIn(project(), '2026-12-08')
    expect(today.blocks.map((b) => b.decision.id)).toEqual(['D-002', 'D-001'])
    expect(today.loose.map((r) => r.id)).toEqual(['R-003', 'R-002'])
    expect(today.needs.map((n) => n.id)).toEqual(['N-001'])
  })
})

describe('dayBefore', () => {
  it('steps back across month and year ends', () => {
    expect(dayBefore('2026-12-09')).toBe('2026-12-08')
    expect(dayBefore('2026-03-01')).toBe('2026-02-28')
    expect(dayBefore('2027-01-01')).toBe('2026-12-31')
  })
})

describe('prose', () => {
  it('turns "; " lists into bullets but not inside code', () => {
    expect(proseParts('git rm `a; b`; installed the app; replaces D-017')).toEqual({
      kind: 'list',
      items: ['Git rm `a; b`', 'Installed the app', 'Replaces D-017'],
    })
  })

  it('keeps a quoted separator inside its item and never makes a punctuation-only bullet', () => {
    const parts = proseParts("questions become decisions; '; ' in a field renders as bullets; today's needs last one day")
    expect(parts).toEqual({
      kind: 'list',
      items: ['Questions become decisions', "'; ' in a field renders as bullets", "Today's needs last one day"],
    })
  })

  it('breaks a long run of sentences into short paragraphs and keeps short text whole', () => {
    const long = 'One thing happened here. ' + 'Second sentence is here and long enough to matter. '.repeat(4) + 'Last one, version 2.0 stays.'
    const parts = proseParts(long)
    expect(parts.kind).toBe('paragraphs')
    expect(parts.items.length).toBe(3)
    expect(parts.items[2]).toBe('Second sentence is here and long enough to matter. Last one, version 2.0 stays.')
    expect(proseParts('Short. Text.')).toEqual({ kind: 'paragraphs', items: ['Short. Text.'] })
  })
})

describe('search', () => {
  it('puts the record a query names before records that only mention it', () => {
    const index = new SearchIndex(
      snapshot({
        projects: [
          {
            name: 'p',
            items: [
              { id: 'D-005', kind: 'decision', date: '2026-12-08', title: 'Follow up on R-011', state: 'accepted' },
              { id: 'R-011', kind: 'result', date: '2026-12-01', title: 'The build passed', state: 'accepted' },
            ],
          },
        ],
      }),
    )
    expect(index.search('R-011')[0]!.title).toBe('The build passed')
    expect(index.search('p/r-011')[0]!.title).toBe('The build passed')
  })
})

describe('layers', () => {
  it('keeps a short first sentence as the headline and the next sentences as the gist', () => {
    expect(layersOf('Metrics per model, no human answer key. Scans: 98.6% for Qwen. Digital: all above 98.7%. Cost US$ 0.03.')).toEqual({
      headline: 'Metrics per model, no human answer key.',
      gist: 'Scans: 98.6% for Qwen. Digital: all above 98.7%.',
      detail: 'Cost US$ 0.03.',
    })
  })

  it('cuts a long first sentence at a clause and moves the whole sentence into the gist', () => {
    const long = 'The review UI now shows a risk badge on each of the 80 outputs: the chance of each error type sits next to its box.'
    const { headline, gist } = layersOf(long)
    expect(headline).toBe('The review UI now shows a risk badge on each of the 80 outputs')
    expect(gist).toBe(long)
  })

  it('reads Markdown written by the agent: the first line is the headline, the bullets are the detail', () => {
    const turn = parseTurn('- done: Risk badge on the review UI\n  - 80 outputs\n  - cost US$ 0.017\n- files: ui/review.js')
    expect(turn.entries[0]!.files).toEqual(['ui/review.js'])
    expect(layersOf(turn.entries[0]!.done)).toEqual({ headline: 'Risk badge on the review UI', gist: '', detail: '- 80 outputs\n- cost US$ 0.017' })
  })
})

describe('layers in real logs', () => {
  it('breaks a long headline before a joining word, not mid-phrase', () => {
    expect(
      layersOf('as 80 saídas da UI de revisão têm agora um selo de risco do Jev e a chance de cada tipo de erro ao lado da caixa.').headline,
    ).toBe('As 80 saídas da UI de revisão têm agora um selo de risco do Jev')
  })

  it('keeps a file note with commas attached to its file', () => {
    expect(parseTurn('- done: x\n- files: scripts/jev_metrics.py — per model, scan and digital, with CI; ui/review.js, build_ui.py').entries[0]!.files).toEqual([
      'scripts/jev_metrics.py — per model, scan and digital, with CI',
      'ui/review.js',
      'build_ui.py',
    ])
  })
})

describe('layers from a commit-style entry', () => {
  it('reads headline, gist line and bullets as the three layers', () => {
    const done = parseTurn('- done: Risk badge on the review UI\n  Each output shows its risk.\n  - cost US$ 0.017\n- files: ui/review.js').entries[0]!.done
    expect(layersOf(done)).toEqual({ headline: 'Risk badge on the review UI', gist: 'Each output shows its risk.', detail: '- cost US$ 0.017' })
  })
})


import { splitRecent } from '@/domain/decided'
import { decisionBadges } from '@/domain/outcomes'

describe('record indicators', () => {
  it('keeps the newest three and counts the rest', () => {
    expect(splitRecent([1, 2, 3, 4, 5], 3, false)).toEqual({ shown: [1, 2, 3], hidden: 2 })
    expect(splitRecent([1, 2, 3, 4, 5], 3, true)).toEqual({ shown: [1, 2, 3, 4, 5], hidden: 0 })
    expect(splitRecent([1, 2], 3, false).hidden).toBe(0)
  })
  it('adds "no result yet" only to decisions that expect a result', () => {
    expect(decisionBadges('accepted', 0).map((b) => b.label)).toEqual(['accepted', 'no result yet'])
    expect(decisionBadges('proposed', 2).map((b) => b.label)).toEqual(['proposed'])
    expect(decisionBadges('superseded by D-002', 0)).toEqual([{ label: 'superseded', tone: 'superseded' }])
  })
})

describe('project tags', () => {
  it('take two letters from the name', () => {
    expect(monogram('agent-hub')).toBe('AH')
    expect(monogram('oficina_conectada')).toBe('OC')
    expect(monogram('startup')).toBe('SP')
    expect(monogram('EvilCrowRF-V2')).toBe('EC')
    expect(monogram('x')).toBe('X')
  })
})
