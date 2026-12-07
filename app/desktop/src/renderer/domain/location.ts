import type { Item, Project, Snapshot } from '@shared/model'

/** Where the owner is looking: a record, a session turn, or just a project. */
export interface HubLocation {
  project: string
  itemId?: string
  turn?: number
}

export const sameLocation = (a: HubLocation, b: HubLocation): boolean =>
  a.project === b.project && a.itemId === b.itemId && a.turn === b.turn

export const findProject = (snapshot: Snapshot | null, name: string): Project | undefined =>
  snapshot?.projects.find((p) => p.name === name)

export const findItem = (project: Project | undefined, id: string | undefined): Item | undefined =>
  id ? project?.items.find((i) => i.id === id) : undefined

/** Resolve an id cited in a turn ("D-004" or "project/D-004") to its project and record. */
export function resolveRecord(snapshot: Snapshot, current: Project, reference: string): { project: Project; item: Item } | undefined {
  const slash = reference.indexOf('/')
  const project = slash >= 0 ? findProject(snapshot, reference.slice(0, slash)) : current
  const id = slash >= 0 ? reference.slice(slash + 1) : reference
  const item = project?.items.find((i) => i.id === id)
  return project && item ? { project, item } : undefined
}
