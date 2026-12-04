import React from 'react'
import { Atom, BookOpen } from 'lucide-react'
import { useApp } from '../lib/app'
import { useExpt } from './ExptPanel'

// Empirical multicomponent screen (multi.json from build_multi_data.py, checked by verify_multi_data.py against
// matminer's YangSolidSolution). The formulas mirror build_multi_data.params(); the builder's reference alloys are
// rendered with data-check attributes so the smoke test can compare the browser arithmetic with Python.
export const useMulti = () => useApp().useLazy('multi')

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

const PB = new Set(['Ga', 'Ge', 'In', 'Sn', 'Sb', 'Tl', 'Pb', 'Bi', 'Zn', 'Cd', 'Hg', 'As', 'Se', 'Te', 'Si', 'B'])
const f = (v, d = 2) => (v == null ? '–' : v.toFixed(d))

export function CompositionScreen({ comp }) {
  const M = useMulti()
  if (!M) return <div className="card p-4"><div className="skeleton h-32" /></div>
  const E = Object.keys(comp).filter(e => comp[e] > 0)
  if (E.length < 2) return null
  const p = params(M, comp)
  const [yz, guo, zh] = M.meta.rules
  const verdict = (ok, txt) => ok == null ? <span className="text-[var(--dim)]">not computable</span> : <span style={{ color: ok ? '#22c55e' : '#ef4444' }}>{ok ? '●' : '○'} {txt}</span>
  const yzOk = p.Omega == null || p.delta == null ? null : p.Omega >= yz.Omega_min && p.delta <= yz.delta_max
  const zhOk = p.dH == null || p.delta == null ? null : p.dH >= zh.dH_min && p.dH <= zh.dH_max && p.delta <= zh.delta_max
  const guoTxt = p.VEC == null ? null : p.VEC >= guo.fcc_min ? 'FCC' : p.VEC < guo.bcc_max ? 'BCC' : 'FCC + BCC'
  const pbEls = E.filter(e => PB.has(e))
  const rows = [
    ['ΔS_mix (ideal)', `${f(p.dS)} J/(mol K)`, `= ${f(p.dS / M.meta.R)} R`],
    ['ΔH_mix (Miedema, liquid)', p.dH == null ? `missing pairs: ${p.missing.join(', ')}` : `${f(p.dH)} kJ/mol`, 'Σ 4 ΔH_ij c_i c_j'],
    ['δ (size mismatch)', p.delta == null ? '–' : `${f(p.delta)} %`, 'Miracle radii'],
    ['T_m (rule of mixtures)', p.Tm == null ? '–' : `${f(p.Tm, 0)} K`, ''],
    ['Ω = T_m ΔS / |ΔH|', f(p.Omega), ''],
    ['VEC', f(p.VEC), pbEls.length ? `includes ${pbEls.join(', ')}: counts filled d shells` : ''],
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
          <tr className="border-t border-[var(--border)]" title={yz.cite}><td className="py-1 pr-2">{yz.name}<div className="text-[10.5px] text-[var(--dim)]">{yz.text}</div></td><td className="py-1 text-right">{verdict(yzOk, yzOk ? 'solid solution' : 'compounds likely')}</td></tr>
          <tr className="border-t border-[var(--border)]" title={zh.cite}><td className="py-1 pr-2">{zh.name}<div className="text-[10.5px] text-[var(--dim)]">{zh.text}</div></td><td className="py-1 text-right">{verdict(zhOk, zhOk ? 'inside window' : 'outside window')}</td></tr>
          <tr className="border-t border-[var(--border)]" title={guo.cite}><td className="py-1 pr-2">{guo.name}<div className="text-[10.5px] text-[var(--dim)]">{guo.text}</div></td><td className="py-1 text-right mono">{guoTxt ?? '–'}</td></tr>
        </tbody></table>
      </div>
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        ΔH_ij: {M.meta.sources.dH}. Radii: {M.meta.sources.r}. VEC: {M.meta.sources.VEC}. T_m: {M.meta.sources.Tm}. These rules were calibrated on cast multi-principal-element alloys with radius and enthalpy tables that differ between authors, so thresholds near the boundary are not decisive; the rules say nothing about which intermetallics form. Use the binary edges below and the measured data to see where the risk is. Hover a rule for its reference.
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
