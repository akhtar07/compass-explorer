import React from 'react'
import { Atom, BookOpen } from 'lucide-react'
import { useApp } from '../lib/app'
import { useExpt } from './ExptPanel'
import { Ev } from './Evidence'

// Empirical multicomponent screen (multi.json from build_multi_data.py, checked by verify_multi_data.py against
// matminer's YangSolidSolution). The formulas mirror build_multi_data.params(); the builder's reference alloys are
// rendered with data-check attributes so the smoke test can compare the browser arithmetic with Python.
export const useMulti = () => useApp().useLazy('multi')
// alloyrecs.json (build_alloyrecs.py -> verify_alloyrecs.py): conventional-alloy records with compositions, and the dilute-alloy threshold
export const useAlloyRecs = () => useApp().useLazy('alloyrecs')

export function parseFormula(f) {
  const out = {}
  const re = /([A-Z][a-z]?)(\d*\.?\d*)/g
  let m, used = ''
  while ((m = re.exec(f))) { if (!m[0]) break; out[m[1]] = (out[m[1]] || 0) + (m[2] ? parseFloat(m[2]) : 1); used += m[0] }
  return used === f.replace(/\s+/g, '') && Object.keys(out).length ? out : null
}

export function params(M, comp) {
  const E = Object.keys(comp).filter(e => comp[e] > 0).sort()
  const tot = E.reduce((s, e) => s + comp[e], 0)
  const c = Object.fromEntries(E.map(e => [e, comp[e] / tot]))
  const el = M.el, R = M.meta.R
  const out = { n: E.length, dS: -R * E.reduce((s, e) => s + c[e] * Math.log(c[e]), 0) }
  const miss = []; let dH = 0
  for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
    const k = `${E[i]}-${E[j]}`; const v = M.dH[k]
    if (v == null) miss.push(k); else dH += 4 * v * c[E[i]] * c[E[j]]
  }
  out.dH = miss.length ? null : dH; out.missing = miss
  const has = f => E.every(e => el[e] && el[e][f] != null)
  if (has('r')) { const rb = E.reduce((s, e) => s + c[e] * el[e].r, 0); out.delta = 100 * Math.sqrt(E.reduce((s, e) => s + c[e] * (1 - el[e].r / rb) ** 2, 0)) } else out.delta = null
  out.Tm = has('Tm') ? E.reduce((s, e) => s + c[e] * el[e].Tm, 0) : null
  out.Omega = out.dH == null || out.Tm == null || out.dH === 0 ? null : out.Tm * out.dS / Math.abs(out.dH * 1000)
  out.VEC = has('VEC') ? E.reduce((s, e) => s + c[e] * el[e].VEC, 0) : null
  if (has('X')) { const xb = E.reduce((s, e) => s + c[e] * el[e].X, 0); out.dX = Math.sqrt(E.reduce((s, e) => s + c[e] * (el[e].X - xb) ** 2, 0)) } else out.dX = null
  return out
}

const PB = new Set(['Ga', 'Ge', 'As', 'Se', 'In', 'Sn', 'Sb', 'Te', 'Tl', 'Pb', 'Bi'])
const FB = new Set(['La', 'Ce', 'Pr', 'Nd', 'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb', 'Lu', 'Th', 'Pa', 'U', 'Np', 'Pu', 'Am'])
const f = (v, d = 2) => (v == null ? '–' : v.toFixed(d))

export function CompositionScreen({ comp }) {
  const M = useMulti()
  const AR = useAlloyRecs()
  const { pairIndex, navigate } = useApp()
  if (!M) return <div className="card p-4"><div className="skeleton h-32" /></div>
  const E = Object.keys(comp).filter(e => comp[e] > 0)
  if (E.length < 2) return null
  const p = params(M, comp)
  const [yz, guo] = M.meta.rules
  const H = M.meta.hits
  const verdict = (ok, txt) => ok == null ? <span className="text-[var(--dim)]">not computable</span> : <span style={{ color: ok ? '#22c55e' : '#ef4444' }}>{ok ? '●' : '○'} {txt}</span>
  const yzOk = p.Omega == null || p.delta == null ? null : p.Omega >= yz.Omega_min && p.delta <= yz.delta_max
  const guoTxt = p.VEC == null ? null : p.VEC >= guo.fcc_min ? 'FCC' : p.VEC < guo.bcc_max ? 'BCC' : 'FCC + BCC'
  const pbEls = E.filter(e => PB.has(e)), fEls = E.filter(e => FB.has(e))
  // dilute-alloy guard: the rules were scored on multi-principal-element alloys; above the threshold they are not applied
  const totC = E.reduce((a, e) => a + comp[e], 0)
  const top = E.reduce((a, e) => (comp[e] > comp[a] ? e : a), E[0])
  const DL = AR?.meta?.dilute
  const dilute = DL ? comp[top] / totC > DL.threshold : null
  const hitNote = `Scored on ${H.n_rows_used} published rows (Machaka et al. 2021): precision ${(100 * H.yz_precision).toFixed(0)} %, recall ${(100 * H.yz_recall).toFixed(0)} % for solid solutions.`
  const rows = [
    ['ΔS_mix (ideal)', `${f(p.dS)} J/(mol K)`, `= ${f(p.dS / M.meta.R)} R`],
    ['ΔH_mix (Miedema, liquid)', p.dH == null ? `missing pairs: ${p.missing.join(', ')}` : `${f(p.dH)} kJ/mol`, 'Σ 4 ΔH_ij c_i c_j'],
    ['δ (size mismatch)', p.delta == null ? '–' : `${f(p.delta)} %`, 'Miracle radii'],
    ['T_m (rule of mixtures)', p.Tm == null ? '–' : `${f(p.Tm, 0)} K`, ''],
    ['Ω = T_m ΔS / |ΔH|', f(p.Omega), ''],
    ['VEC', f(p.VEC), [pbEls.length ? `${pbEls.join(', ')}: filled d shell counted` : '', fEls.length ? `${fEls.join(', ')}: f electrons not counted` : ''].filter(Boolean).join('; ') || 's + p + d'],
    ['Δχ (Pauling)', f(p.dX, 3), ''],
  ]
  return (
    <div className="card p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Atom size={14} className="text-[var(--accent)]" />
        <div className="text-sm font-semibold">Empirical solid-solution screen · {E.length}-component</div>
        <span className="text-[11px] text-[var(--dim)]">literature rules, not the paper's (binary) classifier</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2 text-[12px]">
        <table className="w-full"><tbody>{rows.map(([k, v, n]) => (
          <tr key={k} className="border-t border-[var(--border)]"><td className="py-1 pr-2 text-[var(--dim)]">{k}</td><td className="py-1 mono text-right">{v}</td><td className="py-1 pl-2 text-[10.5px] text-[var(--dim)]">{n}</td></tr>))}
        </tbody></table>
        <table className="w-full"><tbody>
          {dilute == null ? <tr className="border-t border-[var(--border)]"><td colSpan={2} className="py-2"><div className="skeleton h-10" /></td></tr> : dilute ? (
            <tr className="border-t border-[var(--border)]" data-testid="dilute-guard"><td colSpan={2} className="py-1.5 leading-relaxed">
              <div><Ev k="rule" /> <b>Not applied: this is a dilute alloy.</b> {top} is {(100 * comp[top] / totC).toFixed(1)} at.% of it, above the {(100 * DL.threshold).toFixed(0)} at.% limit. {yz.name} and {guo.name} were scored on multi-principal-element alloys: only {DL.all.n_above} of the {DL.all.n_rows.toLocaleString()} measured rows served on this page ({(100 * DL.all.share).toFixed(1)} %) have a largest atomic fraction above that limit, so their hit rates say nothing reliable in this range and no verdict is shown. The {(100 * DL.threshold).toFixed(0)} at.% limit is this site's own cut-off (one element is the majority of the atoms), not a literature value.</div>
              <div className="mt-1">Read the binary windows of {top} with each addition instead:</div>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {E.filter(e => e !== top).map(e => { const p = pairIndex[`${top}-${e}`]; return p ? <button key={e} className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('pair', { pair: p.pair, base: top })}>{top}–{e}: window</button> : <span key={e} className="pill opacity-70" title="No CALPHAD assessment: no window">{top}–{e}: not assessed</span> })}
                <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('design', { s: top, v: 'finder' })}>Solute finder for {top}</button>
              </div>
            </td></tr>
          ) : <>
          <tr className="border-t border-[var(--border)]" title={yz.cite}><td className="py-1 pr-2"><Ev k="rule" note={hitNote} /> {yz.name}<div className="text-[10.5px] text-[var(--dim)]">{yz.text}</div></td><td className="py-1 text-right">{verdict(yzOk, yzOk ? 'solid solution' : 'compounds likely')}</td></tr>
          <tr className="border-t border-[var(--border)]" title={guo.cite}><td className="py-1 pr-2"><Ev k="rule" note={`Names the observed structure of ${(100 * H.guo_accuracy).toFixed(0)} % of ${H.guo_n} solid-solution rows.`} /> {guo.name}<div className="text-[10.5px] text-[var(--dim)]">{guo.text}</div></td><td className="py-1 text-right mono">{guoTxt ?? '–'}</td></tr>
          </>}
          <tr className="border-t border-[var(--border)]"><td colSpan={2} className="py-1.5 text-[10.5px] text-[var(--dim)] leading-relaxed">
            Observed on {H.n_rows_used} published rows of Machaka et al. 2021 (CC BY 4.0; this page's tables): Yang &amp; Zhang flags {(100 * H.yz_recall).toFixed(0)}% of the solid-solution rows, and {(100 * H.yz_precision).toFixed(0)}% of the rows it flags are solid solutions; among the {H.guo_n} solid-solution rows the VEC rule names the observed FCC / BCC / FCC + BCC class for {(100 * H.guo_accuracy).toFixed(0)}%.{H.distinct && <> Counting each distinct composition and observed phase once ({H.distinct.n} pairs; many alloys are reported repeatedly): {(100 * H.distinct.yz_recall).toFixed(0)}%, {(100 * H.distinct.yz_precision).toFixed(0)}% and {(100 * H.distinct.guo_accuracy).toFixed(0)}% of {H.distinct.guo_n}.</>}
          </td></tr>
        </tbody></table>
      </div>
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        ΔH_ij: {M.meta.sources.dH}. Radii: {M.meta.sources.r}. VEC: {M.meta.sources.VEC}. T_m: {M.meta.sources.Tm}. These rules were calibrated on cast multi-principal-element alloys with radius and enthalpy tables that differ between authors, so thresholds near the boundary are not decisive; the VEC rule applies to alloys that are already solid solutions, and the rules say nothing about which intermetallics form. Use the binary edges below and the measured data to see where the risk is. Hover a rule for its reference.
      </div>
      <div className="hidden">{Object.entries(M.check).map(([k, v]) => { const q = params(M, v.comp); return <span key={k} data-check={k} data-js={JSON.stringify([q.dS, q.dH, q.delta, q.Tm, q.Omega, q.VEC, q.dX])} data-py={JSON.stringify([v.dS, v.dH, v.delta, v.Tm, v.Omega, v.VEC, v.dX])} /> })}</div>
    </div>
  )
}

export function SubsystemData({ els }) {
  const ex = useExpt()
  if (!ex) return null
  const S = new Set(els)
  const sub = k => k.split('-').every(e => S.has(e))
  const multi = Object.entries(ex.hfm || {}).filter(([k]) => sub(k)).sort((a, b) => b[0].split('-').length - a[0].split('-').length)
  const bin = Object.entries(ex.hf || {}).filter(([k]) => sub(k))
  const nb = bin.reduce((s, [, v]) => s + v.length, 0)
  return (
    <div className="card p-4 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <BookOpen size={14} className="text-[var(--accent)]" />
        <div className="text-sm font-semibold">Measured formation enthalpies inside this element set</div>
        <span className="text-[11px] text-[var(--dim)]">Kim et al., Sci. Data 4, 170162 (2017), CC BY 4.0</span>
      </div>
      <div className="text-[12px]">{nb} binary measurements in {bin.length} of the binary edges{bin.length ? ` (${bin.map(([k, v]) => `${k} ${v.length}`).join(', ')})` : ''}; {multi.reduce((s, [, v]) => s + v.length, 0)} ternary / quaternary measurements.</div>
      {multi.length > 0 && <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
        <table className="w-full text-[11.5px]">
          <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal">system</th><th className="text-left font-normal">formula</th><th className="text-right font-normal">ΔHf meas. (kJ/mol)</th><th className="text-right font-normal">MP</th><th className="text-right font-normal">OQMD</th><th className="text-left font-normal pl-2">method</th><th className="text-left font-normal">structure</th></tr></thead>
          <tbody>{multi.flatMap(([k, v]) => v.map(r => (
            <tr key={r.id} className="border-t border-[var(--border)]" title={r.cite}>
              <td className="py-1 mono">{k}</td><td className="py-1 mono">{r.f}</td>
              <td className="py-1 mono text-right">{r.H.toFixed(1)}{r.sd != null && <span className="text-[var(--dim)]"> ± {r.sd}</span>}</td>
              <td className="py-1 mono text-right">{r.mp ? r.mp[1].toFixed(1) : '–'}</td><td className="py-1 mono text-right">{r.oqmd ? r.oqmd[1].toFixed(1) : '–'}</td>
              <td className="py-1 pl-2">{r.method}</td><td className="py-1 mono">{[r.ps, r.sg].filter(Boolean).join(' ')}</td></tr>)))}
          </tbody></table>
      </div>}
      <div className="text-[11px] text-[var(--dim)]">Hover a row for the measurement reference. Binary entries are on each system page.</div>
    </div>
  )
}

// ---------------------------------------------------------------- measured multicomponent alloys
// mpea.json (build_mpea_data.py -> verify_mpea_data.py): Borg et al. 2020 and Machaka et al. 2021, both CC BY 4.0,
// one row per published measurement / condition, nominal compositions.
export const useMpea = () => useApp().useLazy('mpea')
const SRCN = { B: 'Borg 2020', M: 'Machaka 2021' }
export function MeasuredAlloys({ comp, setComp }) {
  const D = useMpea()
  const [scope, setScope] = React.useState('within')
  const [phase, setPhase] = React.useState('')
  if (!D) return <div className="card p-4"><div className="skeleton h-24" /></div>
  const E = Object.keys(comp).filter(e => comp[e] > 0).sort()
  const S = new Set(E)
  const tot = E.reduce((s, e) => s + comp[e], 0)
  const c0 = Object.fromEntries(E.map(e => [e, comp[e] / tot]))
  const inScope = r => {
    const ks = Object.keys(r.c)
    if (scope === 'exact') return ks.length === E.length && ks.every(e => S.has(e))
    if (scope === 'within') return ks.length >= 3 && ks.every(e => S.has(e))
    return E.every(e => e in r.c)
  }
  const dist = r => { const u = new Set([...Object.keys(r.c), ...E]); let d = 0; u.forEach(e => { d += Math.abs((r.c[e] || 0) - (c0[e] || 0)) }); return d / 2 }
  const ph = r => r.ph || r.micro || ''
  const all = D.rows.filter(inScope)
  const phases = [...new Set(all.map(ph))].filter(Boolean).sort()
  const vis = all.filter(r => !phase || ph(r) === phase).map(r => ({ r, d: dist(r) })).sort((a, b) => a.d - b.d)
  const nAlloys = new Set(all.map(r => r.k + JSON.stringify(Object.values(r.c)))).size
  const fmtc = c => Object.entries(c).map(([e, x]) => `${e}${(x * 100).toFixed(1).replace(/\.0$/, '')}`).join(' ')
  const proc = r => r.s === 'B' ? r.proc : [r.route === 'AC' ? 'arc-cast' : r.route === 'PM' ? 'powder' : r.route, r.hcw, r.hom ? `homog. ${r.hom}` : '', r.ann ? `anneal ${r.ann}${r.anntime ? ` / ${r.anntime} min` : ''}` : ''].filter(Boolean).join(', ')
  const mech = r => r.s !== 'B' ? '' : [r.HV != null ? `HV ${r.HV}` : '', r.YS != null ? `YS ${r.YS}` : '', r.UTS != null ? `UTS ${r.UTS}` : '', r.el != null ? `ε ${r.el}%` : '', r.YS != null || r.UTS != null ? `(${r.test === 'C' ? 'comp.' : r.test === 'T' ? 'tens.' : r.test || ''}${r.T != null ? ` ${r.T} °C` : ''})` : ''].filter(Boolean).join(' ')
  const exportCSV = () => {
    const q = v => (v == null ? '' : `"${String(v).replace(/"/g, '""')}"`)
    const head = ['source', 'composition_at_frac', 'n_elements', 'phase_as_published', 'processing', 'HV', 'YS_MPa', 'UTS_MPa', 'elongation_pct', 'test', 'test_T_C', 'doi', 'distance_to_target']
    const lines = vis.map(({ r, d }) => [SRCN[r.s], fmtc(r.c), Object.keys(r.c).length, ph(r), proc(r), r.HV, r.YS, r.UTS, r.el, r.test, r.T, r.doi, d.toFixed(4)].map(q).join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `measured_alloys_${E.join('')}_${scope}.csv`; a.click()
  }
  return (
    <div className="card p-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <BookOpen size={14} className="text-[var(--accent)]" />
        <div className="text-sm font-semibold">Measured alloys in this element space</div>
        <Ev k="measured" />
        <span className="text-[11px] text-[var(--dim)]">{D.meta.n_rows.toLocaleString()} published measurements · Borg et al. 2020 and Machaka et al. 2021, CC BY 4.0</span>
        <div className="seg text-[11px] ml-auto">
          {[['exact', 'same elements'], ['within', 'only these elements (3+)'], ['contains', 'containing all of these']].map(([k, l]) =>
            <button key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l}</button>)}
        </div>
        <select className="sel !py-1 text-[11.5px]" value={phase} onChange={e => setPhase(e.target.value)}>
          <option value="">all phases</option>{phases.map(p => <option key={p}>{p}</option>)}
        </select>
        <button className="pill" onClick={exportCSV}>CSV</button>
      </div>
      <div className="text-[12px]">{all.length} rows, {nAlloys} distinct compositions{phase ? `; ${vis.length} with phase ${phase}` : ''}. Sorted by composition distance to the current alloy (half the summed |Δc|); <b>load</b> puts a composition into the designer.</div>
      {vis.length > 0 && <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
        <table className="w-full text-[11.5px]">
          <thead className="text-[var(--dim)] sticky top-0 bg-[var(--panel)]"><tr>
            <th className="text-left font-normal">composition (at.%)</th><th className="text-right font-normal">dist.</th><th className="text-left font-normal pl-2">phase (as published)</th>
            <th className="text-left font-normal">processing</th><th className="text-left font-normal">mechanical</th><th className="text-left font-normal">source</th><th /></tr></thead>
          <tbody>{vis.slice(0, 300).map(({ r, d }, i) => (
            <tr key={i} className="border-t border-[var(--border)] align-top">
              <td className="py-1 mono pr-2">{fmtc(r.c)}</td><td className="py-1 mono text-right">{d.toFixed(2)}</td>
              <td className="py-1 pl-2">{ph(r)}</td><td className="py-1">{proc(r)}</td><td className="py-1 mono text-[10.5px]">{mech(r)}</td>
              <td className="py-1 whitespace-nowrap">{r.doi ? <a className="text-[var(--accent)]" href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer">{SRCN[r.s]}</a> : SRCN[r.s]}</td>
              <td className="py-1"><button className="pill !py-0 text-[10.5px]" onClick={() => setComp(Object.fromEntries(Object.entries(r.c).map(([e, x]) => [e, +(x * 100).toFixed(2)])))}>load</button></td>
            </tr>))}</tbody>
        </table>
      </div>}
      {vis.length > 300 && <div className="text-[11px] text-[var(--dim)]">First 300 shown; the CSV has all {vis.length}.</div>}
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        Nominal compositions; one row per published measurement or condition, nothing merged. Phase labels are those of each dataset (Borg: microstructure, e.g. BCC+Laves; Machaka: BCC_SS, FCC_SS, FCC_PLUS_BCC, Im = contains an intermetallic). The two datasets overlap in part. Mechanical values: HV Vickers hardness, YS / UTS in MPa, ε elongation; comp. / tens. = compression / tension test. Click the source for the original paper.
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- conventional (dilute) alloy records with a composition
// alloyrecs.json: the 312 titanium-alloy records of engmat.json in atomic fractions (MIL-HDBK-5J nominal compositions and
// the Salvador et al. 2021 literature set). The MPEA table above holds no dilute alloy, so without this a composition
// such as Ti90Al5V5 found nothing.
export function ConventionalAlloys({ comp, setComp }) {
  const D = useAlloyRecs()
  const [scope, setScope] = React.useState('within')
  if (!D) return <div className="card p-4"><div className="skeleton h-20" /></div>
  const E = Object.keys(comp).filter(e => comp[e] > 0).sort()
  const S = new Set(E)
  const tot = E.reduce((s, e) => s + comp[e], 0)
  const c0 = Object.fromEntries(E.map(e => [e, comp[e] / tot]))
  const inScope = r => {
    const ks = Object.keys(r.c)
    if (scope === 'exact') return ks.length === E.length && ks.every(e => S.has(e))
    if (scope === 'within') return ks.every(e => S.has(e))
    return E.every(e => e in r.c)
  }
  const dist = r => { const u = new Set([...Object.keys(r.c), ...E]); let d = 0; u.forEach(e => { d += Math.abs((r.c[e] || 0) - (c0[e] || 0)) }); return d / 2 }
  const vis = D.rows.filter(inScope).map(r => ({ r, d: dist(r) })).sort((a, b) => a.d - b.d)
  const fmtc = c => Object.entries(c).map(([e, x]) => `${e}${(x * 100).toFixed(1).replace(/\.0$/, '')}`).join(' ')
  const pv = q => (!q ? '–' : q.v != null ? String(Math.round(q.v)) : `${Math.round(q.lo)}–${Math.round(q.hi)}`)
  const srcN = { mil: 'MIL-HDBK-5J', tilit: 'Salvador 2021' }
  const bases = Object.keys(D.meta.n_by_family)
  const exportCSV = () => {
    const q = v => (v == null ? '' : `"${String(v).replace(/"/g, '""')}"`)
    const head = ['record', 'source', 'composition_at_frac', 'composition_mass_frac', 'condition', 'phases_as_published', 'sy_MPa', 'sy_basis', 'uts_MPa', 'uts_basis', 'E_GPa', 'doi', 'distance_to_target']
    const lines = vis.map(({ r, d }) => [r.name, srcN[r.s] || r.s, fmtc(r.c), Object.entries(r.w).map(([e, x]) => `${e}${x}`).join(' '), (r.cond || []).join('; '), (r.ph || []).join('; '), pv(r.sy), r.sy?.basis, pv(r.uts), r.uts?.basis, pv(r.E), r.doi, d.toFixed(4)].map(q).join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `conventional_alloys_${E.join('')}_${scope}.csv`; a.click()
  }
  return (
    <div className="card p-4 flex flex-col gap-2" data-testid="conv-alloys">
      <div className="flex flex-wrap items-center gap-2">
        <BookOpen size={14} className="text-[var(--accent)]" />
        <div className="text-sm font-semibold">Conventional alloy records in this element space</div>
        <Ev k="measured" />
        <span className="text-[11px] text-[var(--dim)]">{D.meta.n} records with a composition ({D.meta.n_by_source.mil} MIL-HDBK-5J tables, {D.meta.n_by_source.tilit} published measurements of Salvador et al. 2021, CC BY 4.0): titanium alloys only</span>
        <div className="seg text-[11px] ml-auto">
          {[['exact', 'same elements'], ['within', 'only these elements'], ['contains', 'containing all of these']].map(([k, l]) =>
            <button key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l}</button>)}
        </div>
        <button className="pill" onClick={exportCSV}>CSV</button>
      </div>
      <div className="text-[12px]"><span data-testid="conv-count">{vis.length}</span> records. Sorted by composition distance to the current alloy (half the summed |Δc|, atomic fractions); <b>load</b> puts a composition into the designer.{!E.some(e => bases.includes(e.toLowerCase())) && vis.length === 0 ? ' No open composition set is pinned for alloys of the other base metals, so nothing can be listed for them.' : ''}</div>
      {vis.length > 0 && <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
        <table className="w-full text-[11.5px]" style={{ minWidth: 720 }}>
          <thead className="text-[var(--dim)] sticky top-0 bg-[var(--panel)]"><tr>
            <th className="text-left font-normal">alloy</th><th className="text-left font-normal">composition (at.%)</th><th className="text-right font-normal">dist.</th><th className="text-left font-normal pl-2">condition</th>
            <th className="text-right font-normal">σ<sub>y</sub> MPa</th><th className="text-right font-normal">UTS MPa</th><th className="text-left font-normal pl-2">basis</th><th className="text-left font-normal">source</th><th /></tr></thead>
          <tbody>{vis.slice(0, 200).map(({ r, d }) => (
            <tr key={r.id} className="border-t border-[var(--border)] align-top">
              <td className="py-1 pr-2">{r.name}</td><td className="py-1 mono pr-2">{fmtc(r.c)}</td><td className="py-1 mono text-right">{d.toFixed(2)}</td>
              <td className="py-1 pl-2">{[...(r.cond || []), ...(r.ph || [])].join(', ')}</td>
              <td className="py-1 mono text-right">{pv(r.sy)}</td><td className="py-1 mono text-right">{pv(r.uts)}</td>
              <td className="py-1 pl-2">{(r.sy || r.uts) && <span className="text-[10.5px] text-[var(--dim)]" title={D.meta.basis[(r.sy || r.uts).basis]}>{(r.sy || r.uts).basis}</span>}</td>
              <td className="py-1 whitespace-nowrap">{r.doi ? <a className="text-[var(--accent)]" href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer">{srcN[r.s]}</a> : srcN[r.s] || r.s}</td>
              <td className="py-1"><button className="pill !py-0 text-[10.5px]" onClick={() => setComp(Object.fromEntries(Object.entries(r.c).map(([e, x]) => [e, +(x * 100).toFixed(2)])))}>load</button></td>
            </tr>))}</tbody>
        </table>
      </div>}
      {vis.length > 200 && <div className="text-[11px] text-[var(--dim)]">First 200 shown; the CSV has all {vis.length}.</div>}
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        The same records as on the Design pages (engmat.json), with the composition converted to atomic fractions. MIL-HDBK-5J: nominal wt.% from the alloy name, titanium balance, strengths are design minimums of the table (a range covers its product forms and thicknesses). Salvador et al.: one published measurement per row with its DOI, composition from the source's at.% formula. Strength depends on condition and product form; these are records to compare with, not predictions for the composition typed above.
      </div>
    </div>
  )
}

// bmg.json (build_bmg_data.py -> verify_bmg_data.py): Afflerbach et al. 2022 data (Tg, Tx, Tl, Dmax, Rc, DOI per row) and
// Morgan/Schultz et al. 2021 data (Tg, Tx, Tl from full_data.csv with its rotated headers relabelled, Dmax), both CC BY 4.0. Trg = Tg/Tl and dTx = Tx - Tg are computed here from the row.
export const useBmg = () => useApp().useLazy('bmg')
const GSRC = { A: 'Afflerbach et al. 2022', S: 'Morgan et al. 2021' }
export function MetallicGlasses({ comp, setComp }) {
  const D = useBmg()
  const [scope, setScope] = React.useState('within')
  const [sort, setSort] = React.useState('dist')
  if (!D) return <div className="card p-4"><div className="skeleton h-24" /></div>
  const E = Object.keys(comp).filter(e => comp[e] > 0).sort()
  const S = new Set(E)
  const tot = E.reduce((s, e) => s + comp[e], 0)
  const c0 = Object.fromEntries(E.map(e => [e, comp[e] / tot]))
  const inScope = r => {
    const ks = Object.keys(r.c)
    if (scope === 'exact') return ks.length === E.length && ks.every(e => S.has(e))
    if (scope === 'within') return ks.length >= 2 && ks.every(e => S.has(e))
    return E.every(e => e in r.c)
  }
  const dist = r => { const u = new Set([...Object.keys(r.c), ...E]); let d = 0; u.forEach(e => { d += Math.abs((r.c[e] || 0) - (c0[e] || 0)) }); return d / 2 }
  const all = D.rows.filter(inScope).map(r => ({ r, d: dist(r) }))
  const vis = all.slice().sort(sort === 'dmax' ? (a, b) => (b.r.Dmax ?? -1) - (a.r.Dmax ?? -1) || a.d - b.d : (a, b) => a.d - b.d)
  const nAlloys = new Set(all.map(({ r }) => r.k + JSON.stringify(Object.values(r.c)))).size
  const dmax = all.filter(({ r }) => r.Dmax != null).map(({ r }) => r.Dmax)
  const fmtc = c => Object.entries(c).map(([e, x]) => `${e}${(x * 100).toFixed(1).replace(/\.0$/, '')}`).join(' ')
  const n0 = v => (v == null ? '–' : String(Math.round(v)))
  const trg = r => (!r.flag && r.Tg != null && r.Tl != null ? r.Tg / r.Tl : null)
  const dtx = r => (!r.flag && r.Tg != null && r.Tx != null ? r.Tx - r.Tg : null)
  const rc = v => (v == null ? '–' : v >= 1000 ? v.toExponential(1) : String(+v.toPrecision(3)))
  const exportCSV = () => {
    const q = v => (v == null ? '' : `"${String(v).replace(/"/g, '""')}"`)
    const head = ['source', 'formula_as_published', 'composition_at_frac', 'n_elements', 'Tg_K', 'Tx_K', 'Tl_K', 'dTx_K', 'Trg', 'Dmax_mm', 'Rc_K_per_s', 'doi_cited_by_dataset', 'temperature_flag', 'distance_to_target', 'note']
    const lines = vis.map(({ r, d }) => [GSRC[r.s], r.f, fmtc(r.c), Object.keys(r.c).length, r.Tg, r.Tx, r.Tl, dtx(r), trg(r)?.toFixed(4), r.Dmax, r.Rc, r.doi, (r.flag || []).join(' '), d.toFixed(4), r.s === 'S' ? 'Tg/Tx/Tl read from full_data.csv columns tx/tl/tg (its headers are rotated); Dmax from GB_2_data.csv' : ''].map(q).join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `metallic_glasses_${E.join('')}_${scope}.csv`; a.click()
  }
  return (
    <div className="card p-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <BookOpen size={14} className="text-[var(--accent)]" />
        <div className="text-sm font-semibold">Metallic glasses in this element space</div>
        <span className="text-[11px] text-[var(--dim)]">{D.meta.n_rows.toLocaleString()} rows, {D.meta.n_alloys.toLocaleString()} distinct compositions · Afflerbach et al. 2022 and Morgan et al. 2021 data, CC BY 4.0</span>
        <div className="seg text-[11px] ml-auto">
          {[['exact', 'same elements'], ['within', 'only these elements'], ['contains', 'containing all of these']].map(([k, l]) =>
            <button key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l}</button>)}
        </div>
        <div className="seg text-[11px]">
          {[['dist', 'closest first'], ['dmax', 'largest Dmax first']].map(([k, l]) => <button key={k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>{l}</button>)}
        </div>
        <button className="pill" onClick={exportCSV}>CSV</button>
      </div>
      <div className="text-[12px]">{all.length} rows, {nAlloys} distinct compositions{dmax.length ? `; Dmax reported for ${dmax.length}, largest ${Math.max(...dmax)} mm` : ''}. <b>load</b> puts a composition into the designer.</div>
      {vis.length > 0 && <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
        <table className="w-full text-[11.5px]">
          <thead className="text-[var(--dim)] sticky top-0 bg-[var(--panel)]"><tr>
            <th className="text-left font-normal">composition (at.%)</th><th className="text-right font-normal">dist.</th>
            <th className="text-right font-normal">T<sub>g</sub> K</th><th className="text-right font-normal">T<sub>x</sub> K</th><th className="text-right font-normal">ΔT<sub>x</sub></th>
            <th className="text-right font-normal">T<sub>l</sub> K</th><th className="text-right font-normal">T<sub>rg</sub></th><th className="text-right font-normal">D<sub>max</sub> mm</th>
            <th className="text-right font-normal">R<sub>c</sub> K/s</th><th className="text-left font-normal pl-2">source</th><th /></tr></thead>
          <tbody>{vis.slice(0, 300).map(({ r, d }, i) => (
            <tr key={i} className="border-t border-[var(--border)] align-top">
              <td className="py-1 mono pr-2">{fmtc(r.c)}</td><td className="py-1 mono text-right">{d.toFixed(2)}</td>
              <td className="py-1 mono text-right">{n0(r.Tg)}</td><td className="py-1 mono text-right">{n0(r.Tx)}</td><td className="py-1 mono text-right">{n0(dtx(r))}</td>
              <td className="py-1 mono text-right">{n0(r.Tl)}{r.flag && <span className="text-[var(--warn,#d97706)]" title={`temperatures in the source are inconsistent (${r.flag.join(', ')}); ΔTx and Trg not computed`}> ⚠</span>}</td><td className="py-1 mono text-right">{trg(r) == null ? '–' : trg(r).toFixed(3)}</td>
              <td className="py-1 mono text-right font-semibold">{r.Dmax ?? '–'}</td><td className="py-1 mono text-right">{rc(r.Rc)}</td>
              <td className="py-1 pl-2 whitespace-nowrap">{r.doi ? <a className="text-[var(--accent)]" href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer">{GSRC[r.s]}</a> : GSRC[r.s]}</td>
              <td className="py-1"><button className="pill !py-0 text-[10.5px]" onClick={() => setComp(Object.fromEntries(Object.entries(r.c).map(([e, x]) => [e, +(x * 100).toFixed(2)])))}>load</button></td>
            </tr>))}</tbody>
        </table>
      </div>}
      {vis.length > 300 && <div className="text-[11px] text-[var(--dim)]">First 300 shown; the CSV has all {vis.length}.</div>}
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        T<sub>g</sub> glass transition, T<sub>x</sub> onset of crystallisation, T<sub>l</sub> liquidus (K), as reported (they depend on the heating rate of each measurement); ΔT<sub>x</sub> = T<sub>x</sub> − T<sub>g</sub> and T<sub>rg</sub> = T<sub>g</sub>/T<sub>l</sub> are computed here from the row. D<sub>max</sub>: largest fully glassy cast thickness (mm); R<sub>c</sub>: critical cooling rate where given. Afflerbach rows link to the source the dataset cites (often a compilation or handbook); the Morgan et al. rows carry no per-row source. Their temperatures come from the dataset's full_data.csv, whose headers read t<sub>x</sub>, t<sub>g</sub>, t<sub>l</sub> but are rotated: this page reads t<sub>x</sub> as T<sub>g</sub>, t<sub>l</sub> as T<sub>x</sub> and t<sub>g</sub> as T<sub>l</sub>. As labelled, T<sub>g</sub> ≥ T<sub>x</sub> in almost every row and none of the {D.meta.temps_both.n} compositions shared with Afflerbach et al. matches; read this way the temperatures are in order in all but a few rows and {D.meta.temps_both.n_match_1K} of the {D.meta.temps_both.n} match within 1 K. {D.meta.n_in_both} compositions appear in both datasets and are listed twice; where both give D<sub>max</sub> they agree for {D.meta.dmax_both.n_same} of {D.meta.dmax_both.n}. The two datasets share authors and sources, so these matches are not independent confirmation. ⚠ marks {D.meta.n_flagged} rows whose published temperatures are out of order (T<sub>g</sub> ≥ T<sub>x</sub> or T<sub>x</sub> ≥ T<sub>l</sub>) or at or below 300 K; their values are shown as in the source (for Morgan et al., under the reading above), without ΔT<sub>x</sub> and T<sub>rg</sub>. Nominal compositions.
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Materials Project compounds inside the element set
// mpcomp.json (build_alloyspace.py -> verify_alloyspace.py): every MP entry of 2 to 6 elements, all among the 77, one
// release; Ef, E_hull and the on-hull flag (E_hull = 0) are MP's own values, rounded to 4 dp.
export const useMpComp = () => useApp().useLazy('mpcomp')
export function MPCompounds({ els }) {
  const D = useMpComp()
  const [cut, setCut] = React.useState(0)
  if (!D) return <div className="card p-4"><div className="skeleton h-24" /></div>
  const S = new Set(els)
  const all = D.rows.filter(r => r[2].split('-').every(e => S.has(e)))
  const out = [...S].filter(e => !D.meta.elements.includes(e))
  const vis = all.filter(r => (cut === 0 ? r[7] : r[4] != null && r[4] <= cut + 1e-9)).sort((a, b) => b[2].split('-').length - a[2].split('-').length || a[2].localeCompare(b[2]) || a[3] - b[3])
  const byN = {}; vis.forEach(r => { const n = r[2].split('-').length; byN[n] = (byN[n] || 0) + 1 })
  const exportCSV = () => {
    const lines = all.map(r => r.map(v => (v == null ? '' : `"${String(v).replace(/"/g, '""')}"`)).join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([['material_id,formula,chemsys,Ef_eV_atom,E_hull_eV_atom,space_group,theoretical,on_hull_mp', ...lines].join('\n')], { type: 'text/csv' })); a.download = `mp_compounds_${[...S].sort().join('')}.csv`; a.click()
  }
  return (
    <div className="card p-4 flex flex-col gap-2" data-testid="mp-compounds">
      <div className="flex flex-wrap items-center gap-2">
        <Atom size={14} className="text-[var(--accent)]" />
        <div className="text-sm font-semibold">Computed compounds in every subsystem</div>
        <span className="text-[11px] text-[var(--dim)]">Materials Project release {D.meta.db_version}, CC BY 4.0 · {all.length.toLocaleString()} entries with only these elements</span>
        <div className="seg text-[11px] ml-auto">{[[0, 'on the hull'], [0.025, '≤ 25 meV/atom'], [0.05, '≤ 50 meV/atom'], [0.1, '≤ 100 meV/atom']].map(([v, l]) => <button key={v} className={cut === v ? 'on' : ''} onClick={() => setCut(v)}>{l}</button>)}</div>
        <button className="pill" onClick={exportCSV}>CSV</button>
      </div>
      {out.length > 0 && <div className="text-[12px]" style={{ color: 'var(--warn,#d97706)' }}>Not covered: the download holds only the explorer's 77 elements, so no compound containing {out.join(', ')} is listed.</div>}
      <div className="text-[12px]">{vis.length} entries{Object.keys(byN).length ? `: ${Object.entries(byN).sort((a, b) => b[0] - a[0]).map(([n, v]) => `${v} with ${n} elements`).join(', ')}` : ''}.</div>
      {vis.length > 0 && <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
        <table className="w-full text-[11.5px]">
          <thead className="text-[var(--dim)] sticky top-0 bg-[var(--panel)]"><tr><th className="text-left font-normal">system</th><th className="text-left font-normal">formula</th><th className="text-left font-normal">space group</th>
            <th className="text-right font-normal">E<sub>f</sub> (eV/atom)</th><th className="text-right font-normal">E<sub>hull</sub> (meV/atom)</th><th className="text-left font-normal pl-3">entry</th></tr></thead>
          <tbody>{vis.slice(0, 400).map(r => (
            <tr key={r[0]} className="border-t border-[var(--border)]">
              <td className="py-1 mono">{r[2]}</td><td className="py-1 mono">{r[1]}</td><td className="py-1 mono">{r[5] || '–'}</td>
              <td className="py-1 mono text-right">{r[3] == null ? '–' : r[3].toFixed(3)}</td><td className="py-1 mono text-right">{r[7] ? '0 (on hull)' : (r[4] * 1000).toFixed(1)}</td>
              <td className="py-1 pl-3 whitespace-nowrap"><a className="text-[var(--accent)]" href={`https://next-gen.materialsproject.org/materials/${r[0]}`} target="_blank" rel="noreferrer">{r[0]}</a>{r[6] && <span className="text-[10px] text-[var(--dim)]" title="MP marks this structure as theoretical (no ICSD match)"> theor.</span>}</td>
            </tr>))}</tbody>
        </table>
      </div>}
      {vis.length > 400 && <div className="text-[11px] text-[var(--dim)]">First 400 shown; the CSV has all {all.length} entries.</div>}
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        These are the ordered compounds that compete with a solid solution of these elements, as computed by the Materials Project (DFT, 0 K). E<sub>hull</sub> is MP's own distance to its convex hull and "on the hull" is MP's own stability flag, neither recomputed here; a compound on the hull at 0 K can still be absent at processing temperatures, and a disordered solid solution is not an MP entry. "theor." marks structures MP flags as having no experimental (ICSD) counterpart. The binary-system pages use MP, OQMD and JARVIS together; this panel uses MP alone so that all subsystems come from one release.
      </div>
    </div>
  )
}
