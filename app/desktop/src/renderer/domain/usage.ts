// How the app's own Claude spending reads on screen.
import type { UsageTotals } from '@shared/workspace'

export function money(usd: number): string {
  if (usd === 0) return '$0'
  if (usd < 0.01) return '<$0.01'
  return `$${usd.toFixed(2)}`
}

/** 12400 → "12.4k". */
export function tokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

/** "3 calls · 41k tokens · $0.12"; cached tokens count apart since they cost about a tenth. */
export function totalsLine(t: UsageTotals): string {
  if (t.calls === 0) return 'no calls'
  return `${t.calls} ${t.calls === 1 ? 'call' : 'calls'} · ${tokens(t.inputTokens + t.outputTokens)} tokens (+${tokens(t.cacheTokens)} cached) · ${money(t.costUsd)}`
}
