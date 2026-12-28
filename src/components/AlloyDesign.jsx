import React, { useEffect, useMemo, useState } from 'react'
import { Scatter } from 'react-chartjs-2'
import { Chart as ChartJS, LinearScale, PointElement, Tooltip } from 'chart.js'
import { FlaskConical, Download, X, Plus } from 'lucide-react'
import { useApp, useChartTheme, useUnassessed } from '../lib/app'
import { CLASSES, CLASS_COLOR, CLASS_LABEL, viridis, textOn, SET_TEXT } from '../lib/util'
import { useSolubility, pct } from './SolubilityPanel'
import { useExpt, hbSol, hbRef } from './ExptPanel'
import { CompositionScreen, SubsystemData, MeasuredAlloys, MetallicGlasses, MPCompounds, parseFormula } from './Multicomponent'
ChartJS.register(LinearScale, PointElement, Tooltip)

// Alloy design: (1) solvent-centred solubility map + Darken-Gurry plot, (2) multi-element compatibility matrix.
// Assessed systems use CALPHAD-derived values (labels v2.1, solubility.json); unassessed pairs show the paper's
// MAGPIE+hull prediction with its conformal set and are marked as predictions.

const key = (a, b) => [a, b].sort().join('-')
// max solubility of `solute` in `solvent` for an assessed pair, or undefined
function solIn(sol, solvent, solute) {
  const s = sol?.sys?.[key(solvent, solute)]
  if (!s) return undefined
  const m = key(solvent, solute).startsWith(solvent + '-') ? s.maxA : s.maxB
  return m ? m[0] : null
}
const LOGMIN = -4, LOGMAX = 0   // 0.01 at.% .. 100 at.%
const solT = v => (Math.log10(Math.max(v, 1e-4)) - LOGMIN) / (LOGMAX - LOGMIN)
const solColor = v => (v == null ? null : viridis(solT(v)))

export default function AlloyDesign() {
  const f0 = useApp().route.params.f
  const [mode, setMode] = useState(f0 ? 'matrix' : 'map')
  useEffect(() => { if (f0) setMode('matrix') }, [f0])
  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><FlaskConical size={13} className="text-[var(--accent)]" /> Alloy design</div>
        <div className="seg">
          <button className={mode === 'map' ? 'on' : ''} onClick={() => setMode('map')}>Solubility map</button>
          <button className={mode === 'matrix' ? 'on' : ''} onClick={() => setMode('matrix')}>Multicomponent designer</button>
          <button className={mode === 'unassessed' ? 'on' : ''} onClick={() => setMode('unassessed')}>Unassessed systems</button>
        </div>
        <div className="text-[11.5px] text-[var(--dim)] max-w-2xl leading-relaxed">
          {mode === 'unassessed' ? 'Binaries of the same elements with no CALPHAD assessment: model probabilities and conformal sets, to rank where an assessment or experiment would be most informative.' : mode === 'map' ? 'Pick a base metal: every partner coloured by how much of it the base metal dissolves (CALPHAD), with the Darken–Gurry map beside it.'
            : 'Type or build a 2 to 10 element alloy (e.g. Al0.5CoCrCuFeNi): empirical solid-solution parameters, every binary edge with its phase behaviour, solubilities and compounds, and the measured data inside the element set.'}
        </div>
      </div>
      {mode === 'map' ? <SolventMap /> : mode === 'matrix' ? <Matrix key={f0 || ''} f0={f0} /> : <Unassessed />}
    </div>
  )
}

// ---------------------------------------------------------------- solubility map
function SolventMap() {
  const { elements, pairIndex, openPair, theme, route } = useApp()
  const sol = useSolubility()
  const un = useUnassessed()
  const ct = useChartTheme()
  const s0 = route.params.s   // #/design?s=Ti: base metal chosen on another page (Machine elements)
  const [solvent, setSolvent] = useState(s0 && elements[s0] ? s0 : 'Fe')
  useEffect(() => { if (s0 && elements[s0]) setSolvent(s0) }, [s0])   // eslint-disable-line
  const [src, setSrc] = useState('calphad')
  const ex = useExpt()
  const hb = src === 'handbook'
  const fmt = v => (hb && v === 0 ? '0' : pct(v))   // compilation: 0 = immiscible in the solid
  const syms = useMemo(() => Object.values(elements).filter(e => e.has_data).map(e => e.symbol).sort(), [elements])
  const cell = s => {
    if (s === solvent) return { kind: 'self' }
    const p = pairIndex[key(solvent, s)]
    if (hb) { const v = hbSol(ex, solvent, s); return v === undefined ? { kind: 'hbnone', p } : { kind: 'hb', v, p } }
    if (p) { const v = solIn(sol, solvent, s); return { kind: 'assessed', v, p } }
    const u = un?.pairs?.[key(solvent, s)]
    if (u) return { kind: 'pred', u }
    return { kind: 'none' }
  }
  const dg = sol?.el?.[solvent]
  const pts = useMemo(() => {
    if (!sol) return []
    return syms.filter(s => s !== solvent && sol.el[s]?.r && sol.el[s]?.X != null).map(s => {
      const c = cell(s)
      return { x: sol.el[s].r, y: sol.el[s].X, s, v: c.kind === 'assessed' || c.kind === 'hb' ? c.v : undefined, kind: c.kind }
    })
  }, [sol, solvent, syms, un, hb, ex]) // eslint-disable-line react-hooks/exhaustive-deps
  const ranked = pts.filter(p => p.v != null).sort((a, b) => b.v - a.v)
  const ellipse = dg?.r ? {
    id: 'dg', afterDatasetsDraw(chart) {
      const { ctx, scales: { x: X, y: Y } } = chart
      const cx = X.getPixelForValue(dg.r), cy = Y.getPixelForValue(dg.X)
      const rx = Math.abs(X.getPixelForValue(dg.r * 1.15) - cx), ry = Math.abs(Y.getPixelForValue(dg.X + 0.4) - cy)
      ctx.save(); ctx.strokeStyle = ct.accent2; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, 7); ctx.stroke()
      ctx.setLineDash([]); ctx.fillStyle = ct.accent2; ctx.beginPath(); ctx.arc(cx, cy, 5, 0, 7); ctx.fill()
      ctx.font = `600 11px ${ct.font}`; ctx.fillText(solvent, cx + 7, cy - 7)
      ctx.font = `10px ${ct.font}`; ctx.fillStyle = ct.ink
      chart.data.datasets[0].data.forEach((p, i) => { const el = chart.getDatasetMeta(0).data[i]; ctx.fillText(p.s, el.x + 5, el.y - 4) })
      ctx.restore()
    },
  } : null
  return (
    <>
      <div className="card p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs text-[var(--dim)]">Base metal (solvent)</label>
          <select className="sel" value={solvent} onChange={e => setSolvent(e.target.value)}>{syms.map(s => <option key={s}>{s}</option>)}</select>
          <div className="seg text-[11px]" title="Which solubility to show">
            <button className={!hb ? 'on' : ''} onClick={() => setSrc('calphad')}>CALPHAD (this work)</button>
            <button className={hb ? 'on' : ''} onClick={() => setSrc('handbook')}>Literature (Goodall 2019)</button>
          </div>
          <span className="text-[11.5px] text-[var(--dim)]">Click a partner to make it the base, or double-click to open the system.</span>
          <div className="ml-auto flex items-center gap-2 text-[11px] text-[var(--dim)]">
            <span>0.01</span><div className="h-2.5 w-40 rounded" style={{ background: `linear-gradient(90deg, ${[0, .25, .5, .75, 1].map(viridis).join(',')})` }} /><span>100 at.% (log)</span>
          </div>
        </div>
        <div className="grid gap-[4px] overflow-x-auto pb-1" style={{ gridTemplateColumns: 'repeat(18, minmax(36px,1fr))' }}>
          {Object.values(elements).filter(e => e.row <= 9).map(e => {
            if (!e.has_data) return <div key={e.symbol} style={{ gridColumn: e.col, gridRow: e.row }} className="rounded-md aspect-square flex items-center justify-center text-[10px] text-[var(--faint)] opacity-40 border border-[var(--border)]">{e.symbol}</div>
            const c = cell(e.symbol)
            let bg = 'var(--panel2)', fg = 'var(--text)', sub = '', border = 'var(--border)', title = ''
            if (c.kind === 'self') { bg = ct.accent2; fg = '#fff'; sub = 'base'; title = `${e.name}: base metal` }
            else if (c.kind === 'assessed') {
              if (c.v === undefined) { sub = 'no grid' }
              else if (c.v != null) { bg = solColor(c.v); fg = textOn(solT(c.v)); sub = pct(c.v) }
              else { sub = '—' }
              title = `${e.symbol} in ${solvent}: ${c.v === undefined ? 'no equilibrium grid for this system' : c.v != null ? pct(c.v) + ' at.% max' : 'no single-phase terminal solid'} · ${c.p.truth.map(t => CLASS_LABEL[t]).join(' + ')}`
            } else if (c.kind === 'hb') {
              bg = solColor(c.v); fg = textOn(solT(c.v)); sub = fmt(c.v)
              title = `${e.symbol} in ${solvent}: ${fmt(c.v)} at.% max (literature compilation, room-temperature ${solvent} phase) · ${hbRef(ex, solvent, e.symbol)}`
            } else if (c.kind === 'hbnone') {
              title = `${e.symbol} in ${solvent}: not tabulated in the literature compilation`
            } else if (c.kind === 'pred') {
              border = 'var(--dim)'; sub = 'pred.'
              title = `${solvent}-${e.symbol}: not assessed; predicted ${CLASSES.filter((k, i) => c.u.MAGh.set[i] === 1).map(k => CLASS_LABEL[k]).join(' + ') || 'no confident class'}`
            } else { sub = ''; title = `${solvent}-${e.symbol}: no data` }
            return (
              <button key={e.symbol} title={title} onClick={() => setSolvent(e.symbol)} onDoubleClick={() => c.p && openPair(c.p.pair)}
                style={{ gridColumn: e.col, gridRow: e.row, background: bg, color: fg, borderColor: border, borderStyle: c.kind === 'pred' ? 'dashed' : 'solid' }}
                className="rounded-md aspect-square border flex flex-col items-center justify-center leading-none hover:ring-2 hover:ring-[var(--accent)]">
                <span className="text-[11.5px] font-semibold">{e.symbol}</span>
                <span className="text-[8.5px] mono mt-0.5 opacity-90">{sub}</span>
              </button>)
          })}
          <div style={{ gridColumn: 3, gridRow: 6 }} className="rounded-md flex items-center justify-center text-[8px] text-[var(--faint)]">57–71</div>
          <div style={{ gridColumn: 3, gridRow: 7 }} className="rounded-md flex items-center justify-center text-[8px] text-[var(--faint)]">89–103</div>
        </div>
        {hb ? <div className="text-[11px] text-[var(--dim)]">Number = maximum equilibrium solubility of that element in the room-temperature phase of {solvent}, at any temperature (at.%), compiled from assessed experimental or calculated phase diagrams (ASM, Massalski, Okamoto and others; values read off the diagram where not reported) by Goodall, Data in Brief 26, 104515 (2019), CC BY 4.0; covers elements H to Bi, including unassessed pairs. 0 = immiscible in the solid; blank = not tabulated. Hover a cell for its source. For solvents with allotropes (e.g. Fe, Ti, Co) this can differ from the CALPHAD view, which follows the terminal phase of the assessment at each temperature.</div> :
        <div className="text-[11px] text-[var(--dim)]">Number = largest solubility of that element in {solvent} (at.%) over the solid range of the assessment; — = the {solvent}-rich terminal phase is never single-phase solid next to that partner; dashed = no CALPHAD assessment (model prediction in the tooltip).</div>}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="card p-4" style={{ height: 480 }}>
          <div className="text-xs font-semibold mb-1">Darken–Gurry map around {solvent}</div>
          {sol && <div style={{ height: 430 }}>
            <Scatter key={theme + solvent} plugins={ellipse ? [ellipse] : []} data={{ datasets: [{
              data: pts, pointRadius: 5, pointHoverRadius: 8,
              backgroundColor: c => c.raw?.v != null ? solColor(c.raw.v) : c.raw?.kind === 'assessed' ? '#64748b' : 'transparent',
              borderColor: c => c.raw?.kind === 'pred' ? ct.dim : c.raw?.v != null ? solColor(c.raw.v) : '#64748b', borderWidth: 1.2 }] }}
              options={{ maintainAspectRatio: false, animation: false,
                onClick: (e, els, chart) => { if (els.length) setSolvent(chart.data.datasets[0].data[els[0].index].s) },
                scales: { x: { title: { display: true, text: 'metallic radius (Å)', color: ct.dim }, grid: { color: ct.grid }, ticks: { color: ct.dim } },
                          y: { title: { display: true, text: 'electronegativity (Pauling)', color: ct.dim }, grid: { color: ct.grid }, ticks: { color: ct.dim } } },
                plugins: { legend: { display: false }, tooltip: { callbacks: { title: i => i[0].raw.s, label: c => c.raw.v != null ? `max ${fmt(c.raw.v)} at.% in ${solvent}` : c.raw.kind === 'pred' ? 'not assessed' : c.raw.kind === 'assessed' ? 'no single-phase terminal solid' : c.raw.kind === 'hbnone' ? 'not tabulated' : 'no data' } } } }} />
          </div>}
        </div>
        <div className="card p-4 flex flex-col">
          <div className="text-xs font-semibold mb-1">Most soluble in {solvent} ({hb ? 'handbook values' : 'assessed systems'})</div>
          <div className="text-[11px] text-[var(--dim)] mb-2">Dashed ellipse: ±15 % radius, ±0.4 electronegativity around {solvent}; Darken–Gurry expect extensive solubility inside it.</div>
          <div className="overflow-y-auto max-h-[380px]">
            <table className="w-full text-[12px]"><thead className="text-[var(--dim)]"><tr><th className="text-left font-normal">solute</th><th className="text-right font-normal">max at.%</th><th className="text-right font-normal">inside ellipse</th></tr></thead>
              <tbody>{ranked.map(p => {
                const inside = dg?.r && ((p.x - dg.r) / (0.15 * dg.r)) ** 2 + ((p.y - dg.X) / 0.4) ** 2 <= 1
                return (
                  <tr key={p.s} className="border-t border-[var(--border)] hover:bg-[var(--panel2)] cursor-pointer" onClick={() => pairIndex[key(solvent, p.s)] && openPair(key(solvent, p.s))}>
                    <td className="py-1 mono">{p.s}</td><td className="py-1 mono text-right">{fmt(p.v)}</td>
                    <td className="py-1 text-right" style={{ color: inside ? '#22c55e' : 'var(--dim)' }}>{inside ? 'yes' : 'no'}</td></tr>)
              })}</tbody></table>
          </div>
        </div>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- multi-element matrix
function Matrix({ f0 }) {
  const { elements, pairIndex, openPair, dft } = useApp()
  const sol = useSolubility()
  const un = useUnassessed()
  const [amt, setAmt] = useState(() => { const c = f0 && parseFormula(f0); return c && Object.keys(c).length <= 10 ? c : { Co: 1, Cr: 1, Fe: 1, Mn: 1, Ni: 1 } })
  const els = Object.keys(amt)
  const setEls = list => setAmt(Object.fromEntries(list.map(e => [e, amt[e] ?? 1])))
  const [add, setAdd] = useState('')
  const [ftxt, setFtxt] = useState('')
  const [ferr, setFerr] = useState('')
  const tot = els.reduce((s, e) => s + (amt[e] || 0), 0)
  const PRESETS = ['CoCrFeMnNi', 'CoCrNi', 'AlCoCrFeNi', 'Al0.5CoCrCuFeNi', 'NbMoTaW', 'NbMoTaWV', 'HfNbTaTiZr', 'TiZrNbHfTa', 'CrMnFeCoNi', 'Ti50Ni50']
  const applyFormula = t => {
    const c = parseFormula(t.trim())
    if (!c) { setFerr('could not read that formula'); return }
    const unk = Object.keys(c).filter(e => !syms.includes(e))
    if (unk.length) { setFerr(`not in the explorer's element set: ${unk.join(', ')}`); return }
    if (Object.keys(c).length > 10) { setFerr('at most 10 elements'); return }
    setFerr(''); setAmt(c)
  }
  const syms = useMemo(() => Object.values(elements).filter(e => e.has_data).map(e => e.symbol).sort(), [elements])
  const edge = (a, b) => {
    const p = pairIndex[`${a}-${b}`]
    if (p) {
      const s = sol?.sys?.[p.pair]; const d = dft?.[p.pair]
      return { kind: 'assessed', p, classes: p.truth, sAB: solIn(sol, a, b), sBA: solIn(sol, b, a), dH: s?.dH_mie, nst: d?.n_stable, gs: d?.ground_state }
    }
    const u = un?.pairs?.[key(a, b)]
    if (u) return { kind: 'pred', classes: CLASSES.filter((k, i) => u.MAGh.set[i] === 1), unsure: CLASSES.filter((k, i) => u.MAGh.set[i] === 2), p: null }
    return { kind: 'none' }
  }
  const E = [...els].sort()
  const edges = []
  for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) edges.push([E[i], E[j], edge(E[i], E[j])])
  const count = c => edges.filter(e => e[2].classes?.includes(c)).length
  const nA = edges.filter(e => e[2].kind === 'assessed').length
  const exportCSV = () => {
    const rows = edges.map(([a, b, e]) => [`${a}-${b}`, e.kind, (e.classes || []).join('+'), (e.unsure || []).join('+'), e.sAB ?? '', e.sBA ?? '', e.dH ?? '', e.nst ?? '', e.gs?.formula ?? '', e.gs?.Ef ?? ''])
    const txt = [['system', 'source', 'classes', 'uncertain_classes', `max_sol_second_in_first`, 'max_sol_first_in_second', 'miedema_dH_kJmol', 'dft_n_stable', 'lowest_Ef_compound', 'lowest_Ef_eV_atom'], ...rows].map(r => r.join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv' })); a.download = `alloy_matrix_${E.join('')}.csv`; a.click()
  }
  return (
    <>
      <div className="card p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input className="inp !w-56 mono text-[12px]" placeholder="formula, e.g. Al0.5CoCrCuFeNi" value={ftxt} onChange={e => setFtxt(e.target.value)} onKeyDown={e => e.key === 'Enter' && applyFormula(ftxt)} />
          <button className="pill" onClick={() => applyFormula(ftxt)}>Set</button>
          {ferr && <span className="text-[11px]" style={{ color: '#ef4444' }}>{ferr}</span>}
          <select className="sel !py-1 text-[12px]" value="" onChange={e => { if (e.target.value) { setFtxt(e.target.value); applyFormula(e.target.value) } }}>
            <option value="">presets…</option>{PRESETS.map(p => <option key={p}>{p}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {E.map(s => <span key={s} className="pill text-[12px] !gap-1">{s}
            <input type="number" min="0" step="0.1" value={amt[s]} onChange={e => setAmt({ ...amt, [s]: Math.max(0, parseFloat(e.target.value) || 0) })} className="w-14 bg-transparent mono text-right border-b border-[var(--border)]" title="molar amount" />
            <span className="mono text-[10.5px] text-[var(--dim)] w-12 text-right">{tot ? ((amt[s] || 0) / tot * 100).toFixed(1) : '0'}%</span>
            <button onClick={() => setEls(els.filter(x => x !== s))}><X size={11} /></button></span>)}
          {E.length < 10 && (
            <span className="inline-flex items-center gap-1">
              <select className="sel !py-1 text-[12px]" value={add} onChange={e => { const v = e.target.value; if (v) { setEls([...els, v]); setAdd('') } }}>
                <option value="">+ add element</option>{syms.filter(s => !els.includes(s)).map(s => <option key={s}>{s}</option>)}
              </select><Plus size={12} className="text-[var(--dim)]" />
            </span>)}
          <span className="text-[11px] text-[var(--dim)]">up to 10 elements</span>
          <button className="pill ml-auto" onClick={exportCSV}><Download size={12} /> CSV</button>
        </div>
        <div className="flex flex-wrap gap-3 text-[12px]">
          <span><span className="mono">{edges.length}</span> binary edges · <span className="mono">{nA}</span> CALPHAD-assessed · <span className="mono">{edges.length - nA}</span> predicted or missing</span>
          {CLASSES.map(c => <span key={c} style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]} <span className="mono">{count(c)}</span></span>)}
        </div>
      </div>
      <CompositionScreen comp={amt} />
      <MeasuredAlloys comp={amt} setComp={c => { if (Object.keys(c).length <= 10) setAmt(c) }} />
      <MetallicGlasses comp={amt} setComp={c => { if (Object.keys(c).length <= 10) setAmt(c) }} />
      <div className="card p-4 overflow-x-auto">
        <table className="text-[11.5px] border-separate" style={{ borderSpacing: 4 }}>
          <thead><tr><th />{E.map(s => <th key={s} className="mono font-semibold px-1">{s}</th>)}</tr></thead>
          <tbody>{E.map((a, i) => (
            <tr key={a}><th className="mono font-semibold pr-1 text-right">{a}</th>
              {E.map((b, j) => {
                if (i === j) return <td key={b} className="rounded-md bg-[var(--panel2)] w-[120px] h-[74px]" />
                const e = edge(a, b)
                const solTxt = e.kind === 'assessed' ? (j > i ? (e.sAB === undefined ? 'no grid' : e.sAB != null ? `${b} in ${a}: ${pct(e.sAB)}%` : `${b} in ${a}: —`) : (e.sBA === undefined ? 'no grid' : e.sBA != null ? `${a} in ${b}: ${pct(e.sBA)}%` : `${a} in ${b}: —`)) : ''
                return (
                  <td key={b} onClick={() => e.p && openPair(e.p.pair)} className={`rounded-md align-top p-1.5 w-[120px] h-[74px] ${e.p ? 'cursor-pointer hover:ring-2 hover:ring-[var(--accent)]' : ''}`}
                    style={{ border: `1px ${e.kind === 'pred' ? 'dashed' : 'solid'} var(--border)`, background: 'var(--panel)' }}>
                    {e.kind === 'none' ? <span className="text-[var(--faint)]">no data</span> : <>
                      <div className="flex flex-wrap gap-0.5">{(e.classes || []).map(c => <span key={c} className="w-2.5 h-2.5 rounded-full" title={CLASS_LABEL[c]} style={{ background: CLASS_COLOR[c] }} />)}
                        {(e.unsure || []).map(c => <span key={c} className="w-2.5 h-2.5 rounded-full border" title={`${CLASS_LABEL[c]} (uncertain)`} style={{ borderColor: CLASS_COLOR[c] }} />)}</div>
                      {j > i ? <>
                        {e.kind === 'assessed' && <div className="mono text-[10px] mt-1">{solTxt}</div>}
                        {e.dH != null && <div className="mono text-[10px] text-[var(--dim)]">ΔH<sub>M</sub> {e.dH.toFixed(0)} kJ/mol</div>}
                        {e.kind === 'pred' && <div className="text-[10px] text-[var(--dim)] mt-1">predicted</div>}
                      </> : <>
                        {e.kind === 'assessed' && <div className="mono text-[10px] mt-1">{solTxt}</div>}
                        {e.nst != null && <div className="mono text-[10px] text-[var(--dim)]">{e.nst} DFT-stable{e.gs ? ` · ${e.gs.formula}` : ''}</div>}
                      </>}
                    </>}
                  </td>)
              })}</tr>))}</tbody>
        </table>
        <div className="text-[11px] text-[var(--dim)] mt-2 leading-relaxed">
          Dots: phase-behaviour classes of the binary (CALPHAD labels v2.1; on dashed cells the MAGPIE + hull prediction for unassessed systems, filled = in the conformal set at α = 0.1 with certainty, ring = uncertain). Upper triangle: solubility of the column element in the row element, Miedema equiatomic ΔH. Lower triangle: solubility of the row element in the column element, DFT-stable compounds (MP · OQMD · JARVIS) and the lowest-energy one. Binary behaviour does not determine multicomponent phase stability; it is the starting screen. Click an assessed cell for its full page.
        </div>
      </div>
      <MPCompounds els={E} />
      <SubsystemData els={E} />
    </>
  )
}

// ---------------------------------------------------------------- unassessed systems
function Unassessed() {
  const un = useUnassessed()
  const [q, setQ] = useState('')
  const [sortBy, setSortBy] = useState(3)
  const [only, setOnly] = useState('all')   // all | confident | uncertain
  const rows = useMemo(() => {
    if (!un) return []
    return Object.entries(un.pairs).map(([k, v]) => ({ k, p: v.MAGh.p, set: v.MAGh.set, c9: v.C9h }))
  }, [un])
  if (!un) return <div className="card p-4"><div className="skeleton h-40" /></div>
  const t = q.trim().toLowerCase()
  const vis = rows.filter(r => (!t || r.k.toLowerCase().split('-').some(e => e === t) || r.k.toLowerCase().includes(t))
    && (only === 'all' || (only === 'uncertain' ? r.set.includes(2) : !r.set.includes(2))))
    .sort((a, b) => b.p[sortBy] - a.p[sortBy])
  const exportCSV = () => {
    const txt = [['system', ...CLASSES.map(c => `p_${c}`), ...CLASSES.map(c => `set_${c}`)], ...vis.map(r => [r.k, ...r.p, ...r.set.map(x => SET_TEXT[x])])].map(r => r.join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv' })); a.download = 'unassessed_predictions.csv'; a.click()
  }
  return (
    <div className="card p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="inp !py-1 text-[12px] w-44" value={q} onChange={e => setQ(e.target.value)} placeholder="element or system, e.g. Ti" />
        <span className="text-[11px] text-[var(--dim)]">sort by p(</span>
        <select className="sel !py-1 text-[12px]" value={sortBy} onChange={e => setSortBy(+e.target.value)}>{CLASSES.map((c, i) => <option key={c} value={i}>{CLASS_LABEL[c]}</option>)}</select>
        <span className="text-[11px] text-[var(--dim)]">)</span>
        <select className="sel !py-1 text-[12px]" value={only} onChange={e => setOnly(e.target.value)}>
          <option value="all">all</option><option value="confident">conformal set decided for every class</option><option value="uncertain">at least one class undecided</option>
        </select>
        <span className="text-[11.5px] text-[var(--dim)]"><span className="mono">{vis.length}</span> of {rows.length}</span>
        <button className="pill ml-auto" onClick={exportCSV}><Download size={12} /> CSV</button>
      </div>
      <div className="overflow-auto max-h-[620px]">
        <table className="w-full text-[12px]">
          <thead className="text-[var(--dim)] sticky top-0 bg-[var(--panel)]"><tr><th className="text-left font-normal py-1">system</th>
            {CLASSES.map(c => <th key={c} className="text-right font-normal" style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</th>)}<th className="text-left font-normal pl-3">conformal set (α = {un.meta.alpha})</th></tr></thead>
          <tbody>{vis.slice(0, 400).map(r => (
            <tr key={r.k} className="border-t border-[var(--border)]">
              <td className="py-1 mono">{r.k}</td>
              {r.p.map((v, i) => <td key={i} className="py-1 mono text-right" style={{ fontWeight: v >= 0.5 ? 600 : 400 }}>{v.toFixed(3)}</td>)}
              <td className="py-1 pl-3">{CLASSES.map((c, i) => r.set[i] === 1 ? <span key={c} className="mr-1" style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</span> : r.set[i] === 2 ? <span key={c} className="mr-1 text-[var(--dim)]">{CLASS_LABEL[c]}?</span> : null)}</td>
            </tr>))}</tbody>
        </table>
        {vis.length > 400 && <div className="text-[11px] text-[var(--dim)] mt-1">first 400 shown; the CSV has all {vis.length}</div>}
      </div>
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">{un.meta.models.MAGh}; out-of-fold macro-F1 of this model on the labelled systems {un.meta.oof_macro.MAGh}. "?" = the conformal set contains both answers for that class. None of these systems has an assessed phase diagram, so none of these entries has been checked.</div>
    </div>
  )
}
