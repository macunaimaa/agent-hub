import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pageUrl } from '@shared/ipc'
import { isInside, isInsideHub } from '../../src/main/paths'

describe('hub path guard', () => {
  const root = mkdtempSync(join(tmpdir(), 'agenthub-paths-'))
  const outside = mkdtempSync(join(tmpdir(), 'agenthub-outside-'))
  mkdirSync(join(root, 'p/viz'), { recursive: true })
  writeFileSync(join(root, 'p/viz/a.html'), '<p>a</p>')
  writeFileSync(join(outside, 'secret.txt'), 'x')
  symlinkSync(join(outside, 'secret.txt'), join(root, 'p/viz/link.html'))

  it('allows files inside the hub and rejects siblings and ..', () => {
    expect(isInsideHub([root], join(root, 'p/viz/a.html'))).toBe(true)
    expect(isInsideHub([root], join(outside, 'secret.txt'))).toBe(false)
    expect(isInsideHub([root], join(root, '..', 'x'))).toBe(false)
    expect(isInside('/a/b', '/a/bc')).toBe(false)
  })

  it('does not follow a symlink out of the hub', () => {
    expect(isInsideHub([root], join(root, 'p/viz/link.html'))).toBe(false)
  })
})

describe('pageUrl', () => {
  it('keeps relative assets resolvable and encodes odd names', () => {
    expect(pageUrl('/hub/p/viz/a b#1.html')).toBe('hubpage://local/hub/p/viz/a%20b%231.html')
    expect(pageUrl('C:\\hub\\p\\viz\\a.html')).toBe('hubpage://local/C%3A/hub/p/viz/a.html')
  })
})
