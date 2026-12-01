// ── Rebate Dashboard ─────────────────────────────────────────────────────
// Ported from the rebate-management workbench's "Rebate position" screen and
// re-pointed at this workspace's own sales: every retail account × item ×
// week in the last 26 weeks is evaluated against the active rebate
// agreements (src/data/trade.ts) and lands in exactly one outcome.

import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Kpi } from '../components/Kpi'
import { HBars, LineChart } from '../components/TradeCharts'
import { AS_OF, BRAND } from '../lib/config'
import { money0, moneyCompact, num, pct, shortDate } from '../lib/format'
import {
  CURRENT_WEEK,
  REBATE_AGREEMENTS,
  REBATE_LINES,
  REBATE_RUNS,
  REBATE_WINDOW_START,
  REBATE_WINDOW_WEEKS,
  accountByCode,
  addWeeks,
  diffDays,
  fmtWeek,
  type RebateOutcome,
} from '../data/trade'

const OUTCOMES: { key: RebateOutcome; label: string; color: string }[] = [
  { key: 'accrued', label: 'Accrued', color: 'var(--good)' },
  { key: 'excluded', label: 'Excluded', color: 'var(--grey-400)' },
  { key: 'no-match', label: 'No match', color: 'var(--grey-200)' },
  { key: 'exception', label: 'Exception', color: 'var(--critical)' },
]

const RUN_PILL: Record<string, string> = {
  Draft: 'grey',
  'In Review': 'warn',
  Approved: 'blue',
  Posted: 'good',
}

export function RebateDashboard() {
  const stats = useMemo(() => {
    // Four full ship weeks — the current week is still shipping.
    const last4 = addWeeks(CURRENT_WEEK, -4)
    const prior4 = addWeeks(CURRENT_WEEK, -8)
    let recent = 0
    let prior = 0
    let total = 0
    const byWeek = new Map<string, number>()
    const byCust = new Map<string, number>()
    const byAgreement = new Map<string, number>()
    const byOutcome: Record<RebateOutcome, number> = { accrued: 0, excluded: 0, 'no-match': 0, exception: 0 }
    for (const l of REBATE_LINES) {
      byOutcome[l.outcome] += 1
      if (l.accrual <= 0) continue
      total += l.accrual
      if (l.fact.week >= last4 && l.fact.week < CURRENT_WEEK) recent += l.accrual
      else if (l.fact.week >= prior4) prior += l.accrual
      byWeek.set(l.fact.week, (byWeek.get(l.fact.week) ?? 0) + l.accrual)
      byCust.set(l.fact.customer, (byCust.get(l.fact.customer) ?? 0) + l.accrual)
      if (l.agreement) byAgreement.set(l.agreement, (byAgreement.get(l.agreement) ?? 0) + l.accrual)
    }
    const weeks = [...byWeek.keys()].sort()
    return {
      recent,
      prior,
      total,
      byOutcome,
      weeks,
      weekly: weeks.map((w) => byWeek.get(w) ?? 0),
      customers: [...byCust.entries()]
        .map(([code, v]) => ({ key: code, label: accountByCode.get(code)?.name ?? code, value: v }))
        .sort((a, b) => b.value - a.value),
      agreements: [...byAgreement.entries()]
        .map(([id, v]) => ({ key: id, label: REBATE_AGREEMENTS.find((a) => a.id === id)?.name ?? id, value: v }))
        .sort((a, b) => b.value - a.value),
      exceptions: REBATE_LINES.filter((l) => l.exception),
    }
  }, [])

  const active = REBATE_AGREEMENTS.filter((a) => a.status === 'active')
  const expiring = active.filter((a) => {
    const d = diffDays(AS_OF, a.effectiveTo)
    return d >= 0 && d <= 30
  })
  const outcomeTotal = OUTCOMES.reduce((s, o) => s + stats.byOutcome[o.key], 0)
  const change = stats.prior > 0 ? stats.recent / stats.prior - 1 : 0

  return (
    <>
      <header className="page-head">
        <div className="eyebrow">
          {BRAND.legalName} · rebate position · as of {shortDate(AS_OF)}
        </div>
        <h1>Rebate Dashboard</h1>
        <p className="lede">
          Accruals calculated across {num(REBATE_LINES.length)} account × item × week sales lines against{' '}
          {active.length} active rebate agreements, {shortDate(REBATE_WINDOW_START)} – {shortDate(AS_OF)}. Every
          line lands in exactly one outcome, so the accrual can be defended line by line before it is posted.
        </p>
      </header>

      {expiring.length > 0 && (
        <div className="callout warn">
          <span className="callout-glyph" aria-hidden="true">
            ⚠
          </span>
          <span>
            <b>
              {expiring.map((a) => a.name).join(', ')} expire{expiring.length === 1 ? 's' : ''}{' '}
              {shortDate(expiring[0].effectiveTo)}.
            </b>{' '}
            Renew or let it lapse before the next month-end run — lines shipped after the end date fall to “no match”.
          </span>
        </div>
      )}

      <div className="kpi-strip">
        <Kpi
          label="Accrued · last 4 full weeks"
          value={money0(stats.recent)}
          sub={`${change >= 0 ? '+' : '−'}${pct(Math.abs(change) * 100)} vs prior 4 weeks (${moneyCompact(stats.prior)})`}
        />
        <Kpi label={`Accrued · ${REBATE_WINDOW_WEEKS}-week window`} value={money0(stats.total)} sub={`since ${shortDate(REBATE_WINDOW_START)}`} />
        <Kpi
          label="Open exceptions"
          value={num(stats.exceptions.length)}
          tone={stats.exceptions.length ? 'red' : 'sage'}
          sub={stats.exceptions.length ? 'need review before posting' : 'all clear'}
        />
        <Kpi
          label="Active agreements"
          value={num(active.length)}
          sub={expiring.length ? `${expiring.length} expiring within 30 days` : 'none expiring soon'}
        />
      </div>

      <div className="viz-grid two">
        <div className="card viz-card">
          <h3>Weekly accrual trend</h3>
          <div className="viz-sub">Calculated accruals by ship week · current week partly shipped</div>
          <LineChart
            labels={stats.weeks.map(fmtWeek)}
            series={[{ key: 'accrual', label: 'Accrual', color: 'var(--blue-500)', values: stats.weekly, area: true }]}
            format={moneyCompact}
          />
        </div>
        <div className="card viz-card">
          <h3>Accrual by customer</h3>
          <div className="viz-sub">Window to date</div>
          <HBars data={stats.customers} format={moneyCompact} />
        </div>
      </div>

      <div className="viz-grid two">
        <div className="card viz-card">
          <h3>Accrual by agreement</h3>
          <div className="viz-sub">Where the liability is building</div>
          <HBars data={stats.agreements} format={moneyCompact} />
          <table className="data-table compact" style={{ marginTop: 16 }}>
            <thead>
              <tr>
                <th>Agreement</th>
                <th>Basis</th>
                <th className="num">Accounts</th>
                <th>Term</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {REBATE_AGREEMENTS.map((a) => (
                <tr key={a.id}>
                  <td>
                    <div className="item-code">{a.id}</div>
                    {a.name}
                  </td>
                  <td style={{ fontSize: 12.5 }}>
                    {a.tier
                      ? `${a.ratePct}% · ${a.tier.ratePct}% above ${num(a.tier.aboveCases)} cs`
                      : `${a.ratePct}% of net`}
                    {a.items ? ' · specialty items' : ''}
                    {a.excludePromoted ? ' · excl. promoted' : ''}
                  </td>
                  <td className="num">{a.customers.length}</td>
                  <td style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>
                    {shortDate(a.effectiveFrom)} – {shortDate(a.effectiveTo)}
                  </td>
                  <td>
                    <span className={`pill ${a.status === 'active' ? 'good' : 'grey'}`}>
                      {a.status === 'active' ? 'Active' : 'Draft'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="viz-stack">
          <div className="card viz-card">
            <h3>Line outcomes</h3>
            <div className="viz-sub">Every evaluated sales line, by result</div>
            <div className="stack-strip">
              {OUTCOMES.map((o) =>
                stats.byOutcome[o.key] > 0 ? (
                  <div
                    key={o.key}
                    title={`${o.label}: ${num(stats.byOutcome[o.key])}`}
                    style={{ flex: stats.byOutcome[o.key], background: o.color }}
                  />
                ) : null,
              )}
            </div>
            <div className="viz-legend" style={{ marginTop: 10 }}>
              {OUTCOMES.map((o) => (
                <span key={o.key}>
                  <span className="swatch" style={{ background: o.color }} />
                  {o.label} · {num(stats.byOutcome[o.key])}{' '}
                  <span className="muted">({((stats.byOutcome[o.key] / outcomeTotal) * 100).toFixed(1)}%)</span>
                </span>
              ))}
            </div>
          </div>

          <div className="card viz-card">
            <h3>Needs attention</h3>
            <div className="viz-sub">Exceptions blocking accrual</div>
            {stats.exceptions.length === 0 ? (
              <div className="empty-note">No open exceptions.</div>
            ) : (
              <table className="data-table compact">
                <tbody>
                  {stats.exceptions.map((l, i) => (
                    <tr key={i}>
                      <td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                        <span className="pill critical">! {l.exception!.code.replace(/_/g, ' ')}</span>
                      </td>
                      <td style={{ fontSize: 12.5, color: 'var(--grey-600)' }}>{l.exception!.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card viz-card">
            <h3>Recent calculation runs</h3>
            <div className="viz-sub">Month-end accrual runs, newest first</div>
            <table className="data-table compact">
              <tbody>
                {REBATE_RUNS.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td className="num">{money0(r.amount)}</td>
                    <td>
                      <span className={`pill ${RUN_PILL[r.status]}`}>{r.status}</span>
                    </td>
                    <td className="item-code">{r.journalRef ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <p className="foot-note">
        Accrual basis is net sales — gross less everyday allowances and trade promotion money — the same definition the{' '}
        <Link to="/sales-analytics">Sales Analytics</Link> and <Link to="/trade-analytics">Trade Analytics</Link> pages
        use. Lines inside a promotion window are excluded where an agreement already pays the account through the trade
        promotion. Week of {fmtWeek(CURRENT_WEEK)} is partly shipped.
      </p>
    </>
  )
}
