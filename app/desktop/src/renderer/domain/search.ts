// Global search over everything the snapshot holds. All tokens must match; titles and ids weigh more.
import type { Snapshot } from '@shared/model'
import { entriesFor } from './activity'
import { fold } from './format'
import type { HubLocation } from './location'
import { KIND_LABEL } from './records'

export interface SearchResult {
  location: HubLocation
  title: string
  kind: string
  status: string
  date: string
  snippet: string
  score: number
}

interface Doc {
  result: Omit<SearchResult, 'score' | 'snippet'>
  /** [weight, text] */
  fields: Array<[number, string]>
  folded: Array<[number, string]>
  /** "r-011" and "atlas/r-011" when the doc is the record itself (not a step that mentions it). */
  ids: string[]
}

/** A query that names one record: "R-011" or "atlas/R-011". */
const RECORD_ID = /^(?:[a-z0-9_.-]+\/)?[dnrq]-\d+$/

export class SearchIndex {
  private docs: Doc[] = []

  constructor(snapshot: Snapshot | null, aliases: Record<string, string> = {}) {
    if (!snapshot) return
    for (const project of snapshot.projects) {
      for (const entry of entriesFor(project)) {
        const { item } = entry
        const turn = entry.turnIndex === null ? undefined : item.turns[entry.turnIndex]
        const fields: Array<[number, string]> = [
          [6, entry.title],
          [5, `${item.id} ${item.gid} ${project.name} ${aliases[project.name] ?? ''}`],
          [2, entry.task],
          [1, item.file],
        ]
        if (turn) fields.push([1.5, turn.text])
        else {
          for (const [key, value] of Object.entries(item.fields)) fields.push([key === 'summary' || key === 'decision' ? 3 : 1.5, value])
          if (item.answer) fields.push([2, item.answer])
          fields.push([1, item.text])
        }
        const done = item.done === true ? 'Done' : (item.kind === 'need' || item.kind === 'question') && !item.status ? 'Open' : item.status
        this.docs.push({
          result: {
            location: { project: project.name, itemId: item.id, ...(entry.turnIndex === null ? {} : { turn: entry.turnIndex }) },
            title: entry.title,
            kind: entry.turnIndex === null ? KIND_LABEL[item.kind].singular : 'Step',
            status: done,
            date: item.date + (entry.time ? 'T' + entry.time : ''),
          },
          fields,
          folded: fields.map(([w, t]) => [w, fold(t)]),
          ids: entry.turnIndex === null ? [fold(item.id), fold(item.gid)] : [],
        })
      }
    }
  }

  search(query: string, project?: string | null, limit = 60): SearchResult[] {
    const tokens = fold(query).split(/[^\p{L}\p{N}_/-]+/u).filter(Boolean)
    if (tokens.length === 0) return []
    const out: SearchResult[] = []
    const asked = fold(query.trim())
    const exactId = RECORD_ID.test(asked)
    for (const doc of this.docs) {
      if (project && doc.result.location.project !== project) continue
      let score = 0
      let snippet = ''
      let best = 0
      let allMatch = true
      for (const token of tokens) {
        let tokenScore = 0
        doc.folded.forEach(([weight, text], index) => {
          const at = text.indexOf(token)
          if (at < 0) return
          const boundary = at === 0 || /[^a-z0-9]/.test(text.charAt(at - 1)) ? 1.4 : 1
          tokenScore += weight * boundary
          if (weight * boundary > best) {
            best = weight * boundary
            snippet = excerpt(doc.fields[index]![1], at, token.length)
          }
        })
        if (tokenScore === 0) {
          allMatch = false
          break
        }
        score += tokenScore
      }
      // The record a query names outranks every record that only mentions it.
      if (exactId && doc.ids.includes(asked)) score += 1000
      if (allMatch) out.push({ ...doc.result, snippet, score })
    }
    return out.sort((a, b) => b.score - a.score || b.date.localeCompare(a.date)).slice(0, limit)
  }
}

/** Text around the match; folding keeps string length for Latin text, which is all we index offsets on. */
function excerpt(text: string, at: number, length: number): string {
  const start = Math.max(0, at - 40)
  const end = Math.min(text.length, at + length + 80)
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim()
  return (start > 0 ? '…' : '') + slice + (end < text.length ? '…' : '')
}
