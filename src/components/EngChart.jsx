import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Ev } from './Evidence'
import { FAMILIES, FAM, famColor, lo, hi, mid, fmtProp, fmtNum, hull, BASIS_COLOR, BASIS_LABEL, evalIndex, indexText, isMix, lcaText } from '../lib/design'
import { useApp } from '../lib/app'

// Log-log property chart of the engineering-materials layer, drawn as SVG.
//  - one mark per material: a point, a bar where one property is a range, an ellipse where both are
//  - a soft envelope and a text label per family (colour is never the only cue: each family has its own marker shape)
//  - an index guideline of fixed slope that can be dragged (or moved with the arrow keys); materials whose whole
//    interval lies above it "pass", those that straddle it are marked, the rest are dimmed
// Everything plotted comes from engmat.json; the tooltip shows the basis, source and locator of both coordinates.

const L10 = Math.log10
export function useSize(ref, fallback = 640) {
  const [w, setW] = useState(fallback)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(es => { const x = es[0].contentRect.width; if (x > 0) setW(x) })
    ro.observe(ref.current); return () => ro.disconnect()
  }, [ref])
  return w
}
function ticks(a, b) {   // log ticks: decades, plus 2 and 5 when the span is short
  const out = [], span = b - a
  for (let d = Math.floor(a); d <= Math.ceil(b); d++) for (const m of span < 2.2 ? [1, 2, 5] : [1]) { const v = d + L10(m); if (v >= a - 1e-9 && v <= b + 1e-9) out.push({ v, major: m === 1 || span < 1.3 }) }
  return out
}
const tickText = v => { const x = Math.pow(10, v); return x >= 1000 ? `${+(x / 1000).toPrecision(2)}k` : `${+x.toPrecision(2)}` }

export function Marker({ shape, x, y, r, fill, stroke, hollow, sw = 1 }) {
  const p = { fill: hollow ? 'none' : fill, stroke: hollow ? fill : stroke, strokeWidth: hollow ? 1.2 : sw }
  switch (shape) {
    case 'square': return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} {...p} />
    case 'diamond': return <path d={`M${x} ${y - 1.25 * r}L${x + 1.25 * r} ${y}L${x} ${y + 1.25 * r}L${x - 1.25 * r} ${y}Z`} {...p} />
    case 'triangle': return <path d={`M${x} ${y - 1.25 * r}L${x + 1.15 * r} ${y + r}L${x - 1.15 * r} ${y + r}Z`} {...p} />
    case 'tridown': return <path d={`M${x} ${y + 1.25 * r}L${x + 1.15 * r} ${y - r}L${x - 1.15 * r} ${y - r}Z`} {...p} />
    case 'hex': return <path d={`M${x - r} ${y - 0.6 * r}L${x} ${y - 1.2 * r}L${x + r} ${y - 0.6 * r}L${x + r} ${y + 0.6 * r}L${x} ${y + 1.2 * r}L${x - r} ${y + 0.6 * r}Z`} {...p} />
    case 'plus': return <path d={`M${x - 1.2 * r} ${y}H${x + 1.2 * r}M${x} ${y - 1.2 * r}V${y + 1.2 * r}`} stroke={fill} strokeWidth={2.2} fill="none" />
    case 'star': return <path d={`M${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => { const q = i % 2 ? 0.62 * r : 1.5 * r, t = Math.PI * i / 5; return `${(x + q * Math.sin(t)).toFixed(2)} ${(y - q * Math.cos(t)).toFixed(2)}` }).join('L')}Z`} {...p} />
    case 'pentagon': return <path d={`M${[0, 1, 2, 3, 4].map(i => { const t = 2 * Math.PI * i / 5; return `${(x + 1.3 * r * Math.sin(t)).toFixed(2)} ${(y - 1.3 * r * Math.cos(t)).toFixed(2)}` }).join('L')}Z`} {...p} />
    case 'bowtie': return <path d={`M${x - 1.25 * r} ${y - 1.05 * r}L${x + 1.25 * r} ${y + 1.05 * r}L${x + 1.25 * r} ${y - 1.05 * r}L${x - 1.25 * r} ${y + 1.05 * r}Z`} {...p} />
    case 'cross': return <path d={`M${x - r} ${y - r}L${x + r} ${y + r}M${x - r} ${y + r}L${x + r} ${y - r}`} stroke={fill} strokeWidth={2} fill="none" />
    default: return <circle cx={x} cy={y} r={r} {...p} />
  }
}

export default function EngChart({ data, xKey, yKey, hidden, height = 460, compact = false, guide, onGuide, selected, onPick, labelIds, dimBelow = true }) {
  const { theme } = useApp()
  const box = useRef(null)
  const W = useSize(box)
  const [hover, setHover] = useState(null)
  const drag = useRef(false)
  const ax = data.meta.axes
  const pad = compact ? { l: 46, r: 10, t: 10, b: 34 } : { l: 56, r: 16, t: 14, b: 42 }
  const H = height

  const pts = useMemo(() => data.materials.filter(m => m.props[xKey] && m.props[yKey] && !(hidden && hidden.has(m.family)) && lo(m.props[xKey]) > 0 && lo(m.props[yKey]) > 0)
    .map(m => ({ m, x0: L10(lo(m.props[xKey])), x1: L10(hi(m.props[xKey])), y0: L10(lo(m.props[yKey])), y1: L10(hi(m.props[yKey])), xm: L10(mid(m.props[xKey])), ym: L10(mid(m.props[yKey])) }))
    .sort((a, b) => (b.m.family === 'element') - (a.m.family === 'element')),   // pure elements are drawn first, so an alloy family is never hidden under an element cross
  [data, xKey, yKey, hidden])
  const dom = useMemo(() => {
    if (!pts.length) return { xa: 0, xb: 1, ya: 0, yb: 1 }
    let xa = Infinity, xb = -Infinity, ya = Infinity, yb = -Infinity
    pts.forEach(p => { xa = Math.min(xa, p.x0); xb = Math.max(xb, p.x1); ya = Math.min(ya, p.y0); yb = Math.max(yb, p.y1) })
    const px = Math.max(0.06, (xb - xa) * 0.05), py = Math.max(0.06, (yb - ya) * 0.06)
    return { xa: xa - px, xb: xb + px, ya: ya - py, yb: yb + py }
  }, [pts])
  const sx = v => pad.l + (v - dom.xa) / (dom.xb - dom.xa) * (W - pad.l - pad.r)
  const sy = v => H - pad.b - (v - dom.ya) / (dom.yb - dom.ya) * (H - pad.t - pad.b)
  const ink = theme === 'light' ? '#141d36' : '#e8ebf3', dim = theme === 'light' ? '#55627f' : '#9aa4c0', grid = theme === 'light' ? '#dfe6f5' : '#26304e'

  // guideline: log y = slope · log x + c ; M = 10^(ey · c) for an index y^ey / x^ex
  const g = guide && guide.slope != null ? guide : null
  const cDefault = useMemo(() => {
    if (!g || !pts.length) return 0
    const v = pts.map(p => p.ym - g.slope * p.xm).sort((a, b) => a - b)
    return v[Math.floor(v.length * 0.75)]
  }, [g?.slope, pts])
  const c = g ? (g.c ?? cDefault) : 0
  const state = useMemo(() => {     // per material: 'pass' | 'straddle' | 'below'
    if (!g) return null
    const M = Math.pow(10, g.e[yKey] * c), out = {}
    pts.forEach(p => { const v = evalIndex(p.m, g.e); out[p.m.id] = v.missing ? 'below' : v.lo >= M ? 'pass' : v.hi >= M ? 'straddle' : 'below' })
    return out
  }, [g, c, pts, yKey])
  const counts = state ? Object.values(state).reduce((a, s) => { a[s]++; return a }, { pass: 0, straddle: 0, below: 0 }) : null
  useEffect(() => { if (g && onGuide && g.c == null && pts.length) onGuide({ c: cDefault, counts: null }) }, [cDefault, g?.slope, pts.length])   // eslint-disable-line

  const families = FAMILIES.filter(f => pts.some(p => p.m.family === f.id))
  // pure elements span the whole chart: no envelope for them (it would cover every other family)
  const env = useMemo(() => families.filter(f => f.id !== 'element').map(f => {
    const corners = []
    pts.forEach(p => { if (p.m.family === f.id) corners.push([sx(p.x0), sy(p.y0)], [sx(p.x1), sy(p.y1)], [sx(p.x0), sy(p.y1)], [sx(p.x1), sy(p.y0)]) })
    const h = hull(corners)
    const top = h.reduce((a, q) => (q[1] < a[1] ? q : a), h[0] || [0, 0])
    return { f, h, top }
  }), [pts, W, H, dom, theme])   // eslint-disable-line

  const local = e => { const r = box.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const nearest = (px, py) => {
    let best = null, bd = 16 * 16
    for (const p of pts) { const d = (sx(p.xm) - px) ** 2 + (sy(p.ym) - py) ** 2; if (d < bd) { bd = d; best = p } }
    return best
  }
  const moveGuide = (px, py) => {
    const lx = dom.xa + (px - pad.l) / (W - pad.l - pad.r) * (dom.xb - dom.xa), ly = dom.ya + (H - pad.b - py) / (H - pad.t - pad.b) * (dom.yb - dom.ya)
    onGuide && onGuide({ c: ly - g.slope * lx })
  }
  const onMove = e => {
    const [px, py] = local(e)
    if (drag.current && g) { moveGuide(px, py); return }
    const n = nearest(px, py); setHover(n ? { p: n, px, py } : null)
  }
  const xt = ticks(dom.xa, dom.xb), yt = ticks(dom.ya, dom.yb)
  const axLabel = (k, room) => { const full = `${ax[k].label} (${ax[k].unit})`; return full.length * 6 > room ? `${ax[k].label.split(' (')[0]} (${ax[k].unit})` : full }   // drop the parenthesis of a long label when the axis is short
  const lineEnds = g ? (() => {   // clip the guideline to the plot box
    const cand = [[dom.xa, g.slope * dom.xa + c], [dom.xb, g.slope * dom.xb + c]]
    if (g.slope !== 0) cand.push([(dom.ya - c) / g.slope, dom.ya], [(dom.yb - c) / g.slope, dom.yb])
    const inb = cand.filter(([x, y]) => x >= dom.xa - 1e-9 && x <= dom.xb + 1e-9 && y >= dom.ya - 1e-9 && y <= dom.yb + 1e-9).sort((a, b) => a[0] - b[0])
    return inb.length >= 2 ? [inb[0], inb[inb.length - 1]] : null
  })() : null
  const labelSet = new Set(labelIds || [])
  const gLeft = pts.some(p => labelSet.has(p.m.id) && sx(p.xm) > W * 0.55)   // a labelled point sits near the right end of the line: put the line's label at its left end
  const shown = hover?.p
  const lit = p => !state || !dimBelow || state[p.m.id] !== 'below'

  return (
    <div ref={box} className="relative w-full select-none" style={{ height: H }}>
      <svg width={W} height={H} role="img" aria-label={`${ax[yKey].label} against ${ax[xKey].label}, logarithmic axes, ${pts.length} materials in ${families.length} families${counts ? `; ${counts.pass} pass above the index line` : ''}. The same values are listed in the table below.`}
        onMouseMove={onMove} onMouseLeave={() => { setHover(null); drag.current = false }} onMouseUp={() => { drag.current = false }}
        onClick={e => { const [px, py] = local(e); const n = nearest(px, py); if (n && onPick) onPick(n.m) }}
        onTouchStart={e => { const t = e.touches[0]; const r = box.current.getBoundingClientRect(); const n = nearest(t.clientX - r.left, t.clientY - r.top); setHover(n ? { p: n, px: t.clientX - r.left, py: t.clientY - r.top } : null) }}
        style={{ touchAction: 'pan-y', cursor: drag.current ? 'grabbing' : 'default' }}>
        {xt.map((t, i) => <g key={'x' + i}><line x1={sx(t.v)} x2={sx(t.v)} y1={pad.t} y2={H - pad.b} stroke={grid} strokeWidth={t.major ? 1 : 0.5} />
          {t.major && <text x={sx(t.v)} y={H - pad.b + 14} textAnchor="middle" fontSize="10.5" fill={dim}>{tickText(t.v)}</text>}</g>)}
        {yt.map((t, i) => <g key={'y' + i}><line x1={pad.l} x2={W - pad.r} y1={sy(t.v)} y2={sy(t.v)} stroke={grid} strokeWidth={t.major ? 1 : 0.5} />
          {t.major && <text x={pad.l - 6} y={sy(t.v) + 3.5} textAnchor="end" fontSize="10.5" fill={dim}>{tickText(t.v)}</text>}</g>)}
        <text x={(pad.l + W - pad.r) / 2} y={H - 6} textAnchor="middle" fontSize="11" fill={dim}>{axLabel(xKey, W - pad.l - pad.r)}</text>
        <text transform={`translate(13 ${(pad.t + H - pad.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize="11" fill={dim}>{axLabel(yKey, H - pad.t - pad.b)}</text>

        {env.map(({ f, h }) => h.length > 2 && (
          <path key={f.id} d={`M${h.map(q => q.map(v => v.toFixed(1)).join(' ')).join('L')}Z`} fill={famColor(f.id, theme)} fillOpacity={0.08}
            stroke={famColor(f.id, theme)} strokeOpacity={0.4} strokeWidth={1.2} strokeLinejoin="round" />))}

        {pts.map(p => {
          const col = famColor(p.m.family, theme), f = FAM[p.m.family]
          const x = sx(p.xm), y = sy(p.ym), rx = (sx(p.x1) - sx(p.x0)) / 2, ry = (sy(p.y0) - sy(p.y1)) / 2
          const on = lit(p), isSel = selected === p.m.id
          const litS = p.m.kind === 'literature'
          return (
            <g key={p.m.id} opacity={on ? 1 : 0.16}>
              {rx > 1.5 && ry > 1.5 ? <ellipse cx={(sx(p.x0) + sx(p.x1)) / 2} cy={(sy(p.y0) + sy(p.y1)) / 2} rx={rx} ry={ry} fill={col} fillOpacity={0.13} stroke={col} strokeOpacity={0.75} strokeWidth={1} />
                : rx > 1.5 ? <line x1={sx(p.x0)} x2={sx(p.x1)} y1={y} y2={y} stroke={col} strokeWidth={1.6} strokeLinecap="round" />
                : ry > 1.5 ? <line x1={x} x2={x} y1={sy(p.y0)} y2={sy(p.y1)} stroke={col} strokeWidth={1.6} strokeLinecap="round" /> : null}
              <Marker shape={f.shape} x={x} y={y} r={litS ? 2.4 : compact ? 2.8 : 3.4} fill={col} stroke={theme === 'light' ? '#ffffff' : '#0a0f1e'} hollow={litS} sw={0.8} />
              {state && state[p.m.id] === 'straddle' && <circle cx={x} cy={y} r={6} fill="none" stroke={ink} strokeOpacity={0.45} strokeDasharray="2 2" />}
              {isSel && <circle cx={x} cy={y} r={8.5} fill="none" stroke={ink} strokeWidth={2} />}
            </g>)
        })}

        {!compact && W >= 520 && env.map(({ f, top, h }) => h.length > 0 && (
          <text key={'l' + f.id} x={Math.min(W - pad.r - 4, Math.max(pad.l + 4, top[0]))} y={Math.max(pad.t + 10, top[1] - 8)} textAnchor="middle" fontSize="11" fontWeight="600"
            fill={ink} stroke={theme === 'light' ? '#ffffff' : '#121a30'} strokeWidth={3} paintOrder="stroke">{f.label}</text>))}
        {pts.filter(p => labelSet.has(p.m.id)).map(p => {
          const x = sx(p.xm), right = W - pad.r - x - 9, left = x - 11, full = p.m.name.length > 30 ? p.m.name.slice(0, 28) + '…' : p.m.name
          const flip = full.length * 6 > right && left > right               // the name would run off the right edge: write it to the left of the point
          const fit = Math.max(4, Math.floor((flip ? left : right) / 6)), name = full.length > fit ? full.slice(0, fit - 1) + '…' : full
          return <text key={'n' + p.m.id} x={x + (flip ? -9 : 9)} y={sy(p.ym) + (sy(p.ym) < pad.t + 22 ? 18 : -7)} textAnchor={flip ? 'end' : 'start'} fontSize="10.5" fontWeight="600" fill={ink} stroke={theme === 'light' ? '#ffffff' : '#121a30'} strokeWidth={3} paintOrder="stroke">{name}</text> })}

        {g && lineEnds && (
          <g>
            <line x1={sx(lineEnds[0][0])} y1={sy(lineEnds[0][1])} x2={sx(lineEnds[1][0])} y2={sy(lineEnds[1][1])} stroke={ink} strokeWidth={1.6} strokeDasharray="7 4" />
            <line x1={sx(lineEnds[0][0])} y1={sy(lineEnds[0][1])} x2={sx(lineEnds[1][0])} y2={sy(lineEnds[1][1])} stroke="transparent" strokeWidth={22}
              style={{ cursor: onGuide ? 'grab' : 'default' }} onMouseDown={e => { if (onGuide) { drag.current = true; e.preventDefault() } }}
              onTouchStart={() => { drag.current = !!onGuide }} onTouchMove={e => { if (!drag.current) return; const t = e.touches[0]; const r = box.current.getBoundingClientRect(); moveGuide(t.clientX - r.left, t.clientY - r.top) }} onTouchEnd={() => { drag.current = false }} />
            <text x={gLeft ? sx(lineEnds[0][0]) + 6 : sx(lineEnds[1][0]) - 6} y={gLeft ? sy(lineEnds[0][1]) - 6 : sy(lineEnds[1][1]) + (g.slope > 0 ? 14 : -6)} textAnchor={gLeft ? 'start' : 'end'} fontSize="10.5" fontWeight="600" fill={ink} stroke={theme === 'light' ? '#ffffff' : '#121a30'} strokeWidth={3} paintOrder="stroke">
              {indexText(g.e)} = {fmtNum(Math.pow(10, g.e[yKey] * c))}
            </text>
          </g>)}
      </svg>
      {g && onGuide && (
        <button type="button" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 pill" aria-label={`Index line ${indexText(g.e)}; arrow up or down to move it. ${counts ? `${counts.pass} materials pass above it.` : ''}`}
          onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); onGuide({ c: c + (e.key === 'ArrowUp' ? 0.03 : -0.03) }) } }}>index line: ↑ ↓ to move</button>)}
      {shown && !drag.current && <Tip p={shown} xKey={xKey} yKey={yKey} ax={ax} px={hover.px} py={hover.py} W={W} H={H} state={state?.[shown.m.id]} sources={data.meta.sources} />}
    </div>
  )
}

// CO2 / CED values: a dashed badge marks a value that rests on a supply-mix row (no single primary-production value in the source);
// with `both`, a primary-production value gets a plain badge too
export function LcaBadge({ p, both = false, title }) {
  if (!p?.lca || (!both && !isMix(p))) return null
  const mix = isMix(p)
  return <span className="badge" title={title || lcaText(p)} style={mix ? { background: 'color-mix(in srgb, #f97316 16%, transparent)', color: 'var(--text)', border: '1px dashed color-mix(in srgb, #f97316 80%, transparent)' } : { background: 'transparent', color: 'var(--dim)', border: '1px solid var(--border)' }}>{mix ? (p.mix_w >= 0.999 ? 'supply mix' : 'part supply mix') : 'primary'}</span>
}
export function BasisBadge({ basis, title }) {
  if (!basis) return null
  // "measured" and "estimate" are two of the six site-wide evidence grades and use that badge; the others are kinds of handbook value
  if (basis === 'measured' || basis === 'estimate') return <Ev k={basis} note={title}>{BASIS_LABEL[basis]}</Ev>
  return <span className="badge" title={title} style={{ background: `color-mix(in srgb, ${BASIS_COLOR[basis]} 20%, transparent)`, color: 'var(--text)', border: `1px solid color-mix(in srgb, ${BASIS_COLOR[basis]} 55%, transparent)` }}>{BASIS_LABEL[basis] || basis}</span>
}

function Tip({ p, xKey, yKey, ax, px, py, W, H, state, sources }) {
  const m = p.m, w = 290
  const left = Math.min(Math.max(4, px + 14), Math.max(4, W - w - 4)), top = py > H * 0.55 ? Math.max(4, py - 178) : py + 16
  return (
    <div className="hovercard text-[11.5px] leading-snug" style={{ left, top, width: Math.min(w, W - 8) }}>
      <div className="font-semibold text-[12.5px]">{m.name}</div>
      <div className="text-[var(--dim)]">{FAM[m.family].label}{m.cond?.length ? ` · ${m.cond.slice(0, 3).join(', ')}${m.cond.length > 3 ? ' …' : ''}` : ''}{m.kind === 'fracture record' ? ' · fracture-toughness record' : ''}</div>
      {[yKey, xKey].map(k => { const q = m.props[k]; return (
        <div key={k} className="mt-1.5">
          <div className="flex items-center gap-1.5 flex-wrap"><span className="text-[var(--dim)]">{ax[k].label.split(' (')[0]}</span><b className="mono">{fmtProp(q)}</b><span className="text-[var(--dim)]">{ax[k].unit}</span><BasisBadge basis={q.basis} /><LcaBadge p={q} both />{q.tier === 'base' && <span className="badge" style={{ border: '1px dashed color-mix(in srgb, #f59e0b 80%, transparent)', background: 'color-mix(in srgb, #f59e0b 14%, transparent)', color: 'var(--text)' }}>base metal only</span>}</div>
          <div className="text-[10.5px] text-[var(--dim)]">{sources[q.src]?.cite.split(',')[0]} · {q.loc.length > 90 ? q.loc.slice(0, 88) + '…' : q.loc}</div>
        </div>) })}
      {state && <div className="mt-1.5 text-[10.5px]">{state === 'pass' ? 'Passes: its whole range is above the line.' : state === 'straddle' ? 'Straddles the line: passes at the top of its range only.' : 'Below the line.'}</div>}
    </div>
  )
}

export function FamilyLegend({ data, hidden, setHidden, counts }) {
  const { theme } = useApp()
  const present = FAMILIES.filter(f => data.meta.families.some(x => x.id === f.id))
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Material families">
      {present.map(f => { const off = hidden.has(f.id); return (
        <button key={f.id} type="button" aria-pressed={!off} className="pill hover:border-[var(--border-strong)]" style={{ opacity: off ? 0.45 : 1 }}
          onClick={() => setHidden(h => { const n = new Set(h); n.has(f.id) ? n.delete(f.id) : n.add(f.id); return n })}>
          <svg width="12" height="12" aria-hidden="true"><Marker shape={f.shape} x={6} y={6} r={3.6} fill={famColor(f.id, theme)} stroke="none" /></svg>
          {f.label}<span className="mono text-[var(--dim)]">{counts ? counts[f.id] ?? 0 : data.meta.families.find(x => x.id === f.id)?.n}</span>
        </button>) })}
    </div>
  )
}
