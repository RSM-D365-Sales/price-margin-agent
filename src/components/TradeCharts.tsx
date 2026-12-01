// ── Trade charts · inline SVG, no chart library ──────────────────────────
// Thin marks, recessive grid, one y-axis per chart, a hover tooltip on every
// plotted mark. Single-series charts use the scenario accent; multi-series
// charts take their colours from the caller (fixed per entity, never by rank)
// and always render a legend.

import { useState, type ReactNode } from 'react'

const W = 720
const AXIS = 'var(--grey-500)'
const GRID = 'var(--grey-100)'

function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  // x/y as % of the chart box; flip left past the midpoint.
  return (
    <div
      className="viz-tip"
      style={{
        left: `${x}%`,
        top: `${y}%`,
        transform: `translate(${x > 60 ? 'calc(-100% - 12px)' : '12px'}, -50%)`,
      }}
    >
      {children}
    </div>
  )
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="viz-legend">
      {items.map((i) => (
        <span key={i.label}>
          <span
            className="swatch"
            style={i.dashed ? { background: 'transparent', borderTop: `2px dashed ${i.color}`, height: 0 } : { background: i.color }}
          />
          {i.label}
        </span>
      ))}
    </div>
  )
}

function niceMax(v: number): number {
  if (v <= 0) return 1
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10
  return step * p
}

// ═══ Line / area ═════════════════════════════════════════════════════════

export interface LineSeries {
  key: string
  label: string
  color: string
  values: number[]
  area?: boolean
}

export function LineChart({
  labels,
  series,
  format,
  height = 220,
}: {
  labels: string[]
  series: LineSeries[]
  format: (v: number) => string
  height?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  const H = height
  const pad = { l: 56, r: 14, t: 10, b: 26 }
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)))
  const n = labels.length
  const x = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - pad.l - pad.r))
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max)
  const every = Math.max(1, Math.ceil(n / 9))

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }

  return (
    <div className="viz">
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />}
      <div className="viz-box">
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={GRID} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill={AXIS}>
                {format(t)}
              </text>
            </g>
          ))}
          {labels.map((l, i) =>
            i % every === 0 ? (
              <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill={AXIS}>
                {l}
              </text>
            ) : null,
          )}
          {series.map((s) => {
            const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
            return (
              <g key={s.key}>
                {s.area && (
                  <path d={`${d}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={s.color} opacity={0.1} />
                )}
                <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
              </g>
            )
          })}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="var(--grey-300)" />
              {series.map((s) => (
                <circle key={s.key} cx={x(hover)} cy={y(s.values[hover])} r={4.5} fill={s.color} stroke="#fff" strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>
        {hover !== null && (
          <Tip x={(x(hover) / W) * 100} y={40}>
            <b>{labels[hover]}</b>
            {series.map((s) => (
              <div key={s.key} className="row">
                <span className="swatch" style={{ background: s.color }} />
                {s.label}
                <span className="v">{format(s.values[hover])}</span>
              </div>
            ))}
          </Tip>
        )}
      </div>
    </div>
  )
}

// ═══ Columns with a plan tick ════════════════════════════════════════════

export interface ColumnDatum {
  key: string
  label: string
  sub?: string
  value: number
  target?: number
  /** In-progress column: drawn lighter. */
  partial?: boolean
}

export function ColumnChart({
  data,
  format,
  valueLabel,
  targetLabel,
  strip,
  height = 240,
}: {
  data: ColumnDatum[]
  format: (v: number) => string
  valueLabel: string
  targetLabel?: string
  strip?: { label: string; values: (number | null)[]; format: (v: number) => string }
  height?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  const H = height
  const pad = { l: 56, r: 10, t: 10, b: 38 }
  const max = niceMax(Math.max(1, ...data.flatMap((d) => [d.value, d.target ?? 0])))
  const slot = (W - pad.l - pad.r) / Math.max(1, data.length)
  const bw = Math.min(46, slot * 0.56)
  const cx = (i: number) => pad.l + slot * i + slot / 2
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max)
  const hasTarget = data.some((d) => d.target !== undefined)

  return (
    <div className="viz">
      {hasTarget && targetLabel && (
        <Legend
          items={[
            { label: valueLabel, color: 'var(--blue-500)' },
            { label: targetLabel, color: 'var(--midnight-900)', dashed: true },
          ]}
        />
      )}
      <div className="viz-box">
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" onMouseLeave={() => setHover(null)} role="img">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={GRID} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill={AXIS}>
                {format(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const top = y(d.value)
            const h = Math.max(0, y(0) - top)
            return (
              <g key={d.key} onMouseEnter={() => setHover(i)}>
                <rect x={cx(i) - slot / 2} y={pad.t} width={slot} height={H - pad.t - pad.b} fill="transparent" />
                <path
                  d={`M${cx(i) - bw / 2},${y(0)}V${top + 4}Q${cx(i) - bw / 2},${top} ${cx(i) - bw / 2 + 4},${top}H${cx(i) + bw / 2 - 4}Q${cx(i) + bw / 2},${top} ${cx(i) + bw / 2},${top + 4}V${y(0)}Z`}
                  fill="var(--blue-500)"
                  opacity={d.partial ? 0.45 : hover === i ? 1 : 0.88}
                  style={{ display: h > 0 ? undefined : 'none' }}
                />
                {d.target !== undefined && (
                  <line
                    x1={cx(i) - bw / 2 - 6}
                    x2={cx(i) + bw / 2 + 6}
                    y1={y(d.target)}
                    y2={y(d.target)}
                    stroke="var(--midnight-900)"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                  />
                )}
                <text x={cx(i)} y={H - 22} textAnchor="middle" fontSize="11.5" fill="var(--grey-700)" fontWeight={600}>
                  {d.label}
                </text>
                {d.sub && (
                  <text x={cx(i)} y={H - 8} textAnchor="middle" fontSize="10.5" fill={AXIS}>
                    {d.sub}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
        {hover !== null && (
          <Tip x={(cx(hover) / W) * 100} y={35}>
            <b>
              {data[hover].label} {data[hover].sub ? `· ${data[hover].sub}` : ''}
              {data[hover].partial ? ' · in progress' : ''}
            </b>
            <div className="row">
              {valueLabel}
              <span className="v">{format(data[hover].value)}</span>
            </div>
            {data[hover].target !== undefined && (
              <>
                <div className="row">
                  {targetLabel}
                  <span className="v">{format(data[hover].target!)}</span>
                </div>
                <div className="row">
                  Attainment
                  <span className="v">{((data[hover].value / data[hover].target!) * 100).toFixed(0)}%</span>
                </div>
              </>
            )}
          </Tip>
        )}
      </div>
      {strip && (
        <div className="viz-strip" style={{ paddingLeft: `${(pad.l / W) * 100}%`, paddingRight: `${(pad.r / W) * 100}%` }}>
          <span className="viz-strip-label">{strip.label}</span>
          <div className="viz-strip-cells">
            {strip.values.map((v, i) => (
              <span key={i}>{v === null ? '—' : strip.format(v)}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ═══ Horizontal bars (HTML) ══════════════════════════════════════════════

export interface HBarDatum {
  key: string
  label: string
  value: number
  color?: string
  /** Shown under the value in the hover title. */
  detail?: string
}

export function HBars({
  data,
  format,
  onSelect,
  selectedKey,
  tone,
}: {
  data: HBarDatum[]
  format: (v: number) => string
  onSelect?: (key: string) => void
  selectedKey?: string
  tone?: (d: HBarDatum) => 'red' | undefined
}) {
  const max = Math.max(1, ...data.map((d) => Math.abs(d.value)))
  return (
    <div className="bar-list viz-hbars">
      {data.map((d) => (
        <div
          className={`bar-row${onSelect ? ' clickable' : ''}${selectedKey === d.key ? ' selected' : ''}${selectedKey && selectedKey !== d.key ? ' dim' : ''}`}
          key={d.key}
          title={`${d.label}: ${format(d.value)}${d.detail ? `\n${d.detail}` : ''}`}
          onClick={onSelect ? () => onSelect(d.key) : undefined}
        >
          <span className="bar-label">
            {d.color && <span className="swatch" style={{ background: d.color }} />}
            {d.label}
          </span>
          <div className="bar-track">
            <div
              className={`bar-fill${tone?.(d) === 'red' ? ' red' : ''}`}
              style={{ width: `${(Math.abs(d.value) / max) * 100}%`, ...(d.color ? { background: d.color } : {}) }}
            />
          </div>
          <span className="bar-value">{format(d.value)}</span>
        </div>
      ))}
    </div>
  )
}

// ═══ Waterfall ═══════════════════════════════════════════════════════════

export interface WaterfallStep {
  label: string
  value: number
  kind: 'total' | 'minus'
}

export function Waterfall({ steps, format, height = 260 }: { steps: WaterfallStep[]; format: (v: number) => string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const H = height
  const pad = { l: 56, r: 10, t: 22, b: 44 }
  const top = steps[0]?.value ?? 1
  const max = niceMax(top)
  const slot = (W - pad.l - pad.r) / Math.max(1, steps.length)
  const bw = Math.min(54, slot * 0.62)
  const cx = (i: number) => pad.l + slot * i + slot / 2
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max)

  let running = 0
  const bars = steps.map((s) => {
    if (s.kind === 'total') {
      running = s.value
      return { from: 0, to: s.value }
    }
    const from = running
    running -= s.value
    return { from: running, to: from }
  })

  return (
    <div className="viz">
      <Legend
        items={[
          { label: 'Total', color: 'var(--midnight-700)' },
          { label: 'Deduction from the line above', color: 'var(--critical)' },
        ]}
      />
      <div className="viz-box">
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" onMouseLeave={() => setHover(null)} role="img">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={GRID} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill={AXIS}>
                {format(t)}
              </text>
            </g>
          ))}
          {steps.map((s, i) => {
            const b = bars[i]
            const yTop = y(b.to)
            const h = Math.max(1.5, y(b.from) - yTop)
            const words = s.label.split(' ')
            const half = Math.ceil(words.length / 2)
            const l1 = words.length > 1 ? words.slice(0, half).join(' ') : s.label
            const l2 = words.length > 1 ? words.slice(half).join(' ') : ''
            return (
              <g key={s.label} onMouseEnter={() => setHover(i)}>
                <rect x={cx(i) - slot / 2} y={pad.t} width={slot} height={H - pad.t - pad.b} fill="transparent" />
                <rect
                  x={cx(i) - bw / 2}
                  y={yTop}
                  width={bw}
                  height={h}
                  rx={3}
                  fill={s.kind === 'total' ? 'var(--midnight-700)' : 'var(--critical)'}
                  opacity={hover === i ? 1 : 0.88}
                />
                {i < steps.length - 1 && (
                  <line
                    x1={cx(i) + bw / 2}
                    x2={cx(i + 1) - bw / 2}
                    y1={y(s.kind === 'total' ? b.to : b.from)}
                    y2={y(s.kind === 'total' ? b.to : b.from)}
                    stroke="var(--grey-300)"
                    strokeDasharray="2 2"
                  />
                )}
                <text x={cx(i)} y={yTop - 6} textAnchor="middle" fontSize="11" fill="var(--grey-700)">
                  {s.kind === 'minus' ? '−' : ''}
                  {format(s.value)}
                </text>
                <text x={cx(i)} y={H - 26} textAnchor="middle" fontSize="11" fill="var(--grey-600)">
                  {l1}
                </text>
                {l2 && (
                  <text x={cx(i)} y={H - 12} textAnchor="middle" fontSize="11" fill="var(--grey-600)">
                    {l2}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
        {hover !== null && (
          <Tip x={(cx(hover) / W) * 100} y={30}>
            <b>{steps[hover].label}</b>
            <div className="row">
              {steps[hover].kind === 'minus' ? 'Deducted' : 'Total'}
              <span className="v">{format(steps[hover].value)}</span>
            </div>
            <div className="row">
              Share of {steps[0].label.toLowerCase()}
              <span className="v">{((steps[hover].value / top) * 100).toFixed(1)}%</span>
            </div>
          </Tip>
        )}
      </div>
    </div>
  )
}

// ═══ Stacked strip ═══════════════════════════════════════════════════════

export function StackedStrip({
  segments,
  format,
}: {
  segments: { key: string; label: string; value: number; color: string }[]
  format: (v: number) => string
}) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0)
  if (total <= 0) return <div className="empty-note">Nothing to show.</div>
  return (
    <div>
      <div className="stack-strip">
        {segments.map((s) =>
          s.value > 0 ? (
            <div key={s.key} title={`${s.label}: ${format(s.value)}`} style={{ flex: s.value, background: s.color }} />
          ) : null,
        )}
      </div>
      <ul className="stack-legend">
        {segments.map((s) => (
          <li key={s.key}>
            <span>
              <span className="swatch" style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="num">
              {format(s.value)} <span className="muted">{((s.value / total) * 100).toFixed(0)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Thin progress meter. */
export function Meter({ value, tone }: { value: number; tone?: 'warn' | 'accent' }) {
  return (
    <div className="meter">
      <div className={`meter-fill ${tone ?? 'accent'}`} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  )
}
