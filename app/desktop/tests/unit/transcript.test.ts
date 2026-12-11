import { describe, expect, test } from 'vitest'
import { emptyTranscript, promptText, readLine, summarize } from '../../src/main/transcript'

const line = (value: object) => JSON.stringify(value)
const user = (content: unknown, extra: object = {}) =>
  line({ parentUuid: null, isSidechain: false, type: 'user', timestamp: '2026-12-10T14:00:00.000Z', cwd: '/w/app', gitBranch: 'main', message: { role: 'user', content }, ...extra })
const assistant = (content: unknown[], time = '2026-12-10T14:01:00.000Z') =>
  line({ parentUuid: 'x', isSidechain: false, message: { type: 'message', role: 'assistant', content }, type: 'assistant', timestamp: time, cwd: '/w/app' })

function read(lines: string[]) {
  const state = emptyTranscript('s1', '/t/s1.jsonl')
  for (const l of lines) readLine(state, l)
  return state
}

describe('transcript', () => {
  test('turns a prompt and the agent work after it into one turn', () => {
    const state = read([
      line({ type: 'ai-title', aiTitle: 'Add folder projects' }),
      user('Add a folders setting'),
      assistant([{ type: 'tool_use', name: 'Edit', input: { file_path: '/w/app/src/a.ts' } }]),
      user([{ type: 'tool_result', content: 'ok' }], { toolUseResult: {} }),
      assistant([{ type: 'tool_use', name: 'Bash', input: { command: 'npm test\nmore' } }]),
      assistant([{ type: 'text', text: 'Done: folders show in the sidebar.' }], '2026-12-10T14:05:00.000Z'),
    ])
    const summary = summarize(state)
    expect(summary.title).toBe('Add folder projects')
    expect(summary.prompts).toBe(1)
    expect(summary.files).toEqual(['src/a.ts'])
    expect(summary.commands).toBe(1)
    expect(state.turns[0]!.actions.map((a) => a.target)).toEqual(['/w/app/src/a.ts', 'npm test'])
    expect(summary.lastReply).toBe('Done: folders show in the sidebar.')
    expect(summary.days).toEqual({ [new Date('2026-12-10T14:00:00.000Z').toLocaleDateString('sv')]: 1 })
  })

  test('skips injected, meta and subagent entries', () => {
    const state = read([
      user('Base directory for this skill', { isMeta: true }),
      user('subagent prompt', { isSidechain: true }),
      user('<local-command-stdout>hi</local-command-stdout>'),
      line({ type: 'api-request', huge: 'x'.repeat(1000) }),
      user('real prompt<system-reminder>noise</system-reminder>'),
    ])
    expect(state.turns.map((t) => t.prompt)).toEqual(['real prompt'])
  })

  test('keeps the folder the session started in', () => {
    const state = read([user('first'), line({ type: 'user', isSidechain: false, cwd: '/elsewhere', timestamp: '2026-12-10T15:00:00Z', message: { content: 'second' } })])
    expect(state.cwd).toBe('/w/app')
  })

  test('reads slash commands as the command and its arguments', () => {
    expect(promptText('<command-message>x</command-message>\n<command-name>/review</command-name>\n<command-args>PR 4</command-args>')).toBe('/review PR 4')
  })

  test('titles an untitled session with the description of its first prompt', () => {
    const state = read([user('Cara, eu gostei do app, mas quero pastas de projeto')])
    expect(summarize(state).title).toBe('Cara, eu gostei do app, mas quero pastas de projeto')
    expect(summarize(state, '', () => 'Adicionar pastas de projeto').title).toBe('Adicionar pastas de projeto')
  })

  test('ignores a Claude Code title that only repeats the start of the prompt', () => {
    const state = read([line({ type: 'custom-title', customTitle: 'Cara, eu gostei do app ...' }), user('Cara, eu gostei do app, mas quero pastas')])
    expect(summarize(state, '', () => 'Adicionar pastas de projeto').title).toBe('Adicionar pastas de projeto')
  })

  test('reads a T3 Code handoff as the owner message at its end', () => {
    const state = read([user('Context handoff (delta_since_target_last_seen):\nProvider context handoff. Thread: x.\n[Historical user] old stuff\n\nUser message:\nRevise as histórias do usuário')])
    expect(state.turns[0]).toMatchObject({ prompt: 'Revise as histórias do usuário', handoff: true })
  })
})
