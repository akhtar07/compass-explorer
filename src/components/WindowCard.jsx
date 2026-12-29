import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Scatter } from 'react-chartjs-2'
import { Chart as ChartJS, LinearScale, PointElement, LineElement, Tooltip, Legend } from 'chart.js'
import { Thermometer, AlertTriangle } from 'lucide-react'
import { useApp, useChartTheme, usePhaseGrid } from '../lib/app'
import { useSolubility, useWindows, pct } from './SolubilityPanel'
import { Ev } from './Evidence'
import { KIND, EDGE, PTYPE, SK, sideView, runAt, limitAt, intervals, age, phaseLines, conditions, firstLiquid, nearestCol, wtFrac, phaseRuns } from '../lib/windows'
import { alloFlag } from '../lib/thread'
import { FreezeBlock, useFreezing } from './Freezing'
ChartJS.register(LinearScale, PointElement, LineElement, Tooltip, Legend)

// Composition and heat-treatment window of one base-solute side of an assessed binary: what the classified solubility
// curve (solubility.json segA / segB) and the tie-line partners (windows.json) say at a chosen composition and
// temperature. Builder build_solubility.py; verifiers verify_solubility.py and verify_windows.py. The freezing block reads freezing.json (build_freezing.py, verify_freezing.py). Browser arithmetic:
// src/lib/windows.js, compared with the builder's reference cases through the hidden data-js / data-py spans.
const K0 = 273.15

// `ctl` ({ base, init: [c0, Ta] | undefined, onChange(c0, Ta) }): the design thread fixes the base and stores the setting in the brief.
export default function WindowCard({ pair, ctl }) {
  const { theme, elements, brief, route } = useApp()
  // the base asked for in the address (?base=), else the base of the design brief, else the first element
  const want = [ctl?.base, route.params?.base, brief?.base].find(b => b === pair.A || b === pair.B) || pair.A
  const sol = useSolubility(), win = useWindows()
  const grid = usePhaseGrid(pair.pair)
  const fz = useFreezing()
  const ct = useChartTheme()
  const [base, setBase] = useState(want)
  useEffect(() => { setBase(want) }, [pair.pair, want])   // eslint-disable-line
  const v = useMemo(() => sideView(sol, win, pair.pair, base), [sol, win, pair.pair, base])
  const [c0, setC0raw] = useState(null), [Ta, setTaraw] = useState(null)
  const tmr = useRef(0)
  const live = useRef({})   // what the chart plugin draws: read at draw time, since the chart keeps the plugin object it was mounted with
  const tell = (c, t) => { if (!ctl?.onChange) return; clearTimeout(tmr.current); tmr.current = setTimeout(() => ctl.onChange(+c.toFixed(5), +t.toFixed(1)), 300) }
  const setC0 = c => { setC0raw(c); tell(c, Ta) }, setTa = t => { setTaraw(t); tell(c0, t) }
  useEffect(() => () => clearTimeout(tmr.current), [])
  // start at the reference case of the builder: half the largest solvus composition, at the reference temperature
  useEffect(() => {
    if (!v) return
    const r = v.w.ref
    const top = Math.max(0, ...v.s.filter(x => x != null))
    setC0raw(ctl?.init?.[0] ?? r?.c_half ?? (top > 0 ? +(Math.min(top, 0.5) / 2).toFixed(4) : 0.05))
    setTaraw(Math.min(Math.max(ctl?.init?.[1] ?? v.w.Tref, v.T[0]), v.T[v.T.length - 1]))
  }, [v?.pair, v?.side])   // eslint-disable-line
  if (!sol || !win) return <div className="card p-4" id={ctl ? undefined : 'window-card'}><div className="skeleton h-40" /></div>
  if (!v || c0 == null || Ta == null) return null
  const sym = base, X = v.solute
  const run = runAt(v, Ta)
  const iv = run ? intervals(v, run[0], run[1], c0) : []
  const st = age(v, c0, Ta)
  const L = limitAt(v, Ta)
  const cmaxAxis = Math.min(1, Math.max(0.02, ...v.s.filter(x => x != null).map(x => x * 1.15), c0 * 1.2))
  const Msol = elements[X]?.MAGPIE_AtomicWeight, Mb = elements[sym]?.MAGPIE_AtomicWeight
  const wt = wtFrac(c0, Msol, Mb)
  const xB = v.side === 'A' ? c0 : 1 - c0
  const col = grid ? nearestCol(grid, xB) : null
  const Tliq = grid ? firstLiquid(grid, col) : null
  const cur = iv.find(a => a[0] <= Ta + 1e-9 && Ta <= a[1] + 1e-9)
  const top = iv[iv.length - 1]
  const conds = conditions(v.w)
  const allo = alloFlag(win, base, X)
  const tK = t => `${t.toFixed(0)} K (${(t - K0).toFixed(0)} °C)`
  const partnerTxt = (p, ty) => (p ? `${p}${ty && PTYPE[ty] ? ` (${PTYPE[ty]})` : ''}` : 'no partner read')

  // chart: the boundary of the base's terminal phase, one colour per kind; the partner composition as a thin line
  const datasets = []
  v.seg.forEach(([i0, i1, ph, k, pt]) => {
    if (!SK.includes(k)) return
    const pts = []; for (let i = i0; i <= i1; i++) pts.push({ x: v.s[i] * 100, y: v.T[i], ph, k, pt })
    datasets.push({ label: KIND[k].label, data: pts, showLine: true, borderColor: KIND[k].color, backgroundColor: KIND[k].color, pointRadius: pts.length < 3 ? 2.5 : 0, borderWidth: 2.4, borderDash: k === 'u' ? [3, 3] : k === 't' ? [7, 3] : k === 'g' ? [2, 2] : [] })
  })
  phaseRuns(v.ph).forEach(([i0, i1]) => {
    const cs = []; for (let i = i0; i <= i1; i++) if (v.kd[i] === 'c') cs.push(i)
    if (cs.length) datasets.push({ label: KIND.c.label, data: [{ x: cmaxAxis * 100, y: v.T[cs[0]], k: 'c', ph: v.ph[cs[0]] }, { x: cmaxAxis * 100, y: v.T[cs[cs.length - 1]], k: 'c', ph: v.ph[cs[0]] }], showLine: true, borderColor: KIND.c.color, backgroundColor: KIND.c.color, pointRadius: 2.5, borderWidth: 5 })
  })
  live.current = { c0, Ta, iv, ink: ct.ink }
  const marks = {
    id: 'marks', afterDatasetsDraw(chart) {
      const { ctx, chartArea: a, scales: { x: sx, y: sy } } = chart
      const { c0, Ta, iv, ink } = live.current
      chart.canvas.dataset.mark = `${c0},${Ta}`; chart.canvas.dataset.bars = iv.map(([lo, hi]) => `${lo.toFixed(1)}-${hi.toFixed(1)}`).join(' ')
      ctx.save(); ctx.strokeStyle = ink; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.1; ctx.globalAlpha = 0.75
      const px = sx.getPixelForValue(c0 * 100), py = sy.getPixelForValue(Ta)
      if (px >= a.left && px <= a.right) { ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke() }
      if (py >= a.top && py <= a.bottom) { ctx.beginPath(); ctx.moveTo(a.left, py); ctx.lineTo(a.right, py); ctx.stroke() }
      ctx.setLineDash([]); ctx.globalAlpha = 1
      iv.forEach(([lo, hi]) => { if (px < a.left || px > a.right) return; ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(px, sy.getPixelForValue(lo)); ctx.lineTo(px, sy.getPixelForValue(hi)); ctx.stroke() })
      ctx.restore()
    },
  }
  const options = {
    maintainAspectRatio: false, animation: false, interaction: { mode: 'nearest', intersect: false },
    scales: {
      x: { type: 'linear', min: 0, max: +(cmaxAxis * 100).toPrecision(3), title: { display: true, text: `at.% ${X} in ${sym}`, color: ct.dim }, grid: { color: ct.grid }, ticks: { color: ct.dim } },
      y: { title: { display: true, text: 'T (K)', color: ct.dim }, grid: { color: ct.grid }, ticks: { color: ct.dim } },
    },
    plugins: {
      legend: { labels: { color: ct.dim, boxWidth: 14, filter: (i, d) => d.datasets.findIndex(x => x.label === i.text) === i.datasetIndex } },
      tooltip: { callbacks: { label: c => (c.raw.k === 'c' ? `${c.raw.ph}: continuous solid solution at ${c.raw.y.toFixed(0)} K` : `${c.raw.ph} ${KIND[c.raw.k].label}: ${c.raw.x.toFixed(2)} at.% ${X} at ${c.raw.y.toFixed(0)} K${c.raw.pt && c.raw.k !== 'l' ? `, against ${c.raw.pt}` : ''}`) } },
    },
  }
  // one sentence on the state at (c0, Ta)
  let stateTxt
  if (st.state === 'two phase') stateTxt = <>Two phases in equilibrium: <b>{st.phase}</b> with {pct(st.s)} at.% {X} and <b>{partnerTxt(st.partner, st.ptype)}</b> at {pct(st.xp)} at.% {X}. Supersaturation of the alloy over the {KIND[st.kind].label}: <b className="mono">{pct(c0 - st.s)} at.%</b>; equilibrium fraction of {st.partner}: <b className="mono">{(st.f * 100).toFixed(1)} %</b> of the atoms (lever rule).</>
  else if (st.state === 'single phase') stateTxt = st.kind === 'c' ? <>Single phase: <b>{st.phase}</b> is a continuous solid solution at this temperature, so no second phase forms at any composition.</> : <>Single phase <b>{st.phase}</b>: the alloy holds less {X} than the limit of {pct(st.s)} at.% ({KIND[st.kind].label}{st.partner && st.kind !== 'l' ? ` against ${st.partner}` : ''}).</>
  else if (st.state === 'beyond the first two-phase field') stateTxt = <>Beyond the first two-phase field: the alloy holds more {X} than the partner phase {st.partner} ({pct(st.xp)} at.%). Read the phase diagram above for the fields further in.</>
  else if (st.state === 'beyond the single-phase field') stateTxt = <>Beyond the {st.phase} field ({pct(st.s)} at.%, a grid coordinate: the boundary is not resolved here). Read the phase diagram above.</>
  else if (st.state === 'no solid terminal phase') stateTxt = <>The {sym} end is molten at this temperature.</>
  else if (st.state === 'unresolved') stateTxt = <>Single-phase at every composition, but the structure changes along it and the grid resolves no two-phase field; the {st.phase} range cannot be read here.</>
  else stateTxt = <>Outside the temperature range of the grid.</>
  const narrow = a => a[1] - a[0] < 36
  return (
    <div className="card p-4 flex flex-col gap-3" id={ctl ? undefined : 'window-card'} data-testid="window-card" data-solute={X} style={{ scrollMarginTop: 90 }}>
      <div className="flex flex-wrap items-center gap-2">
        <Thermometer size={14} className="text-[var(--accent)]" />
        <div className="text-sm font-semibold">Composition and heat-treatment window{ctl ? `: ${X} in ${sym}` : ''}</div>
        <Ev k="assessed" note={`Equilibrium grid of ${pair.tdb || 'the assessment'}${pair.year ? ` (${pair.year})` : ''}.`} />
        {!ctl && brief?.base && (brief.base === pair.A || brief.base === pair.B) && <span className="text-[11px] text-[var(--dim)]">in your brief: {brief.base} is the base</span>}
        {!ctl && <div className="seg ml-auto text-[11.5px]" role="group" aria-label="Base metal of the window">
          {[pair.A, pair.B].map(e => <button key={e} className={base === e ? 'on' : ''} aria-pressed={base === e} onClick={() => setBase(e)}>{e} as base</button>)}
        </div>}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="flex flex-col gap-2 min-w-0">
          <div style={{ height: 300 }}><Scatter key={theme + base} data={{ datasets }} options={options} plugins={[marks]} /></div>
          <label className="text-[11.5px] flex flex-wrap items-center gap-2"><span className="text-[var(--dim)] w-24">Composition</span>
            <input type="range" min="0" max={cmaxAxis} step={cmaxAxis / 400} value={c0} onChange={e => setC0(+e.target.value)} className="flex-1 min-w-[120px]" aria-label={`Composition, atomic fraction of ${X}`} />
            <span className="mono whitespace-nowrap" data-testid="win-c0">{pct(c0)} at.% {X}{wt != null ? ` (${pct(wt)} wt.%)` : ''}</span></label>
          <label className="text-[11.5px] flex flex-wrap items-center gap-2"><span className="text-[var(--dim)] w-24">Temperature</span>
            <input type="range" min={v.T[0]} max={v.T[v.T.length - 1]} step="1" value={Ta} onChange={e => setTa(+e.target.value)} className="flex-1 min-w-[120px]" aria-label="Holding or ageing temperature in kelvin" />
            <span className="mono whitespace-nowrap">{tK(Ta)}</span></label>
        </div>
        <div className="flex flex-col gap-2.5 text-[12px] leading-relaxed min-w-0">
          <div data-testid="win-state"><div className="text-[11px] font-semibold mb-0.5">At {tK(Ta)}</div>{stateTxt}</div>
          <div data-testid="win-interval"><div className="text-[11px] font-semibold mb-0.5">Single-phase {run ? run[2] : sym} at {pct(c0)} at.% {X}</div>
            {!run ? <span className="text-[var(--dim)]">no solid {sym}-rich phase at this temperature.</span> : iv.length === 0 ? <span>Never, within the {run[2]} range of {sym} ({v.T[run[0]].toFixed(0)}–{v.T[run[1]].toFixed(0)} K): this composition cannot be taken fully into solution in that phase.</span> :
              iv.map((a, i) => (
                <div key={i}>{tK(a[0])} to {tK(a[1])}: <b className="mono">{(a[1] - a[0]).toFixed(0)} K</b> wide, from the {EDGE[a[2]] || a[2]} to the {EDGE[a[3]] || a[3]}
                  {SK.includes(a[2]) && a[2] !== 'l' && a[3] === 'l' && <>: a <b>solution-treatment window</b>{narrow(a) && <span className="text-amber-500"> (narrow: under two grid steps, 36 K)</span>}</>}.</div>))}
            {Tliq != null && <div className="text-[var(--dim)]">First liquid in the grid at the nearest grid column ({pct(v.side === 'A' ? grid.x[col] : 1 - grid.x[col])} at.% {X}): {tK(Tliq)} (isotherm step 17.8 K){top && top[3] === 'm' && Tliq > top[1] + 18 ? `; above ${top[1].toFixed(0)} K the ${sym} end is molten and the solid field continues from the ${X} side (see the diagram)` : ''}.</div>}
          </div>
          <FreezeBlock fz={fz} pair={pair.pair} base={sym} solute={X} c0={c0} />
          <div><div className="text-[11px] font-semibold mb-0.5">Terminal phases of {sym} with {X}</div>
            {phaseLines(v.w, pct, X).map((t, i) => <div key={i} className="text-[11.5px]">{t}.</div>)}</div>
          {conds && <div data-testid="win-conds"><div className="text-[11px] font-semibold mb-0.5">What the diagram shows for precipitation from solid solution (reference temperature {v.w.Tref.toFixed(0)} K = half the melting point of {sym})</div>
            {[['a second solid bounds the solid solution (a solvus)', conds[0], conds[0] ? `against ${partnerTxt(v.w.ref.partner, v.w.ref.ptype)}` : `the boundary there is: ${KIND[v.w.ref.kind]?.label}`],
              ['the solubility falls on cooling', conds[1], conds[1] ? `from ${pct(v.w.ref.cmax[0])} at.% at ${v.w.ref.cmax[1].toFixed(0)} K to ${pct(v.w.ref.s)} at.% at ${v.w.Tref.toFixed(0)} K` : ''],
              ['a single-phase interval exists above the solvus and below the first liquid', conds[2], conds[2] ? `${v.w.ref.win[0].toFixed(0)}–${v.w.ref.win[1].toFixed(0)} K at ${pct(v.w.ref.c_half)} at.% (half the maximum of this solvus branch)` : ''],
            ].map(([t, ok, d]) => <div key={t} className="text-[11.5px]"><span style={{ color: ok ? '#22c55e' : 'var(--dim)' }}>{ok ? '●' : '○'}</span> {t}{d ? `: ${d}` : ''}</div>)}
            {allo && <div className="text-[11.5px] text-amber-500" role="note" data-testid="win-allo"><AlertTriangle size={11} className="inline -mt-0.5" /> Caveat: the second phase ({allo.partner}) is an allotrope of {X} itself and {allo.ph} runs continuously from {sym} to {X}. This boundary is the {X} transformation, not a precipitation solvus of a {sym}-rich alloy: the drop above is not a supersaturation available for ageing.</div>}
            <div className="text-[11px] text-[var(--dim)]">These three are necessary, not sufficient: hardening needs fine, usually metastable, precipitates, which no equilibrium diagram contains.</div>
          </div>}
        </div>
      </div>
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        Equilibrium of the binary assessment only ({pair.tdb || 'database'}{pair.year ? `, ${pair.year}` : ''}): no kinetics, no metastable phases, no third element. Phase names are the database's. Compositions are tie-line ends read on a grid of 17.8 K and 0.67 at.%, interpolated linearly between isotherms; a maximum at an invariant is a lower bound. Kinds of boundary: {Object.entries(KIND).filter(([k]) => SK.includes(k) || k === 'c').map(([k, d]) => `${d.label} = ${d.text}`).join('; ')}. The green bar on the chart is the single-phase interval at the chosen composition.
      </div>
      <div className="hidden">{(win.check || []).filter(c => c.pair === pair.pair).map((c, i) => {
        const cv = sideView(sol, win, c.pair, c.pair.split('-')[c.side === 'A' ? 0 : 1]); const r = runAt(cv, c.Ta)
        const js = { iv: intervals(cv, r[0], r[1], c.c0).map(a => [+a[0].toFixed(3), +a[1].toFixed(3), a[2], a[3]]), ...(a => ({ state: a.state, s: a.s == null ? null : +a.s.toFixed(6), f: a.f == null ? null : +a.f.toFixed(6), partner: a.partner ?? null, phase: a.phase ?? null }))(age(cv, c.c0, c.Ta)), Tliq: grid ? firstLiquid(grid, c.col) : undefined }
        return <span key={i} data-wcheck={`${c.pair}:${c.side}`} data-ready={grid ? '1' : '0'} data-js={JSON.stringify(js)} data-py={JSON.stringify({ iv: c.iv, state: c.state, s: c.s, f: c.f, partner: c.partner, phase: c.phase, Tliq: c.Tliq })} />
      })}</div>
    </div>
  )
}
