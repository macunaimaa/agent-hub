// Finds words in the prompts and answers of the sessions under the owner's folders, down to the prompt.
// Folded text (lower case, no accents) is kept per transcript and rebuilt only when the transcript grows.
import type { Report, SessionHit, WorkspaceSnapshot } from '@shared/workspace'
import type { SessionStore } from './sessions'

const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

interface Folded {
  offset: number
  turns: { prompt: string; reply: string }[]
}

const LIMIT = 40
const CONTEXT = 70

/** A stretch of `text` around the match, on one line. */
function snippet(text: string, at: number, length: number): string {
  const start = Math.max(0, at - CONTEXT)
  const end = Math.min(text.length, at + length + CONTEXT * 2)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`
}

export class SessionSearch {
  private folded = new Map<string, Folded>()

  constructor(private readonly store: SessionStore, private readonly latestReport?: (path: string) => Report | null) {}

  private foldedOf(file: string): Folded | null {
    const state = this.store.get(file)
    if (!state) return null
    const cached = this.folded.get(file)
    if (cached && cached.offset === state.offset) return cached
    const next = { offset: state.offset, turns: state.turns.map((t) => ({ prompt: fold(t.prompt), reply: fold(t.reply) })) }
    this.folded.set(file, next)
    return next
  }

  /** Every word must appear in the same prompt (with its answer); prompt hits come before answer hits, newest first. */
  search(query: string, workspace: WorkspaceSnapshot, onlyProject: string | null): SessionHit[] {
    const words = fold(query).split(/\s+/).filter(Boolean)
    if (words.length === 0) return []
    const hits: (SessionHit & { rank: number })[] = []
    for (const project of workspace.groups.flatMap((g) => g.projects)) {
      if (onlyProject && project.path !== onlyProject) continue
      const report = this.latestReport?.(project.path)
      if (report) {
        const body = fold(report.text)
        if (words.every(word => body.includes(word))) {
          hits.push({ project: project.path, projectName: project.name, file: project.path,
            sessionTitle: 'Project update', turn: -1, field: 'report', time: report.generated,
            snippet: snippet(report.text, body.indexOf(words[0]!), words[0]!.length), rank: 2 })
        }
      }
      for (const session of project.sessions) {
        const folded = this.foldedOf(session.file)
        const state = this.store.get(session.file)
        if (!folded || !state) continue
        folded.turns.forEach((turn, index) => {
          const original = state.turns[index]!
          const artifact = original.files.find(file => /\.html?$/i.test(file) && words.every(word => fold(file).includes(word)))
          const both = turn.prompt + '\n' + turn.reply
          const matches = words.every(w => both.includes(w))
          if (!matches && !artifact) return
          const inPrompt = turn.prompt.indexOf(words[0]!)
          const field: SessionHit['field'] = !matches ? 'artifact' : inPrompt >= 0 ? 'prompt' : 'reply'
          const text = field === 'prompt' ? original.prompt : original.reply
          const at = field === 'prompt' ? inPrompt : turn.reply.indexOf(words[0]!)
          hits.push({
            project: project.path,
            projectName: project.name,
            file: session.file,
            sessionTitle: session.title,
            turn: index,
            field,
            snippet: !matches && artifact ? artifact : snippet(text, at, words[0]!.length),
            time: original.time,
            rank: field === 'prompt' ? 0 : 1,
          })
        })
      }
    }
    hits.sort((a, b) => a.rank - b.rank || b.time.localeCompare(a.time))
    return hits.slice(0, LIMIT).map(({ rank: _rank, ...hit }) => hit)
  }
}
