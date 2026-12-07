import type { Item, Project, Snapshot, Thread } from '@shared/model'
import { isAgent } from './format'

export const threadStamp = (thread: Thread): string => thread.lastT || thread.t

export function isUnread(thread: Thread, readMarks: Record<string, string>): boolean {
  if (!isAgent(thread.lastAuthor || thread.author)) return false
  const read = readMarks[thread.id]
  return read === undefined || threadStamp(thread) > read
}

/** Threads whose target is this item (sessions and pages match by file). */
export function threadsFor(project: Project, item: Item): Thread[] {
  return project.threads.filter((t) => {
    switch (t.target.type) {
      case 'item':
        return t.target.id === item.id
      case 'viz':
      case 'session':
        return t.target.file === item.file
      default:
        return false
    }
  })
}

export const projectThreads = (project: Project): Thread[] => project.threads.filter((t) => t.target.type === 'project')

export function allThreads(snapshot: Snapshot): Array<{ project: Project; thread: Thread }> {
  return snapshot.projects
    .flatMap((project) => project.threads.map((thread) => ({ project, thread })))
    .sort((a, b) => threadStamp(b.thread).localeCompare(threadStamp(a.thread)))
}

export const THREAD_STATE_LABEL: Record<Thread['state'], string> = {
  queued: 'In the agent queue',
  answered: 'Answered',
  later: 'For later',
  note: 'Note',
  archived: 'Archived',
}

export const COMMENT_LABEL = {
  comment: 'Comment',
  later: 'Question for later',
  ask_agent: 'Ask the agent',
  understood: 'Understood',
  unclear: 'Unclear',
} as const
