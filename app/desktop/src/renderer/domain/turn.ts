// A session turn read as a step: what was done, which files changed, which records were created or cited.
// Turn text follows "- done: …", "- files: …", "- records: D-004, R-003". Legacy Portuguese keys are read too.

export interface TurnStep {
  done: string
  files: string[]
  records: string[]
  tests: string
  toVerify: string
  other: string[]
}

const KEYS: Record<string, keyof Omit<TurnStep, 'other'>> = {
  done: 'done',
  feito: 'done',
  files: 'files',
  arquivos: 'files',
  records: 'records',
  registros: 'records',
  tests: 'tests',
  testes: 'tests',
  'to verify': 'toVerify',
  'falta verificar': 'toVerify',
}

const RECORD_ID = /(?:[A-Za-z0-9._-]+\/)?\b[DRNQ]-\d+\b/g

export function recordIds(text: string): string[] {
  return [...new Set(text.match(RECORD_ID) ?? [])]
}

/** Split on ", " so "make-icon.{swift,sh}" and parenthesised notes stay whole. */
function splitFiles(value: string): string[] {
  return value
    .split(', ')
    .map((f) => f.trim())
    .filter(Boolean)
}

export function parseTurn(text: string): TurnStep {
  const step: TurnStep = { done: '', files: [], records: [], tests: '', toVerify: '', other: [] }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const m = /^-\s*([^:]+):\s*(.*)$/.exec(line)
    const key = m ? KEYS[m[1]!.trim().toLowerCase()] : undefined
    const value = m?.[2]?.trim() ?? ''
    if (!key || !value) {
      step.other.push(line.startsWith('- ') ? line.slice(2) : line)
      continue
    }
    if (key === 'done') step.done = [step.done, value].filter(Boolean).join(' ')
    else if (key === 'files') step.files.push(...splitFiles(value))
    else if (key === 'records') step.records.push(...recordIds(value))
    else step[key] = value
  }
  return step
}
