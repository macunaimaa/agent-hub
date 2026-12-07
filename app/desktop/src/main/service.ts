// Owns the hub: latest snapshot, file watching, and every write. Pushes fresh snapshots to subscribers.
import { readFileSync } from 'node:fs'
import { watch, type FSWatcher } from 'chokidar'
import type { SnapshotEvent } from '@shared/ipc'
import type { Gid, Item, Snapshot, StatusReply } from '@shared/model'
import { parseSnapshot } from '@shared/parse'
import { HubCli } from './hub-cli'

const IGNORED = /(^|[\\/])(\.git|\.state|node_modules|\.DS_Store)([\\/]|$)|(\.events\.jsonl|\.eventos\.jsonl|index\.html)$/

type Listener = (event: SnapshotEvent) => void

export class HubService {
  private latest: SnapshotEvent = { kind: 'loading' }
  private listeners = new Set<Listener>()
  private watcher: FSWatcher | null = null
  private inFlight = false
  private queued = false
  private timer: NodeJS.Timeout | null = null
  /** Fixture mode: a parsed snapshot held in memory; status changes mutate it. */
  private fixture: Snapshot | null = null

  constructor(
    readonly cli: HubCli,
    private readonly fixturePath: string | null,
  ) {}

  get isFixture(): boolean {
    return this.fixturePath !== null
  }

  current(): SnapshotEvent {
    return this.latest
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  start(): void {
    void this.refresh()
    if (this.fixturePath) return
    this.watchHub()
  }

  /** Re-point the watcher after the hub dir changes in Settings. */
  restart(): void {
    void this.watcher?.close()
    this.watcher = null
    this.start()
  }

  stop(): void {
    void this.watcher?.close()
    if (this.timer) clearTimeout(this.timer)
  }

  private watchHub(): void {
    if (!this.cli.installed) return
    this.watcher = watch(this.cli.dir, { ignoreInitial: true, ignored: IGNORED, depth: 4 })
    this.watcher.on('all', () => this.schedule())
    this.watcher.on('error', () => undefined)
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.refresh(), 250)
  }

  /** One snapshot at a time; changes that arrive mid-run trigger exactly one more. */
  async refresh(): Promise<void> {
    if (this.inFlight) {
      this.queued = true
      return
    }
    this.inFlight = true
    try {
      const snapshot = this.fixturePath ? this.loadFixture(this.fixturePath) : await this.cli.snapshot()
      this.publish({ kind: 'snapshot', snapshot })
    } catch (error) {
      this.publish({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      this.inFlight = false
      if (this.queued) {
        this.queued = false
        void this.refresh()
      }
    }
  }

  private loadFixture(path: string): Snapshot {
    this.fixture ??= parseSnapshot(readFileSync(path, 'utf8'))
    return this.fixture
  }

  private publish(event: SnapshotEvent): void {
    this.latest = event
    for (const listener of this.listeners) listener(event)
  }

  async setStatus(gid: string, state: string): Promise<StatusReply> {
    if (this.fixture) return this.setFixtureStatus(this.fixture, gid, state)
    const reply = await this.cli.setStatus(gid, state)
    await this.refresh()
    return reply
  }

  /** The CLI is the source of truth; in fixture mode we imitate its status words on the in-memory copy. */
  private setFixtureStatus(snapshot: Snapshot, gid: string, label: string): StatusReply {
    let target: Item | undefined
    for (const project of snapshot.projects) target ??= project.items.find((item) => item.gid === (gid as Gid))
    if (!target) throw new Error(`No record ${gid}`)
    const previous = target.status
    const word = label.split(' ')[0]?.toLowerCase() ?? ''
    const state = word === 'accepted' || word === 'proposed' || word === 'pending' || word === 'unverified' ? word : 'superseded'
    target.status = label
    target.state = state
    snapshot.needsYou = snapshot.needsYou.filter((p) => p.gid !== target.gid)
    if (state === 'proposed') {
      snapshot.needsYou.unshift({
        gid: target.gid,
        project: target.project,
        id: target.id,
        kind: target.kind,
        state: 'proposed',
        title: target.title,
        deadline: target.explain.deadline,
        expires: target.explain.expires,
        fallback: target.explain.fallback,
        accountable: target.explain.accountable,
        overdue: target.overdue,
        expired: target.expired,
        answer: '',
        sensitive: target.sensitive,
        assumption: '',
      })
    }
    this.publish({ kind: 'snapshot', snapshot: structuredClone(snapshot) })
    return { gid, state, previous }
  }
}
