import { describe, expect, it } from 'vitest'
import type { Snapshot } from '@shared/model'
import { parseSnapshotValue } from '@shared/parse'
import { dayBars } from '@/domain/bars'
import { dueLabel, dayHeader, greeting, proseParts, relative } from '@/domain/format'
import { outcomeOf, outcomesFor, todayIn } from '@/domain/outcomes'
import { buildNeeds } from '@/domain/needs'
import { stateFromStatusLabel, summaryOf } from '@/domain/records'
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
  it('keeps proposals and questions, drops pending decisions, proposals first', () => {
    const needs = buildNeeds(snapshot(), new Map(), null, '2026-12-07')
    expect(needs.map((n) => n.gid)).toEqual(['p/D-001', 'p/Q-001'])
    expect(needs[0]!.isProposal).toBe(true)
  })

  it('removes a proposal as soon as it is optimistically accepted', () => {
    const needs = buildNeeds(snapshot(), new Map([['p/D-001', 'accepted' as const]]), null, '2026-12-07')
    expect(needs.map((n) => n.gid)).toEqual(['p/Q-001'])
  })
})

describe('day bars', () => {
  it('marks today red when an unlogged session changed files, and awaiting when a proposal is open', () => {
    const bars = dayBars(snapshot().projects[0]!, 30, new Date(2026, 11, 7, 15))
    expect(bars).toHaveLength(30)
    expect(bars.at(-1)!.status).toBe('alert')
    expect(bars.at(-2)!.status).toBe('awaiting') // D-002 pending, 12-06
    expect(bars[0]!.status).toBe('none')
  })
})

describe('turns', () => {
  it('reads done, files and records (English and legacy Portuguese keys)', () => {
    const step = parseTurn('- done: fixed it\n- files: a.ts, b.{ts,js}\n- records: D-004, atlas/R-003, D-004')
    expect(step).toMatchObject({ done: 'fixed it', files: ['a.ts', 'b.{ts,js}'], records: ['D-004', 'atlas/R-003'] })
    expect(parseTurn('- feito: x\n- registros: N-001').records).toEqual(['N-001'])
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
  it('reads state words written before an Undo, in both languages', () => {
    expect(stateFromStatusLabel('accepted (Ana, 12/01: ok)')).toBe('accepted')
    expect(stateFromStatusLabel('proposta')).toBe('proposed')
    expect(stateFromStatusLabel('superseded by D-007')).toBe('superseded')
  })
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
    const today = todayIn(project(), '2026-12-08')
    expect(today.blocks.map((b) => b.decision.id)).toEqual(['D-002', 'D-001'])
    expect(today.loose.map((r) => r.id)).toEqual(['R-003', 'R-002'])
    expect(today.needs.map((n) => n.id)).toEqual(['N-001'])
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
