// ── Trade & rebate layer · seeded, deterministic ─────────────────────────
//
// Feeds the four trade pages (Rebate Dashboard, Trade Calendar, Sales
// Analytics, Trade Analytics). Nothing here is hand-typed per scenario: it is
// generated from what the scenario already ships —
//
//   · retail customers and segments          → accounts, channel allowances
//   · retail pricing setup lines             → item list price and case cost,
//                                              and every trade promotion the
//                                              pricing book already references
//                                              (TP-2026-1xx) as an anchored
//                                              calendar event
//   · shipment model (base rate, season,
//     customer weight)                       → weekly case volume
//   · override reps                          → sales territories
//
// so the trade pages tell the same story as the pricing pages: the promo
// windows on the calendar are the windows on the pricing lines, and the
// Ohio pepper ad that closed with its price still live is a closed bar here.
//
// Every figure is synthetic. A seeded PRNG keyed on (customer, item, week)
// makes a rebuild reproducible — the same demo shows the same numbers twice —
// and every date is an offset from AS_OF, so moving AS_OF slides the whole
// trade book with the pricing book.
//
// Definitions (one of each, shared by every page):
//   gross sales  = cases × case list price
//   net sales    = gross − everyday allowance − promo off-invoice
//                  − bill-back / scan-back claims − display & feature fees
//   gross profit = net sales − cases × case cost
// Sales Analytics and Trade Analytics therefore reconcile exactly.

import { scenario } from '@scenario'
import { AS_OF, LINES } from '../lib/config'
import { CUSTOMERS, PRICE_OVERRIDES, PRICING_SETUP } from './mockData'

const { data } = scenario

// ═══════════════════════════════════════════════════════════════════════
// 0 · Seeded randomness and date math (UTC, ISO strings)
// ═══════════════════════════════════════════════════════════════════════

/** Bump to reshuffle every generated figure; keep fixed between demos. */
const TRADE_SEED = 'trade-v1'

function hashStr(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Uniform [0,1) from a string key. */
function rnd(key: string): number {
  let a = hashStr(`${TRADE_SEED}|${key}`) | 0
  a = (a + 0x6d2b79f5) | 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (key: string, lo: number, hi: number) => lo + rnd(key) * (hi - lo)

const DAY = 86_400_000
const toMs = (iso: string) => Date.parse(iso + 'T00:00:00Z')
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const addDays = (iso: string, n: number) => fromMs(toMs(iso) + n * DAY)
export const addWeeks = (iso: string, n: number) => addDays(iso, n * 7)
export const diffDays = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY)
/** Monday of the week containing `iso`. */
export function weekStartOf(iso: string): string {
  const dow = (new Date(toMs(iso)).getUTCDay() + 6) % 7
  return addDays(iso, -dow)
}
const monthOf = (iso: string) => Number(iso.slice(5, 7)) - 1
export function fmtWeek(iso: string): string {
  return new Date(toMs(iso)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}
/** Days of [aStart,aEnd] ∩ [bStart,bEnd], inclusive. */
function overlapDays(aStart: string, aEnd: string, bStart: string, bEnd: string): number {
  const s = Math.max(toMs(aStart), toMs(bStart))
  const e = Math.min(toMs(aEnd), toMs(bEnd))
  return e < s ? 0 : Math.round((e - s) / DAY) + 1
}
export const rangesOverlap = (aS: string, aE: string, bS: string, bE: string) => overlapDays(aS, aE, bS, bE) > 0

// ═══════════════════════════════════════════════════════════════════════
// 1 · Fiscal calendar — 4-4-5, year starts the Monday on/before Jan 1
// ═══════════════════════════════════════════════════════════════════════

function fiscalYearStart(year: number): string {
  return weekStartOf(`${year}-01-01`)
}
const PERIOD_WEEKS = [4, 4, 5, 4, 4, 5, 4, 4, 5, 4, 4, 5]
const PERIOD_START = PERIOD_WEEKS.map((_, i) => PERIOD_WEEKS.slice(0, i).reduce((a, b) => a + b, 0))

export interface FiscalWeek {
  fy: number
  /** 0-based week of the fiscal year. */
  idx: number
  /** 0-based period, 0..11. */
  period: number
}

export function fiscalOf(iso: string): FiscalWeek {
  let fy = Number(iso.slice(0, 4)) + 1
  while (fiscalYearStart(fy) > iso) fy--
  const idx = Math.floor(diffDays(fiscalYearStart(fy), weekStartOf(iso)) / 7)
  let period = 11
  for (let p = 0; p < 12; p++) if (idx < PERIOD_START[p] + PERIOD_WEEKS[p]) { period = p; break }
  return { fy, idx, period }
}

export function periodRange(fy: number, period: number): { from: number; to: number } {
  return { from: PERIOD_START[period], to: PERIOD_START[period] + PERIOD_WEEKS[period] - 1 }
}
export const weekOfFiscal = (fy: number, idx: number) => addWeeks(fiscalYearStart(fy), idx)
export function periodLabel(fy: number, period: number): { key: string; sub: string } {
  const r = periodRange(fy, period)
  const mid = weekOfFiscal(fy, Math.floor((r.from + r.to) / 2))
  const month = new Date(toMs(addDays(mid, 3))).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
  return { key: `P${period + 1}`, sub: `${month} · ${PERIOD_WEEKS[period]} wk` }
}

/** The current week, and how much of its shipping week has elapsed at AS_OF. */
export const CURRENT_WEEK = weekStartOf(AS_OF)
export const CURRENT_FISCAL = fiscalOf(AS_OF)
const SHIP_DAYS_ELAPSED = Math.min(5, diffDays(CURRENT_WEEK, AS_OF) + 1)
/** Fraction of the current week's volume that has shipped by AS_OF. */
export const CURRENT_WEEK_FRACTION = SHIP_DAYS_ELAPSED / 5

/** First week of generated history: the start of last fiscal year. */
export const HISTORY_START = fiscalYearStart(CURRENT_FISCAL.fy - 1)
/** Week list from HISTORY_START through the current week. */
export const WEEKS: string[] = (() => {
  const out: string[] = []
  for (let w = HISTORY_START; w <= CURRENT_WEEK; w = addWeeks(w, 1)) out.push(w)
  return out
})()

// ═══════════════════════════════════════════════════════════════════════
// 2 · Accounts, items, territories
// ═══════════════════════════════════════════════════════════════════════

export interface TradeItem {
  itemNumber: string
  name: string
  category: string
  productLine: string
  list: number
  cost: number
  base: number
  season: string
}

export const TRADE_ITEMS: TradeItem[] = Object.entries(data.shipments.itemProfile).flatMap(([n, p]) => {
  const line = PRICING_SETUP.find((l) => l.itemNumber === n)
  if (!line) return []
  return [{
    itemNumber: n,
    name: line.itemName,
    category: line.category,
    productLine: line.productLine,
    list: line.basePrice,
    cost: line.unitCost,
    base: p.base,
    season: p.season,
  }]
})
export const itemByNumber = new Map(TRADE_ITEMS.map((i) => [i.itemNumber, i]))
export const TRADE_CATEGORIES = [...new Set(TRADE_ITEMS.map((i) => i.category))]

const SEGMENT_NAME = new Map(data.segments.map((s) => [s.code, s.name]))

/** Sales reps — the people already on the override audit. */
export const REPS: { name: string; initials: string }[] = [...new Set(PRICE_OVERRIDES.map((o) => o.overriddenBy))]
  .sort()
  .map((name) => ({ name, initials: name.split(' ').map((p) => p[0]).join('').slice(0, 2) }))

export interface TradeAccount {
  code: string
  name: string
  segment: string
  segmentName: string
  rep: string
  weight: number
  /** Year-on-year volume trend. */
  growth: number
  /** Plan growth over last year's net sales. */
  planGrowth: number
  /** Everyday off-invoice allowance, % of gross. */
  allowance: number
  fillRate: number
  otif: number
  dropCases: number
  linesPerOrder: number
  termsDays: number
}

/**
 * Per-account levers, by position in the scenario's customer list. Most
 * accounts grow mid-single digits and plan sits a touch above that; three
 * positions carry a story (a volume decline, a heavy-allowance book, a plan
 * set too high) so Accounts Needing Attention has something to say without
 * reading as alarmist.
 */
const GROWTH = [0.07, 0.05, 0.09, -0.12, 0.06, 0.04, 0.08, 0.03, 0.1, 0.06, 0.05, 0.07]
const PLAN_GROWTH = [0.06, 0.17, 0.07, 0.04, 0.06, 0.05, 0.07, 0.04, 0.08, 0.06, 0.05, 0.06]
/** Position whose book carries an extra everyday allowance (the margin story). */
const HEAVY_ALLOWANCE_AT = 5

function baseAllowance(segmentName: string): number {
  if (/club|mass|wholesale|distrib|dealer/i.test(segmentName)) return 0.06
  if (/natural/i.test(segmentName)) return 0.02
  if (/e-?comm/i.test(segmentName)) return 0.03
  return 0.04
}

export const ACCOUNTS: TradeAccount[] = CUSTOMERS.filter((c) => data.shipments.customerWeight[c.code] !== undefined).map(
  (c, i) => {
    const segmentName = SEGMENT_NAME.get(c.segment) ?? c.segment
    const k = `acct|${c.code}`
    return {
      code: c.code,
      name: c.name,
      segment: c.segment,
      segmentName,
      rep: REPS.length ? REPS[i % REPS.length].name : '—',
      weight: data.shipments.customerWeight[c.code],
      growth: GROWTH[i % GROWTH.length],
      planGrowth: PLAN_GROWTH[i % PLAN_GROWTH.length],
      allowance: baseAllowance(segmentName) + (i === HEAVY_ALLOWANCE_AT ? 0.055 : 0),
      fillRate: between(`${k}|fill`, 0.962, 0.991),
      otif: between(`${k}|otif`, 0.928, 0.975),
      dropCases: Math.round(between(`${k}|drop`, 140, 320)),
      linesPerOrder: between(`${k}|lines`, 5.5, 9.5),
      termsDays: /e-?comm/i.test(segmentName) ? 21 : /natural/i.test(segmentName) ? 30 : 28 + Math.round(rnd(`${k}|terms`) * 9),
    }
  },
)
export const accountByCode = new Map(ACCOUNTS.map((a) => [a.code, a]))

// ═══════════════════════════════════════════════════════════════════════
// 3 · Tactics and promotions
// ═══════════════════════════════════════════════════════════════════════

export type TacticCode = 'feature_display' | 'display' | 'feature' | 'tpr' | 'scan_back' | 'off_invoice'
export type Settlement = 'off_invoice' | 'claim'

export interface Tactic {
  code: TacticCode
  name: string
  settlement: Settlement
  /** Order uplift on promoted weeks. */
  lift: number
  /** Fixed display / ad fee per promoted item, $. */
  fee: number
  /** Fixed categorical slot, so colour follows the tactic, never its rank. */
  color: string
}

/** Validated default categorical palette, slots 1–6 in fixed order. */
export const TACTICS: Tactic[] = [
  { code: 'feature_display', name: 'Feature + Display', settlement: 'claim', lift: 3.3, fee: 2400, color: '#257de0' },
  { code: 'display', name: 'Display', settlement: 'claim', lift: 2.2, fee: 1200, color: '#f47230' },
  { code: 'feature', name: 'Feature Ad', settlement: 'claim', lift: 2.6, fee: 1600, color: '#00b894' },
  { code: 'tpr', name: 'Temp. Price Reduction', settlement: 'off_invoice', lift: 1.8, fee: 0, color: '#f2a600' },
  { code: 'scan_back', name: 'Scan-Back', settlement: 'claim', lift: 1.7, fee: 0, color: '#ee7fac' },
  { code: 'off_invoice', name: 'Off-Invoice', settlement: 'off_invoice', lift: 1.5, fee: 0, color: '#008a17' },
]
export const TACTIC = Object.fromEntries(TACTICS.map((t) => [t.code, t])) as Record<TacticCode, Tactic>

export type PromoStatus = 'draft' | 'submitted' | 'approved' | 'active' | 'closed'

export interface Promotion {
  id: string
  code: string
  name: string
  customer: string
  items: string[]
  tactic: TacticCode
  discountPct: number
  start: string
  end: string
  status: PromoStatus
  /** Anchored to a trade promotion referenced in the pricing book. */
  anchored: boolean
}

function statusFor(start: string, end: string): PromoStatus {
  if (end < AS_OF) return 'closed'
  if (start <= AS_OF) return 'active'
  const lead = diffDays(AS_OF, start)
  if (lead <= 21) return 'approved'
  if (lead <= 56) return 'submitted'
  return 'draft'
}

function tacticForDiscount(type: string, name: string): TacticCode {
  if (type === 'Mix and match') return 'scan_back'
  if (type === 'Threshold' || type === 'Quantity') return 'off_invoice'
  return /feature|ad\b/i.test(name) ? 'feature' : 'tpr'
}

/** Every trade promotion the retail pricing book already references. */
const ANCHORED: Promotion[] = PRICING_SETUP.filter((l) => l.mode === 'Retail' && l.discount?.promoId).flatMap((l) => {
  const d = l.discount!
  const pct = l.discountPct || Math.max(0, ...(d.tiers ?? []).map((t) => t.discountPct))
  return (l.customerCodes ?? [])
    .filter((c) => accountByCode.has(c))
    .map((c) => ({
      id: `${d.promoId}-${c}`,
      code: d.promoId!,
      name: d.name,
      customer: c,
      items: [l.itemNumber].filter((n) => itemByNumber.has(n)),
      tactic: tacticForDiscount(d.type, d.name),
      discountPct: pct,
      start: d.validFrom,
      end: d.validTo,
      status: statusFor(d.validFrom, d.validTo),
      anchored: true,
    }))
}).filter((p) => p.items.length > 0)

const TACTIC_DISCOUNT: Record<TacticCode, [number, number]> = {
  feature_display: [15, 20],
  display: [8, 12],
  feature: [12, 18],
  tpr: [10, 15],
  scan_back: [10, 15],
  off_invoice: [6, 10],
}
const TACTIC_WEEKS: Record<TacticCode, [number, number]> = {
  feature_display: [1, 2],
  display: [2, 4],
  feature: [1, 2],
  tpr: [2, 3],
  scan_back: [2, 4],
  off_invoice: [2, 4],
}
const EVENT_NAMES: Record<TacticCode, string[]> = {
  feature_display: ['Front-of-store event', 'Weekend feature + display', 'Holiday endcap'],
  display: ['Produce aisle display', 'Secondary display', 'Snacking display'],
  feature: ['Circular feature', 'Digital circular feature', 'Weekly ad'],
  tpr: ['Price reduction', 'Shelf TPR', 'Everyday low price test'],
  scan_back: ['Scan-back allowance', 'Loyalty scan deal'],
  off_invoice: ['Pallet program', 'Volume allowance', 'Load-in allowance'],
}

function pickTactic(key: string, segmentName: string): TacticCode {
  const weights: [TacticCode, number][] = /wholesale|club|mass|distrib/i.test(segmentName)
    ? [['off_invoice', 5], ['display', 2], ['tpr', 1], ['scan_back', 1]]
    : /e-?comm/i.test(segmentName)
      ? [['tpr', 3], ['feature', 3], ['scan_back', 2], ['off_invoice', 1]]
      : [['feature', 3], ['tpr', 3], ['display', 2], ['feature_display', 2], ['scan_back', 1], ['off_invoice', 1]]
  const total = weights.reduce((a, [, w]) => a + w, 0)
  let r = rnd(key) * total
  for (const [t, w] of weights) {
    r -= w
    if (r < 0) return t
  }
  return weights[0][0]
}

function generatePromotions(): Promotion[] {
  const out: Promotion[] = [...ANCHORED]
  const counters = new Map<number, number>()
  const nextCode = (start: string) => {
    const y = Number(start.slice(0, 4))
    const n = (counters.get(y) ?? 200) + 1
    counters.set(y, n)
    return `TP-${y}-${n}`
  }
  const horizon = addWeeks(CURRENT_WEEK, 20)
  const sharesItem = (c: string, items: string[], s: string, e: string) =>
    out.some((p) => p.customer === c && rangesOverlap(p.start, p.end, s, e) && p.items.some((i) => items.includes(i)))

  for (const a of ACCOUNTS) {
    let w = addWeeks(HISTORY_START, 3 + Math.floor(rnd(`p0|${a.code}`) * 4))
    let n = 0
    while (w <= horizon) {
      const k = `p|${a.code}|${n}`
      const tactic = pickTactic(`${k}|t`, a.segmentName)
      const [w0, w1] = TACTIC_WEEKS[tactic]
      const weeks = w0 + Math.floor(rnd(`${k}|w`) * (w1 - w0 + 1))
      const start = w
      const end = addDays(addWeeks(start, weeks), -1)
      // One category per event, one or two items from it.
      const cat = TRADE_CATEGORIES[Math.floor(rnd(`${k}|c`) * TRADE_CATEGORIES.length)]
      const pool = TRADE_ITEMS.filter((i) => i.category === cat).map((i) => i.itemNumber)
      const first = pool[Math.floor(rnd(`${k}|i1`) * pool.length)]
      const second = pool.length > 1 && rnd(`${k}|i2`) < 0.35 ? pool.find((i) => i !== first) : undefined
      const items = [first, ...(second ? [second] : [])]
      if (!sharesItem(a.code, items, start, end)) {
        const [d0, d1] = TACTIC_DISCOUNT[tactic]
        const names = EVENT_NAMES[tactic]
        const lead = itemByNumber.get(first)!
        out.push({
          id: `G-${a.code}-${n}`,
          code: nextCode(start),
          name: `${lead.category} ${names[Math.floor(rnd(`${k}|n`) * names.length)].toLowerCase()}`,
          customer: a.code,
          items,
          tactic,
          discountPct: Math.round(d0 + rnd(`${k}|d`) * (d1 - d0)),
          start,
          end,
          status: statusFor(start, end),
          anchored: false,
        })
      }
      w = addWeeks(end, 1 + 3 + Math.floor(rnd(`${k}|gap`) * 4))
      w = weekStartOf(w)
      n++
    }
  }

  // One deliberate collision for the calendar to catch before approval: a
  // submitted display on the same item and account as the longest-running
  // anchored promotion still open.
  const open = ANCHORED.filter((p) => p.end >= addDays(AS_OF, 21)).sort((a, b) => b.end.localeCompare(a.end))[0]
  if (open) {
    const start = weekStartOf(addDays(AS_OF, 14))
    out.push({
      id: `G-CONFLICT-${open.customer}`,
      code: nextCode(start),
      name: `${itemByNumber.get(open.items[0])!.category} holiday endcap`,
      customer: open.customer,
      items: [...open.items],
      tactic: 'feature_display',
      discountPct: 18,
      start,
      end: addDays(addWeeks(start, 2), -1),
      status: 'submitted',
      anchored: false,
    })
  }
  return out.sort((a, b) => a.start.localeCompare(b.start))
}

export const PROMOTIONS: Promotion[] = generatePromotions()

/** Promotions sharing an item with an overlapping event on the same account. */
export function findConflicts(promos: Promotion[]): Set<string> {
  const flagged = new Set<string>()
  const byCust = new Map<string, Promotion[]>()
  for (const p of promos) byCust.set(p.customer, [...(byCust.get(p.customer) ?? []), p])
  for (const list of byCust.values()) {
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const b = list[j]
        if (a.code === b.code) continue
        if (rangesOverlap(a.start, a.end, b.start, b.end) && a.items.some((x) => b.items.includes(x))) {
          flagged.add(a.id)
          flagged.add(b.id)
        }
      }
  }
  return flagged
}

// ═══════════════════════════════════════════════════════════════════════
// 4 · Weekly sales facts — account × item × week
// ═══════════════════════════════════════════════════════════════════════

export interface Fact {
  week: string
  fy: number
  fidx: number
  customer: string
  item: string
  /** Cases before promotion lift, cannibalisation and post-promo dip. */
  baseCases: number
  cases: number
  /** Cases shipped inside a promotion window on a promoted item. */
  dealCases: number
  gross: number
  everyday: number
  promoOffInvoice: number
  claims: number
  fees: number
  cogs: number
  promoId?: string
}
export const netOf = (f: Pick<Fact, 'gross' | 'everyday' | 'promoOffInvoice' | 'claims' | 'fees'>) =>
  f.gross - f.everyday - f.promoOffInvoice - f.claims - f.fees

export interface PromoActual {
  baselineCases: number
  promoCases: number
  reportedLift: number
  cannibalized: number
  pantry: number
  trueLift: number
  spend: number
  reportedRoi: number
  trueRoi: number
}

const DOW_SUM = data.shipments.dowFactor.reduce((a, b) => a + b, 0)
const LIFT_DAMPING = 1
/** Scenario base rates are per-day shelf rates; the trade book ships pallets. */
const VOLUME_SCALE = 4
/** Core lines respond harder to price than specialty brands. */
const ELASTICITY = (line: string) => (line === LINES.commodity ? 1.3 : 1)
/** Share of reported lift taken from sibling items, by product line. */
const CANNIBAL = (line: string) => (line === LINES.commodity ? 0.2 : 0.1)
/** Share of reported lift given back the week after, by product line. */
const PANTRY = (line: string) => (line === LINES.commodity ? 0.15 : 0.08)

function buildFacts() {
  const facts: Fact[] = []
  const acc = new Map<string, { base: number; promo: number; lift: number; cannibal: number; pantry: number; spend: number }>()
  const pendingDip = new Map<string, { cases: number; promoId: string }>()
  const itemLift = new Map<string, number>()
  const promosByCust = new Map<string, Promotion[]>()
  for (const p of PROMOTIONS) promosByCust.set(p.customer, [...(promosByCust.get(p.customer) ?? []), p])

  WEEKS.forEach((week, wi) => {
    const weekEnd = addDays(week, 6)
    const { fy, idx } = fiscalOf(week)
    const frac = week === CURRENT_WEEK ? CURRENT_WEEK_FRACTION : 1
    const yearsFromNow = (wi - (WEEKS.length - 1)) / 52

    for (const a of ACCOUNTS) {
      const active = (promosByCust.get(a.code) ?? []).filter((p) => rangesOverlap(p.start, p.end, week, weekEnd))
      const rows = TRADE_ITEMS.map((it) => {
        const curve = data.shipments.seasonCurves[it.season]?.[monthOf(addDays(week, 3))] ?? 1
        const trend = Math.pow(1 + a.growth, yearsFromNow)
        const noise = between(`f|${a.code}|${it.itemNumber}|${week}`, 0.88, 1.12)
        const base = it.base * VOLUME_SCALE * a.weight * curve * DOW_SUM * trend * noise * frac
        const promo = active.find((p) => p.items.includes(it.itemNumber))
        let cases = base
        let liftCases = 0
        if (promo) {
          const cover = overlapDays(promo.start, promo.end, week, weekEnd) / 7
          const l = 1 + (TACTIC[promo.tactic].lift - 1) * LIFT_DAMPING * ELASTICITY(it.productLine) * between(`l|${promo.id}|${it.itemNumber}|${week}`, 0.85, 1.15)
          liftCases = base * cover * (l - 1)
          cases += liftCases
        }
        const dipKey = `${a.code}|${it.itemNumber}`
        const queued = pendingDip.get(dipKey)
        pendingDip.delete(dipKey)
        const dip = queued ? Math.min(base * 0.6, queued.cases) : 0
        if (queued && dip > 0) {
          const e = acc.get(queued.promoId)
          if (e) e.pantry += dip
        }
        cases -= dip
        return { it, base, cases, promo, liftCases, dip }
      })

      // Cannibalisation: promoted lift draws from un-promoted siblings in the
      // same category on the same account that week.
      for (const r of rows) {
        if (!r.promo || r.liftCases <= 0) continue
        const siblings = rows.filter((s) => !s.promo && s.it.category === r.it.category)
        const want = r.liftCases * CANNIBAL(r.it.productLine)
        const pool = siblings.reduce((s, x) => s + x.cases, 0)
        const take = Math.min(want, pool * 0.5)
        for (const s of siblings) s.cases -= pool > 0 ? (take * s.cases) / pool : 0
        const k = r.promo.id
        const e = acc.get(k) ?? { base: 0, promo: 0, lift: 0, cannibal: 0, pantry: 0, spend: 0 }
        e.cannibal += take
        acc.set(k, e)
      }

      for (const r of rows) {
        const cases = Math.max(0, Math.round(r.cases))
        const gross = cases * r.it.list
        const everyday = gross * a.allowance
        let promoOffInvoice = 0
        let claims = 0
        let fees = 0
        let dealCases = 0
        if (r.promo) {
          const t = TACTIC[r.promo.tactic]
          const cover = overlapDays(r.promo.start, r.promo.end, week, weekEnd) / 7
          dealCases = Math.round(cases * cover)
          const money = dealCases * r.it.list * (r.promo.discountPct / 100)
          if (t.settlement === 'off_invoice') promoOffInvoice = money
          else claims = money
          // Fixed fee straight-lined across the event's weeks.
          const eventWeeks = Math.max(1, Math.ceil((diffDays(r.promo.start, r.promo.end) + 1) / 7))
          fees = cover > 0 ? t.fee / eventWeeks : 0
          const k = r.promo.id
          const e = acc.get(k) ?? { base: 0, promo: 0, lift: 0, cannibal: 0, pantry: 0, spend: 0 }
          e.base += r.base * cover
          e.promo += dealCases
          e.lift += r.liftCases
          e.spend += money + fees
          acc.set(k, e)
          const liftKey = `${k}|${r.it.itemNumber}`
          itemLift.set(liftKey, (itemLift.get(liftKey) ?? 0) + r.liftCases)
          // Last promoted week → the shopper's pantry gives part of the lift
          // back the following week.
          if (r.promo.end <= weekEnd) {
            pendingDip.set(`${a.code}|${r.it.itemNumber}`, {
              cases: (itemLift.get(liftKey) ?? 0) * PANTRY(r.it.productLine),
              promoId: k,
            })
          }
        }
        facts.push({
          week, fy, fidx: idx, customer: a.code, item: r.it.itemNumber,
          baseCases: r.base, cases, dealCases, gross, everyday, promoOffInvoice, claims, fees,
          cogs: cases * r.it.cost,
          ...(r.promo ? { promoId: r.promo.id } : {}),
        })
      }
    }
  })

  const actuals = new Map<string, PromoActual>()
  for (const p of PROMOTIONS) {
    if (p.status !== 'closed') continue
    const e = acc.get(p.id)
    if (!e || e.spend <= 0) continue
    const it = itemByNumber.get(p.items[0])!
    const unitMargin = it.list - it.cost
    const reportedLift = e.lift
    const trueLift = Math.max(0, reportedLift - e.cannibal - e.pantry)
    actuals.set(p.id, {
      baselineCases: e.base,
      promoCases: e.promo,
      reportedLift,
      cannibalized: e.cannibal,
      pantry: e.pantry,
      trueLift,
      spend: e.spend,
      reportedRoi: (reportedLift * unitMargin - e.spend) / e.spend,
      trueRoi: (trueLift * unitMargin - e.spend) / e.spend,
    })
  }
  return { facts, actuals }
}

const built = buildFacts()
export const FACTS: Fact[] = built.facts
export const PROMO_ACTUALS: Map<string, PromoActual> = built.actuals

/** Planned spend for any promotion (closed: actual; open: projected at typical lift). */
export function plannedSpend(p: Promotion): number {
  const a = PROMO_ACTUALS.get(p.id)
  if (a) return a.spend
  const acct = accountByCode.get(p.customer)
  if (!acct) return 0
  const weeks = (diffDays(p.start, p.end) + 1) / 7
  return p.items.reduce((s, n) => {
    const it = itemByNumber.get(n)
    if (!it) return s
    const weekly = it.base * VOLUME_SCALE * acct.weight * DOW_SUM * TACTIC[p.tactic].lift
    return s + weekly * weeks * it.list * (p.discountPct / 100) + TACTIC[p.tactic].fee
  }, 0)
}

// ═══════════════════════════════════════════════════════════════════════
// 5 · Rollups
// ═══════════════════════════════════════════════════════════════════════

export interface Rollup {
  cases: number
  dealCases: number
  gross: number
  everyday: number
  promoOffInvoice: number
  claims: number
  fees: number
  net: number
  cogs: number
  gp: number
}
export const emptyRollup = (): Rollup => ({
  cases: 0, dealCases: 0, gross: 0, everyday: 0, promoOffInvoice: 0, claims: 0, fees: 0, net: 0, cogs: 0, gp: 0,
})
export function addFact(r: Rollup, f: Fact, scale = 1): Rollup {
  r.cases += f.cases * scale
  r.dealCases += f.dealCases * scale
  r.gross += f.gross * scale
  r.everyday += f.everyday * scale
  r.promoOffInvoice += f.promoOffInvoice * scale
  r.claims += f.claims * scale
  r.fees += f.fees * scale
  const net = netOf(f) * scale
  r.net += net
  r.cogs += f.cogs * scale
  r.gp += net - f.cogs * scale
  return r
}
export function rollup(facts: Iterable<Fact>): Rollup {
  const r = emptyRollup()
  for (const f of facts) addFact(r, f)
  return r
}
export const tradeSpend = (r: Rollup) => r.everyday + r.promoOffInvoice + r.claims + r.fees
export const gmPct = (r: Rollup) => (r.net > 0 ? r.gp / r.net : 0)

/**
 * Facts for fiscal weeks [from, to] of `fy`. For last year's comparison, the
 * week that matches the current partial week is scaled by the same elapsed
 * fraction, so a comparison is always like for like.
 */
export function factsInFiscal(fy: number, from: number, to: number, pred?: (f: Fact) => boolean): { f: Fact; scale: number }[] {
  const out: { f: Fact; scale: number }[] = []
  const isLy = fy < CURRENT_FISCAL.fy
  for (const f of FACTS) {
    if (f.fy !== fy || f.fidx < from || f.fidx > to) continue
    if (pred && !pred(f)) continue
    const scale = isLy && f.fidx === CURRENT_FISCAL.idx && to === CURRENT_FISCAL.idx ? CURRENT_WEEK_FRACTION : 1
    out.push({ f, scale })
  }
  return out
}
export function rollupScaled(rows: { f: Fact; scale: number }[]): Rollup {
  const r = emptyRollup()
  for (const { f, scale } of rows) addFact(r, f, scale)
  return r
}

/** Plan = last year's net for the same fiscal weeks × (1 + plan growth). */
export function planFor(fy: number, from: number, to: number, customer?: string): number {
  let plan = 0
  for (const a of ACCOUNTS) {
    if (customer && a.code !== customer) continue
    // factsInFiscal already phases last year's copy of the current, partly
    // shipped week, so an in-progress range is planned like for like.
    const ly = rollupScaled(factsInFiscal(fy - 1, from, to, (f) => f.customer === a.code))
    plan += ly.net * (1 + a.planGrowth)
  }
  return plan
}

// ═══════════════════════════════════════════════════════════════════════
// 6 · Rebates — agreements, line outcomes, accruals, runs
// ═══════════════════════════════════════════════════════════════════════

export type RebateOutcome = 'accrued' | 'excluded' | 'no-match' | 'exception'

export interface RebateAgreement {
  id: string
  name: string
  segment: string
  customers: string[]
  /** Items the agreement covers; undefined = every item. */
  items?: string[]
  /** Accrual rate on net sales, or tiers on window cases per account. */
  ratePct: number
  tier?: { aboveCases: number; ratePct: number }
  excludePromoted: boolean
  effectiveFrom: string
  effectiveTo: string
  status: 'active' | 'draft'
}

/** Weeks of history the rebate engine evaluates. */
export const REBATE_WINDOW_WEEKS = 26
export const REBATE_WINDOW_START = addWeeks(CURRENT_WEEK, -(REBATE_WINDOW_WEEKS - 1))

function buildAgreements(): RebateAgreement[] {
  const premium = TRADE_ITEMS.filter((i) => i.productLine === LINES.premium).map((i) => i.itemNumber)
  const fy = CURRENT_FISCAL.fy
  // Agreement year runs twelve months from the first of the month eight
  // months before AS_OF, so the book is mid-term on demo day.
  const from = `${addDays(AS_OF, -240).slice(0, 7)}-01`
  const to = addDays(`${String(Number(from.slice(0, 4)) + 1)}${from.slice(4)}`, -1)
  const nextFrom = addDays(to, 1)
  const nextTo = addDays(`${String(Number(nextFrom.slice(0, 4)) + 1)}${nextFrom.slice(4)}`, -1)
  // Tier break: the median grocery account's cases over the rebate window,
  // so roughly half the segment earns the higher rate.
  const windowCases = (c: string) =>
    FACTS.filter((f) => f.customer === c && f.week >= REBATE_WINDOW_START).reduce((s, f) => s + f.cases, 0)
  const firstSeg = data.segments[0]?.code
  const sizes = ACCOUNTS.filter((a) => a.segment === firstSeg).map((a) => windowCases(a.code)).sort((a, b) => a - b)
  const tierAt = Math.round((sizes[Math.floor(sizes.length / 2)] ?? 10000) / 1000) * 1000
  return data.segments.map((s, i): RebateAgreement => {
    const customers = ACCOUNTS.filter((a) => a.segment === s.code).map((a) => a.code)
    const id = `RA-${fy}-${String(i + 1).padStart(2, '0')}`
    if (/wholesale|club|mass|distrib/i.test(s.name))
      return { id, name: `${s.name} growth rebate`, segment: s.name, customers, ratePct: 2.0, excludePromoted: true, effectiveFrom: from, effectiveTo: to, status: 'active' }
    if (/natural/i.test(s.name))
      return { id, name: `${s.name} specialty program`, segment: s.name, customers, items: premium, ratePct: 3.0, excludePromoted: false, effectiveFrom: from, effectiveTo: to, status: 'active' }
    if (/e-?comm/i.test(s.name))
      return { id, name: `${s.name} digital shelf rebate`, segment: s.name, customers, ratePct: 1.5, excludePromoted: true, effectiveFrom: addDays(AS_OF, -150), effectiveTo: addDays(AS_OF, 24), status: 'active' }
    return { id, name: `${s.name} volume tier rebate`, segment: s.name, customers, ratePct: 1.5, tier: { aboveCases: tierAt, ratePct: 2.5 }, excludePromoted: false, effectiveFrom: from, effectiveTo: to, status: 'active' }
  }).concat([{
    id: `RA-${fy + 1}-01`,
    name: `${data.segments[0]?.name ?? 'Grocery'} volume tier · renewal (draft)`,
    segment: data.segments[0]?.name ?? '',
    customers: ACCOUNTS.filter((a) => a.segment === data.segments[0]?.code).map((a) => a.code),
    ratePct: 1.75,
    tier: { aboveCases: Math.round(tierAt * 1.05 / 1000) * 1000, ratePct: 2.75 },
    excludePromoted: false,
    effectiveFrom: nextFrom,
    effectiveTo: nextTo,
    status: 'draft',
  }])
}
export const REBATE_AGREEMENTS: RebateAgreement[] = buildAgreements()

export interface RebateLine {
  fact: Fact
  outcome: RebateOutcome
  agreement?: string
  accrual: number
  exception?: { code: string; message: string }
}

const EXCEPTIONS = [
  { code: 'PRICE_GROUP_CHANGE', msg: (c: string, i: string, w: string) => `${c} moved price groups the week of ${w} — two agreements claim the ${i} line; pick one before posting.` },
  { code: 'TIER_RETRO', msg: (c: string, i: string, w: string) => `${c} crossed its tier break the week of ${w}; re-rating earlier ${i} lines retroactively needs approval.` },
  { code: 'MISSING_DIST_TO', msg: (c: string, i: string, w: string) => `${i} shipped to ${c} the week of ${w} with no Distribute To code — accrual cannot be attributed to a banner.` },
]

function evaluateRebates(): RebateLine[] {
  const active = REBATE_AGREEMENTS.filter((a) => a.status === 'active')
  const inWindow = FACTS.filter((f) => f.week >= REBATE_WINDOW_START && f.cases > 0)
  // Window cases per account decides the tier.
  const casesByCust = new Map<string, number>()
  for (const f of inWindow) casesByCust.set(f.customer, (casesByCust.get(f.customer) ?? 0) + f.cases)

  const lines: RebateLine[] = inWindow.map((f) => {
    const ag = active.find((a) => a.customers.includes(f.customer) && f.week <= a.effectiveTo && addDays(f.week, 6) >= a.effectiveFrom)
    if (!ag || (ag.items && !ag.items.includes(f.item))) return { fact: f, outcome: 'no-match', accrual: 0 }
    if (ag.excludePromoted && f.promoId) return { fact: f, outcome: 'excluded', agreement: ag.id, accrual: 0 }
    const rate = ag.tier && (casesByCust.get(f.customer) ?? 0) > ag.tier.aboveCases ? ag.tier.ratePct : ag.ratePct
    return { fact: f, outcome: 'accrued', agreement: ag.id, accrual: (netOf(f) * rate) / 100 }
  })

  // Six seeded exceptions among recent accrued lines — the review queue.
  const recent = lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.outcome === 'accrued' && l.fact.week >= addWeeks(CURRENT_WEEK, -6))
    .sort((a, b) => rnd(`x|${a.i}`) - rnd(`x|${b.i}`))
  const used = new Set<string>()
  let n = 0
  for (const { l } of recent) {
    if (n >= 6) break
    if (used.has(l.fact.customer)) continue
    used.add(l.fact.customer)
    const x = EXCEPTIONS[n % EXCEPTIONS.length]
    l.exception = {
      code: x.code,
      message: x.msg(accountByCode.get(l.fact.customer)!.name, itemByNumber.get(l.fact.item)!.name, fmtWeek(l.fact.week)),
    }
    l.outcome = 'exception'
    l.accrual = 0
    n++
  }
  return lines
}
export const REBATE_LINES: RebateLine[] = evaluateRebates()

export interface RebateRun {
  id: string
  name: string
  status: 'Draft' | 'In Review' | 'Approved' | 'Posted'
  journalRef?: string
  amount: number
}

const monthName = (iso: string) =>
  new Date(toMs(iso)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export const REBATE_RUNS: RebateRun[] = (() => {
  const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`
  const thisMonth = monthStart(AS_OF)
  const lastMonth = monthStart(addDays(thisMonth, -1))
  const prevMonth = monthStart(addDays(lastMonth, -1))
  // A ship week belongs to the month its Thursday falls in.
  const accruedIn = (from: string, to: string) =>
    REBATE_LINES.filter((l) => addDays(l.fact.week, 3) >= from && addDays(l.fact.week, 3) < to).reduce((s, l) => s + l.accrual, 0)
  const ym = (iso: string) => iso.slice(2, 4) + iso.slice(5, 7)
  return [
    { id: 'RUN-3', name: `${monthName(thisMonth)} · month to date`, status: 'Draft', amount: accruedIn(thisMonth, addDays(thisMonth, 40)) },
    { id: 'RUN-2', name: `${monthName(lastMonth)} month-end accrual`, status: 'In Review', amount: accruedIn(lastMonth, thisMonth) },
    { id: 'RUN-1', name: `${monthName(prevMonth)} month-end accrual`, status: 'Posted', journalRef: `RBT-${ym(prevMonth)}-0142`, amount: accruedIn(prevMonth, lastMonth) },
  ]
})()

// ═══════════════════════════════════════════════════════════════════════
// 7 · Reconciliation — surfaced on Setup so the numbers can be defended
// ═══════════════════════════════════════════════════════════════════════

export function tradeReconciliation(): { label: string; value: string }[] {
  const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
  const ytd = rollupScaled(factsInFiscal(CURRENT_FISCAL.fy, 0, CURRENT_FISCAL.idx))
  const closed = [...PROMO_ACTUALS.values()]
  const lost = closed.filter((a) => a.trueRoi < 0).length
  const accrued = REBATE_LINES.reduce((s, l) => s + l.accrual, 0)
  const byOutcome = (o: RebateOutcome) => REBATE_LINES.filter((l) => l.outcome === o).length
  return [
    { label: 'Trade history generated', value: `${WEEKS.length} weeks × ${ACCOUNTS.length} accounts × ${TRADE_ITEMS.length} items, seeded (${TRADE_SEED})` },
    { label: `FY${CURRENT_FISCAL.fy} to date · gross → net`, value: `${usd(ytd.gross)} → ${usd(ytd.net)} (${((tradeSpend(ytd) / ytd.gross) * 100).toFixed(1)}% trade rate)` },
    { label: `FY${CURRENT_FISCAL.fy} to date · gross profit`, value: `${usd(ytd.gp)} (${(gmPct(ytd) * 100).toFixed(1)}% of net)` },
    { label: 'Trade promotions on the calendar', value: `${PROMOTIONS.length} (${ANCHORED.length} anchored to the pricing book)` },
    { label: 'Closed events losing money on true ROI', value: `${lost} of ${closed.length}` },
    { label: `Rebate lines evaluated · last ${REBATE_WINDOW_WEEKS} weeks`, value: `${REBATE_LINES.length} (${byOutcome('accrued')} accrued · ${byOutcome('excluded')} excluded · ${byOutcome('no-match')} no match · ${byOutcome('exception')} exceptions)` },
    { label: 'Rebate accrued in window', value: usd(accrued) },
  ]
}
