import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Telescope, Download, X as XIcon, Plus, AlertTriangle } from 'lucide-react'
import { useApp, useChartTheme, useUnassessed } from '../lib/app'
import { CLASS_COLOR, CLASS_LABEL, viridis } from '../lib/util'
import { Ev, PredSet } from './Evidence'
import { PH_COLOR } from './AlloySpace'
import { fmtUSD, fmtINR, sig2 } from '../lib/cost'
import { CLASSES, STEP_CHOICES, BUDGET_MS, makeCtx, runExplore, screen, pareto, edgeExplain, measuredCols, phaseGroup, ternaryFrac, evalFrac, vecClass, countGrid } from '../lib/explore'

// Composition explorer (F7): every number on this page is computed by src/lib/explore.js from served files, or read from
// explore.json (scripts/build_explore.py, checked with the browser arithmetic by scripts/verify_explore.py). Nothing is typed here.

const useL = n => useApp().useLazy(n)
// d = 'sig2': a price, shown at two significant figures like every other price of the site
const nf = (v, d = 2) => (v == null || Number.isNaN(v) ? '–' : d === 'sig2' ? sig2(v).toLocaleString('en-US', { maximumSignificantDigits: 2 }) : v.toFixed(d))
const pc = (v, d = 0) => (v == null || Number.isNaN(v) ? '–' : `${(100 * v).toFixed(d)} %`)
const ci = t => `${(100 * t[0]).toFixed(0)} % (${(100 * t[1]).toFixed(0)} to ${(100 * t[2]).toFixed(0)})`
const ci2 = t => `${t[0].toFixed(2)} (${t[1].toFixed(2)} to ${t[2].toFixed(2)})`
// quantities of a grid point: key in explore.js, short and long label, unit, decimals, evidence grade
const QTY = [
  { k: 'Omega', s: 'Ω', l: 'Ω = T_m ΔS_mix / |ΔH_mix|', d: 2, ev: 'rule' },
  { k: 'delta', s: 'δ', l: 'δ, atomic size mismatch', u: '%', d: 2, ev: 'rule' },
  { k: 'VEC', s: 'VEC', l: 'valence electron concentration', d: 2, ev: 'rule' },
  { k: 'dH', s: 'ΔH', l: 'ΔH_mix (Miedema)', u: 'kJ/mol', d: 1, ev: 'estimate' },
  { k: 'rho', s: 'ρ', l: 'density, rule of mixtures', u: 'g/cm³', d: 2, ev: 'estimate' },
  { k: 'Tm', s: 'T_m', l: 'melting point, rule of mixtures', u: 'K', d: 0, ev: 'estimate' },
  { k: 'co2', s: 'CO₂', l: 'CO₂ of the constituents, primary production', u: 'kg/kg', d: 1, ev: 'estimate' },
  { k: 'co2all', s: 'CO₂*', l: 'CO₂ of the constituents, supply-mix values included', u: 'kg/kg', d: 1, ev: 'estimate' },
  { k: 'cost', s: 'cost', l: 'raw-material cost, element prices only', u: 'USD/kg', d: 'sig2', ev: 'estimate' },
  { k: 'wInter', s: 'w_IM', l: 'pair weight on intermetallic edges', d: 2 },
  { k: 'wImm', s: 'w_gap', l: 'pair weight on immiscible edges', d: 2 },
  { k: 'wIso', s: 'w_iso', l: 'pair weight on isomorphous edges', d: 2 },
  { k: 'wPred', s: 'w_pred', l: 'pair weight on predicted (unassessed) edges', d: 2 },
  { k: 'dist', s: 'dist', l: 'distance to the nearest measured alloy', d: 2 },
]
const Q = Object.fromEntries(QTY.map(q => [q.k, q]))
const LV = 90            // percentile of the measured solid-solution-only compositions used as the reference mark (a level served in explore.json)
const CAP_LINES = 1500   // most lines drawn per group in the parallel-coordinates plot
const GRP = { fcc: ['FCC', 'FCC'], bcc: ['BCC', 'BCC'], fb: ['FB', 'FCC + BCC'], im: ['IM', 'compound reported'], other: ['O', 'other'], mixed: ['O', 'differs between reports'], nr: ['NR', 'no phase reported'] }
const grpColor = g => PH_COLOR[GRP[g][0]]

function useWidth(max) {
  const ref = useRef(null), [w, setW] = useState(max)
  useEffect(() => {
    const el = ref.current; if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.min(max, Math.floor(e.contentRect.width)))))
    ro.observe(el); return () => ro.disconnect()
  }, [max])
  return [ref, w]
}
function Canvas({ w, h, draw, deps, onMove, onLeave, onClick, label }) {
  const cv = useRef(null)
  useEffect(() => {
    const c = cv.current; if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = w * dpr; c.height = h * dpr
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); draw(g)
  }, [w, h, ...deps])   // eslint-disable-line
  const at = e => { const r = cv.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  return <canvas ref={cv} role="img" aria-label={label} style={{ width: w, height: h, display: 'block' }} onMouseMove={onMove && (e => onMove(...at(e)))} onMouseLeave={onLeave} onClick={onClick && (e => onClick(...at(e)))} />
}
const marker = (g, grp, x, y, r, ring) => {
  g.beginPath()
  if (grp === 'fcc') g.arc(x, y, r, 0, 7)
  else if (grp === 'bcc') g.rect(x - r, y - r, 2 * r, 2 * r)
  else if (grp === 'fb') { g.moveTo(x, y - r * 1.3); g.lineTo(x + r * 1.3, y); g.lineTo(x, y + r * 1.3); g.lineTo(x - r * 1.3, y); g.closePath() }
  else if (grp === 'im') { g.moveTo(x, y - r * 1.3); g.lineTo(x + r * 1.2, y + r); g.lineTo(x - r * 1.2, y + r); g.closePath() }
  else { g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r) }
  if (grp === 'other' || grp === 'mixed' || grp === 'nr') { g.strokeStyle = grpColor(grp); g.lineWidth = 2; g.stroke(); return }
  g.fillStyle = grpColor(grp); g.fill(); g.strokeStyle = ring; g.lineWidth = 1.5; g.stroke()
}
function PhaseLegend() {
  return <span className="inline-flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[var(--dim)]">measured alloys:
    {[['fcc', '●'], ['bcc', '■'], ['fb', '◆'], ['im', '▲'], ['mixed', '✕']].map(([g, m]) => <span key={g}><span style={{ color: grpColor(g) }}>{m}</span> {g === 'mixed' ? 'other, or differs between reports' : GRP[g][1]}</span>)}</span>
}

export default function Explore({ els0 }) {
  const { elements, pairIndex, navigate, theme, route } = useApp()
  const noWorker = route.params.nw === '1'   // #/design?v=explore&nw=1 runs the enumeration on the page itself (timing tests)
  const M = useL('multi'), X = useL('explore'), MP = useL('mpea'), AR = useL('alloyrecs'), UN = useUnassessed(), C = useL('cost')
  const ct = useChartTheme()
  const init = () => { const e = (els0 || []).filter(s => elements[s]?.has_data); return e.length >= 3 && e.length <= 6 ? [...new Set(e)].sort() : ['Co', 'Cr', 'Fe', 'Mn', 'Ni'] }
  const [els, setEls] = useState(init)
  useEffect(() => { setEls(init()) }, [(els0 || []).join(',')])   // eslint-disable-line
  const [bnd, setBnd] = useState({})          // { el: [lo, hi] } at.%, where the user changed them
  const [step, setStep] = useState(5)
  const [scr, setScr] = useState({ yz: true, vec: 'any', ranges: {} })
  const [mixIn, setMixIn] = useState(false)   // CO2: supply-mix values are left out unless asked for
  const [res, setRes] = useState(null)
  const [sort, setSort] = useState(['dist', 1])   // nearest to a measured alloy first
  const [all, setAll] = useState(false)
  const [sel, setSel] = useState(null)
  const ready = M && X && MP && AR && UN && C
  const syms = useMemo(() => (M ? Object.keys(M.el).filter(s => elements[s]?.has_data).sort() : []), [M, elements])
  const ctx = useMemo(() => (ready ? makeCtx({ multi: M, explore: X, pairIndex, unassessed: UN, mpea: MP, alloyrecs: AR, cost: C }, els) : null), [ready, els.join(',')])   // eslint-disable-line
  const hiDef = ctx ? 100 * ctx.dilute : 50
  const lo = els.map(e => bnd[e]?.[0] ?? step), hi = els.map(e => bnd[e]?.[1] ?? hiDef)
  const co2k = mixIn ? 'co2all' : 'co2'

  // one enumeration per change of the grid, in a Web Worker; without one (or if it fails) in this thread
  const wk = useRef(null), job = useRef(0)
  useEffect(() => () => wk.current?.terminate(), [])
  useEffect(() => {
    if (!ctx) return
    const id = ++job.current, opts = { step, lo, hi }
    const done = (r, where) => { if (id === job.current) { setRes({ ...r, where, key: els.join('-') }); setSel(null) } }
    const local = () => done(runExplore(ctx, opts, () => performance.now()), 'page')
    if (noWorker) { local(); return }
    try {
      if (!wk.current) wk.current = new Worker(new URL('../lib/explore.worker.js', import.meta.url), { type: 'module' })
      const t0 = performance.now()
      wk.current.onmessage = e => { if (e.data.id !== id) return; if (e.data.err) local(); else done({ ...e.data.r, total: performance.now() - t0 }, 'worker') }
      wk.current.onerror = () => { wk.current = null; local() }
      wk.current.postMessage({ id, ctx, opts })
    } catch { local() }
  }, [ctx, step, lo.join(','), hi.join(',')])   // eslint-disable-line

  const ok = res && ctx && res.key === ctx.E.join('-')
  const S = useMemo(() => (ok ? screen(ctx, res.cols, res.N, scr) : null), [ok, res, scr])   // eslint-disable-line
  const passIdx = useMemo(() => { if (!S) return []; const o = []; for (let q = 0; q < res.N; q++) if (S.st[q] === 0) o.push(q); return o }, [S])   // eslint-disable-line
  const meas = useMemo(() => (ok ? { cols: measuredCols(ctx), grp: ctx.meas.map(m => phaseGroup(m.ph)) } : null), [ok, ctx])   // eslint-disable-line
  const rows = useMemo(() => {
    if (!S) return []
    let idx = all ? Array.from({ length: res.N }, (_, q) => q) : passIdx.slice()
    const c = res.cols[sort[0]], d = sort[1]
    return idx.sort((a, b) => (Number.isNaN(c[a]) ? 1 : Number.isNaN(c[b]) ? -1 : d * (c[a] - c[b])) || a - b)
  }, [S, passIdx, sort, all])   // eslint-disable-line
  const cur = sel != null && ok && sel < res.N ? sel : rows[0]
  const fracOf = q => Array.from({ length: ctx.n }, (_, i) => res.units[q * ctx.n + i] / res.tot)
  const compTxt = c => ctx.E.map((e, i) => (c[i] > 0 ? `${e}${+(100 * c[i]).toFixed(1)}` : '')).filter(Boolean).join(' ')
  const formula = c => ctx.E.map((e, i) => (c[i] > 0 ? `${e}${+(100 * c[i]).toFixed(2)}` : '')).join('')

  if (!ready) return <div className="card p-4"><div className="skeleton h-40" /></div>
  const yz = ctx.yz, guo = ctx.guo, H = X.hits, q90 = X.edge_ref.ss_only[X.edge_ref.levels.indexOf(LV)]
  const setB = (e, k, v) => setBnd(b => { const c = [b[e]?.[0] ?? null, b[e]?.[1] ?? null]; c[k] = v === '' || Number.isNaN(+v) ? null : Math.max(0, Math.min(100, +v)); return { ...b, [e]: c } })
  const setRange = (k, i, v) => setScr(s => { const r = [...(s.ranges[k] || [null, null])]; r[i] = v === '' || Number.isNaN(+v) ? null : +v; return { ...s, ranges: { ...s.ranges, [k]: r } } })
  const nWanted = countGrid(step, lo, hi)
  const exportCSV = () => {
    const ks = QTY.map(q => q.k)
    const head = ['composition_at_pct', 'status', ...ks.map(k => (k === 'cost' ? 'raw_material_cost_usd_per_kg_estimate' : k)), 'raw_material_cost_inr_per_kg_estimate', 'co2_mass_share_on_supply_mix', 'nearest_measured', 'nearest_measured_phase']
    const lines = rows.map(q => { const m = ctx.meas[res.cols.near[q]]; return [compTxt(fracOf(q)), S.st[q] === 0 ? 'pass' : S.st[q], ...ks.map(k => (Number.isNaN(res.cols[k][q]) ? '' : k === 'cost' ? sig2(res.cols[k][q]) : +res.cols[k][q].toPrecision(6))), Number.isNaN(res.cols.cost[q]) ? '' : sig2(res.cols.cost[q] * ctx.fx), +res.cols.mixw[q].toFixed(4), m ? compTxt(m.c) : '', m ? Object.keys(m.ph).join(' | ') : ''].map(v => `"${v}"`).join(',') })
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `explore_${ctx.E.join('')}_${res.step}.csv`; a.click()
  }
  const TCOLS = ['Omega', 'delta', 'VEC', 'dH', 'rho', 'Tm', co2k, 'cost', 'wInter', 'wPred', 'dist']
  const noPrice = ctx.E.filter((e, i) => Number.isNaN(ctx.price[i]))   // elements of this set without a price in the source
  const costNote = `${C.meta.label[0].toUpperCase()}${C.meta.label.slice(1)}. Sum of mass fraction × element price; iron at the steel scrap price.`
  const stages = S && [['not dilute', res.N - S.counts[1]], scr.yz && [`${yz.name}`, res.N - S.counts[1] - S.counts[2] - S.counts[3]], scr.vec !== 'any' && ['VEC band', res.N - S.counts[1] - S.counts[2] - S.counts[3] - S.counts[4]], ['your ranges', S.counts[0]]].filter(Boolean)

  return (
    <div className="flex flex-col gap-4" data-testid="explore">
      {/* ------------------------------------------------ grid */}
      <div className="card p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Telescope size={14} className="text-[var(--accent)]" />
          <div className="text-sm font-semibold">Explore compositions</div>
          <span className="text-[11px] text-[var(--dim)]">3 to 6 elements, every composition on a grid, screened in your browser</span>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {els.map(e => (
            <div key={e} className="pill !rounded-lg !items-end !gap-2 !py-1.5">
              <span className="mono font-semibold text-[12.5px]">{e}</span>
              <label className="flex flex-col text-[9.5px] text-[var(--dim)]">min<input aria-label={`${e} minimum at.%`} type="number" min="0" max="100" step={step} placeholder={String(step)} value={bnd[e]?.[0] ?? ''} onChange={v => setB(e, 0, v.target.value)} className="w-12 bg-transparent mono text-[11.5px] text-[var(--text)] border-b border-[var(--border)]" /></label>
              <label className="flex flex-col text-[9.5px] text-[var(--dim)]">max<input aria-label={`${e} maximum at.%`} type="number" min="0" max="100" step={step} placeholder={String(hiDef)} value={bnd[e]?.[1] ?? ''} onChange={v => setB(e, 1, v.target.value)} className="w-12 bg-transparent mono text-[11.5px] text-[var(--text)] border-b border-[var(--border)]" /></label>
              {els.length > 3 && <button aria-label={`remove ${e}`} onClick={() => setEls(els.filter(x => x !== e))}><XIcon size={11} /></button>}
            </div>))}
          {els.length < 6 && <span className="inline-flex items-center gap-1"><select className="sel !py-1 text-[12px]" aria-label="add an element" value="" onChange={e => e.target.value && setEls([...els, e.target.value].sort())}><option value="">+ element</option>{syms.filter(s => !els.includes(s)).map(s => <option key={s}>{s}</option>)}</select><Plus size={12} className="text-[var(--dim)]" /></span>}
          <label className="text-[11.5px] text-[var(--dim)] flex items-center gap-1">step <select className="sel !py-1 text-[12px]" data-testid="explore-step" value={step} onChange={e => setStep(+e.target.value)}>{STEP_CHOICES.map(s => <option key={s} value={s}>{s} at.%</option>)}</select></label>
        </div>
        <div className="text-[12px]" aria-live="polite">
          {!ok ? <span className="text-[var(--dim)]">computing {nWanted.toLocaleString()} compositions…</span> : <>
            <b data-testid="explore-n">{res.N.toLocaleString()}</b> compositions at <span data-testid="explore-step-used">{res.step}</span> at.% steps (min and max in at.% per element; empty = {step} to {hiDef}), computed in <span className="mono" data-testid="explore-ms" data-total={res.total != null ? res.total.toFixed(0) : ''} data-perpoint={res.perPoint ?? ''}>{res.ms.toFixed(0)}</span> ms {res.where === 'worker' ? 'in a background worker' : 'on this page'}.
            {res.N === 0 && <b> No composition fits these bounds.</b>}</>}
        </div>
        {ok && res.why && <div className="text-[12px] flex gap-2 items-start" data-testid="explore-notice" style={{ color: 'var(--warn,#d97706)' }}><AlertTriangle size={14} className="mt-0.5 shrink-0" /><span>
          The {res.asked} at.% grid was not computed: {res.why === 'size' ? 'it has more points than this page keeps in memory' : `on this device it would take longer than about ${(BUDGET_MS / 1000).toFixed(0)} s`}. The {res.step} at.% grid is shown instead. Narrow the bounds or drop an element to get the finer step.</span></div>}
      </div>

      {ok && res.N > 0 && <>
      {/* ------------------------------------------------ screens */}
      <div className="card p-4 flex flex-col gap-3" data-testid="explore-screens">
        <div className="flex flex-wrap items-center gap-2"><div className="text-sm font-semibold">Screens</div>
          <span className="text-[12px]"><b data-testid="explore-pass">{S.counts[0].toLocaleString()}</b> of {res.N.toLocaleString()} pass</span>
          <span className="text-[11px] text-[var(--dim)]">{stages.map(([l, n]) => `${l}: ${n.toLocaleString()} left`).join(' → ')}</span></div>
        <div className="grid gap-x-6 gap-y-2 lg:grid-cols-2 text-[12px]">
          <div className="flex flex-col gap-2">
            <div><Ev k="rule" note={`On the measured rows served here it calls ${ci(H.rows.recall)} of the solid-solution rows a solid solution, and ${ci(H.rows.precision)} of the rows it passes are solid solutions.`} /> <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={scr.yz} onChange={e => setScr({ ...scr, yz: e.target.checked })} /> <b>{yz.name}</b>: {yz.text}</label>
              <div className="text-[10.5px] text-[var(--dim)]">{yz.cite}</div></div>
            <div><Ev k="rule" note={`Names the reported structure of ${ci(H.rows.guo.accuracy)} of ${H.rows.guo.n} solid-solution rows served here.`} /> <label className="inline-flex items-center gap-1.5 flex-wrap"><b>VEC band</b>
              <select className="sel !py-0.5 text-[11.5px]" data-testid="explore-vec" value={scr.vec} onChange={e => setScr({ ...scr, vec: e.target.value })}>
                <option value="any">any</option><option value="fcc">FCC (VEC ≥ {guo.fcc_min})</option><option value="bcc">BCC (VEC &lt; {guo.bcc_max})</option><option value="mixed">FCC + BCC (in between)</option></select></label>
              <div className="text-[10.5px] text-[var(--dim)]">{guo.name}: {guo.text}. {guo.cite}</div></div>
            <div><Ev k="rule" /> <b>Dilute guard</b>: compositions with more than {pc(ctx.dilute)} of one element are not screened ({S.counts[1].toLocaleString()} here); the rules were scored on multi-principal-element alloys.</div>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" data-testid="explore-mix" checked={mixIn} onChange={e => { setMixIn(e.target.checked); setScr(s => { const r = { ...s.ranges }; delete r.co2; delete r.co2all; return { ...s, ranges: r } }) }} /> CO₂: include supply-mix values (flagged; not comparable with primary production)</label>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-[11.5px]" style={{ minWidth: 330 }}>
            <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal">quantity</th><th className="text-right font-normal">min</th><th className="text-right font-normal">max</th><th className="text-right font-normal pl-2">on this grid</th></tr></thead>
            <tbody>{QTY.filter(q => q.k !== (mixIn ? 'co2' : 'co2all')).map(q => {
              const c = res.cols[q.k]; let a = Infinity, b = -Infinity, na = 0
              for (let i = 0; i < res.N; i++) { const v = c[i]; if (Number.isNaN(v)) na++; else { if (v < a) a = v; if (v > b) b = v } }
              return <tr key={q.k} className="border-t border-[var(--border)]"><td className="py-0.5 pr-1" title={q.l}>{q.ev === 'estimate' && <Ev k="estimate" className="mr-1" />}{q.l}{q.u ? ` (${q.u})` : ''}</td>
                {[0, 1].map(i => <td key={i} className="text-right"><input aria-label={`${q.l} ${i ? 'maximum' : 'minimum'}`} data-testid={`rng-${q.k}-${i}`} type="number" step="any" value={scr.ranges[q.k]?.[i] ?? ''} onChange={e => setRange(q.k, i, e.target.value)} className="w-14 bg-transparent mono text-right border-b border-[var(--border)]" /></td>)}
                <td className="text-right mono pl-2 text-[var(--dim)] whitespace-nowrap">{a === Infinity ? 'not assessable' : `${nf(a, q.d)} to ${nf(b, q.d)}`}{na > 0 && a !== Infinity ? ` · ${na.toLocaleString()} n/a` : ''}</td></tr>
            })}</tbody></table></div>
        </div>
        <div className="text-[10.5px] text-[var(--dim)] leading-relaxed">A composition with no value for a quantity that has a range set is counted as not assessable ({S.counts[5].toLocaleString()} here), not as a pass. CO₂: {X.meta.sources.co2}. A composition that contains an element with only a supply-mix value has no primary-production CO₂. Density: {X.meta.formulas.rho}. Pair weights: {X.meta.formulas.edge}. The edge weights are offered as ranges for you to set; they are not part of the default screen. <span data-testid="explore-cost-note">Cost <Ev k="estimate" note={costNote} />: {costNote} {noPrice.length ? `No price in source for ${noPrice.join(', ')}: a composition that contains ${noPrice.length > 1 ? 'one of them' : 'it'} has no cost value (a lower bound is not a value) and is not ranked. ` : ''}Rupees at {C.meta.fx.mean} INR per USD. {C.meta.note}</span></div>
      </div>

      {/* ------------------------------------------------ list */}
      <div className="card p-4 flex flex-col gap-2" data-testid="explore-list">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-sm font-semibold">{all ? 'All compositions' : 'Compositions that pass'}</div>
          <div className="seg text-[11px]"><button className={!all ? 'on' : ''} onClick={() => setAll(false)}>passes</button><button className={all ? 'on' : ''} onClick={() => setAll(true)}>all</button></div>
          <span className="text-[11px] text-[var(--dim)]">click a column to sort, a row to explain it below</span>
          <button className="pill ml-auto" onClick={exportCSV}><Download size={12} /> CSV ({rows.length.toLocaleString()})</button>
        </div>
        <div className="overflow-auto max-h-[420px]"><table className="w-full text-[11.5px]" style={{ minWidth: 980 }}>
          <thead className="text-[var(--dim)] sticky top-0 bg-[var(--panel)]"><tr><th className="text-left font-normal">composition (at.%)</th>
            {TCOLS.map(k => <th key={k} className="text-right font-normal"><button title={`${Q[k].l}${Q[k].u ? ` (${Q[k].u})` : ''}`} data-sort={k} className={sort[0] === k ? 'font-semibold text-[var(--text)]' : ''} onClick={() => setSort([k, sort[0] === k ? -sort[1] : (['Omega', 'Tm', 'wIso'].includes(k) ? -1 : 1)])}>{k === 'cost' ? 'cost /kg' : Q[k].s}{sort[0] === k ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button>{k === 'cost' && <Ev k="estimate" className="ml-1" note={`${costNote} ${C.meta.note}`} />}</th>)}
            <th className="text-left font-normal pl-2">nearest measured</th><th /></tr></thead>
          <tbody>{rows.slice(0, 200).map(q => {
            const c = fracOf(q), m = ctx.meas[res.cols.near[q]], g = m && phaseGroup(m.ph), vc = vecClass(guo, res.cols.VEC[q])
            return <tr key={q} data-row={compTxt(c)} data-status={S.st[q]} onClick={() => setSel(q)} className={`border-t border-[var(--border)] cursor-pointer ${q === cur ? 'bg-[color-mix(in_srgb,var(--accent)_14%,transparent)]' : 'hover:bg-[var(--panel2)]'}`}>
              <td className="py-1 mono pr-2 whitespace-nowrap">{compTxt(c)}{S.st[q] !== 0 && <span className="text-[10px] text-[var(--dim)]"> · {['', 'dilute: not screened', 'rule not computable', 'fails the rule', 'outside the VEC band', 'not assessable', 'outside a range'][S.st[q]]}</span>}</td>
              {TCOLS.map(k => { const v = res.cols[k][q]; return <td key={k} className="py-1 mono text-right whitespace-nowrap pl-2" data-col={k}>{k === 'cost' ? (Number.isNaN(v) ? <span className="text-[var(--dim)]" data-cost="none" title={`No price in source for ${noPrice.filter(e => c[ctx.E.indexOf(e)] > 0).join(', ')}: no cost value`}>no price</span> : `${fmtUSD(v)} · ${fmtINR(v * ctx.fx)}`) : nf(v, Q[k].d)}{k === 'VEC' && vc ? <span className="text-[10px] text-[var(--dim)]"> {vc === 'mixed' ? 'F+B' : vc.toUpperCase()}</span> : null}
                {k === 'co2all' && res.cols.mixw[q] > 0 ? <span title={`${pc(res.cols.mixw[q])} of the mass rests on supply-mix values`} style={{ color: '#f97316' }}> mix</span> : null}
                {k === 'wInter' && v > q90 + 1e-9 ? <span title={`Above the intermetallic edge weight of ${LV} % of the measured solid-solution-only compositions (${nf(q90)})`} style={{ color: CLASS_COLOR.intermetallic }}> ▲</span> : null}</td> })}
              <td className="py-1 pl-2 whitespace-nowrap">{m ? <><span style={{ color: grpColor(g) }}>●</span> {GRP[g][1]} <span className="text-[var(--dim)] mono text-[10.5px]">{compTxt(m.c)}</span></> : <span className="text-[var(--dim)]">none in this element set</span>}</td>
              <td className="py-1"><button className="pill !py-0 text-[10.5px]" onClick={e => { e.stopPropagation(); navigate('design', formula(c)) }}>designer</button></td></tr>
          })}</tbody></table></div>
        <div className="text-[10.5px] text-[var(--dim)] leading-relaxed">{rows.length > 200 ? `First 200 of ${rows.length.toLocaleString()} shown; the CSV has all. ` : ''}▲ marks an intermetallic edge weight above that of {LV} % of the {X.edge_ref.n_ss_only} measured solid-solution-only compositions ({nf(q90)}): a reason to read the edges below, not a verdict. Nearest measured: the closest published alloy made only of these elements ({ctx.nMeas} distinct compositions), with the phase its sources report; dist is half the summed |Δc| (0 = that alloy itself, 1 = no element in common). <b>designer</b> opens the composition in the multicomponent designer.</div>
      </div>

      {cur != null && <EdgeCard ctx={ctx} c={fracOf(cur)} txt={compTxt(fracOf(cur))} X={X} UN={UN} w={res.cols.wInter[cur]} />}
      <ParCoords ctx={ctx} res={res} S={S} cur={cur} ct={ct} co2k={co2k} />
      <ParetoCard ctx={ctx} res={res} passIdx={passIdx} meas={meas} ct={ct} co2k={co2k} setSel={setSel} compTxt={compTxt} fracOf={fracOf} cur={cur} />
      <TernaryCard ctx={ctx} ct={ct} dark={theme !== 'light'} cur={cur != null ? fracOf(cur) : null} co2k={co2k} compTxt={compTxt} />
      </>}
      <RulesCard X={X} M={M} ctx={ctx} />
    </div>
  )
}

// ---------------------------------------------------------------- binary-edge explanation
function EdgeCard({ ctx, c, txt, X, UN, w }) {
  const ex = edgeExplain(ctx, c), ER = X.edge_ref
  let above = null; ER.levels.forEach((l, i) => { if (w > ER.ss_only[i] + 1e-9) above = l })
  const order = [3, 2, 1, 0]
  return (
    <div className="card p-4 flex flex-col gap-2" data-testid="explore-edges">
      <div className="flex flex-wrap items-center gap-2"><div className="text-sm font-semibold">Which binary edges carry the risk</div><span className="mono text-[12px]" data-testid="edges-comp">{txt}</span></div>
      <div className="text-[12px] leading-relaxed">Each pair of elements gets the weight c<sub>i</sub>c<sub>j</sub>, as a share of all pairs. A class weight adds the shares of the edges whose binary diagram carries that label. An edge can carry several labels, so the four weights overlap and do not add up to 100 %.
        {ex.pred > 0 && <> {pc(ex.pred)} of the pair weight sits on unassessed edges: they enter with the model probability of each class and are marked.</>}{ex.none > 0 && <> {pc(ex.none)} sits on edges with no label and no prediction and is in no class.</>}</div>
      <div className="grid gap-3 md:grid-cols-2">{order.map(k => {
        const list = ex.by(k), top = list.slice(0, 2), share = top.reduce((s, e) => s + e.contrib[k], 0) / (ex.tot[k] || 1)
        return <div key={k} data-class={CLASSES[k]}>
          <div className="flex items-center gap-2 text-[12px]"><span className="w-2.5 h-2.5 rounded-full" style={{ background: CLASS_COLOR[CLASSES[k]] }} /><b>{CLASS_LABEL[CLASSES[k]]}</b><span className="mono" data-testid={`w-${CLASSES[k]}`}>{pc(ex.tot[k])}</span> of the pair weight</div>
          <div className="h-2 rounded-sm bg-[var(--panel2)] overflow-hidden flex gap-[2px] my-1" title={list.map(e => `${e.k}: ${pc(e.contrib[k], 1)}`).join('\n')}>{list.map(e => <span key={e.k} style={{ width: `${100 * e.contrib[k]}%`, background: CLASS_COLOR[CLASSES[k]], opacity: e.kind === 'pred' ? 0.55 : 1 }} />)}</div>
          {list.length === 0 ? <div className="text-[11px] text-[var(--dim)]">no edge of this class</div> : <>
            {top.length > 0 && ex.tot[k] > 0 && <div className="text-[11.5px]">{top.map(e => e.k).join(' and ')} carr{top.length > 1 ? 'y' : 'ies'} {pc(share)} of this weight.</div>}
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] mt-0.5">{list.map(e => <span key={e.k} className="inline-flex items-center gap-1 whitespace-nowrap"><span className="mono">{e.k} {pc(e.contrib[k], 1)}</span>
              {e.kind === 'pred' && <><PredSet set={e.set} alpha={UN.meta.alpha} compact /><span className="text-[10px] text-[var(--dim)]">p = {nf(e.s[k])}</span></>}</span>)}</div></>}
        </div> })}</div>
      <div className="text-[11.5px] leading-relaxed" data-testid="edges-ref">Intermetallic weight {pc(w)}: {above == null ? `not above the lowest decile (${pc(ER.ss_only[0])}) of the measured solid-solution-only compositions` : `above the ${above}th percentile of the ${ER.n_ss_only} measured solid-solution-only compositions`} (their quartiles: {pc(ER.ss_only[1])}, {pc(ER.ss_only[2])}, {pc(ER.ss_only[3])}; compositions reported with a compound: {pc(ER.compound[1])}, {pc(ER.compound[2])}, {pc(ER.compound[3])}). The two groups overlap widely: read the list for <i>which</i> pairs to check, not for a verdict.</div>
    </div>
  )
}

// ---------------------------------------------------------------- parallel coordinates
function ParCoords({ ctx, res, S, cur, ct, co2k }) {
  const keys = ['Omega', 'delta', 'VEC', 'dH', 'rho', 'Tm', co2k, 'cost', 'wInter', 'dist'].filter(k => { const c = res.cols[k]; for (let i = 0; i < res.N; i++) if (!Number.isNaN(c[i])) return true; return false })
  const [ref, w0] = useWidth(1100), w = Math.max(w0, 560), h = 250, pad = [34, 26, 30, 26]
  const ext = useMemo(() => Object.fromEntries(keys.map(k => { let a = Infinity, b = -Infinity; const c = res.cols[k]; for (let i = 0; i < res.N; i++) { const v = c[i]; if (!Number.isNaN(v)) { if (v < a) a = v; if (v > b) b = v } } return [k, b > a ? [a, b] : [a - 0.5, a + 0.5]] })), [res, keys.join()])   // eslint-disable-line
  const draw = g => {
    const x = i => pad[3] + i * (w - pad[1] - pad[3]) / (keys.length - 1), y = (k, v) => h - pad[2] - (v - ext[k][0]) / (ext[k][1] - ext[k][0]) * (h - pad[0] - pad[2])
    const line = q => { let on = false; g.beginPath(); keys.forEach((k, i) => { const v = res.cols[k][q]; if (Number.isNaN(v)) { on = false; return } on ? g.lineTo(x(i), y(k, v)) : g.moveTo(x(i), y(k, v)); on = true }); g.stroke() }
    const sample = (idx, cap) => { const st = Math.max(1, Math.ceil(idx.length / cap)); return idx.filter((_, i) => i % st === 0) }
    const fail = [], pass = []; for (let q = 0; q < res.N; q++) (S.st[q] === 0 ? pass : fail).push(q)
    g.lineWidth = 1; g.strokeStyle = ct.faint; g.globalAlpha = 0.14; sample(fail, CAP_LINES).forEach(line)
    g.strokeStyle = ct.accent; g.globalAlpha = Math.max(0.12, Math.min(0.6, 60 / (pass.length + 1))); sample(pass, CAP_LINES).forEach(line)
    g.globalAlpha = 1
    g.font = `10px ${ct.font}`; g.textAlign = 'center'
    keys.forEach((k, i) => {
      g.strokeStyle = ct.dim; g.lineWidth = 1; g.beginPath(); g.moveTo(x(i), pad[0]); g.lineTo(x(i), h - pad[2]); g.stroke()
      g.fillStyle = ct.ink; g.font = `600 11px ${ct.font}`; g.fillText(Q[k].s, x(i), 12)
      g.fillStyle = ct.dim; g.font = `10px ${ct.font}`; g.fillText(nf(ext[k][1], Q[k].d), x(i), 26); g.fillText(nf(ext[k][0], Q[k].d), x(i), h - pad[2] + 13)
      if (Q[k].u) g.fillText(Q[k].u, x(i), h - 4)
    })
    if (cur != null) { g.strokeStyle = ct.ink; g.lineWidth = 2.5; line(cur); g.strokeStyle = '#f59e0b'; g.lineWidth = 1.5; line(cur) }
  }
  return (
    <div className="card p-4 flex flex-col gap-2" data-testid="explore-parcoords">
      <div className="flex flex-wrap items-center gap-2"><div className="text-sm font-semibold">Parallel coordinates</div>
        <span className="text-[11px] text-[var(--dim)]"><span style={{ color: ct.accent }}>▬</span> passes · <span style={{ color: ct.faint }}>▬</span> screened out · <span style={{ color: '#f59e0b' }}>▬</span> the selected composition</span></div>
      <div ref={ref} className="overflow-x-auto"><Canvas w={w} h={h} draw={draw} deps={[res, S, cur, ct, keys.join()]} label={`Parallel coordinates of ${res.N} compositions over ${keys.map(k => Q[k].l).join(', ')}`} /></div>
      <div className="text-[10.5px] text-[var(--dim)]">One line per composition, one vertical axis per quantity, each scaled from its smallest (bottom) to its largest (top) value on this grid. On large grids an evenly spaced sample of lines is drawn (at most {CAP_LINES.toLocaleString()} passes); the list and the CSV hold every composition.</div>
    </div>
  )
}

// ---------------------------------------------------------------- Pareto view
function ParetoCard({ ctx, res, passIdx, meas, ct, co2k, setSel, compTxt, fracOf, cur }) {
  const opts = QTY.filter(q => q.k !== (co2k === 'co2' ? 'co2all' : 'co2'))
  const [ax, setAx] = useState(['rho', 'Omega']), [dir, setDir] = useState([-1, 1])
  const xk = ax[0] === 'co2' || ax[0] === 'co2all' ? co2k : ax[0], yk = ax[1] === 'co2' || ax[1] === 'co2all' ? co2k : ax[1]
  const xs = res.cols[xk], ys = res.cols[yk]
  const front = useMemo(() => pareto(xs, ys, dir[0], dir[1], passIdx).sort((a, b) => xs[a] - xs[b]), [xs, ys, dir, passIdx])
  const [ref, w] = useWidth(640), h = Math.round(Math.min(420, w * 0.72)), pad = [12, 14, 38, 52]
  const [hov, setHov] = useState(null)
  const ext = useMemo(() => { const e = [Infinity, -Infinity, Infinity, -Infinity]; const add = (x, y) => { if (Number.isNaN(x) || Number.isNaN(y)) return; e[0] = Math.min(e[0], x); e[1] = Math.max(e[1], x); e[2] = Math.min(e[2], y); e[3] = Math.max(e[3], y) }
    passIdx.forEach(q => add(xs[q], ys[q])); if (meas?.cols) for (let a = 0; a < ctx.nMeas; a++) add(meas.cols[xk][a], meas.cols[yk][a])
    if (e[0] === e[1]) { e[0] -= 0.5; e[1] += 0.5 } if (e[2] === e[3]) { e[2] -= 0.5; e[3] += 0.5 }
    const mx = 0.04 * (e[1] - e[0]), my = 0.05 * (e[3] - e[2]); return [e[0] - mx, e[1] + mx, e[2] - my, e[3] + my] }, [xs, ys, passIdx, meas])   // eslint-disable-line
  const PX = v => pad[3] + (v - ext[0]) / (ext[1] - ext[0]) * (w - pad[1] - pad[3]), PY = v => h - pad[2] - (v - ext[2]) / (ext[3] - ext[2]) * (h - pad[0] - pad[2])
  const has = passIdx.some(q => !Number.isNaN(xs[q]) && !Number.isNaN(ys[q]))
  const draw = g => {
    g.font = `10px ${ct.font}`; g.fillStyle = ct.dim; g.strokeStyle = ct.grid; g.lineWidth = 1
    for (let i = 0; i <= 4; i++) { const xv = ext[0] + i * (ext[1] - ext[0]) / 4, yv = ext[2] + i * (ext[3] - ext[2]) / 4
      g.beginPath(); g.moveTo(PX(xv), pad[0]); g.lineTo(PX(xv), h - pad[2]); g.moveTo(pad[3], PY(yv)); g.lineTo(w - pad[1], PY(yv)); g.stroke()
      g.textAlign = 'center'; g.fillText(nf(xv, Q[xk].d), PX(xv), h - pad[2] + 13); g.textAlign = 'right'; g.fillText(nf(yv, Q[yk].d), pad[3] - 5, PY(yv) + 3) }
    g.textAlign = 'center'; g.fillStyle = ct.ink; g.fillText(`${Q[xk].l}${Q[xk].u ? ` (${Q[xk].u})` : ''}`, (pad[3] + w - pad[1]) / 2, h - 6)
    g.save(); g.translate(11, (pad[0] + h - pad[2]) / 2); g.rotate(-Math.PI / 2); g.fillText(`${Q[yk].s}${Q[yk].u ? ` (${Q[yk].u})` : ''}`, 0, 0); g.restore()
    const st = Math.max(1, Math.ceil(passIdx.length / 6000)); g.fillStyle = ct.accent; g.globalAlpha = 0.35
    for (let i = 0; i < passIdx.length; i += st) { const q = passIdx[i]; if (!Number.isNaN(xs[q]) && !Number.isNaN(ys[q])) g.fillRect(PX(xs[q]) - 1.5, PY(ys[q]) - 1.5, 3, 3) }
    g.globalAlpha = 1
    if (front.length) { g.strokeStyle = '#f59e0b'; g.lineWidth = 2; g.beginPath(); front.forEach((q, i) => (i ? g.lineTo(PX(xs[q]), PY(ys[q])) : g.moveTo(PX(xs[q]), PY(ys[q])))); g.stroke()
      front.forEach(q => { g.beginPath(); g.arc(PX(xs[q]), PY(ys[q]), 4, 0, 7); g.fillStyle = '#f59e0b'; g.fill(); g.strokeStyle = ct.panel; g.lineWidth = 2; g.stroke() }) }
    if (meas?.cols) for (let a = 0; a < ctx.nMeas; a++) { const x = meas.cols[xk][a], y = meas.cols[yk][a]; if (!Number.isNaN(x) && !Number.isNaN(y)) marker(g, meas.grp[a], PX(x), PY(y), 3.5, ct.panel) }
    if (cur != null && !Number.isNaN(xs[cur]) && !Number.isNaN(ys[cur])) { g.beginPath(); g.arc(PX(xs[cur]), PY(ys[cur]), 7, 0, 7); g.strokeStyle = ct.ink; g.lineWidth = 2; g.stroke() }
  }
  const nearest = (mx, my) => { let best = null, bd = 14 * 14
    passIdx.forEach(q => { const d = (PX(xs[q]) - mx) ** 2 + (PY(ys[q]) - my) ** 2; if (d < bd) { bd = d; best = { q } } })
    if (meas?.cols) for (let a = 0; a < ctx.nMeas; a++) { const d = (PX(meas.cols[xk][a]) - mx) ** 2 + (PY(meas.cols[yk][a]) - my) ** 2; if (d < bd) { bd = d; best = { a } } }
    return best }
  const tip = hov && (hov.q != null ? `${compTxt(fracOf(hov.q))}: ${Q[xk].s} ${nf(xs[hov.q], Q[xk].d)}, ${Q[yk].s} ${nf(ys[hov.q], Q[yk].d)}${front.includes(hov.q) ? ' · on the front' : ''}` : `measured ${compTxt(ctx.meas[hov.a].c)} (${GRP[meas.grp[hov.a]][1]}): ${Q[xk].s} ${nf(meas.cols[xk][hov.a], Q[xk].d)}, ${Q[yk].s} ${nf(meas.cols[yk][hov.a], Q[yk].d)}`)
  return (
    <div className="card p-4 flex flex-col gap-2" data-testid="explore-pareto">
      <div className="flex flex-wrap items-center gap-2"><div className="text-sm font-semibold">Pareto view</div>
        {[0, 1].map(i => <span key={i} className="inline-flex flex-wrap items-center gap-1 text-[11.5px]">
          <select className="sel !py-0.5 text-[11.5px]" aria-label={`objective ${i + 1} direction`} value={dir[i]} onChange={e => setDir(d => d.map((v, j) => (j === i ? +e.target.value : v)))}><option value={-1}>minimum</option><option value={1}>maximum</option></select>
          <select className="sel !py-0.5 text-[11.5px] max-w-[46vw] sm:max-w-none" aria-label={`objective ${i + 1}`} data-testid={`pareto-${i}`} value={i ? yk : xk} onChange={e => setAx(a => a.map((v, j) => (j === i ? e.target.value : v)))}>{opts.map(q => <option key={q.k} value={q.k}>{q.l}</option>)}</select>{i === 0 && <span className="text-[var(--dim)]">against</span>}</span>)}
        <span className="text-[12px]"><b data-testid="pareto-n">{front.length}</b> non-dominated of {passIdx.length.toLocaleString()} passes</span></div>
      {!has ? <div className="text-[12px] text-[var(--dim)]">No passing composition has both quantities.</div> : <div className="grid gap-4 lg:grid-cols-[minmax(0,640px)_1fr]">
        <div ref={ref}><Canvas w={w} h={h} draw={draw} deps={[res, passIdx, front, meas, ct, cur, xk, yk]} onMove={(x, y) => setHov(nearest(x, y))} onLeave={() => setHov(null)} onClick={(x, y) => { const n = nearest(x, y); if (n?.q != null) setSel(n.q) }} label={`Scatter of ${Q[yk].l} against ${Q[xk].l} for the passing compositions, with the non-dominated set`} />
          <div className="text-[11px] mono min-h-[18px]" aria-live="polite">{tip || <span className="text-[var(--dim)]">hover a point; click one to select it</span>}</div></div>
        <div className="overflow-auto max-h-[420px]"><table className="w-full text-[11.5px]"><thead className="text-[var(--dim)]"><tr><th className="text-left font-normal">non-dominated composition</th><th className="text-right font-normal">{Q[xk].s}</th><th className="text-right font-normal">{Q[yk].s}</th></tr></thead>
          <tbody>{front.slice(0, 60).map(q => <tr key={q} className="border-t border-[var(--border)] cursor-pointer hover:bg-[var(--panel2)]" onClick={() => setSel(q)}><td className="py-0.5 mono">{compTxt(fracOf(q))}</td><td className="text-right mono">{nf(xs[q], Q[xk].d)}</td><td className="text-right mono">{nf(ys[q], Q[yk].d)}</td></tr>)}</tbody></table>
          {front.length > 60 && <div className="text-[10.5px] text-[var(--dim)]">first 60 of {front.length}</div>}</div>
      </div>}
      <div className="flex flex-col gap-1 text-[10.5px] text-[var(--dim)] leading-relaxed"><span><span style={{ color: ct.accent }}>▪</span> passing compositions · <span style={{ color: '#f59e0b' }}>●</span> non-dominated set (no other pass is at least as good in both and better in one) · <PhaseLegend /></span>
        <span>The measured alloys are placed by the same computed quantities as the grid points (they are not measured densities or melting points); they are shown for orientation and are not part of the non-dominated set. The front is a property of the screens above and of these estimates, not a list of best alloys.</span></div>
    </div>
  )
}

// ---------------------------------------------------------------- ternary heat map
const TN = 40
const CLIP = 0.96   // share of the section's values spanned by the colour scale
const decodeRle = rle => { const out = new Int16Array((TN + 1) * (TN + 2) / 2); let o = 0; for (let k = 0; k < rle.length; k += 2) for (let r = 0; r < rle[k + 1]; r++) out[o++] = rle[k]; return out }
const nodeIdx = (() => { const m = []; let o = 0; for (let i = 0; i <= TN; i++) { m[i] = []; for (let j = 0; i + j <= TN; j++) m[i][j] = o++ } return m })()
const shortSet = s => s.split('+').map(p => p.replace(/\*\d+$/, '').replace('#ORD', '′').replace('LIQUID', 'L')).join(' + ')
function TernaryCard({ ctx, ct, dark, cur, co2k, compTxt }) {
  const n = ctx.n
  const [tri0, setTri] = useState([0, 1, 2]), [qk0, setQk] = useState('Omega'), [fix, setFix] = useState(null), [under, setUnder] = useState(false), [T, setT] = useState(null), [hov, setHov] = useState(null)
  const [G, setG] = useState(null)
  useEffect(() => { setTri([0, 1, 2]); setFix(null) }, [ctx])
  const tri = tri0.every(i => i < n) ? tri0 : [0, 1, 2]
  const qk = qk0 === 'co2' || qk0 === 'co2all' ? co2k : qk0
  const others = ctx.E.map((_, i) => i).filter(i => !tri.includes(i))
  // held elements: the share they have in the selected composition, else equal shares of all elements
  const fixed = ctx.E.map((_, i) => (tri.includes(i) ? 0 : (fix?.[i] ?? 1 / n)))
  const sum = others.reduce((s, i) => s + fixed[i], 0), valid = sum < 1 - 1e-9
  const sysKey = n === 3 ? ctx.E.join('-') : null
  useEffect(() => { setG(null); if (!sysKey || !under) return; let live = true
    fetch(`./terngrid/${sysKey}.json`).then(r => (r.ok ? r.json() : Promise.reject(r.status))).then(j => { if (live) { setG(j); setT(t => (j.T.includes(t) ? t : j.T[2] ?? j.T[0])) } }).catch(() => live && setG(false))
    return () => { live = false } }, [sysKey, under])
  const sec = useMemo(() => { if (!valid) return null; const t = ternaryFrac(ctx, tri, fixed, TN); return { ...t, cols: evalFrac(ctx, t.frac, t.N) } }, [ctx, tri.join(), fixed.join()])   // eslint-disable-line
  const [ref, w] = useWidth(560), h = Math.round(w * 0.9), Sd = w - 80, x0 = 40, y0 = h - 34, hh = Sd * Math.sqrt(3) / 2
  const P = (b, c) => [x0 + (b + c / 2) * Sd, y0 - c * hh]
  const vals = sec?.cols[qk]
  // colour range: the central CLIP share of the values, so a few extreme nodes (Ω grows without bound where ΔH_mix passes zero) do not flatten the map
  const ext = useMemo(() => { if (!vals) return [0, 1, 0, 1]; const f = Array.from(vals).filter(v => Number.isFinite(v)).sort((a, b) => a - b); if (!f.length) return [0, 1, 0, 1]
    const at = q => f[Math.min(f.length - 1, Math.max(0, Math.round(q * (f.length - 1))))]; return [at((1 - CLIP) / 2), at(1 - (1 - CLIP) / 2), f[0], f[f.length - 1]] }, [vals])
  const tnorm = v => (ext[1] > ext[0] ? Math.max(0, Math.min(1, (v - ext[0]) / (ext[1] - ext[0]))) : 0.5)
  // measured alloys in the section: held elements within half a mesh step of the held values
  const pts = useMemo(() => { if (!valid) return []; const tol = 0.5 / TN, free = 1 - sum
    return ctx.meas.map(m => ({ m, g: phaseGroup(m.ph) })).filter(({ m }) => others.every(i => Math.abs(m.c[i] - fixed[i]) <= tol + 1e-9)).map(p => ({ ...p, b: p.m.c[tri[1]] / free, c: p.m.c[tri[2]] / free })) }, [ctx, tri.join(), fixed.join()])   // eslint-disable-line
  const idx = useMemo(() => (G && T != null && G.rle[String(T)] ? decodeRle(G.rle[String(T)]) : null), [G, T])
  const draw = g => {
    if (!sec) return
    const v = (i, j) => vals[nodeIdx[i][j]]
    const fillTri = (a, b, c) => { const m = [a, b, c].map(([i, j]) => v(i, j)).filter(x => !Number.isNaN(x)); const col = m.length ? viridis(tnorm(m.reduce((s, x) => s + x, 0) / m.length)) : ct.grid
      g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 0.6; g.beginPath(); [a, b, c].forEach(([i, j], k) => { const [X1, Y1] = P(i / TN, j / TN); k ? g.lineTo(X1, Y1) : g.moveTo(X1, Y1) }); g.closePath(); g.fill(); g.stroke() }
    for (let i = 0; i < TN; i++) for (let j = 0; i + j < TN; j++) { fillTri([i, j], [i + 1, j], [i, j + 1]); if (i + j < TN - 1) fillTri([i + 1, j], [i, j + 1], [i + 1, j + 1]) }
    if (idx) {   // boundaries of the binary-only phase fields: an edge between two nodes of different phase sets
      g.strokeStyle = dark ? 'rgba(255,255,255,.85)' : 'rgba(15,23,42,.85)'; g.lineWidth = 1.1; g.beginPath()
      const s = (i, j) => idx[nodeIdx[i][j]], mid = (a, b) => { const [X1, Y1] = P(a[0] / TN, a[1] / TN), [X2, Y2] = P(b[0] / TN, b[1] / TN); return [(X1 + X2) / 2, (Y1 + Y2) / 2] }
      const cell = (a, b, c) => { const e = [[a, b], [b, c], [c, a]].filter(([p, q]) => s(...p) !== s(...q)).map(([p, q]) => mid(p, q)); if (e.length >= 2) { g.moveTo(...e[0]); g.lineTo(...e[1]); if (e.length === 3) { const [X1, Y1] = P((a[0] + b[0] + c[0]) / 3 / TN, (a[1] + b[1] + c[1]) / 3 / TN); g.moveTo(...e[0]); g.lineTo(X1, Y1); g.lineTo(...e[2]); g.moveTo(X1, Y1); g.lineTo(...e[1]) } } }
      for (let i = 0; i < TN; i++) for (let j = 0; i + j < TN; j++) { cell([i, j], [i + 1, j], [i, j + 1]); if (i + j < TN - 1) cell([i + 1, j], [i, j + 1], [i + 1, j + 1]) }
      g.stroke()
    }
    const [ax, ay] = P(0, 0), [bx, by] = P(1, 0), [cx, cy] = P(0, 1)
    g.strokeStyle = ct.dim; g.lineWidth = 1; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(cx, cy); g.closePath(); g.stroke()
    g.fillStyle = ct.dim; g.font = `10px ${ct.font}`
    for (let t = 0.2; t < 0.99; t += 0.2) { const lab = Math.round(t * 100 * sec.free); let [X1, Y1] = P(t, 0); g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText(lab, X1, Y1 + 3);[X1, Y1] = P(1 - t, t); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(lab, X1 + 4, Y1);[X1, Y1] = P(0, 1 - t); g.textAlign = 'right'; g.fillText(lab, X1 - 4, Y1) }
    g.font = `600 13px ${ct.font}`; g.fillStyle = ct.ink
    g.textAlign = 'right'; g.textBaseline = 'top'; g.fillText(ctx.E[tri[0]], ax - 6, ay + 2); g.textAlign = 'left'; g.fillText(ctx.E[tri[1]], bx + 6, by + 2); g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText(ctx.E[tri[2]], cx, cy - 6)
    g.textBaseline = 'alphabetic'
    pts.forEach(p => { const [X1, Y1] = P(p.b, p.c); marker(g, p.g, X1, Y1, 4.5, '#ffffff') })
    if (cur && others.every(i => Math.abs(cur[i] - fixed[i]) < 1e-9)) { const [X1, Y1] = P(cur[tri[1]] / sec.free, cur[tri[2]] / sec.free); g.beginPath(); g.arc(X1, Y1, 8, 0, 7); g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.stroke(); g.strokeStyle = '#111827'; g.lineWidth = 1.5; g.stroke() }
  }
  const onMove = (mx, my) => { const c = (y0 - my) / hh, b = (mx - x0) / Sd - c / 2; const j = Math.round(c * TN), i = Math.round(b * TN); setHov(i >= 0 && j >= 0 && i + j <= TN ? [i, j] : null) }
  const hv = hov && sec ? (() => { const o = nodeIdx[hov[0]][hov[1]], c = Array.from({ length: n }, (_, e) => sec.frac[o * n + e]); return `${compTxt(c)}: ${Q[qk].s} = ${nf(vals[o], Q[qk].d)}${Q[qk].u ? ` ${Q[qk].u}` : ''}${idx ? ` · sketch at ${Math.round(T - 273.15)} °C: ${shortSet(G.sets[idx[o]])}` : ''}` })() : null
  const pick = (k, v) => setTri(t => { const u = [...t]; const o = u.indexOf(v); if (o >= 0) u[o] = u[k]; u[k] = v; return u })
  return (
    <div className="card p-4 flex flex-col gap-2" data-testid="explore-ternary">
      <div className="flex flex-wrap items-center gap-2"><div className="text-sm font-semibold">Ternary heat map</div>
        <select className="sel !py-0.5 text-[11.5px] max-w-[62vw] sm:max-w-none" aria-label="quantity" data-testid="tern-q" value={qk} onChange={e => setQk(e.target.value)}>{QTY.filter(q => q.k !== (co2k === 'co2' ? 'co2all' : 'co2')).map(q => <option key={q.k} value={q.k}>{q.l}</option>)}</select>
        {Q[qk].ev === 'estimate' && <Ev k="estimate" />}{Q[qk].ev === 'rule' && <Ev k="rule" />}
        {n > 3 && <span className="inline-flex flex-wrap items-center gap-1 text-[11.5px]">corners {[0, 1, 2].map(k => <select key={k} className="sel !py-0.5 text-[11.5px]" aria-label={`corner ${k + 1}`} value={tri[k]} onChange={e => pick(k, +e.target.value)}>{ctx.E.map((e, i) => <option key={e} value={i}>{e}</option>)}</select>)}</span>}
      </div>
      {n > 3 && <div className="flex flex-wrap items-center gap-2 text-[11.5px]" data-testid="tern-fixed">held at (at.%): {others.map(i => <label key={i} className="inline-flex items-center gap-1 mono">{ctx.E[i]}<input type="number" min="0" max="100" step="1" aria-label={`${ctx.E[i]} held at.%`} value={+(100 * fixed[i]).toFixed(2)} onChange={e => setFix(f => ({ ...(f || {}), [i]: Math.max(0, Math.min(100, +e.target.value || 0)) / 100 }))} className="w-14 bg-transparent text-right border-b border-[var(--border)]" /></label>)}
        {cur && <button className="pill !py-0 text-[10.5px]" onClick={() => setFix(Object.fromEntries(others.map(i => [i, cur[i]])))}>use the selected composition</button>}
        <span className="text-[var(--dim)]">the three corner elements share the remaining {pc(1 - sum, 1)}</span></div>}
      {!valid ? <div className="text-[12px]" style={{ color: 'var(--warn,#d97706)' }}>The held elements already add up to 100 at.%.</div> : <div className="grid gap-4 lg:grid-cols-[minmax(0,560px)_1fr]">
        <div ref={ref}><Canvas w={w} h={h} draw={draw} deps={[sec, qk, idx, pts, ct, dark, cur && cur.join()]} onMove={onMove} onLeave={() => setHov(null)} label={`Ternary map of ${Q[qk].l} over ${tri.map(i => ctx.E[i]).join(', ')}`} />
          <div className="text-[11px] mono min-h-[18px]" aria-live="polite" data-testid="tern-hover">{hv || <span className="text-[var(--dim)]">hover the triangle for the value at a composition</span>}</div></div>
        <div className="flex flex-col gap-2 text-[11.5px]">
          <div><div className="h-3 rounded-sm" style={{ background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map(viridis).join(',')})`, maxWidth: 260 }} />
            <div className="flex justify-between mono text-[10.5px]" style={{ maxWidth: 260 }}><span data-testid="tern-min">{ext[2] < ext[0] ? '≤ ' : ''}{nf(ext[0], Q[qk].d)}</span><span>{Q[qk].s}{Q[qk].u ? ` (${Q[qk].u})` : ''}</span><span data-testid="tern-max">{ext[3] > ext[1] ? '≥ ' : ''}{nf(ext[1], Q[qk].d)}</span></div>
            <div className="text-[10.5px] text-[var(--dim)]">values in this section: {nf(ext[2], Q[qk].d)} to {nf(ext[3], Q[qk].d)}</div></div>
          <div><PhaseLegend /></div>
          <div className="text-[var(--dim)]"><span data-testid="tern-meas">{pts.length}</span> distinct measured compositions lie in this section{n > 3 ? ` (held elements within ${50 / TN} at.% of the values above)` : ''}.{cur ? ' The ring marks the selected composition when it lies in the section.' : ''}</div>
          {n === 3 ? <div className="flex flex-col gap-1"><label className="inline-flex items-center gap-1.5"><input type="checkbox" data-testid="tern-under" checked={under} onChange={e => setUnder(e.target.checked)} /> <Ev k="sketch" /> overlay the phase-field boundaries of the binary-only section</label>
            {under && G === false && <span style={{ color: 'var(--warn,#d97706)' }}>No section is served for {sysKey}: one of its binaries has no assessment, or the system failed the edge check.</span>}
            {under && G && <><div className="seg text-[11px] self-start">{G.T.map(t => <button key={t} className={t === T ? 'on' : ''} onClick={() => setT(t)}>{Math.round(t - 273.15)} °C</button>)}</div>
              <span className="text-[var(--dim)]">Lines: where the phase set of the extrapolated section changes (tier {G.tier}). No ternary interaction and no ternary compound is in it; the full section is on <a className="link" href={`#/maps?s=${sysKey}`}>Phase Maps</a>.</span></>}</div>
            : <div className="text-[var(--dim)]"><Ev k="sketch" /> A binary-only phase-map underlay exists only for three-element systems; no section is served for a slice through {n} elements. The equiatomic temperature scans of 4 to 6 elements are on <a className="link" href="#/maps">Phase Maps</a>.</div>}
        </div>
      </div>}
      <div className="text-[10.5px] text-[var(--dim)] leading-relaxed">A {100 / TN} at.% mesh, each small triangle coloured by the mean of its three corners. The colour scale spans the central {pc(CLIP)} of the values in this section, so that a few extreme points do not flatten it; values beyond take the end colours. Grey: not computable there. This is the same arithmetic as the list above on a finer mesh; it shows where a quantity changes quickly, and it is not a phase diagram.</div>
    </div>
  )
}

// ---------------------------------------------------------------- rules, the ranking test, limits
function RulesCard({ X, M, ctx }) {
  const H = X.hits, R = X.roc, m = X.meta, A = R.auc, D = R.diff
  const verdict = (t, a, b) => (t[1] > 0 ? `${a} ranks better than ${b}` : t[2] < 0 ? `${a} ranks worse than ${b}` : `${a} and ${b} cannot be told apart`)
  const add = D.cv_both__cv_classic
  const exN = Object.values(m.excluded).reduce((s, v) => s + v, 0)
  const row = (l, T) => <tr className="border-t border-[var(--border)]"><td className="py-1 pr-2">{l}</td><td className="py-1 mono text-right">{T.n.toLocaleString()}</td><td className="py-1 mono text-right">{pc(T.share_ss[0])}</td><td className="py-1 mono text-right" data-hit={`${l}-precision`}>{ci(T.precision)}</td><td className="py-1 mono text-right">{ci(T.recall)}</td><td className="py-1 mono text-right">{ci(T.specificity)}</td><td className="py-1 mono text-right">{ci(T.guo.accuracy)} <span className="text-[var(--dim)]">of {T.guo.n}</span></td></tr>
  return (
    <div className="card p-4 flex flex-col gap-3" data-testid="explore-rules">
      <div className="flex flex-wrap items-center gap-2"><div className="text-sm font-semibold">How far to trust the screens</div><Ev k="rule" /><Ev k="measured" /></div>
      <div className="overflow-x-auto"><table className="w-full text-[11.5px]" style={{ minWidth: 640 }}>
        <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal">counted by</th><th className="text-right font-normal">n</th><th className="text-right font-normal">solid solution only</th><th className="text-right font-normal">{ctx.yz.name}: passes that are solid solutions</th><th className="text-right font-normal">solid solutions it passes</th><th className="text-right font-normal">compound alloys it rejects</th><th className="text-right font-normal">{ctx.guo.name}: structure named</th></tr></thead>
        <tbody>{row('measured row', H.rows)}{row('distinct composition', H.distinct)}</tbody></table></div>
      <div className="text-[11.5px] leading-relaxed text-[var(--dim)]">Recomputed here from the {m.n_rows.toLocaleString()} measured rows served on this site ({m.sources.measured}): {m.n_used.toLocaleString()} rows used, {exN} left out ({Object.entries(m.excluded).map(([k, v]) => `${v} ${k.replace(/_/g, ' ')}`).join(', ')}), {m.n_distinct} distinct compositions in {m.n_systems} element systems. {m.grouping}. A composition counts as compound-containing if any of its rows reports one ({H.n_conflict} compositions are reported both ways, depending on processing). Brackets: {R.method.interval.split(';')[0]}, because rows of one system are not independent. The rates under the single-composition screen of the designer are a different count: Machaka rows alone with that dataset's own phase classes, where a composition is counted once per reported phase. Here the Borg rows are added and a composition counts as compound-containing if any row reports a compound, so the two sets of rates do not count the same thing.</div>
      <div className="text-[12px] leading-relaxed" data-testid="explore-limits"><b>What this search is.</b> It lists compositions that pass empirical screens; it does not find optimal alloys. Of the measured rows the {ctx.yz.name} rule passes, {ci(H.rows.precision)} are solid solutions ({ci(H.distinct.precision)} when each composition is counted once), and it rejects only {ci(H.rows.specificity)} of the rows that contain a compound: use the rules to reject, not to accept. The rules were calibrated on cast, near-equiatomic alloys: {pc(m.cmax.level)} of the measured rows served here have a largest atomic fraction of {pc(m.cmax.q)} or less, and above {pc(m.dilute_threshold)} no rule is applied. Processing (cooling rate, annealing, working) decides the phases actually seen, and none of it enters here. Density, melting point and CO₂ are <Ev k="estimate" /> rule-of-mixtures values, not measurements. Phase-map overlays are <Ev k="sketch" /> binary-only extrapolations. Everything on this page is arithmetic your browser can do: no CALPHAD calculation is run here.</div>
      <div className="text-[12px] leading-relaxed" data-testid="explore-roc"><b>Do the binary edges predict better than the classical parameters? An exploratory test.</b> On {R.n} distinct measured compositions ({R.n_pos} reported with a compound), the area under the ROC curve for ranking "a compound is reported" is <span data-auc="wInter">{ci2(A.wInter)}</span> for the intermetallic edge weight, <span data-auc="Omega">{ci2(A.Omega_neg)}</span> for Ω, {ci2(A.dH_neg)} for ΔH<sub>mix</sub> and {ci2(A.delta)} for δ (one half = no information, one = perfect). {verdict(D.wInter__Omega_neg, 'The edge weight', 'Ω')} on this set (difference {ci2(D.wInter__Omega_neg)}). Logistic models tested on element systems they were not fitted on ({R.method.n_fold} folds grouped by system): three edge weights {ci2(A.cv_edge)}, the three classical parameters (δ, ΔH<sub>mix</sub>, ln Ω) {ci2(A.cv_classic)}, all six {ci2(A.cv_both)}. Adding the edge weights to the classical parameters {add[1] > 0 ? 'improves the ranking' : add[2] < 0 ? 'makes the ranking worse' : 'does not change the ranking beyond the interval'} (difference {ci2(add)}). {add[1] > 0 || D.wInter__Omega_neg[1] > 0 ? <>On this set the edge weights carry information the classical parameters lack; they are shown here to see <i>which pairs</i> carry the risk.</> : <>So the binary labels are shown here to see <i>which pairs</i> carry the risk, not as a better predictor.</>} The phase grouping was written for this test, the intervals resample systems without refitting the models, and by source the single-score values differ (Borg rows only: edge weight {ci2(R.sensitivity.borg_rows_only.auc.wInter)}; Machaka rows only: {ci2(R.sensitivity.machaka_rows_only.auc.wInter)}).</div>
      <div className="text-[10.5px] text-[var(--dim)]">ΔH<sub>ij</sub>: {M.meta.sources.dH}. Radii: {M.meta.sources.r}. Numbers of this card: explore.json, built {m.built}.</div>
    </div>
  )
}
