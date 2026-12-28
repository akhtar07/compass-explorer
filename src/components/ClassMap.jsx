import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Scatter } from 'react-chartjs-2'
import { Chart as ChartJS, LinearScale, PointElement, Tooltip, Legend } from 'chart.js'
import { ScatterChart, Crosshair, X, Link2, Check } from 'lucide-react'
import { CLASSES, CLASS_COLOR, CLASS_LABEL, viridis } from '../lib/util'
import { useApp, useChartTheme, shareUrl } from '../lib/app'
import { PredSet } from './Evidence'
ChartJS.register(LinearScale, PointElement, Tooltip, Legend)

export const D_SHORT = {
  D1: 'dominant-level offset', D2: 'weighted level offset', D3: 'mean orbital energy', D4: 'valence similarity',
  D5: 'Harrison coupling', D6: 'bond stabilization', D7: 'size mismatch', D8: 'electronegativity diff.',
  D9: 'legacy |ICOHP| mean', D10: 'legacy |ICOHP| difference', D11: 'legacy ICOBI mean', D12: 'legacy ICOBI difference', D13: 'group distance',
}
const DOPTS = Object.keys(D_SHORT)
const PRIORITY = ['intermetallic', 'immiscible', 'partial', 'isomorphous']
const dlabel = d => `${d} · ${D_SHORT[d]}`

export default function ClassMap({ pairs, dft }) {
  const { openPair, theme, route, navigate } = useApp()
  const ct = useChartTheme()
  // the view is its own address: #/map?x=D2&y=D7&c=stable&hl=Ti
  const P = route.params
  const okD = (d, def) => (DOPTS.includes(d) ? d : def)
  const [xD, setXD] = useState(() => okD(P.x, 'D2'))
  const [yD, setYD] = useState(() => okD(P.y, 'D7'))
  const [colorBy, setColorBy] = useState(P.c === 'stable' ? 'stable' : 'class') // 'class' | 'stable'
  const [hl, setHl] = useState(P.hl || '')
  const [hidden, setHidden] = useState(() => new Set())
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => navigate('map', { x: xD === 'D2' ? '' : xD, y: yD === 'D7' ? '' : yD, c: colorBy === 'stable' ? 'stable' : '', hl: hl.trim() }, true), 250)
    return () => clearTimeout(id)
  }, [xD, yD, colorBy, hl, navigate])
  const copyLink = () => navigator.clipboard?.writeText(shareUrl()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })

  // hover card (HTML, replaces the canvas tooltip): labels, out-of-fold probabilities, diagram thumbnail
  const [tip, setTip] = useState(null)
  const external = useCallback(({ chart, tooltip }) => {
    if (!tooltip || tooltip.opacity === 0) { setTip(t => (t ? null : t)); return }
    const raw = tooltip.dataPoints?.[0]?.raw
    if (!raw?.pair) return
    setTip(t => (t && t.raw === raw ? t : { raw, x: tooltip.caretX, y: tooltip.caretY, w: chart.width, h: chart.height }))
  }, [])

  const maxStable = useMemo(() =>
    Math.max(1, ...pairs.map(p => dft?.[p.pair]?.n_stable || 0)), [pairs, dft])

  const needle = hl.trim().toLowerCase()
  const isHl = p => needle && p.pair.toLowerCase().includes(needle)

  const { datasets, shown, total, nHl } = useMemo(() => {
    let total = 0, shown = 0, nHl = 0
    const radius = (pts, base) => pts.map(d => d.hl ? base + 5 : (needle ? Math.max(2, base - 1) : base))
    const alpha = (pts, col) => pts.map(d => col + (d.hl ? 'ff' : needle ? '55' : 'cc'))
    if (colorBy === 'stable') {
      const data = []
      pairs.forEach(p => {
        const x = p.D[xD], y = p.D[yD]; if (x == null || y == null) return
        total++; shown++
        const n = dft?.[p.pair]?.n_stable || 0
        const h = isHl(p); if (h) nHl++
        data.push({ x, y, label: p.pair, pair: p, n, hl: h })
      })
      return { total, shown, nHl, datasets: [{
        label: 'DFT-stable compounds', data,
        backgroundColor: data.map(d => viridis(d.n / maxStable)),
        borderColor: data.map(d => d.hl ? ct.ink : 'transparent'), borderWidth: 1.5,
        pointRadius: radius(data, 4), pointHoverRadius: 8,
      }] }
    }
    const byClass = Object.fromEntries(CLASSES.map(c => [c, []]))
    pairs.forEach(p => {
      const x = p.D[xD], y = p.D[yD]; if (x == null || y == null) return
      total++
      const dom = PRIORITY.find(c => p.truth.includes(c)) || 'isomorphous'
      if (hidden.has(dom)) return
      shown++
      const h = isHl(p); if (h) nHl++
      byClass[dom].push({ x, y, label: p.pair, pair: p, hl: h })
    })
    return { total, shown, nHl, datasets: CLASSES.map(c => ({
      label: CLASS_LABEL[c], data: byClass[c], cls: c,
      backgroundColor: alpha(byClass[c], CLASS_COLOR[c]),
      borderColor: byClass[c].map(d => d.hl ? ct.ink : 'transparent'), borderWidth: 1.5,
      pointRadius: radius(byClass[c], 4), pointHoverRadius: 8,
    })) }
  }, [pairs, xD, yD, colorBy, dft, maxStable, needle, hidden, ct])

  const toggleClass = c => setHidden(prev => { const n = new Set(prev); n.has(c) ? n.delete(c) : n.add(c); return n })

  const options = useMemo(() => ({
    maintainAspectRatio: false, animation: { duration: 250 },
    onClick: (evt, els, chart) => {
      if (!els.length) return
      const e = els[0]; const raw = chart.data.datasets[e.datasetIndex].data[e.index]
      if (raw?.pair) openPair(raw.pair.pair)
    },
    onHover: (evt, els) => { if (evt.native) evt.native.target.style.cursor = els.length ? 'pointer' : 'default' },
    scales: {
      x: { title: { display: true, text: dlabel(xD), color: ct.dim, font: { family: ct.font } }, grid: { color: ct.grid }, ticks: { color: ct.dim, font: { family: ct.font } }, border: { color: ct.grid } },
      y: { title: { display: true, text: dlabel(yD), color: ct.dim, font: { family: ct.font } }, grid: { color: ct.grid }, ticks: { color: ct.dim, font: { family: ct.font } }, border: { color: ct.grid } },
    },
    plugins: {
      legend: { display: false },
      tooltip: { enabled: false, external },
    },
  }), [xD, yD, ct, openPair, external])

  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><ScatterChart size={13} className="text-[var(--accent)]" /> Classification map · descriptor space</div>
        <div className="flex items-end gap-3 flex-wrap">
          <Sel label="X axis" value={xD} onChange={setXD} />
          <Sel label="Y axis" value={yD} onChange={setYD} />
          <div className="flex flex-col gap-1">
            <label className="text-xs text-[var(--dim)]">Colour by</label>
            <div className="seg">
              <button className={colorBy === 'class' ? 'on' : ''} onClick={() => setColorBy('class')}>CALPHAD label</button>
              <button className={colorBy === 'stable' ? 'on' : ''} onClick={() => setColorBy('stable')}>DFT-stable count</button>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-[var(--dim)] flex items-center gap-1"><Crosshair size={11} /> Highlight systems containing</label>
            <div className="relative">
              <input className="inp w-44 pr-7" value={hl} onChange={e => setHl(e.target.value)} placeholder="e.g. Ti, Al-, -Ni" />
              {hl && <button onClick={() => setHl('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--dim)] hover:text-[var(--text)]"><X size={13} /></button>}
            </div>
          </div>
          <button onClick={copyLink} className="pill hover:border-[var(--border-strong)] mb-1" title="Copy a link to this exact view (axes, colouring, highlight)">{copied ? <Check size={12} /> : <Link2 size={12} />} {copied ? 'Copied' : 'Link'}</button>
          <div className="text-xs text-[var(--dim)] ml-auto max-w-sm leading-relaxed">
            {colorBy === 'class'
              ? 'Coloured by dominant CALPHAD label (inter > immis > partial > iso). Click a legend entry to hide a class; click any point for its full page.'
              : <>Viridis scale: dark = 0, bright = <span className="mono">{maxStable}</span> DFT-stable compounds. Click any point for its full page.</>}
          </div>
        </div>
        {colorBy === 'class' && (
          <div className="flex flex-wrap items-center gap-2">
            {CLASSES.map(c => {
              const off = hidden.has(c); const n = datasets.find(d => d.cls === c)?.data.length ?? 0
              return (
                <button key={c} onClick={() => toggleClass(c)} className="facet" style={off ? { opacity: .45, textDecoration: 'line-through' } : { borderColor: CLASS_COLOR[c] + '88', color: CLASS_COLOR[c] }}>
                  <span className="w-2 h-2 rounded-full" style={{ background: CLASS_COLOR[c] }} /> {CLASS_LABEL[c]} <span className="mono opacity-70">{off ? '' : n}</span>
                </button>
              )
            })}
            {hidden.size > 0 && <button className="text-xs link" onClick={() => setHidden(new Set())}>show all</button>}
          </div>
        )}
        <div className="text-[11px] text-[var(--dim)]">
          <span className="mono">{shown}</span> of <span className="mono">{total}</span> systems plotted with both descriptors
          {needle && <> · <span className="mono">{nHl}</span> highlighted for “{hl.trim()}”</>}
          {total < pairs.length && <> · <span className="mono">{pairs.length - total}</span> lack a value (Am systems have no descriptors; legacy D9–D12 need LOBSTER data for both elements)</>}
        </div>
      </div>
      <div className="card glow p-2 sm:p-4" style={{ height: 'min(560px, 78vh)', minHeight: 360 }}>
        <div className="relative w-full h-full" onMouseLeave={() => setTip(null)}>
          <Scatter key={theme + colorBy} data={{ datasets }} options={options} aria-label={`Scatter of ${shown} systems: ${dlabel(xD)} against ${dlabel(yD)}`} role="img" />
          {tip && <HoverCard tip={tip} xD={xD} yD={yD} n={dft?.[tip.raw.pair.pair]?.n_stable} />}
        </div>
      </div>
    </div>
  )
}

function Sel({ label, value, onChange }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-[var(--dim)]">{label}</label>
      <select className="sel" value={value} onChange={e => onChange(e.target.value)}>
        {DOPTS.map(d => <option key={d} value={d}>{dlabel(d)}</option>)}
      </select>
    </div>
  )
}

function HoverCard({ tip, xD, yD, n }) {
  const p = tip.raw.pair
  const W = 250
  const left = tip.x > tip.w / 2 ? Math.max(0, tip.x - W - 14) : Math.min(tip.w - W, tip.x + 14)
  const top = Math.max(0, Math.min(tip.h - 250, tip.y - 60))
  return (
    <div className="hovercard" style={{ left, top, width: W }} aria-hidden="true">
      <div className="flex gap-2.5">
        <img src={`./phase/${p.phase_img}`} alt="" className="w-[62px] h-[62px] object-contain bg-white rounded shrink-0" />
        <div className="min-w-0">
          <div className="font-bold text-[14px] leading-tight">{p.A}–{p.B}</div>
          <div className="flex flex-wrap gap-1 mt-1">
            {p.truth.length ? p.truth.map(c => <span key={c} className="badge" style={{ background: CLASS_COLOR[c] + '26', color: 'var(--text)' }}><span className="w-1.5 h-1.5 rounded-full" style={{ background: CLASS_COLOR[c] }} />{CLASS_LABEL[c]}</span>)
              : <span className="text-[10.5px] text-[var(--dim)]">no label</span>}
          </div>
          <div className="mono text-[10.5px] text-[var(--dim)] mt-1">{xD} {tip.raw.x.toFixed(3)} · {yD} {tip.raw.y.toFixed(3)}</div>
        </div>
      </div>
      {p.prob ? (
        <div className="mt-2">
          {p.conformal && <div className="mb-1"><PredSet set={p.conformal} oof compact /></div>}
          <div className="text-[10px] text-[var(--dim)] mb-1">out-of-fold probability (MAGPIE + hull) · bold = CALPHAD label</div>
          {CLASSES.map(c => (
            <div key={c} className="flex items-center gap-1.5 text-[10.5px] leading-[1.5]">
              <span className="w-[74px] shrink-0 truncate" style={{ fontWeight: p.truth.includes(c) ? 600 : 400 }}>{CLASS_LABEL[c].split(' ')[0]}</span>
              <span className="flex-1 h-1.5 rounded-full bg-[var(--cell)] overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${p.prob[c] * 100}%`, background: CLASS_COLOR[c] }} /></span>
              <span className="mono w-7 text-right">{p.prob[c].toFixed(2)}</span>
            </div>
          ))}
        </div>
      ) : <div className="text-[10.5px] text-[var(--dim)] mt-2">outside the learning set: no prediction</div>}
      <div className="text-[10.5px] text-[var(--dim)] mt-1.5">{n != null ? `${n} DFT-stable compound${n === 1 ? '' : 's'} · ` : ''}click the point to open</div>
    </div>
  )
}
