import { expect, test } from 'vitest'
import { linkCitations } from '@/domain/citations'

const sources = { 'S1.2': { kind: 'prompt' as const, file: '/t/a.jsonl', turn: 1, title: 'A' }, d678435: { kind: 'commit' as const } }

test('links the labels that were sent and drops the ones the model invented', () => {
  expect(linkCitations('- Fixed search [S1.2][d678435] [S9.9]', sources)).toBe('- Fixed search [View prompt 2](hubsrc:S1.2) `d678435`')
  expect(linkCitations('- Search is slow (inference)', sources)).toBe('- Search is slow *(inference)*')
})

test('leaves reports without sources as written', () => {
  expect(linkCitations('Plain [text]', undefined)).toBe('Plain [text]')
})

test('keeps two commits side by side as two code spans', () => {
  expect(linkCitations('Shipped. [d678435][d678435]', { d678435: { kind: 'commit' } })).toBe('Shipped. `d678435` `d678435`')
})

test('leaves other brackets, code and spacing as written', () => {
  const text = '- Edited .env and foo[10] [WIP]\n  - nested `[S1.2]` [constructor]'
  expect(linkCitations(text, { 'S1.2': { kind: 'prompt', file: 'f', turn: 0, title: '' } })).toBe(text)
})
