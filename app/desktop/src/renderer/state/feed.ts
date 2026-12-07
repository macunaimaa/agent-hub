// "All activity": the newest things across projects. Items seen changing after the first load carry the
// time they were observed, so live updates float to the top.
import type { Snapshot } from '@shared/model'
import { entriesFor } from '../domain/activity'
import { formatTime } from '../domain/format'
import type { HubLocation } from '../domain/location'
import type { ItemKind } from '@shared/model'

export interface FeedUpdate {
  key: string
  location: HubLocation
  kind: ItemKind | null
  project: string
  title: string
  day: string
  time: string
  fingerprint: string
  observedAt: string
}

const hash = (text: string): string => {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

export function collectUpdates(snapshot: Snapshot, previous: ReadonlyMap<string, FeedUpdate> | null): FeedUpdate[] {
  const out: FeedUpdate[] = []
  const add = (update: Omit<FeedUpdate, 'observedAt'>) => {
    const old = previous?.get(update.key)
    const observedAt = old && old.fingerprint === update.fingerprint ? old.observedAt : previous ? snapshot.generated : ''
    out.push({ ...update, observedAt })
  }
  for (const project of snapshot.projects) {
    for (const entry of entriesFor(project)) {
      const { item } = entry
      const turn = entry.turnIndex === null ? undefined : item.turns[entry.turnIndex]
      add({
        key: entry.key,
        location: { project: project.name, itemId: item.id, ...(turn ? { turn: entry.turnIndex! } : {}) },
        kind: item.kind,
        project: project.name,
        title: entry.title,
        day: item.date,
        time: entry.time,
        fingerprint: hash(
          [entry.title, item.text, item.status, item.answer, item.mtime, JSON.stringify(item.fields), turn?.text ?? ''].join('\u0000'),
        ),
      })
    }
    for (const thread of project.threads) {
      if (thread.state === 'archived') continue
      for (const message of [{ id: thread.id, t: thread.t, text: thread.text }, ...thread.replies]) {
        add({
          key: `${project.name}/thread/${message.id}`,
          location: { project: project.name },
          kind: null,
          project: project.name,
          title: message.text || 'Comment',
          day: message.t.slice(0, 10),
          time: formatTime(message.t),
          fingerprint: hash(message.t + message.text),
        })
      }
    }
  }
  return out.sort(newestFirst).slice(0, 100)
}

function stamp(u: FeedUpdate): string {
  return u.observedAt || `${u.day}T${u.time}`
}

function newestFirst(a: FeedUpdate, b: FeedUpdate): number {
  const sa = stamp(a)
  const sb = stamp(b)
  if (sa !== sb) return sa > sb ? -1 : 1
  if (a.time !== b.time) return a.time > b.time ? -1 : 1
  return a.title.localeCompare(b.title)
}
