// What the app itself spends on Claude: one line per call in usage.jsonl, totals per day, and a daily cap that
// stops the automatic calls (daily reports, prompt titles) once reached. Calls the owner starts are never blocked.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { UsageEntry, UsageSummary, UsageTotals } from '@shared/workspace'
import { localDay } from './transcript'

const empty = (): UsageTotals => ({ calls: 0, inputTokens: 0, outputTokens: 0, cacheTokens: 0, costUsd: 0 })

function add(totals: UsageTotals, entry: UsageEntry): void {
  totals.calls++
  totals.inputTokens += entry.inputTokens
  totals.outputTokens += entry.outputTokens
  totals.cacheTokens += entry.cacheTokens
  totals.costUsd += entry.costUsd
}

export class UsageLedger {
  private entries: UsageEntry[] = []

  constructor(
    private readonly file: string,
    private readonly onChange: () => void,
  ) {
    try {
      this.entries = readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as UsageEntry)
    } catch {
      this.entries = []
    }
  }

  record(entry: UsageEntry): void {
    this.entries.push(entry)
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      appendFileSync(this.file, JSON.stringify(entry) + '\n')
    } catch {
      // the totals in memory still count it
    }
    this.onChange()
  }

  spentToday(): number {
    const today = localDay(new Date().toISOString())
    return this.entries.filter((e) => localDay(e.time) === today).reduce((n, e) => n + e.costUsd, 0)
  }

  /** Automatic calls stop for the day once the cap is reached; 0 means no cap. */
  allowsAutomatic(capUsd: number): boolean {
    return capUsd <= 0 || this.spentToday() < capUsd
  }

  summary(capUsd: number): UsageSummary {
    const today = localDay(new Date().toISOString())
    const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString()
    const result: UsageSummary = { today: empty(), week: empty(), all: empty(), byKind: {}, capUsd, recent: this.entries.slice(-12).reverse() }
    for (const entry of this.entries) {
      add(result.all, entry)
      if (entry.time >= weekAgo) add(result.week, entry)
      if (localDay(entry.time) === today) add(result.today, entry)
      add((result.byKind[entry.kind] ??= empty()), entry)
    }
    return result
  }
}
