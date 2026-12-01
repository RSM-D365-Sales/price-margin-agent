// ── Trade Analytics ──────────────────────────────────────────────────────
// The honest-reporting screen, ported from the trade-promotions workbench:
// gross-to-net waterfall, quality of lift, spend by tactic, and a promotion
// leaderboard ranked on TRUE ROI — cannibalisation and the post-promotion
// dip already netted out — with the conventionally reported figure struck
// through beside it.

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Kpi } from '../components/Kpi'
import { HBars, LineChart, StackedStrip, Waterfall } from '../components/TradeCharts'
import { AS_OF, BRAND, LINES } from '../lib/config'
import { money, moneyCompact, num, pct, shortDate } from '../lib/format'
import {
  ACCOUNTS,
  CURRENT_WEEK,
  FACTS,
  PROMOTIONS,
  PROMO_ACTUALS,
  TACTIC,
  TACTICS,
  accountByCode,
  addWeeks,
  fmtWeek,
  gmPct,
  itemByNumber,
  netOf,
  rollup,
  tradeSpend,
  type TacticCode,
} from '../data/trade'

type Range = 13 | 26 | 52
type SortKey = 'trueRoi' | 'spend' | 'reported' | 'quality'

const promoById = new Map(PROMOTIONS.map((p) => [p.id, p]))

export function TradeAnalytics() {
  const [weeks, setWeeks] = useState<Range>(52)
  const [customer, setCustomer] = useState('all')
  const [sort, setSort] = useState<SortKey>('trueRoi')

  const from = addWeeks(CURRENT_WEEK, -(weeks - 1))

  const m = useMemo(() => {
    const facts = FACTS.filter((f) => f.week >= from && (customer === 'all' || f.customer === customer))
    const r = rollup(facts)

    const byWeek = new Map<string, { gross: number; net: number }>()
    const byCust = new Map<string, number>()
    const byTactic = new Map<TacticCode, number>()
    for (const f of facts) {
      const w = byWeek.get(f.week) ?? { gross: 0, net: 0 }
      w.gross += f.gross
      w.net += netOf(f)
      byWeek.set(f.week, w)
      byCust.set(f.customer, (byCust.get(f.customer) ?? 0) + f.gross)
      if (f.promoId) {
        const t = promoById.get(f.promoId)!.tactic
        byTactic.set(t, (byTactic.get(t) ?? 0) + f.promoOffInvoice + f.claims + f.fees)
      }
    }
    const wk = [...byWeek.keys()].sort()

    const closed = PROMOTIONS.filter(
      (p) => PROMO_ACTUALS.has(p.id) && p.end >= from && (customer === 'all' || p.customer === customer),
    ).map((p) => ({ p, a: PROMO_ACTUALS.get(p.id)!, line: itemByNumber.get(p.items[0])?.productLine ?? '' }))

    const lift = closed.reduce(
      (s, x) => ({
        reported: s.reported + x.a.reportedLift,
        cannibal: s.cannibal + x.a.cannibalized,
        pantry: s.pantry + x.a.pantry,
        trueLift: s.trueLift + x.a.trueLift,
      }),
      { reported: 0, cannibal: 0, pantry: 0, trueLift: 0 },
    )

    const tactics = TACTICS.map((t) => {
      const ev = closed.filter((x) => x.p.tactic === t.code)
      const incr = ev.reduce((s, x) => s + x.a.trueLift, 0)
      const evSpend = ev.reduce((s, x) => s + x.a.spend, 0)
      return {
        key: t.code,
        label: t.name,
        value: byTactic.get(t.code) ?? 0,
        color: t.color,
        detail: `${ev.length} closed events · ${num(Math.round(incr))} true incremental cases · ${incr > 0 ? money(evSpend / incr) : '—'} per incremental case`,
      }
    }).filter((t) => t.value > 0).sort((a, b) => b.value - a.value)

    const custRows = [...byCust.entries()]
      .map(([code, v]) => ({ key: code, label: accountByCode.get(code)?.name ?? code, value: v }))
      .sort((a, b) => b.value - a.value)
    const top = custRows.slice(0, 7)
    const rest = custRows.slice(7)
    if (rest.length) top.push({ key: 'other', label: `Other (${rest.length})`, value: rest.reduce((s, x) => s + x.value, 0) })

    return {
      r,
      wk,
      gross: wk.map((w) => byWeek.get(w)!.gross),
      net: wk.map((w) => byWeek.get(w)!.net),
      closed,
      lift,
      tactics,
      custRows: top,
    }
  }, [from, customer])

  const board = useMemo(() => {
    const val = (x: (typeof m.closed)[number]) =>
      sort === 'trueRoi' ? x.a.trueRoi : sort === 'spend' ? x.a.spend : sort === 'reported' ? x.a.reportedRoi : x.a.reportedLift > 0 ? x.a.trueLift / x.a.reportedLift : 0
    return [...m.closed].sort((p, q) => val(q) - val(p))
  }, [m.closed, sort])

  const losers = m.closed.filter((x) => x.a.trueRoi < 0)
  const lostSpend = losers.reduce((s, x) => s + x.a.spend, 0)
  const byLine = (line: string) => {
    const ev = m.closed.filter((x) => x.line === line)
    return { n: ev.length, lost: ev.filter((x) => x.a.trueRoi < 0).length }
  }
  const core = byLine(LINES.commodity)
  const spec = byLine(LINES.premium)
  const flattering = m.closed.filter((x) => x.a.reportedRoi >= 0 && x.a.trueRoi < 0).length
  const { r } = m

  return (
    <>
      <header className="page-head">
        <div className="eyebrow">
          {BRAND.legalName} · trade analytics · as of {shortDate(AS_OF)}
        </div>
        <h1>Trade Analytics</h1>
        <p className="lede">
          Gross-to-net, promotion effectiveness and spend efficiency. ROI here is the honest figure — what survived
          cannibalisation of sibling items and the post-promotion trough — with the conventionally reported number struck
          through beside it.
        </p>
      </header>

      <div className="card filter-bar">
        <div className="seg">
          {([13, 26, 52] as Range[]).map((w) => (
            <button key={w} className={weeks === w ? 'on' : ''} onClick={() => setWeeks(w)}>
              {w} weeks
            </button>
          ))}
        </div>
        <span className="eyebrow" style={{ alignSelf: 'center' }}>
          {shortDate(from)} – {shortDate(AS_OF)}
        </span>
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
      </div>

      <div className="kpi-strip">
        <Kpi label="Gross sales" value={moneyCompact(r.gross)} sub={`${num(Math.round(r.cases))} cases at list`} />
        <Kpi label="Total trade spend" value={moneyCompact(tradeSpend(r))} sub={`${pct((tradeSpend(r) / Math.max(1, r.gross)) * 100)} of gross sales`} />
        <Kpi label="Net sales" value={moneyCompact(r.net)} sub={`${money(r.cases ? r.net / r.cases : 0)} net per case`} />
        <Kpi label="Gross margin" value={moneyCompact(r.gp)} tone="sage" sub={`${pct(gmPct(r) * 100)} of net sales`} />
      </div>

      <div className="viz-grid wide-left">
        <div className="card viz-card">
          <h3>Gross to net</h3>
          <div className="viz-sub">Every dollar between list price and margin, in the order it comes off</div>
          <Waterfall
            format={moneyCompact}
            steps={[
              { label: 'Gross sales', value: r.gross, kind: 'total' },
              { label: 'Everyday allowances', value: r.everyday, kind: 'minus' },
              { label: 'Promo off-invoice', value: r.promoOffInvoice, kind: 'minus' },
              { label: 'Bill-back & scan-back', value: r.claims, kind: 'minus' },
              { label: 'Display & feature fees', value: r.fees, kind: 'minus' },
              { label: 'Net sales', value: r.net, kind: 'total' },
              { label: 'Cost of goods', value: r.cogs, kind: 'minus' },
              { label: 'Gross margin', value: r.gp, kind: 'total' },
            ]}
          />
        </div>

        <div className="viz-stack">
          <div className="card viz-card">
            <h3>Quality of lift</h3>
            <div className="viz-sub">{m.closed.length} closed events in scope</div>
            <StackedStrip
              format={(v) => `${num(Math.round(v))} cs`}
              segments={[
                { key: 'true', label: 'True incremental', value: m.lift.trueLift, color: '#00b894' },
                { key: 'cannibal', label: 'Cannibalised from sibling items', value: m.lift.cannibal, color: '#f2a600' },
                { key: 'pantry', label: 'Given back in the post-promo dip', value: m.lift.pantry, color: '#ee7fac' },
              ]}
            />
            <p className="viz-note">
              Only <b>{m.lift.reported > 0 ? pct((m.lift.trueLift / m.lift.reported) * 100, 0) : '—'}</b> of the headline
              lift was genuinely incremental. A promotion that reads +60% and is followed by a −25% week is not a win.
            </p>
          </div>
          <div className="card viz-card">
            <h3>Spend by tactic</h3>
            <div className="viz-sub">Promotional spend in the window · hover for cost per incremental case</div>
            <HBars data={m.tactics} format={moneyCompact} />
          </div>
        </div>
      </div>

      <div className="viz-grid wide-left">
        <div className="card viz-card">
          <h3>Gross and net sales by week</h3>
          <div className="viz-sub">One scale — the gap between the lines is trade spend · current week partly shipped</div>
          <LineChart
            labels={m.wk.map(fmtWeek)}
            series={[
              { key: 'gross', label: 'Gross sales', color: '#257de0', values: m.gross },
              { key: 'net', label: 'Net sales', color: '#f47230', values: m.net, area: true },
            ]}
            format={moneyCompact}
          />
        </div>
        <div className="card viz-card">
          <h3>Gross sales by customer</h3>
          <div className="viz-sub">Top seven, remainder folded into Other · click to filter</div>
          <HBars
            data={m.custRows}
            format={moneyCompact}
            onSelect={(k) => setCustomer(k === 'other' || k === customer ? 'all' : k)}
            selectedKey={customer === 'all' ? undefined : customer}
          />
        </div>
      </div>

      <div className="card viz-card flush" style={{ marginTop: 16 }}>
        <div className="viz-card-head">
          <div>
            <h3>Promotion effectiveness</h3>
            <div className="viz-sub">
              Closed events, ranked on true ROI. Struck-through figures are what a conventional TPM report would show.
            </div>
          </div>
          <span className="pill critical">{losers.length} lost money</span>
        </div>
        <div className="table-wrap" style={{ maxHeight: 460, overflow: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Promotion</th>
                <th>Tactic</th>
                <th>Line</th>
                <Th k="spend" sort={sort} setSort={setSort} label="Spend" />
                <th className="num">Reported lift</th>
                <th className="num">Cannibal. + dip</th>
                <th className="num">True lift</th>
                <Th k="quality" sort={sort} setSort={setSort} label="Quality of lift" />
                <Th k="trueRoi" sort={sort} setSort={setSort} label="Reported → true ROI" />
              </tr>
            </thead>
            <tbody>
              {board.map(({ p, a, line }) => (
                <tr key={p.id} className={a.trueRoi < 0 ? 'row-loss' : ''}>
                  <td>
                    <div className="item-code">{p.code}</div>
                    <div style={{ fontSize: 12.5 }}>
                      {accountByCode.get(p.customer)?.name} · {fmtWeek(p.start)}
                    </div>
                  </td>
                  <td style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>
                    <span className="swatch" style={{ background: TACTIC[p.tactic].color }} /> {TACTIC[p.tactic].name} ·{' '}
                    {p.discountPct}%
                  </td>
                  <td style={{ fontSize: 12.5 }}>{line}</td>
                  <td className="num">{money(a.spend, { decimals: 0 })}</td>
                  <td className="num">{num(Math.round(a.reportedLift))}</td>
                  <td className="num" style={{ color: 'var(--critical-text)' }}>
                    −{num(Math.round(a.cannibalized + a.pantry))}
                  </td>
                  <td className="num">{num(Math.round(a.trueLift))}</td>
                  <td className="num">{a.reportedLift > 0 ? pct((a.trueLift / a.reportedLift) * 100, 0) : '—'}</td>
                  <td className="num" style={{ whiteSpace: 'nowrap' }}>
                    <span className="struck">{pct(a.reportedRoi * 100, 0)}</span>{' '}
                    <b className={a.trueRoi < 0 ? 'neg' : 'pos'}>{pct(a.trueRoi * 100, 0)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {losers.length > 0 && (
        <div className="callout critical" style={{ marginTop: 16 }}>
          <span className="callout-glyph">↘</span>
          <span>
            <b>Where the money went.</b> {losers.length} of {m.closed.length} closed events lost money once
            cannibalisation and the dip were netted out — {moneyCompact(lostSpend)} of trade spend. {flattering} of them
            still look positive on reported lift, which is why they get repeated. By line: {core.lost} of {core.n}{' '}
            {LINES.commodity.toLowerCase()} events lost money against {spec.lost} of {spec.n}{' '}
            {LINES.premium.toLowerCase()} — the same story the <Link to="/threshold-test">Margin Threshold Test</Link>{' '}
            tells about price.
          </span>
        </div>
      )}
    </>
  )
}

function Th({ k, label, sort, setSort }: { k: SortKey; label: string; sort: SortKey; setSort: (k: SortKey) => void }) {
  return (
    <th className="num sortable" onClick={() => setSort(k)} aria-sort={sort === k ? 'descending' : 'none'}>
      {label}
      {sort === k ? ' ↓' : ''}
    </th>
  )
}
