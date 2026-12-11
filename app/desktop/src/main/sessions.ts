// Every Claude Code session on this machine, kept current: a first scan of ~/.claude/projects, then only the
// bytes appended since. Parsed state is cached on disk so later launches read just what changed.
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { watch, type FSWatcher } from 'chokidar'
import { emptyTranscript, readLine, type TranscriptState } from './transcript'

const CACHE_VERSION = 2

export function claudeProjectsDir(): string {
  const base = process.env['CLAUDE_CONFIG_DIR']?.trim() || join(homedir(), '.claude')
  return join(base, 'projects')
}

/** Reads `file` from `state.offset` to its last complete line, advancing the state in place. */
async function advance(state: TranscriptState, size: number): Promise<void> {
  if (size <= state.offset) return
  const stream = createReadStream(state.file, { start: state.offset, end: size - 1 })
  // Pieces of a line still waiting for its newline; joined once, so a 5 MB line is copied once.
  let parts: Buffer[] = []
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    let start = 0
    for (let nl = chunk.indexOf(10); nl !== -1; nl = chunk.indexOf(10, start)) {
      const line = parts.length ? Buffer.concat([...parts, chunk.subarray(start, nl)]) : chunk.subarray(start, nl)
      readLine(state, line.toString('utf8'))
      state.offset += line.length + 1
      parts = []
      start = nl + 1
    }
    if (start < chunk.length) parts.push(chunk.subarray(start))
  }
}

export class SessionStore {
  private states = new Map<string, TranscriptState>()
  private watcher: FSWatcher | null = null
  private dirty = new Set<string>()
  private timer: NodeJS.Timeout | null = null
  private saveTimer: NodeJS.Timeout | null = null
  private running: Promise<void> | null = null
  ready = false
  scanned = 0
  total = 0

  constructor(
    private readonly cacheFile: string,
    private readonly onChange: () => void,
    readonly root = claudeProjectsDir(),
  ) {}

  all(): TranscriptState[] {
    return [...this.states.values()]
  }

  get(file: string): TranscriptState | undefined {
    return this.states.get(file)
  }

  start(): void {
    this.loadCache()
    this.running = this.scanAll()
    if (!existsSync(this.root)) return
    this.watcher = watch(this.root, {
      ignoreInitial: true,
      depth: 1,
      ignored: (path, stats) => Boolean(stats?.isFile()) && !path.endsWith('.jsonl'),
    })
    const mark = (path: string) => {
      if (!path.endsWith('.jsonl') || basename(dirname(dirname(path))) === 'subagents') return
      this.dirty.add(path)
      if (this.timer) clearTimeout(this.timer)
      this.timer = setTimeout(() => void this.flushDirty(), 1200)
    }
    this.watcher.on('add', mark)
    this.watcher.on('change', mark)
    this.watcher.on('error', () => undefined)
  }

  stop(): void {
    void this.watcher?.close()
    if (this.timer) clearTimeout(this.timer)
    this.save()
  }

  private listFiles(): string[] {
    if (!existsSync(this.root)) return []
    const files: string[] = []
    for (const dir of readdirSync(this.root, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue
      const path = join(this.root, dir.name)
      try {
        for (const entry of readdirSync(path, { withFileTypes: true })) {
          if (entry.isFile() && entry.name.endsWith('.jsonl')) files.push(join(path, entry.name))
        }
      } catch {
        // unreadable folder: skip it
      }
    }
    return files
  }

  /** Newest files first, so the sessions the owner cares about appear in the first seconds. */
  private async scanAll(): Promise<void> {
    const files = this.listFiles()
      .map((file) => {
        try {
          return { file, stat: statSync(file) }
        } catch {
          return null
        }
      })
      .filter((x) => x !== null)
      .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)
    const live = new Set(files.map((f) => f.file))
    for (const file of this.states.keys()) if (!live.has(file)) this.states.delete(file)
    this.total = files.length
    this.scanned = 0
    let lastPush = Date.now()
    for (const { file, stat } of files) {
      await this.update(file, stat.size, stat.mtimeMs)
      this.scanned++
      if (Date.now() - lastPush > 1500) {
        lastPush = Date.now()
        this.onChange()
      }
    }
    this.ready = true
    this.onChange()
    this.scheduleSave()
  }

  private async update(file: string, size: number, mtimeMs: number): Promise<boolean> {
    let state = this.states.get(file)
    if (state && state.size === size && state.mtimeMs === mtimeMs) return false
    // A file that shrank was rewritten: read it again from the start.
    if (!state || size < state.offset) {
      state = emptyTranscript(basename(file, '.jsonl'), file)
      this.states.set(file, state)
    }
    try {
      await advance(state, size)
    } catch {
      return false
    }
    state.size = size
    state.mtimeMs = mtimeMs
    return true
  }

  private async flushDirty(): Promise<void> {
    await this.running
    const files = [...this.dirty]
    this.dirty.clear()
    let changed = false
    for (const file of files) {
      try {
        const stat = statSync(file)
        changed = (await this.update(file, stat.size, stat.mtimeMs)) || changed
      } catch {
        changed = this.states.delete(file) || changed
      }
    }
    if (changed) {
      this.onChange()
      this.scheduleSave()
    }
  }

  private loadCache(): void {
    try {
      const raw = JSON.parse(readFileSync(this.cacheFile, 'utf8')) as { version: number; states: TranscriptState[] }
      if (raw.version !== CACHE_VERSION) return
      for (const state of raw.states) this.states.set(state.file, state)
    } catch {
      // no cache yet
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.save(), 4000)
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.cacheFile), { recursive: true })
      writeFileSync(this.cacheFile, JSON.stringify({ version: CACHE_VERSION, states: this.all() }))
    } catch {
      // the cache only saves time; losing it is harmless
    }
  }
}
