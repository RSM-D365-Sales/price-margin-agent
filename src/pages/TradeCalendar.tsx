// ── Trade Calendar ───────────────────────────────────────────────────────
// Account × week Gantt, ported from the trade-promotions workbench. Drag a
// bar to move an event, drag its trailing edge to extend it — both snap to
// whole weeks. Two events on the same account sharing an item in the same
// weeks are outlined in red as you drag, not at approval time.
//
// The TP-2026-1xx events are the trade promotions the pricing book already
// references (same windows as on the Margin Threshold Test); the rest are
// generated in src/data/trade.ts. Moves are held in page state only.

import { useMemo, useRef, useState } from 'react'
import { Kpi } from '../components/Kpi'
import { AS_OF, BRAND } from '../lib/config'
import { money0, moneyCompact, num, pct, shortDate } from '../lib/format'
import {
  ACCOUNTS,
  CURRENT_WEEK,
  PROMOTIONS,
  PROMO_ACTUALS,
  TACTIC,
  TACTICS,
  TRADE_CATEGORIES,
  accountByCode,
  addDays,
  addWeeks,
  diffDays,
  findConflicts,
  fmtWeek,
  itemByNumber,
  plannedSpend,
  rangesOverlap,
  type PromoStatus,
  type Promotion,
} from '../data/trade'

const LABEL_W = 190
const ROW_H = 30
const WEEKS_SHOWN = 30
type Density = 22 | 32 | 46

const STATUS_PILL: Record<PromoStatus, string> = {
  draft: 'grey',
  submitted: 'warn',
  approved: 'blue',
  active: 'good',
  closed: 'midnight',
}
const STATUS_LABEL: Record<PromoStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  approved: 'Approved',
  active: 'Active',
  closed: 'Closed',
}

export function TradeCalendar() {
  const [promos, setPromos] = useState<Promotion[]>(PROMOTIONS)
  const [weekW, setWeekW] = useState<Density>(32)
  const [anchor, setAnchor] = useState(() => addWeeks(CURRENT_WEEK, -8))
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState<'all' | PromoStatus>('all')
  const [selected, setSelected] = useState<string | null>(() => {
    // Open on the event that needs a decision: the submitted half of a conflict.
    const flagged = findConflicts(PROMOTIONS)
    const pending = PROMOTIONS.find((p) => flagged.has(p.id) && p.status === 'submitted')
    return pending?.id ?? [...flagged][0] ?? null
  })
  const [drag, setDrag] = useState<{ id: string; mode: 'move' | 'resize'; startX: number; delta: number } | null>(null)
  const moved = useRef(false)

  const weeks = useMemo(() => Array.from({ length: WEEKS_SHOWN }, (_, i) => addWeeks(anchor, i)), [anchor])
  const winStart = weeks[0]
  const winEnd = addDays(weeks[weeks.length - 1], 6)
  const totalW = WEEKS_SHOWN * weekW

  /** Promotions as they would sit if the in-flight drag were dropped now. */
  const live = useMemo(() => {
    if (!drag || drag.delta === 0) return promos
    return promos.map((p) => (p.id === drag.id ? shifted(p, drag.mode, drag.delta) : p))
  }, [promos, drag])

  const conflicts = useMemo(() => findConflicts(live), [live])

  const visible = useMemo(
    () =>
      live.filter((p) => {
        if (!rangesOverlap(p.start, p.end, winStart, winEnd)) return false
        if (status !== 'all' && p.status !== status) return false
        if (category !== 'all' && !p.items.some((i) => itemByNumber.get(i)?.category === category)) return false
        return true
      }),
    [live, winStart, winEnd, status, category],
  )

  const lanes = useMemo(() => {
    return ACCOUNTS.map((a) => {
      const mine = visible.filter((p) => p.customer === a.code).sort((x, y) => x.start.localeCompare(y.start))
      const rows: Promotion[][] = []
      for (const p of mine) {
        const row = rows.find((r) => !r.some((q) => rangesOverlap(q.start, q.end, p.start, p.end)))
        if (row) row.push(p)
        else rows.push([p])
      }
      return { account: a, rows: rows.length ? rows : [[]] }
    })
      .filter((l) => l.rows.some((r) => r.length))
      .sort((x, y) => x.account.name.localeCompare(y.account.name))
  }, [visible])

  const kpis = useMemo(() => {
    const next13 = addWeeks(CURRENT_WEEK, 13)
    const upcoming = live.filter((p) => p.start > AS_OF && p.start <= next13)
    return {
      active: live.filter((p) => p.start <= AS_OF && p.end >= AS_OF).length,
      upcoming: upcoming.length,
      upcomingSpend: upcoming.reduce((s, p) => s + plannedSpend(p), 0),
      pending: live.filter((p) => p.status === 'submitted').length,
    }
  }, [live])

  const xOf = (iso: string) => (diffDays(winStart, iso) / 7) * weekW
  const todayX = xOf(AS_OF)

  const onDown = (e: React.PointerEvent, id: string, mode: 'move' | 'resize') => {
    e.preventDefault()
    e.stopPropagation()
    moved.current = false
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    setDrag({ id, mode, startX: e.clientX, delta: 0 })
  }
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return
    const delta = Math.round((e.clientX - drag.startX) / weekW)
    if (delta !== drag.delta) {
      moved.current = true
      setDrag({ ...drag, delta })
    }
  }
  const onUp = () => {
    if (!drag) return
    if (drag.delta !== 0) setPromos((ps) => ps.map((p) => (p.id === drag.id ? shifted(p, drag.mode, drag.delta) : p)))
    else if (!moved.current) setSelected(drag.id)
    setDrag(null)
  }

  const sel = live.find((p) => p.id === selected) ?? null
  const changed = promos !== PROMOTIONS

  return (
    <>
      <header className="page-head">
        <div className="eyebrow">
          {BRAND.legalName} · trade calendar · as of {shortDate(AS_OF)}
        </div>
        <h1>Trade Calendar</h1>
        <p className="lede">
          Every trade promotion by account and week. Drag a bar to move an event, drag its right edge to extend it — both
          snap to whole weeks. Bars outlined in red share an item with an overlapping event on the same account:
          double-funding the retailer and making lift impossible to attribute.
        </p>
      </header>

      <div className="kpi-strip">
        <Kpi label="Running now" value={num(kpis.active)} sub={`promotions live on ${shortDate(AS_OF)}`} />
        <Kpi label="Starting · next 13 weeks" value={num(kpis.upcoming)} sub={`${moneyCompact(kpis.upcomingSpend)} planned spend`} />
        <Kpi label="Awaiting approval" value={num(kpis.pending)} sub="submitted, not yet approved" />
        <Kpi
          label="Item conflicts"
          value={num(conflicts.size)}
          tone={conflicts.size ? 'red' : 'sage'}
          sub={conflicts.size ? 'events double-funding an item' : 'no overlaps on an item'}
        />
      </div>

      <div className="card filter-bar">
        <div className="btn-group">
          <button className="btn small ghost" onClick={() => setAnchor(addWeeks(anchor, -8))}>
            ‹ Earlier
          </button>
          <button className="btn small ghost" onClick={() => setAnchor(addWeeks(CURRENT_WEEK, -8))}>
            Today
          </button>
          <button className="btn small ghost" onClick={() => setAnchor(addWeeks(anchor, 8))}>
            Later ›
          </button>
        </div>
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
        <label className="field">
          <span className="eyebrow">Status</span>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value as 'all' | PromoStatus)}>
            <option value="all">Any status</option>
            {(Object.keys(STATUS_LABEL) as PromoStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <span className="spacer" />
        <div className="seg">
          {([22, 32, 46] as Density[]).map((d) => (
            <button key={d} className={weekW === d ? 'on' : ''} onClick={() => setWeekW(d)}>
              {d === 22 ? 'Compact' : d === 32 ? 'Quarter' : 'Weeks'}
            </button>
          ))}
        </div>
        {changed && (
          <button className="btn small" onClick={() => setPromos(PROMOTIONS)}>
            Reset moves
          </button>
        )}
      </div>

      <div className="cal-layout">
        <div className="card cal-card">
          <div className="viz-legend cal-legend">
            {TACTICS.map((t) => (
              <span key={t.code}>
                <span className="swatch" style={{ background: t.color }} />
                {t.name}
              </span>
            ))}
            <span>
              <span className="swatch" style={{ background: 'transparent', boxShadow: 'inset 0 0 0 2px var(--critical)' }} />
              Item conflict
            </span>
          </div>

          <div className="cal-scroll" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}>
            <div style={{ minWidth: LABEL_W + totalW }}>
              <div className="cal-ruler">
                <div className="cal-label-head" style={{ width: LABEL_W }}>
                  Account
                </div>
                {weeks.map((w, i) => (
                  <div key={w} className={`cal-week${w === CURRENT_WEEK ? ' now' : ''}`} style={{ width: weekW }}>
                    {i % (weekW >= 46 ? 1 : weekW >= 32 ? 2 : 4) === 0 ? fmtWeek(w) : ''}
                  </div>
                ))}
              </div>

              <div style={{ position: 'relative' }}>
                {todayX >= 0 && todayX <= totalW && (
                  <div className="cal-today" style={{ left: LABEL_W + todayX }} title={`As of ${shortDate(AS_OF)}`} />
                )}
                {lanes.map(({ account, rows }) => (
                  <div className="cal-lane" key={account.code}>
                    <div className="cal-label" style={{ width: LABEL_W }}>
                      <div className="name">{account.name}</div>
                      <div className="sub">
                        {account.segmentName} · {rows.flat().length} event{rows.flat().length === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div
                      className="cal-track"
                      style={{ width: totalW, minHeight: ROW_H, backgroundSize: `${weekW}px 100%` }}
                    >
                      {rows.map((row, ri) => (
                        <div key={ri} style={{ height: ROW_H, position: 'relative' }}>
                          {row.map((p) => {
                            const rawX = xOf(p.start)
                            const rawW = Math.max(weekW * 0.5, ((diffDays(p.start, p.end) + 1) / 7) * weekW)
                            const x = Math.max(0, rawX)
                            const w = Math.max(6, Math.min(rawW - (x - rawX), totalW - x))
                            const conflicted = conflicts.has(p.id)
                            const t = TACTIC[p.tactic]
                            return (
                              <div
                                key={p.id}
                                role="button"
                                tabIndex={0}
                                className={`cal-bar${drag?.id === p.id ? ' dragging' : ''}${selected === p.id ? ' selected' : ''}${p.status === 'draft' ? ' draft' : ''}`}
                                style={{
                                  left: x,
                                  width: w,
                                  background: t.color,
                                  boxShadow: conflicted
                                    ? 'inset 0 0 0 2px var(--critical), 0 0 0 1px #fff'
                                    : '0 0 0 1px #fff',
                                }}
                                title={`${p.code} — ${p.name}\n${shortDate(p.start)} – ${shortDate(p.end)} · ${t.name} ${p.discountPct}%\n${moneyCompact(plannedSpend(p))} ${PROMO_ACTUALS.has(p.id) ? 'actual' : 'planned'} spend${conflicted ? '\n⚠ Shares an item with an overlapping event' : ''}`}
                                onPointerDown={(e) => onDown(e, p.id, 'move')}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') setSelected(p.id)
                                  if (e.shiftKey && e.key === 'ArrowLeft') setPromos((ps) => ps.map((q) => (q.id === p.id ? shifted(q, 'move', -1) : q)))
                                  if (e.shiftKey && e.key === 'ArrowRight') setPromos((ps) => ps.map((q) => (q.id === p.id ? shifted(q, 'move', 1) : q)))
                                }}
                              >
                                <span className="cal-bar-text">{w > 54 ? p.code.replace(/^TP-\d{4}-/, '') : ''}</span>
                                <span className="cal-grip" onPointerDown={(e) => onDown(e, p.id, 'resize')} aria-hidden />
                              </div>
                            )
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {lanes.length === 0 && <div className="empty-note" style={{ padding: 30 }}>No events in this window — move the window or clear a filter.</div>}
              </div>
            </div>
          </div>
        </div>

        <aside className="card cal-detail">
          {sel ? <PromoDetail p={sel} conflicted={conflicts.has(sel.id)} all={live} /> : <div className="empty-note">Click a bar to see the event.</div>}
        </aside>
      </div>
    </>
  )
}

function shifted(p: Promotion, mode: 'move' | 'resize', weeks: number): Promotion {
  if (mode === 'move') return { ...p, start: addWeeks(p.start, weeks), end: addWeeks(p.end, weeks) }
  const end = addWeeks(p.end, weeks)
  return end < addDays(p.start, 6) ? { ...p, end: addDays(p.start, 6) } : { ...p, end }
}

function PromoDetail({ p, conflicted, all }: { p: Promotion; conflicted: boolean; all: Promotion[] }) {
  const a = PROMO_ACTUALS.get(p.id)
  const acct = accountByCode.get(p.customer)
  const t = TACTIC[p.tactic]
  const clash = conflicted
    ? all.filter(
        (q) =>
          q.id !== p.id &&
          q.customer === p.customer &&
          q.code !== p.code &&
          rangesOverlap(q.start, q.end, p.start, p.end) &&
          q.items.some((i) => p.items.includes(i)),
      )
    : []
  const weeks = Math.round((diffDays(p.start, p.end) + 1) / 7)
  return (
    <div className="promo-detail">
      <div className="eyebrow">{p.anchored ? 'In the pricing book' : 'Trade promotion'}</div>
      <h3>
        {p.code} <span className={`pill ${STATUS_PILL[p.status]}`}>{STATUS_LABEL[p.status]}</span>
      </h3>
      <div className="promo-name">{p.name}</div>
      <dl className="detail-list">
        <dt>Account</dt>
        <dd>
          {acct?.name} · {acct?.segmentName}
        </dd>
        <dt>Rep</dt>
        <dd>{acct?.rep}</dd>
        <dt>Window</dt>
        <dd>
          {shortDate(p.start)} – {shortDate(p.end)} · {weeks || 1} wk
        </dd>
        <dt>Tactic</dt>
        <dd>
          <span className="swatch" style={{ background: t.color }} /> {t.name} · {p.discountPct}% ·{' '}
          {t.settlement === 'off_invoice' ? 'off invoice' : 'bill-back / scan-back claim'}
        </dd>
        <dt>Items</dt>
        <dd>{p.items.map((i) => itemByNumber.get(i)?.name ?? i).join(', ')}</dd>
        <dt>{a ? 'Actual spend' : 'Planned spend'}</dt>
        <dd>{money0(plannedSpend(p))}</dd>
      </dl>
      {a && (
        <div className="promo-roi">
          <div>
            <span className="eyebrow">Reported ROI</span>
            <b className="struck">{pct(a.reportedRoi * 100, 0)}</b>
          </div>
          <div>
            <span className="eyebrow">True ROI</span>
            <b className={a.trueRoi < 0 ? 'neg' : 'pos'}>{pct(a.trueRoi * 100, 0)}</b>
          </div>
          <div>
            <span className="eyebrow">True lift</span>
            <b>{num(Math.round(a.trueLift))} cs</b>
          </div>
        </div>
      )}
      {conflicted && (
        <div className="callout critical" style={{ marginTop: 14, marginBottom: 0 }}>
          <span className="callout-glyph">⚠</span>
          <span>
            Overlaps {clash.map((q) => `${q.code} (${q.name}, ${STATUS_LABEL[q.status].toLowerCase()})`).join(', ')} on the
            same item.{' '}
            {p.status === 'active' || p.status === 'closed'
              ? `Hold ${clash[0]?.code ?? 'the other event'} until after ${shortDate(p.end)} or drop the shared item.`
              : `Move it past ${shortDate(clash.reduce((e, q) => (q.end > e ? q.end : e), p.start))} or drop the shared item before approval.`}
          </span>
        </div>
      )}
    </div>
  )
}
