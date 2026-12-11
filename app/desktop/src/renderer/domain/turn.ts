// A session turn read as steps: what was done, which files changed, which records were created or cited.
// Turn text follows "- done: …", "- files: …", "- records: D-004, R-003", "- verify: …". A turn can hold several
// pieces of work, each starting with its own "- done:" line; each becomes one entry. Legacy Portuguese keys are read too.

export interface StepEntry {
  done: string
  files: string[]
  records: string[]
  tests: string[]
  toVerify: string[]
}

export interface TurnStep {
  entries: StepEntry[]
  /** Lines that follow no known key. */
  other: string[]
}

type Key = 'done' | 'files' | 'records' | 'tests' | 'toVerify'

const KEYS: Record<string, Key> = {
  done: 'done',
  feito: 'done',
  files: 'files',
  arquivos: 'files',
  records: 'records',
  registros: 'records',
  tests: 'tests',
  testes: 'tests',
  verify: 'toVerify',
  'to verify': 'toVerify',
  verificar: 'toVerify',
  'falta verificar': 'toVerify',
}

const RECORD_ID = /(?:[A-Za-z0-9._-]+\/)?\b[DRNQ]-\d+\b/g

export function recordIds(text: string): string[] {
  return [...new Set(text.match(RECORD_ID) ?? [])]
}

/** A piece that starts like a file path: "ui/review.js", "build_ui.py", "testes_ocr/…". */
const LOOKS_LIKE_PATH = /^[\w.~@-]+(?:\/|\.[\w{]+\b)/

/**
 * Split on ", " and "; " before each path, so "make-icon.{swift,sh}" stays whole and a note after " — " keeps its
 * own commas: "jev_metrics.py — per model, scan and digital; ui/review.js" is two files.
 */
function splitFiles(value: string): string[] {
  const files: string[] = []
  const pieces = value.split(/(, |; )/)
  for (let i = 0; i < pieces.length; i += 2) {
    const part = pieces[i]!.trim()
    if (!part) continue
    if (files.length > 0 && !LOOKS_LIKE_PATH.test(part)) files[files.length - 1] += pieces[i - 1]! + part
    else files.push(part)
  }
  return files
}

const emptyEntry = (): StepEntry => ({ done: '', files: [], records: [], tests: [], toVerify: [] })

export function parseTurn(text: string): TurnStep {
  const entries: StepEntry[] = []
  const other: string[] = []
  let current: StepEntry | undefined
  /** The text field the last key wrote, so indented lines below it (Markdown bullets) continue it. */
  let continues: ((line: string) => void) | undefined
  const entry = (): StepEntry => {
    if (!current) entries.push((current = emptyEntry()))
    return current
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (/^\s{2,}\S/.test(raw) && continues) {
      continues(line)
      continue
    }
    const m = /^-\s*([^:]+):\s*(.*)$/.exec(line)
    const key = m ? KEYS[m[1]!.trim().toLowerCase()] : undefined
    const value = m?.[2]?.trim() ?? ''
    if (!key || !value) {
      continues = undefined
      other.push(line.startsWith('- ') ? line.slice(2) : line)
      continue
    }
    if (key === 'done') {
      // A second "done" starts the next piece of work, so its files and checks stay with it.
      if (current?.done) current = undefined
      const target = entry()
      target.done = value
      continues = (more) => (target.done += '\n' + more)
    } else if (key === 'files') {
      entry().files.push(...splitFiles(value))
      continues = undefined
    } else if (key === 'records') {
      entry().records.push(...recordIds(value).filter((id) => !entry().records.includes(id)))
      continues = undefined
    } else {
      const list = entry()[key]
      list.push(value)
      continues = (more) => (list[list.length - 1] += '\n' + more)
    }
  }
  return { entries, other }
}
