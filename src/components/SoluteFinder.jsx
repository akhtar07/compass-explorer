import React, { useEffect, useMemo, useState } from 'react'
import { Download, ChevronDown, ChevronRight, ArrowRight, AlertTriangle } from 'lucide-react'
import { useApp, useUnassessed } from '../lib/app'
import { CLASS_COLOR, CLASS_LABEL } from '../lib/util'
import { useSolubility, useWindows, pct } from './SolubilityPanel'
import { useExpt, hbSol } from './ExptPanel'
import { Ev, PredSet, setText } from './Evidence'
import { KIND, PTYPE, EDGE, sideView, headline, headlineValue, conditions, phaseLines } from '../lib/windows'
import { alloFlag, condCounts, rangeTxt } from '../lib/thread'
import { fzSide, freezeAt, scheil, kDilute } from '../lib/freezing'
import { useFreezing, WHY } from './Freezing'
import { ElPriceCell, CostNote } from './Cost'

// Solute finder: every element in one base metal, as a sortable table of what the assessed binary diagram allows.
// No composite score and no "age-hardening" verdict: each column is one number from windows.json (build_solubility.py,
// verify_windows.py) with its definition, and the order is the column the user picks. The three diagram conditions are
// nested (a solvus; that falls on cooling; with a single-phase window above it) and the last two almost always go
// together, so the table shows the numbers that drive them (boundary kind, solvus maximum, drop, window width) and one
// line of counts instead of three marks. Unassessed partners appear with the predicted conformal set and no window.
// `ctl` ({ base, setBase, picked, toggle }): the design thread drives the base and ticks solutes (step 3 of #/thread).
const key = (a, b) => [a, b].sort().join('-')
const SORTS = {
  drop: ['solvus drop', r => r.ref?.drop ?? -1, -1],
  ref: ['single-phase limit at T_ref', r => (r.ref ? (r.ref.kind === 'c' ? 1 : r.ref.s ?? -1) : -1), -1],
  ext: ['largest single-phase extent', r => r.hv ?? -1, -1],
  mis: ['smallest size misfit', r => r.dr ?? 1e9, 1],
  rho: ['lowest density of the solute', r => r.rho ?? 1e9, 1],
  fr: ['widest equilibrium freezing range', r => r.fe?.eq?.[0] ?? -1, -1],
}

export default function SoluteFinder({ ctl }) {
  const { elements, pairIndex, navigate, route, brief } = useApp()
  const sol = useSolubility(), win = useWindows(), un = useUnassessed(), ex = useExpt(), fz = useFreezing()
  const [cFin, setCF] = useState(null)   // composition of the freezing columns (at.%); until typed, the reference composition of freezing.json
  const cF = cFin != null && isFinite(+cFin) && +cFin >= 0 && +cFin < 100 ? +cFin / 100 : fz?.meta?.c_ref ?? null
  const s0 = ctl?.base || route.params.s || brief?.base
  const syms = useMemo(() => Object.values(elements).filter(e => e.has_data).map(e => e.symbol).sort(), [elements])
  const [base, setBaseS] = useState(s0 && elements[s0]?.has_data ? s0 : 'Al')
  useEffect(() => { if (s0 && elements[s0]?.has_data) setBaseS(s0) }, [s0])   // eslint-disable-line
  const setBase = b => { if (ctl) { ctl.setBase(b); return } setBaseS(b); navigate('design', { s: b, v: 'finder' }, true) }
  const [sort, setSort] = useState('drop')
  const [f, setF] = useState({ cont: false, three: false, light: false, nocmp: false, pred: true })
  const [open, setOpen] = useState(null)
  const rows0 = useMemo(() => {
    if (!sol || !win) return []
    const rb = elements[base]?.density
    return syms.filter(s => s !== base).map(s => {
      const p = pairIndex[key(base, s)], rho = elements[s]?.density ?? null
      if (p) {
        const v = sideView(sol, win, p.pair, base)
        if (!v) return null
        const h = headline(v.w)
        return { s, p, v, h, hv: headlineValue(h), ref: v.w.ref, conds: conditions(v.w), allo: alloFlag(win, base, s), dr: v.dr, rho, lighter: rho != null && rb != null ? rho < rb : null, hb: hbSol(ex, base, s) }
      }
      const u = un?.pairs?.[key(base, s)]
      return u ? { s, u, rho, lighter: rho != null && rb != null ? rho < rb : null, hb: hbSol(ex, base, s) } : null
    }).filter(Boolean)
  }, [sol, win, un, ex, base, syms])   // eslint-disable-line
  const rows = useMemo(() => rows0.map(r => {
    if (!r.p || !fz || cF == null) return r
    const side = fzSide(fz, r.p.pair, base), fe = freezeAt(side, cF)
    return { ...r, fe, fs: fe.status === 'ok' ? scheil(side, cF) : null, kd: kDilute(side) }
  }), [rows0, fz, cF, base])
  if (!sol || !win) return <div className="card p-4"><div className="skeleton h-48" /></div>
  const Tref = rows.find(r => r.v)?.v.w.Tref
  const [, sf, dir] = SORTS[sort]
  const vis = rows.filter(r => (r.p || f.pred) && (!f.cont || r.h?.cont) && (!f.three || r.conds?.every(Boolean)) && (!f.light || r.lighter) && (!f.nocmp || (r.ref && !['ord', 'int'].includes(r.ref.ptype))))
    .sort((a, b) => (a.p ? 0 : 1) - (b.p ? 0 : 1) || dir * (sf(a) - sf(b)) || a.s.localeCompare(b.s))
  const nA = rows.filter(r => r.p).length
  const cc = condCounts(win, base)
  const alloTxt = r => `the second phase (${r.allo.partner}) is an allotrope of ${r.s} itself and ${r.allo.ph} runs continuously from ${base} to ${r.s}: this boundary is the ${r.s} transformation, not a precipitation solvus of a ${base}-rich alloy`
  const refTxt = r => (!r.ref ? `no solid ${base}-rich phase at T_ref` : r.ref.kind === 'c' ? `${r.ref.ph}: continuous` : r.ref.s == null ? `${r.ref.ph}: ${KIND[r.ref.kind]?.label}` : `${r.ref.ph}: ${pct(r.ref.s)}`)
  const extTxt = r => (!r.h || (!r.h.cont && !r.h.best) ? '–' : r.h.cont ? `full (${r.h.cont.map(p => `${p.ph} ${p.cont[0].toFixed(0)}–${p.cont[1].toFixed(0)} K`).join(', ')})` : `${pct(r.h.best.s)} at ${r.h.best.T.toFixed(0)} K`)
  const exportCSV = () => {
    const q = x => (x == null ? '' : `"${String(x).replace(/"/g, '""')}"`)
    const head = ['base', 'solute', 'evidence', 'classes_or_conformal_set', 'T_ref_K', 'phase_at_T_ref', 'boundary_kind_at_T_ref', 'limit_at_T_ref_at_frac', 'partner_phase', 'partner_type', 'largest_extent_at_frac', 'continuous_ranges', 'solvus_max_at_frac', 'solvus_max_T_K', 'solvus_drop_at_frac', 'second_phase_fraction_at_T_ref_for_cmax', 'c_half_at_frac', 'window_lo_K', 'window_hi_K', 'cond_solvus', 'cond_falls', 'cond_window', 'window_width_K', 'caveat', 'size_misfit_pct', 'solute_density_g_cm3', 'goodall_max_at_frac', 'freezing_composition_at_frac', 'liquidus_K', 'solidus_low_K', 'solidus_high_K', 'eq_freezing_range_low_K', 'eq_freezing_range_high_K', 'scheil_range_low_K', 'scheil_range_high_K', 'k_dilute']
    const lines = vis.map(r => r.p ? [base, r.s, 'assessed', r.p.truth.join('+'), Tref, r.ref?.ph, r.ref?.kind && KIND[r.ref.kind]?.label, r.ref?.s, r.ref?.partner, r.ref?.ptype, r.h?.best?.s, (r.h?.cont || []).map(p => `${p.ph} ${p.cont[0]}-${p.cont[1]} K`).join('; '), r.ref?.cmax?.[0], r.ref?.cmax?.[1], r.ref?.drop, r.ref?.f, r.ref?.c_half, r.ref?.win?.[0], r.ref?.win?.[1], ...(r.conds || ['', '', '']), r.ref?.win && r.ref.win[2] === 'v' ? +(r.ref.win[1] - r.ref.win[0]).toFixed(1) : '', r.allo ? `second phase ${r.allo.partner} is an allotrope of the solute: not a precipitation solvus` : '', r.dr, r.rho, r.hb, ...(r.fe?.status === 'ok' ? [cF, +r.fe.TL.toFixed(1), r.fe.TS[0] == null ? '' : +r.fe.TS[0].toFixed(1), +r.fe.TS[1].toFixed(1), +r.fe.eq[0].toFixed(1), r.fe.eq[1] == null ? '' : +r.fe.eq[1].toFixed(1), +r.fs.range[0].toFixed(1), r.fs.range[1] == null ? '' : +r.fs.range[1].toFixed(1)] : [cF, '', '', '', '', '', '', '']), r.kd].map(q).join(',')
      : [base, r.s, 'predicted', setText(r.u.MAGh.set, un.meta.alpha), ...Array(20).fill(''), '', r.rho, r.hb].map(q).join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `solute_finder_${base}.csv`; a.click()
  }
  return (
    <div className="card p-4 flex flex-col gap-3" data-testid="solute-finder">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-[var(--dim)]" htmlFor="sf-base">Base metal</label>
        <select id="sf-base" className="sel" value={base} onChange={e => setBase(e.target.value)}>{syms.map(s => <option key={s}>{s}</option>)}</select>
        <label className="text-xs text-[var(--dim)]" htmlFor="sf-sort">order by</label>
        <select id="sf-sort" className="sel" value={sort} onChange={e => setSort(e.target.value)}>{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <span className="text-[11.5px] text-[var(--dim)]"><span className="mono">{vis.length}</span> of {rows.length} partners · {nA} assessed{Tref != null ? <> · T_ref = <span className="mono">{Tref.toFixed(0)} K</span> (half the melting point of {base})</> : ''}</span>
        <label className="text-xs text-[var(--dim)] inline-flex items-center gap-1.5">freezing range at <input className="inp !w-16 !py-0.5 mono text-[12px]" type="number" inputMode="decimal" min="0" max="50" step="0.5" value={cFin ?? (fz ? +(fz.meta.c_ref * 100).toPrecision(3) : '')} onChange={e => setCF(e.target.value)} aria-label="Composition of the freezing-range columns, atomic per cent of the solute" data-testid="sf-cf" /> at.%</label>
        <button className="pill ml-auto" onClick={exportCSV}><Download size={12} /> CSV</button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px]">
        {[['cont', 'has a continuous range'], ['three', 'solvus that falls on cooling, with a single-phase window above it'], ['light', `solute lighter than ${base}`], ['nocmp', 'second phase is not a compound'], ['pred', 'show unassessed partners']].map(([k, l]) =>
          <label key={k} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={f[k]} onChange={() => setF({ ...f, [k]: !f[k] })} />{l}</label>)}
      </div>
      <div className="text-[11.5px] text-[var(--dim)] leading-relaxed" data-testid="sf-counts">Of the <span className="mono">{cc.n}</span> assessed partners of {base}: <span className="mono">{cc.solvus}</span> are bounded by a solvus at T_ref, <span className="mono">{cc.falls}</span> of those have a solvus that falls on cooling, <span className="mono">{cc.window}</span> of those also have a single-phase window above it at half the solvus maximum{cc.noref ? <>; <span className="mono">{cc.noref}</span> have no solid {base}-rich phase at T_ref</> : ''}. The last two conditions nearly always go together, so read the numbers in the columns, not a count of conditions met.</div>
      <CostNote>Under each symbol: approximate element price per kg (hover for the form and source row).</CostNote>
      <div className="sm:hidden text-[10.5px] text-[var(--dim)]">Wide table: swipe sideways to see every column.</div>
      <div className="overflow-x-auto max-h-[640px] overflow-y-auto" role="region" aria-label={`Solutes in ${base}`} tabIndex={0}>
        <table className="w-full text-[11.5px]" style={{ minWidth: 1180 }}>
          <thead className="text-[var(--dim)] sticky top-0 bg-[var(--panel)] z-[1]"><tr className="align-bottom">
            {ctl && <th className="text-left font-normal py-1 pr-1">use</th>}<th className="text-left font-normal py-1">solute</th><th className="text-left font-normal">class</th>
            <th className="text-right font-normal" title="Single-phase limit of the phase the base has at T_ref, at.% of the solute">limit at T_ref (at.%)</th>
            <th className="text-left font-normal pl-2" title="What bounds the solid solution there">bounded by</th>
            <th className="text-right font-normal" title="Largest single-phase extent of that phase at any temperature, or a continuous range in any phase of the base">largest extent (at.%)</th>
            <th className="text-right font-normal" title="Largest composition on the unbroken solvus branch that holds T_ref, minus the solvus composition at T_ref: the supersaturation an alloy at that maximum has after cooling to T_ref (at.%). A solvus that resumes above a miscibility gap, a transus or an unresolved stretch is not counted.">solvus drop</th>
            <th className="text-right font-normal" title="Lever-rule fraction of the second phase at T_ref for an alloy at the solvus maximum">2nd phase at T_ref</th>
            <th className="text-right font-normal" title="Single-phase interval at half the largest solvus composition: from its lower edge to its upper edge (K)">window at c½ (K)</th>
            <th className="text-right font-normal" title="Largest composition on the unbroken solvus branch that holds T_ref, and the temperature where it is reached. The drop is this value minus the limit at T_ref.">solvus max (at.% at K)</th>
            <th className="text-right font-normal" title="Liquidus minus solidus of the base-rich alloy at the composition set above, from the tie lines of the grid. A span (a to b) where the solidus is an invariant that lies between two isotherms.">freezing range (K)</th>
            <th className="text-right font-normal" title="Scheil-Gulliver estimate of the freezing range at the same composition (no diffusion in the solid, complete mixing in the liquid), down to the first invariant: an upper bound.">Scheil (K)</th>
            <th className="text-right font-normal" title="Partition coefficient: solute in the solid divided by solute in the liquid, on the tie line nearest the pure base. Below 1 the liquid is enriched on freezing.">k</th>
            <th className="text-right font-normal" title="|r_base − r_solute| / r_base, metallic radii">misfit %</th>
            <th className="text-right font-normal" title="Density of the pure solute">ρ g/cm³</th>
            <th className="text-right font-normal" title="Maximum solubility in the room-temperature phase of the base, Goodall 2019 compilation (CC BY 4.0)">Goodall at.%</th>
          </tr></thead>
          <tbody>{vis.map(r => r.p ? (
            <React.Fragment key={r.s}>
              <tr className="border-t border-[var(--border)] align-top hover:bg-[var(--panel2)] cursor-pointer" onClick={() => setOpen(open === r.s ? null : r.s)} data-solute={r.s}>
                {ctl && <td className="py-1 pr-1" onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`Use ${r.s}`} checked={ctl.picked.includes(r.s)} onChange={() => ctl.toggle(r.s)} /></td>}
                <td className="py-1 mono font-semibold whitespace-nowrap">{open === r.s ? <ChevronDown size={11} className="inline" /> : <ChevronRight size={11} className="inline" />} {r.s}<ElPriceCell s={r.s} /></td>
                <td className="py-1"><span className="inline-flex flex-wrap gap-x-1.5">{r.p.truth.map(c => <span key={c} style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c].split(' ')[0]}</span>)}</span></td>
                <td className="py-1 pl-2 mono text-right whitespace-nowrap" data-testid="sf-limit">{refTxt(r)}</td>
                <td className="py-1 pl-2">{r.ref && r.ref.kind !== 'c' ? <>{KIND[r.ref.kind]?.label}{r.ref.partner && !'lg'.includes(r.ref.kind) ? <span className="text-[var(--dim)]"> · {r.ref.partner}{PTYPE[r.ref.ptype] ? ` (${PTYPE[r.ref.ptype]})` : ''}</span> : ''}</> : <span className="text-[var(--dim)]">{r.ref ? 'nothing: one phase' : '–'}</span>}</td>
                <td className="py-1 pl-2 mono text-right">{extTxt(r)}{r.h?.best && !r.h.cont && r.h.best.k !== 'v' ? <span className="font-sans text-[var(--dim)]"> ({KIND[r.h.best.k].label})</span> : ''}</td>
                <td className="py-1 pl-2 mono text-right whitespace-nowrap">{r.ref?.drop != null ? <>{pct(r.ref.drop)}{r.allo && <span className="text-amber-500 font-sans" data-allo="1" title={`Caveat: ${alloTxt(r)}.`}> <AlertTriangle size={10} className="inline -mt-0.5" /> allotrope</span>}</> : '–'}</td>
                <td className="py-1 pl-2 mono text-right">{r.ref?.f != null ? `${(r.ref.f * 100).toFixed(1)} %` : '–'}</td>
                <td className="py-1 pl-2 mono text-right whitespace-nowrap">{r.ref?.win && r.ref.win[2] === 'v' ? <>{r.ref.win[0].toFixed(0)}–{r.ref.win[1].toFixed(0)} <span className="text-[var(--dim)]">({(r.ref.win[1] - r.ref.win[0]).toFixed(0)} wide)</span></> : r.ref?.win ? <span className="text-[var(--dim)]" title={`At ${pct(r.ref.c_half)} at.% the alloy is single-phase from ${r.ref.win[0].toFixed(0)} K (${EDGE[r.ref.win[2]]}): it does not cross the solvus`}>no solvus crossing</span> : '–'}</td>
                <td className="py-1 pl-2 mono text-right whitespace-nowrap">{r.ref?.cmax ? `${pct(r.ref.cmax[0])} at ${r.ref.cmax[1].toFixed(0)}` : '–'}</td>
                <td className="py-1 pl-2 mono text-right whitespace-nowrap" data-fr={r.fe?.status}>{r.fe?.status === 'ok' ? rangeTxt(r.fe.eq) : <span className="font-sans text-[var(--dim)]" title={r.fe ? `Not read: ${WHY[r.fe.status]}.` : ''}>{r.fe ? 'not read' : '–'}</span>}</td>
                <td className="py-1 pl-2 mono text-right whitespace-nowrap">{r.fs?.status === 'ok' ? rangeTxt(r.fs.range) : '–'}</td>
                <td className="py-1 pl-2 mono text-right">{r.kd != null ? r.kd.toPrecision(2) : '–'}</td>
                <td className="py-1 pl-2 mono text-right">{r.dr != null ? r.dr.toFixed(1) : '–'}</td>
                <td className="py-1 pl-2 mono text-right">{r.rho != null ? r.rho.toFixed(2) : '–'}</td>
                <td className="py-1 pl-2 mono text-right">{r.hb === undefined ? '–' : r.hb === 0 ? '0' : pct(r.hb)}</td>
              </tr>
              {open === r.s && <tr className="bg-[var(--panel2)]"><td colSpan={ctl ? 16 : 15} className="px-3 py-2 text-[11.5px] leading-relaxed">
                {phaseLines(r.v.w, pct, r.s).map((t, i) => <div key={i}>{t}.</div>)}
                {r.allo && <div className="text-amber-500" role="note"><AlertTriangle size={11} className="inline -mt-0.5" /> Caveat: {alloTxt(r)}. The solvus drop and the second-phase fraction of this row are not a supersaturation available for ageing.</div>}
                {r.fe && cF != null && <div data-testid="sf-freeze">Freezing at {pct(cF)} at.% {r.s}: {r.fe.status !== 'ok' ? `not read (${WHY[r.fe.status]})` : <>liquidus {r.fe.TL.toFixed(0)} K, solidus {r.fe.TS[0] == null ? `below ${r.fe.TS[1].toFixed(0)} K` : r.fe.TS[1] - r.fe.TS[0] < 0.05 ? `${r.fe.TS[0].toFixed(0)} K` : `${r.fe.TS[0].toFixed(0)} to ${r.fe.TS[1].toFixed(0)} K`}, equilibrium range {rangeTxt(r.fe.eq)} K; Scheil estimate {rangeTxt(r.fs.range)} K (an upper bound){r.fs.last === 'invariant' ? `, liquid remaining at the first invariant ${r.fs.ext ? `${(100 * r.fs.ext.fL).toPrecision(2)} to ` : ''}${(100 * r.fs.fL).toPrecision(2)} % of the atoms` : ''}.</>}</div>}
                {r.ref?.drop != null && <div>Solvus branch of {r.ref.ph} that holds T_ref: up to {pct(r.ref.cmax[0])} at.% at {r.ref.cmax[1].toFixed(0)} K, {pct(r.ref.s)} at.% at T_ref; second phase {r.ref.partner} ({PTYPE[r.ref.ptype]}) at {pct(r.ref.xp)} at.% {r.s}.{r.ref.win ? ` At ${pct(r.ref.c_half)} at.% the single-phase interval runs from ${r.ref.win[0].toFixed(0)} K (${EDGE[r.ref.win[2]]}) to ${r.ref.win[1].toFixed(0)} K (${EDGE[r.ref.win[3]]}).` : ''}</div>}
                <div className="text-[var(--dim)]">Assessment: {r.p.tdb}{r.p.year ? `, ${r.p.year}` : ''}. <button className="link" onClick={e => { e.stopPropagation(); navigate('pair', { pair: r.p.pair, base }) }}>Open {r.p.pair}: diagram and window card <ArrowRight size={10} className="inline" /></button></div>
              </td></tr>}
            </React.Fragment>
          ) : (
            <tr key={r.s} className="border-t border-[var(--border)] align-top" data-solute={r.s} data-unassessed="1">
              {ctl && <td className="py-1 pr-1"><input type="checkbox" aria-label={`Use ${r.s}`} checked={ctl.picked.includes(r.s)} onChange={() => ctl.toggle(r.s)} /></td>}
              <td className="py-1 mono font-semibold whitespace-nowrap pl-[15px]">{r.s}<ElPriceCell s={r.s} /></td>
              <td className="py-1" colSpan={11}><PredSet set={r.u.MAGh.set} alpha={un.meta.alpha} /> <span className="text-[var(--dim)]">no assessment, so no window</span></td>
              <td className="py-1 pl-2 mono text-right">–</td>
              <td className="py-1 pl-2 mono text-right">{r.rho != null ? r.rho.toFixed(2) : '–'}</td>
              <td className="py-1 pl-2 mono text-right">{r.hb === undefined ? '–' : r.hb === 0 ? '0' : pct(r.hb)}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        <Ev k="assessed" /> Every number in an assessed row is read from the pycalphad equilibrium grid of that binary assessment (17.8 K, 0.67 at.%; tie-line ends), for the phase {base} has at T_ref. <b>Limit at T_ref</b>: where that phase stops being single-phase, and what it meets there. <b>Largest extent</b>: the largest such limit at any temperature (a lower bound when it sits at an invariant), or “full” where some phase of {base} is a continuous solid solution with the partner. <b>Solvus drop</b>: largest composition on the unbroken solvus branch that holds T_ref, minus the solvus composition at T_ref; only where the boundary at T_ref is a solvus, never for a transus, a miscibility gap or a solidus. A solvus that resumes above a gap, a transus or an unresolved grid stretch is a different branch and is not counted, so the drop is a lower bound; a change of the second phase along an unbroken solvus does not break it. <b>2nd phase</b>: equilibrium (lever-rule) fraction of the second phase at T_ref in an alloy at the solvus maximum. <b>Window at c½</b>: for an alloy at half that solvus maximum, the single-phase interval from its solvus crossing upwards; "no solvus crossing" where that alloy is already single-phase at T_ref. <b>Solvus max</b>: the top of that solvus branch. A solvus at T_ref, a positive drop and a window above the solvus are what a diagram can show for precipitation from solid solution; they are necessary, not sufficient, because hardening needs fine, usually metastable precipitates that no equilibrium diagram contains. <b>Allotrope caveat</b> (marked beside the drop): the second phase is another allotrope of the solute itself and the phase of {base} runs continuously to the solute, as γ and α in Ni–Fe; that boundary is the solute's transformation, and its drop is not a supersaturation of a {base}-rich alloy. Nothing here predicts strength. Click a row for every phase of {base} with that partner.
        {" "}<b>Freezing range</b>: liquidus minus solidus of the {base}-rich alloy at the composition set above the table, read from the liquid-solid tie lines of the same grid (a span where the solidus is an invariant between two isotherms; “not read” where the first solid is not a solid of {base}); <Ev k="estimate">Scheil</Ev> is the same range for freezing without diffusion in the solid, an upper bound. A wide range goes with hot tearing and segregation in casting, welding and laser fusion; the site sets no limit for “wide”, so order the table by it and read the position. <b>k</b>: solute in the solid over solute in the liquid on the tie line nearest pure {base}.
        Misfit: pymatgen metallic radii. Density: the site's element table. Goodall 2019: literature compilation for the room-temperature phase of the base (CC BY 4.0), shown beside the grid value so that disagreements are visible. <Ev k="predicted" /> rows have no assessed diagram: the conformal set of the MAGPIE + hull classifier is shown and nothing else.
      </div>
    </div>
  )
}
