import React, { useEffect, useId, useRef, useState } from 'react'
import { Table2 } from 'lucide-react'
import { niceMax, shortDay } from './lib/stats'

/**
 * Small, dependency-free SVG charts for the Stats page. Colours come from CSS (.dv-chart:
 * --dv-series-1/2, light and dark), text always uses the app's text colours, and every chart has
 * a hover/keyboard readout plus a table view, so no value is reachable only by colour or hover.
 */

export interface Series {
  label: string
  /** A CSS colour, normally var(--dv-series-1) or var(--dv-series-2). */
  color: string
  values: number[]
}

/** Width of an element, kept up to date. */
const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

const fmt = (n: number) => n.toLocaleString()

/** About six evenly spaced x labels, always including the last. */
const labelIndexes = (n: number, room: number) => {
  const want = Math.max(2, Math.min(7, Math.floor(room / 64)))
  const step = Math.max(1, Math.ceil(n / want))
  const out: number[] = []
  for (let i = n - 1; i >= 0; i -= step) out.unshift(i)
  return out
}

// ---------- card ----------

/** A titled chart with its legend and a Table toggle. */
export const ChartCard: React.FC<{
  title: string
  subtitle?: string
  legend?: { label: string; color: string; kind: 'line' | 'rect' }[]
  table: { head: string[]; rows: (string | number)[][] }
  className?: string
  children: React.ReactNode
}> = ({ title, subtitle, legend, table, className = '', children }) => {
  const [showTable, setShowTable] = useState(false)
  const titleId = useId()
  return (
    <section className={`dv-chart-card dv-chart ${className}`} aria-labelledby={titleId}>
      <header className="dv-chart-head">
        <div className="min-w-0">
          <h3 id={titleId}>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          type="button"
          className="dv-btn ghost !h-7 shrink-0 !px-2 text-xs"
          aria-pressed={showTable}
          onClick={() => setShowTable((v) => !v)}
        >
          <Table2 size={13} aria-hidden />
          {showTable ? 'Chart' : 'Table'}
        </button>
      </header>
      {legend && legend.length > 1 && !showTable && (
        <ul className="dv-chart-legend" aria-label="Legend">
          {legend.map((l) => (
            <li key={l.label}>
              <span className={`key ${l.kind}`} style={{ background: l.color }} aria-hidden />
              {l.label}
            </li>
          ))}
        </ul>
      )}
      {showTable ? (
        <div className="dv-chart-table dv-scroll">
          <table>
            <thead>
              <tr>
                {table.head.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j}>{typeof v === 'number' ? fmt(v) : v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </section>
  )
}

// ---------- tooltip ----------

const Tooltip: React.FC<{
  x: number
  width: number
  title: string
  rows: { label: string; value: number; color: string; kind: 'line' | 'rect' }[]
}> = ({ x, width, title, rows }) => {
  // Keep it inside the chart: flip to the left of the crosshair near the right edge.
  const right = x > width - 170
  return (
    <div
      className="dv-chart-tip"
      style={right ? { right: width - x + 10 } : { left: x + 10 }}
      role="status"
      aria-live="polite"
    >
      <div className="dv-chart-tip-title">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="dv-chart-tip-row">
          <span className={`key ${r.kind}`} style={{ background: r.color }} aria-hidden />
          <strong>{fmt(r.value)}</strong>
          <span>{r.label}</span>
        </div>
      ))}
    </div>
  )
}

/** Arrow keys move the readout; Home/End jump to the ends. */
const stepKeys = (
  e: React.KeyboardEvent,
  n: number,
  at: number | null,
  set: (i: number | null) => void,
) => {
  const cur = at ?? n - 1
  const next =
    e.key === 'ArrowLeft'
      ? Math.max(0, cur - 1)
      : e.key === 'ArrowRight'
        ? Math.min(n - 1, cur + 1)
        : e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? n - 1
            : null
  if (next === null) return
  e.preventDefault()
  set(next)
}

const M = { l: 34, r: 40, t: 12, b: 24 }

/** Gridlines and y ticks: 0 to max in five steps (niceMax keeps them whole numbers). */
const YGrid: React.FC<{ max: number; width: number; y: (v: number) => number }> = ({
  max,
  width,
  y,
}) => (
  <g className="dv-chart-grid" aria-hidden>
    {[0, 1, 2, 3, 4, 5].map((k) => {
      const v = (max / 5) * k
      return (
        <g key={k}>
          <line x1={M.l} x2={width - M.r} y1={y(v)} y2={y(v)} />
          <text x={M.l - 8} y={y(v)} dy="0.32em" textAnchor="end">
            {fmt(Math.round(v))}
          </text>
        </g>
      )
    })}
  </g>
)

const XLabels: React.FC<{ days: string[]; x: (i: number) => number; y: number; room: number }> = ({
  days,
  x,
  y,
  room,
}) => (
  <g className="dv-chart-axis" aria-hidden>
    {labelIndexes(days.length, room).map((i) => (
      <text key={i} x={x(i)} y={y} textAnchor={i === days.length - 1 ? 'end' : 'middle'}>
        {shortDay(days[i])}
      </text>
    ))}
  </g>
)

// ---------- line ----------

/** Lines over days, with a crosshair readout and the last values labelled at the end. */
export const LineChart: React.FC<{
  days: string[]
  series: Series[]
  height?: number
  label: string
}> = ({ days, series, height = 220, label }) => {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const n = days.length
  const innerW = Math.max(0, width - M.l - M.r)
  const innerH = height - M.t - M.b
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)))
  const x = (i: number) => M.l + (n <= 1 ? innerW / 2 : (i * innerW) / (n - 1))
  const y = (v: number) => M.t + innerH - (v / max) * innerH
  const path = (vals: number[]) =>
    vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')

  // End labels only when they don't collide; otherwise the legend and readout carry them.
  const ends = series.map((s) => y(s.values[n - 1] ?? 0))
  const endLabels = ends.every((a, i) => ends.every((b, j) => i === j || Math.abs(a - b) >= 14))

  const pick = (clientX: number, rect: DOMRect) => {
    if (n === 0) return
    const px = clientX - rect.left - M.l
    setHover(Math.max(0, Math.min(n - 1, Math.round(n <= 1 ? 0 : (px / innerW) * (n - 1)))))
  }

  return (
    <div ref={ref} className="dv-chart-plot" style={{ height }}>
      {width > 0 && n > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(n - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => stepKeys(e, n, hover, setHover)}
        >
          <YGrid max={max} width={width} y={y} />
          <XLabels days={days} x={x} y={height - 6} room={innerW} />
          {hover !== null && (
            <line className="dv-chart-cross" x1={x(hover)} x2={x(hover)} y1={M.t} y2={M.t + innerH} />
          )}
          {series.map((s) => (
            <path key={s.label} d={path(s.values)} className="dv-chart-line" style={{ stroke: s.color }} />
          ))}
          {series.map((s, k) => {
            const i = hover ?? n - 1
            return (
              <g key={s.label}>
                <circle cx={x(i)} cy={y(s.values[i] ?? 0)} r={4} className="dv-chart-dot" style={{ fill: s.color }} />
                {hover === null && endLabels && (
                  <text className="dv-chart-end" x={x(n - 1) + 8} y={ends[k]} dy="0.32em">
                    {fmt(s.values[n - 1] ?? 0)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )}
      {hover !== null && (
        <Tooltip
          x={x(hover)}
          width={width}
          title={shortDay(days[hover])}
          rows={series.map((s) => ({
            label: s.label,
            value: s.values[hover] ?? 0,
            color: s.color,
            kind: 'line',
          }))}
        />
      )}
    </div>
  )
}

// ---------- stacked columns ----------

/** A column whose top corners are rounded (4px) and whose base sits square on the baseline. */
const roundedTop = (x: number, y: number, w: number, h: number, r: number) => {
  const rr = Math.max(0, Math.min(r, w / 2, h))
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
}

/** Stacked columns per day (first series at the bottom), with a readout per column. */
export const ColumnChart: React.FC<{
  days: string[]
  series: Series[]
  height?: number
  label: string
}> = ({ days, series, height = 220, label }) => {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const n = days.length
  const innerW = Math.max(0, width - M.l - M.r)
  const innerH = height - M.t - M.b
  const totals = days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0))
  const max = niceMax(Math.max(0, ...totals))
  const band = n ? innerW / n : 0
  const colW = Math.max(1, Math.min(24, band - 2))
  const x = (i: number) => M.l + i * band + band / 2
  const h = (v: number) => (v / max) * innerH
  const GAP = 2

  return (
    <div ref={ref} className="dv-chart-plot" style={{ height }}>
      {width > 0 && n > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(n - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => stepKeys(e, n, hover, setHover)}
        >
          <YGrid max={max} width={width} y={(v) => M.t + innerH - h(v)} />
          <XLabels days={days} x={x} y={height - 6} room={innerW} />
          {days.map((day, i) => {
            let base = M.t + innerH
            const parts = series
              .map((s) => ({ s, v: s.values[i] ?? 0 }))
              .filter((p) => p.v > 0)
            return (
              <g
                key={day}
                className="dv-chart-col"
                data-dim={hover !== null && hover !== i}
                onPointerEnter={() => setHover(i)}
              >
                {/* The whole band is the hit target, not just the painted column. */}
                <rect x={M.l + i * band} y={M.t} width={band} height={innerH} fill="transparent" />
                {parts.map((p, k) => {
                  const segH = Math.max(1, h(p.v) - (k > 0 ? GAP : 0))
                  const top = base - segH
                  const d =
                    k === parts.length - 1
                      ? roundedTop(x(i) - colW / 2, top, colW, segH, 4)
                      : `M${x(i) - colW / 2},${top}h${colW}v${segH}h${-colW}Z`
                  base = top - GAP
                  return <path key={p.s.label} d={d} style={{ fill: p.s.color }} />
                })}
              </g>
            )
          })}
        </svg>
      )}
      {hover !== null && (
        <Tooltip
          x={x(hover)}
          width={width}
          title={shortDay(days[hover])}
          rows={series
            .map((s) => ({ label: s.label, value: s.values[hover] ?? 0, color: s.color, kind: 'rect' as const }))
            .reverse()}
        />
      )}
    </div>
  )
}

// ---------- horizontal bars ----------

/** One bar per row, longest first, the value printed at the tip. */
export const BarList: React.FC<{
  rows: { key: string; label: React.ReactNode; name: string; value: number }[]
  color?: string
  empty: string
}> = ({ rows, color = 'var(--dv-series-1)', empty }) => {
  const max = Math.max(1, ...rows.map((r) => r.value))
  if (!rows.length) return <p className="dv-progress-empty">{empty}</p>
  return (
    <ul className="dv-chart-bars">
      {rows.map((r) => (
        <li key={r.key} title={`${r.name}: ${fmt(r.value)}`}>
          <span className="dv-chart-bars-label">{r.label}</span>
          <span className="dv-chart-bars-track">
            <span
              className="dv-chart-bars-bar"
              // Leaves room after the bar for its value.
              style={{ width: `calc((100% - 3rem) * ${(r.value / max).toFixed(4)})`, background: color }}
            />
            <span className="dv-chart-bars-value">{fmt(r.value)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
