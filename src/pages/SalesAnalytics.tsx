// ── Sales Analytics ──────────────────────────────────────────────────────
// The commercial leadership view, ported from the trade-promotions
// workbench: net sales against plan over rolling fiscal periods, gross profit
// by category, a territory leaderboard ranked on gross profit rather than
// revenue, service KPIs, and one finding per account that needs attention.
//
// Periods are fiscal (4-4-5). Net sales uses the one definition in
// src/data/trade.ts, so this page reconciles exactly to Trade Analytics.

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Kpi } from '../components/Kpi'
import { ColumnChart, HBars, Meter } from '../components/TradeCharts'
import { AS_OF, BRAND, DEFAULT_RETAIL_MARGIN_TARGET } from '../lib/config'
import { money, moneyCompact, num, pct, shortDate, signedPct } from '../lib/format'
import {
  ACCOUNTS,
  CURRENT_FISCAL,
  REPS,
  TRADE_CATEGORIES,
  factsInFiscal,
  gmPct,
  itemByNumber,
  periodLabel,
  periodRange,
  planFor,
  rollupScaled,
  tradeSpend,
  type Fact,
  type Rollup,
} from '../data/trade'

type Scope = 'ptd' | 'last' | 'qtd' | 'fytd'
const SCOPE_LABEL: Record<Scope, string> = {
  ptd: 'Period to date',
  last: 'Last period',
  qtd: 'Quarter to date',
  fytd: 'Fiscal YTD',
}

interface Range {
  fy: number
  from: number
  to: number
}

function scopeRange(s: Scope): Range {
  const { fy, idx, period } = CURRENT_FISCAL
  if (s === 'ptd') return { fy, from: periodRange(fy, period).from, to: idx }
  if (s === 'qtd') return { fy, from: periodRange(fy, Math.floor(period / 3) * 3).from, to: idx }
  if (s === 'fytd') return { fy, from: 0, to: idx }
  return period > 0 ? { fy, ...periodRange(fy, period - 1) } : { fy: fy - 1, ...periodRange(fy - 1, 11) }
}

type SignalKind = 'volume' | 'margin' | 'plan'
const SIGNAL_COPY: Record<SignalKind, { label: string; action: string }> = {
  volume: { label: 'Volume', action: 'Book a business review — find out what changed on shelf' },
  margin: { label: 'Margin', action: 'Reprice or re-mix — the allowance here is running ahead of the value back' },
  plan: { label: 'Plan', action: 'Recovery plan for the balance of the period' },
}

export function SalesAnalytics() {
  const [scope, setScope] = useState<Scope>('qtd')
  const [customer, setCustomer] = useState('all')
  const [category, setCategory] = useState('all')

  const range = scopeRange(scope)
  const catPred = (f: Fact) => category === 'all' || itemByNumber.get(f.item)?.category === category
  const pred = (f: Fact) => (customer === 'all' || f.customer === customer) && catPred(f)

  const m = useMemo(() => {
    const cur = rollupScaled(factsInFiscal(range.fy, range.from, range.to, pred))
    const ly = rollupScaled(factsInFiscal(range.fy - 1, range.from, range.to, pred))
    const plan = category === 'all' ? planFor(range.fy, range.from, range.to, customer === 'all' ? undefined : customer) : null

    // Rolling eight fiscal periods ending with the current one.
    const cols = []
    const margins: (number | null)[] = []
    for (let k = 7; k >= 0; k--) {
      let fy = CURRENT_FISCAL.fy
      let p = CURRENT_FISCAL.period - k
      if (p < 0) {
        fy -= 1
        p += 12
      }
      const r = periodRange(fy, p)
      const to = fy === CURRENT_FISCAL.fy && p === CURRENT_FISCAL.period ? CURRENT_FISCAL.idx : r.to
      const roll = rollupScaled(factsInFiscal(fy, r.from, to, pred))
      const lab = periodLabel(fy, p)
      cols.push({
        key: `${fy}-${p}`,
        label: lab.key,
        sub: lab.sub,
        value: roll.net,
        ...(category === 'all' ? { target: planFor(fy, r.from, to, customer === 'all' ? undefined : customer) } : {}),
        partial: to !== r.to,
      })
      margins.push(roll.net > 0 ? gmPct(roll) : null)
    }

    const byCat = TRADE_CATEGORIES.map((c) => {
      const r = rollupScaled(
        factsInFiscal(range.fy, range.from, range.to, (f) => (customer === 'all' || f.customer === customer) && itemByNumber.get(f.item)?.category === c),
      )
      return { key: c, label: c, value: r.gp, detail: `${pct(gmPct(r) * 100)} margin on ${moneyCompact(r.net)} net` }
    }).sort((a, b) => b.value - a.value)

    // Per account, for the leaderboard, service metrics and attention checks.
    const acct = ACCOUNTS.map((a) => {
      const p = (f: Fact) => f.customer === a.code && catPred(f)
      const c = rollupScaled(factsInFiscal(range.fy, range.from, range.to, p))
      const l = rollupScaled(factsInFiscal(range.fy - 1, range.from, range.to, p))
      const pl = category === 'all' ? planFor(range.fy, range.from, range.to, a.code) : null
      return { a, cur: c, ly: l, plan: pl }
    })
    const inScope = acct.filter((x) => customer === 'all' || x.a.code === customer)

    const company = gmPct(rollupScaled(factsInFiscal(range.fy, range.from, range.to, catPred)))
    const signals = inScope
      .flatMap((x) => {
        const found: { kind: SignalKind; severity: number; text: string }[] = []
        const vol = x.ly.cases > 0 ? x.cur.cases / x.ly.cases - 1 : 0
        if (vol < -0.08) found.push({ kind: 'volume', severity: -vol / 0.25, text: `${signedPct(vol)} cases vs last year` })
        const gm = gmPct(x.cur)
        if (gm < company - 0.03)
          found.push({ kind: 'margin', severity: (company - gm) / 0.1, text: `${pct(gm * 100)} · ${((company - gm) * 100).toFixed(1)} pts below the book` })
        if (x.plan && x.plan > 0) {
          const att = x.cur.net / x.plan
          if (att < 0.93) found.push({ kind: 'plan', severity: (1 - att) / 0.2, text: `${pct(att * 100, 0)} of plan · ${moneyCompact(x.plan - x.cur.net)} behind` })
        }
        found.sort((p, q) => q.severity - p.severity)
        return found.length ? [{ ...found[0], code: x.a.code, name: x.a.name }] : []
      })
      .sort((p, q) => q.severity - p.severity)

    const reps = REPS.map((r) => {
      const mine = inScope.filter((x) => x.a.rep === r.name)
      const roll = mine.reduce<Rollup>((s, x) => {
        for (const k of Object.keys(s) as (keyof Rollup)[]) s[k] += x.cur[k]
        return s
      }, { cases: 0, dealCases: 0, gross: 0, everyday: 0, promoOffInvoice: 0, claims: 0, fees: 0, net: 0, cogs: 0, gp: 0 })
      const plan = mine.reduce((s, x) => s + (x.plan ?? 0), 0)
      return { ...r, roll, plan: category === 'all' ? plan : null, accounts: mine.map((x) => x.a.name) }
    })
      .filter((r) => r.accounts.length && r.roll.net > 0)
      .sort((p, q) => q.roll.gp - p.roll.gp)

    // Service metrics — seeded per account, weighted by what shipped.
    let cases = 0
    let fill = 0
    let otif = 0
    let orders = 0
    let lines = 0
    let dsoW = 0
    for (const x of inScope) {
      const all = rollupScaled(factsInFiscal(range.fy, range.from, range.to, (f) => f.customer === x.a.code))
      cases += all.cases
      fill += x.a.fillRate * all.cases
      otif += x.a.otif * all.cases
      const o = all.cases / x.a.dropCases
      orders += o
      lines += o * x.a.linesPerOrder
      dsoW += (x.a.termsDays + 3.5) * all.net
    }
    const allNet = inScope.reduce(
      (s, x) => s + rollupScaled(factsInFiscal(range.fy, range.from, range.to, (f) => f.customer === x.a.code)).net,
      0,
    )
    return {
      cur,
      ly,
      plan,
      cols,
      margins,
      byCat,
      signals,
      reps,
      company,
      service: {
        fill: cases ? fill / cases : 0,
        otif: cases ? otif / cases : 0,
        orders,
        drop: orders ? allNet / orders : 0,
        lines: orders ? lines / orders : 0,
        dso: allNet ? dsoW / allNet : 0,
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, customer, category])

  const { cur, ly, plan } = m
  const yoy = (a: number, b: number) => (b > 0 ? a / b - 1 : 0)
  const netYoy = yoy(cur.net, ly.net)
  const gpYoy = yoy(cur.gp, ly.gp)
  const caseYoy = yoy(cur.cases, ly.cases)
  const bps = Math.round((gmPct(cur) - gmPct(ly)) * 10000)
  const lab = periodLabel(CURRENT_FISCAL.fy, CURRENT_FISCAL.period)
  const pr = periodRange(CURRENT_FISCAL.fy, CURRENT_FISCAL.period)
  const floor = DEFAULT_RETAIL_MARGIN_TARGET / 100
  const best = m.reps[0]?.roll.gp || 1

  return (
    <>
      <header className="page-head">
        <div className="eyebrow">
          {BRAND.legalName} · FY{String(CURRENT_FISCAL.fy).slice(2)} {lab.key} ({lab.sub}) · week{' '}
          {CURRENT_FISCAL.idx - pr.from + 1} of {pr.to - pr.from + 1} · as of {shortDate(AS_OF)}
        </div>
        <h1>Sales Analytics</h1>
        <p className="lede">
          Net sales against plan, gross profit by category, territories ranked on profit rather than revenue, and the
          accounts that need a conversation — {SCOPE_LABEL[scope].toLowerCase()}, compared like for like with the same
          fiscal weeks last year.
        </p>
      </header>

      <div className="card filter-bar">
        <div className="seg">
          {(Object.keys(SCOPE_LABEL) as Scope[]).map((s) => (
            <button key={s} className={scope === s ? 'on' : ''} onClick={() => setScope(s)}>
              {SCOPE_LABEL[s]}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <label className="field">
          <span className="eyebrow">Customer</span>
          <select className="select" value={customer} onChange={(e) => setCustomer(e.target.value)}>
            <option value="all">All customers</option>
            {ACCOUNTS.map((a) => (
              <option key={a.code} value={a.code}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="eyebrow">Category</span>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All categories</option>
            {TRADE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="kpi-strip">
        <Kpi
          label="Net sales"
          value={moneyCompact(cur.net)}
          tone={netYoy >= 0 ? 'default' : 'red'}
          sub={`${signedPct(netYoy)} vs LY${plan ? ` · ${pct((cur.net / plan) * 100, 0)} of plan` : ''}`}
        />
        <Kpi
          label="Gross profit"
          value={moneyCompact(cur.gp)}
          sub={`${signedPct(gpYoy)} vs LY · ${money(cur.cases ? cur.gp / cur.cases : 0)} per case`}
        />
        <Kpi
          label="Gross margin"
          value={pct(gmPct(cur) * 100)}
          tone={gmPct(cur) < floor ? 'red' : 'default'}
          sub={`${bps >= 0 ? '+' : '−'}${Math.abs(bps)} bps vs LY`}
        />
        <Kpi
          label="Cases shipped"
          value={num(Math.round(cur.cases))}
          sub={`${signedPct(caseYoy)} vs LY · ${money(cur.cases ? cur.net / cur.cases : 0)} net per case`}
        />
      </div>
      <div className="kpi-strip" style={{ marginTop: -10 }}>
        <Kpi
          label="Volume on deal"
          value={pct(cur.cases ? (cur.dealCases / cur.cases) * 100 : 0)}
          sub={`${pct(ly.cases ? (ly.dealCases / ly.cases) * 100 : 0)} last year`}
        />
        <Kpi
          label="Trade spend"
          value={moneyCompact(tradeSpend(cur))}
          sub={`${pct(cur.gross ? (tradeSpend(cur) / cur.gross) * 100 : 0)} of gross · ${pct(ly.gross ? (tradeSpend(ly) / ly.gross) * 100 : 0)} LY`}
        />
        <Kpi
          label="Case fill rate"
          value={pct(m.service.fill * 100)}
          tone={m.service.fill >= 0.98 ? 'sage' : 'default'}
          sub={`${pct(m.service.otif * 100)} OTIF · target 98%`}
        />
        <Kpi label="DSO" value={`${m.service.dso.toFixed(1)} days`} sub="weighted by net sales" />
      </div>

      <div className="viz-grid wide-left">
        <div className="card viz-card">
          <h3>{category === 'all' ? 'Net sales vs plan — rolling eight fiscal periods' : `Net sales — rolling eight fiscal periods · ${category}`}</h3>
          <div className="viz-sub">
            {category === 'all'
              ? 'Plan is last year’s same fiscal weeks plus the account’s growth target, so an in-progress period is compared like for like. Gross margin runs underneath on its own row — never a second axis.'
              : 'Plan is set per customer and has no category slice, so plan ticks are hidden under a category filter.'}
          </div>
          <ColumnChart
            data={m.cols}
            format={moneyCompact}
            valueLabel="Net sales"
            targetLabel="Plan"
            strip={{ label: 'Gross margin', values: m.margins, format: (v) => pct(v * 100) }}
          />
        </div>
        <div className="card viz-card">
          <h3>Gross profit by category</h3>
          <div className="viz-sub">
            Net of every allowance, not list price. Click a category to focus the page{category !== 'all' ? ' — click again to release' : ''}.
          </div>
          <HBars
            data={m.byCat}
            format={moneyCompact}
            onSelect={(k) => setCategory(k === category ? 'all' : k)}
            selectedKey={category === 'all' ? undefined : category}
          />
        </div>
      </div>

      <div className="viz-grid two">
        <div className="card viz-card flush">
          <div className="viz-card-head">
            <div>
              <h3>Territory leaderboard — gross profit</h3>
              <div className="viz-sub">
                Ranked on profit, not net sales · company margin {pct(m.company * 100)} · floor {pct(floor * 100, 0)}
              </div>
            </div>
            <span className="pill grey">{SCOPE_LABEL[scope]}</span>
          </div>
          <ul className="list-rows">
            {m.reps.map((r) => {
              const gm = gmPct(r.roll)
              const below = gm < floor
              return (
                <li key={r.name}>
                  <span className="avatar-sm">{r.initials}</span>
                  <div className="grow">
                    <div className="row-top">
                      <b>{r.name}</b>
                      <span className="num">{moneyCompact(r.roll.gp)}</span>
                    </div>
                    <Meter value={r.roll.gp / best} tone={below ? 'warn' : 'accent'} />
                    <div className="row-sub">
                      {r.accounts.join(' · ')} · <span className={below ? 'warn-text' : ''}>{pct(gm * 100)} margin</span>
                      {r.plan ? ` · ${pct((r.roll.net / r.plan) * 100, 0)} of plan` : ''}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="card viz-card flush">
          <div className="viz-card-head">
            <div>
              <h3>Service and quality</h3>
              <div className="viz-sub">What the retailer’s supply chain scores us on — whole account, not sliced by category</div>
            </div>
          </div>
          <ul className="list-rows metric">
            <MetricRow label="Case fill rate" value={pct(m.service.fill * 100)} pill={m.service.fill >= 0.98 ? ['good', 'On target'] : ['warn', 'Below 98%']} />
            <MetricRow label="On time in full" value={pct(m.service.otif * 100)} pill={m.service.otif >= 0.95 ? ['good', 'On target'] : ['warn', 'Fine risk']} />
            <MetricRow label="Orders shipped" value={num(Math.round(m.service.orders))} pill={['grey', SCOPE_LABEL[scope]]} />
            <MetricRow label="Average drop size" value={money(m.service.drop, { decimals: 0 })} pill={['grey', 'net of allowances']} />
            <MetricRow label="Lines per order" value={m.service.lines.toFixed(1)} pill={['grey', 'assortment depth']} />
            <MetricRow label="Days sales outstanding" value={`${m.service.dso.toFixed(1)} days`} pill={m.service.dso > 40 ? ['warn', 'Slow'] : ['good', 'Within terms']} />
          </ul>
        </div>
      </div>

      <div className="card viz-card flush" style={{ marginTop: 16 }}>
        <div className="viz-card-head">
          <div>
            <h3>Accounts needing attention</h3>
            <div className="viz-sub">
              One finding per account — the most serious one. Click an account to focus the page on it.
            </div>
          </div>
          <span className={`pill ${m.signals.length ? 'warn' : 'good'}`}>{m.signals.length} flagged</span>
        </div>
        {m.signals.length === 0 ? (
          <div className="empty-note" style={{ padding: 24 }}>
            Nothing is off track for this window — every account is within tolerance on volume, margin and plan.
          </div>
        ) : (
          <ul className="list-rows">
            {m.signals.map((s) => (
              <li key={s.code} className="clickable" onClick={() => setCustomer(s.code === customer ? 'all' : s.code)}>
                <div className="grow">
                  <b>{s.name}</b>
                  <div className="row-sub">{SIGNAL_COPY[s.kind].action}</div>
                </div>
                <span className="num" style={{ fontSize: 12.5, color: 'var(--grey-600)' }}>
                  {s.text}
                </span>
                <span className={`pill ${s.severity >= 0.5 ? 'critical' : 'warn'}`}>{SIGNAL_COPY[s.kind].label}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="viz-card-foot">
          Thresholds are relative to this book: volume −8% vs last year, margin 3 pts below the company rate, plan −7%.
          Category filters apply to volume and margin; plan is set per account and pauses under a category lens.
        </div>
      </div>

      <p className="foot-note">
        <b>How these numbers are built.</b> Net sales is gross less everyday allowances, promotional off-invoice, bill-back
        and scan-back claims, and display and feature fees straight-lined across each event’s weeks — the same definition
        as <Link to="/trade-analytics">Trade Analytics</Link>, so the two pages reconcile exactly. Volume on deal counts
        only cases shipped inside a promotion window on a promoted item. Fill rate, OTIF, drop size and payment terms are
        seeded assumptions per account; the order counts and DSO derived from them move when volume moves.
      </p>
    </>
  )
}

function MetricRow({ label, value, pill }: { label: string; value: string; pill: [string, string] }) {
  return (
    <li>
      <span className="grow">{label}</span>
      <span className="num">{value}</span>
      <span className={`pill ${pill[0]}`}>{pill[1]}</span>
    </li>
  )
}
