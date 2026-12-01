// ── formatting helpers ────────────────────────────────────────
// Date helpers resolve against AS_OF, never the wall clock, so the demo
// looks identical whenever it is shown.

import { AS_OF, iso } from './config'

export function money(n: number, opts: { decimals?: number } = {}): string {
  const { decimals = 2 } = opts
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

export function money0(n: number): string {
  return money(n, { decimals: 0 })
}

export function pct(n: number, decimals = 1): string {
  return `${n.toFixed(decimals)}%`
}

export function num(n: number): string {
  return n.toLocaleString('en-US')
}

export { shortDate } from './dates'

/** The demo's "today". */
export function isoToday(): string {
  return AS_OF
}

export function isoDaysAgo(days: number): string {
  return iso(-days)
}

export function isoDaysAhead(days: number): string {
  return iso(days)
}

/** $1.2M / $340K / $900 — for chart axes and dense tiles. */
export function moneyCompact(n: number): string {
  const a = Math.abs(n)
  const sign = n < 0 ? '−' : ''
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(a >= 10_000_000 ? 1 : 2)}M`
  if (a >= 1_000) return `${sign}$${(a / 1_000).toFixed(a >= 100_000 ? 0 : 1)}K`
  return `${sign}$${Math.round(a)}`
}

/** +4.2% / −3.1% from a fraction. */
export function signedPct(fraction: number, decimals = 1): string {
  const v = fraction * 100
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(decimals)}%`
}
