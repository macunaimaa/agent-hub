import { describe, expect, test } from 'vitest'
import type { FolderProject, SessionSummary } from '@shared/workspace'
import { activityDays, describeActions, heatmap, toolName } from '@/domain/sessions'

const session = (id: string, days: Record<string, number>): SessionSummary => ({
  id, file: `/t/${id}.jsonl`, cwd: '/w/a', branch: 'main', title: id, description: '', firstPrompt: '', lastPrompt: '', lastReply: '',
  started: '2026-12-10T10:00:00Z', ended: '2026-12-10T11:00:00Z', prompts: 1, actions: 0, files: [], pages: [], commands: 0, days,
})
const project = (name: string, sessions: SessionSummary[]): FolderProject => ({ path: '/w/' + name, name, group: 'w', hubProject: null, sessions, lastActivity: '' })

describe('session descriptions', () => {
  test('say what the agent did in plain words', () => {
    const at = (tool: string, target: string) => ({ tool, target, time: '' })
    expect(describeActions([at('Edit', 'a.ts'), at('Edit', 'a.ts'), at('Write', 'b.ts'), at('Bash', 'npm test'), at('Read', 'c.ts')])).toBe('Edited 2 files · ran 1 command · read 1')
    expect(describeActions([])).toBe('Answered without tools')
    expect(toolName('mcp__hub__record_decision')).toBe('hub record_decision')
  })

  test('roll sessions up by day, busiest project first', () => {
    const days = activityDays([project('a', [session('s1', { '2026-12-10': 2 })]), project('b', [session('s2', { '2026-12-10': 5, '2026-12-09': 1 })])])
    expect(days.map((d) => [d.day, d.prompts, d.projects.map((p) => p.project.name)])).toEqual([
      ['2026-12-10', 7, ['b', 'a']],
      ['2026-12-09', 1, ['b']],
    ])
  })

  test('heatmap ends on the week of today and grades busy days', () => {
    const columns = heatmap(new Map([['2026-12-10', 1], ['2026-12-11', 9]]), '2026-12-11', 4)
    const cells = columns.flat()
    expect(columns).toHaveLength(4)
    expect(cells.find((c) => c.day === '2026-12-11')!.level).toBeGreaterThan(cells.find((c) => c.day === '2026-12-10')!.level)
    expect(cells.find((c) => c.day === '2026-12-12')!.future).toBe(true)
  })
})
