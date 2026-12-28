import React, { useEffect, useMemo, useState } from 'react'
import { Boxes, Download, X, ArrowRight } from 'lucide-react'
import { useApp } from '../lib/app'
import { CLASS_COLOR, CLASS_LABEL } from '../lib/util'

// Browse layer for alloys of 3 to 6 (and more) elements. Data: alloyspace.json (build_alloyspace.py ->
// verify_alloyspace.py): one record per element set with the measured alloys (Borg 2020, Machaka 2021), metallic
// glasses (Afflerbach 2022, Morgan 2021), measured formation enthalpies (Kim 2017) and Materials Project compounds.
// Binary edges come from pairs.json (CALPHAD labels v2.1). Nothing here is a model prediction.
export const useAlloySpace = () => useApp().useLazy('alloyspace')
export const PH_COLOR = { FCC: '#3b82f6', BCC: '#f59e0b', FB: '#14b8a6', IM: '#e11d48', O: '#a78bfa', NR: '#6b7280' }
const PH_ORDER = ['FCC', 'BCC', 'FB', 'IM', 'O', 'NR']
const ORDERS = [3, 4, 5, 6, 7]   // 7 = seven or more
const ordOf = n => Math.min(n, 7)
const ordLbl = o => (o === 7 ? '7+' : String(o))
const LAYERS = [['meas', 'any measurement (alloys, glasses, ΔH_f)'], ['mpea', 'measured alloys'], ['glass', 'metallic glasses'], ['kim', 'measured ΔH_f'], ['mp', 'MP compounds of this order'], ['all', 'everything']]
const inLayer = (s, l) => l === 'all' ? true : l === 'meas' ? !!(s.m_rows || s.g_rows || s.k_n) : l === 'mpea' ? !!s.m_rows : l === 'glass' ? !!s.g_rows : l === 'kim' ? !!s.k_n : !!s.mp_n

export default function AlloySpace() {
  const A = useAlloySpace()
  const { elements, pairIndex, navigate, route } = useApp()
  const [ords, setOrds] = useState(new Set([3, 4, 5, 6]))
  const pickOf = e => (e || '').split(',').filter(x => elements[x])
  const [pick, setPick] = useState(() => pickOf(route.params.e))   // #/space?e=Co,Cr,Ni
  useEffect(() => { navigate('space', { e: pick.join(',') }, true) }, [pick])
  useEffect(() => { const q = pickOf(route.params.e); if (q.join(',') !== pick.join(',')) setPick(q) }, [route.params.e])
  const [mode, setMode] = useState('contains')
  const [layer, setLayer] = useState('meas')
  const [ph, setPh] = useState('')
  const [sort, setSort] = useState('comps')
  const [lim, setLim] = useState(100)
  const list = useMemo(() => A ? Object.entries(A.sys).map(([k, s]) => ({ k, E: k.split('-'), ...s })) : [], [A])
  if (!A) return <div className="card p-4"><div className="skeleton h-40" /></div>

  const P = new Set(pick)
  const elOk = r => !pick.length ? true : mode === 'contains' ? pick.every(e => r.E.includes(e)) : r.E.every(e => P.has(e))
  const base = list.filter(r => inLayer(r, layer) && elOk(r) && (!ph || r.m_ph?.[ph]))
  const vis = base.filter(r => ords.has(ordOf(r.n)))
  const keyF = { comps: r => -(r.m_comps || 0) - (r.g_comps || 0), glass: r => -(r.g_dmax ?? -1), mp: r => -(r.mp_n || 0), name: () => 0, n: r => r.n }[sort]
  vis.sort((a, b) => keyF(a) - keyF(b) || a.n - b.n || a.k.localeCompare(b.k))
  const cntOrd = o => base.filter(r => ordOf(r.n) === o).length
  // element frequency inside the current filter (before the element filter, so the picker stays useful)
  const freq = {}
  list.filter(r => inLayer(r, layer) && ords.has(ordOf(r.n)) && (!ph || r.m_ph?.[ph])).forEach(r => r.E.forEach(e => { freq[e] = (freq[e] || 0) + 1 }))
  const fmax = Math.max(1, ...Object.values(freq))
  const edges = E => {
    const o = { a: 0, t: 0, c: {} }
    for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
      o.t++; const p = pairIndex[`${E[i]}-${E[j]}`]
      if (p) { o.a++; p.truth.forEach(c => { o.c[c] = (o.c[c] || 0) + 1 }) }
    }
    return o
  }
  const open = r => navigate('design', r.E.join(''))
  const exportCSV = () => {
    const q = v => (v == null ? '' : `"${String(v).replace(/"/g, '""')}"`)
    const head = ['system', 'n_elements', 'measured_alloy_rows', 'measured_alloy_compositions', ...PH_ORDER.map(g => `compositions_${g}`), 'rows_with_mechanical',
      'glass_rows', 'glass_compositions', 'glass_max_Dmax_mm', 'kim_dHf_measurements', 'mp_entries_this_chemsys', 'mp_stable_this_chemsys',
      ...[2, 3, 4, 5, 6].map(n => `mp_stable_${n}_element_subsystems`), 'mp_not_covered_elements', 'binary_edges', 'binary_edges_assessed', 'edges_intermetallic', 'edges_immiscible']
    const lines = vis.map(r => { const e = edges(r.E); return [r.k, r.n, r.m_rows, r.m_comps, ...PH_ORDER.map(g => r.m_ph?.[g]), r.m_mech, r.g_rows, r.g_comps, r.g_dmax, r.k_n, r.mp_n, r.mp_st,
      ...[2, 3, 4, 5, 6].map(n => r.mp_sub?.[n]), (r.mp_out || []).join(' '), e.t, e.a, e.c.intermetallic || 0, e.c.immiscible || 0].map(q).join(',') })
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `alloy_space_${pick.join('') || 'all'}.csv`; a.click()
  }
  const M = A.meta
  const syms = Object.values(elements).filter(e => freq[e.symbol] || P.has(e.symbol))
  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><Boxes size={13} className="text-[var(--accent)]" /> Alloy space · ternary to senary and beyond</div>
        <div className="text-[12.5px] leading-relaxed max-w-4xl">
          Every element system of three or more components for which there is published data: {M.n_measured.toLocaleString()} systems with measured alloys, metallic glasses or formation enthalpies, and {(M.n_systems - M.n_measured).toLocaleString()} more that have only Materials Project compounds. Pick elements on the table, choose the number of components, and open any system in the designer for its binary edges, empirical solid-solution screen, every measured row, and the computed compounds of all its subsystems.
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {ORDERS.map(o => {
            const nm = Object.entries(M.measured_by_n).filter(([n]) => ordOf(+n) === o).reduce((s, [, v]) => s + v, 0)
            const mpN = o <= 6 ? M.mp.n_by_n[o] : 0
            return <div key={o} className="rounded-lg border border-[var(--border)] px-3 py-2">
              <div className="text-[10.5px] uppercase tracking-wider text-[var(--dim)]">{ordLbl(o)} elements</div>
              <div className="mono text-lg">{nm.toLocaleString()}</div>
              <div className="text-[10.5px] text-[var(--dim)]">systems with measurements · {o <= 6 ? `${mpN.toLocaleString()} MP entries, ${M.mp.n_stable_by_n[o].toLocaleString()} on the hull` : 'MP not searched beyond 6 elements'}</div>
            </div>
          })}
        </div>
      </div>

      <div className="card p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className="text-[var(--dim)]">components</span>
          <div className="seg text-[11.5px]">{ORDERS.map(o => <button key={o} className={ords.has(o) ? 'on' : ''} onClick={() => { const n = new Set(ords); n.has(o) ? n.delete(o) : n.add(o); setOrds(n) }}>{ordLbl(o)} <span className="mono opacity-70">{cntOrd(o)}</span></button>)}</div>
          <span className="text-[var(--dim)] ml-2">data</span>
          <select className="sel !py-1 text-[11.5px]" value={layer} onChange={e => setLayer(e.target.value)}>{LAYERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <span className="text-[var(--dim)] ml-2">elements</span>
          <div className="seg text-[11.5px]">{[['contains', 'contains all picked'], ['within', 'only picked elements']].map(([k, l]) => <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}</div>
          {pick.length > 0 && <button className="pill text-[11px]" onClick={() => setPick([])}><X size={11} /> clear {pick.join(' ')}</button>}
        </div>
        <div className="grid gap-[3px]" style={{ gridTemplateColumns: 'repeat(18, minmax(0, 1fr))', maxWidth: 760 }}>
          {syms.map(e => {
            const on = P.has(e.symbol); const f = freq[e.symbol] || 0
            const row = e.row >= 8 ? e.row + 1 : e.row   // f-block rows are placed below with a gap row
            return <button key={e.symbol} onClick={() => setPick(on ? pick.filter(x => x !== e.symbol) : [...pick, e.symbol])}
              title={`${e.name || e.symbol}: ${f} systems in the current filter`}
              className={`rounded text-[10.5px] mono leading-tight py-1 ${on ? 'ring-2 ring-[var(--accent)]' : ''}`}
              style={{ gridColumn: e.col, gridRow: row, background: f ? `color-mix(in srgb, var(--accent) ${Math.round(12 + 60 * Math.sqrt(f / fmax))}%, var(--panel))` : 'var(--panel2)', opacity: f || on ? 1 : 0.45 }}>
              {e.symbol}<div className="text-[8.5px] opacity-70">{f || ''}</div></button>
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
          <span className="text-[var(--dim)]">observed phase (measured alloys)</span>
          <button className={`pill !py-0.5 ${!ph ? 'ring-1 ring-[var(--accent)]' : ''}`} onClick={() => setPh('')}>any</button>
          {PH_ORDER.map(g => <button key={g} className={`pill !py-0.5 !gap-1 ${ph === g ? 'ring-1 ring-[var(--accent)]' : ''}`} onClick={() => setPh(ph === g ? '' : g)}>
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: PH_COLOR[g] }} />{M.groups[g]}</button>)}
        </div>
        <div className="text-[10.5px] text-[var(--dim)] leading-relaxed max-w-4xl">Phase groups are read from each published label: {M.group_rule} A system is counted under a group when at least one of its compositions was reported with it.</div>
      </div>

      <div className="card p-4 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-sm font-semibold">{vis.length.toLocaleString()} systems</div>
          <span className="text-[11px] text-[var(--dim)]">sorted by</span>
          <div className="seg text-[11px]">{[['comps', 'most compositions'], ['glass', 'largest Dmax'], ['mp', 'most MP entries'], ['n', 'fewest elements'], ['name', 'name']].map(([k, l]) => <button key={k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>{l}</button>)}</div>
          <button className="pill ml-auto" onClick={exportCSV}><Download size={12} /> CSV ({vis.length})</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[11.5px]" data-testid="alloyspace-table">
            <thead className="text-[var(--dim)]"><tr>
              <th className="text-left font-normal">system</th>
              <th className="text-right font-normal" title="distinct nominal compositions (published rows)">measured alloys</th>
              <th className="text-left font-normal pl-3" title="distinct compositions reported in each phase group">observed phases</th>
              <th className="text-right font-normal" title="distinct compositions; largest critical casting thickness">glasses · D<sub>max</sub></th>
              <th className="text-right font-normal" title="Kim et al. 2017 measured formation enthalpies">ΔH<sub>f</sub></th>
              <th className="text-right font-normal pl-3" title="Materials Project entries with exactly these elements (on the hull)">MP entries</th>
              <th className="text-left font-normal pl-3" title="Materials Project compounds on the convex hull in every subsystem, by number of elements">MP stable in subsystems</th>
              <th className="text-left font-normal pl-3" title="binary edges with a CALPHAD label (v2.1) and their classes">binary edges</th>
              <th /></tr></thead>
            <tbody>{vis.slice(0, lim).map(r => {
              const e = edges(r.E); const tot = PH_ORDER.reduce((s, g) => s + (r.m_ph?.[g] || 0), 0)
              return <tr key={r.k} className="border-t border-[var(--border)] align-middle hover:bg-[var(--panel2)]">
                <td className="py-1.5 pr-2"><span className="mono font-semibold">{r.E.join('')}</span> <span className="text-[10px] text-[var(--dim)]">{r.n}</span></td>
                <td className="py-1 mono text-right">{r.m_comps ? <>{r.m_comps}<span className="text-[var(--dim)] text-[10px]"> ({r.m_rows})</span></> : '–'}</td>
                <td className="py-1 pl-3">{tot ? <div className="flex h-2.5 w-28 rounded-sm overflow-hidden gap-[2px]" title={PH_ORDER.filter(g => r.m_ph[g]).map(g => `${M.groups[g]}: ${r.m_ph[g]}`).join('\n')}>
                  {PH_ORDER.filter(g => r.m_ph[g]).map(g => <span key={g} style={{ flex: r.m_ph[g], background: PH_COLOR[g] }} />)}</div> : <span className="text-[var(--faint)]">–</span>}</td>
                <td className="py-1 mono text-right">{r.g_comps ? <>{r.g_comps}{r.g_dmax != null && <span className="text-[var(--dim)]"> · {r.g_dmax} mm</span>}</> : '–'}</td>
                <td className="py-1 mono text-right">{r.k_n || '–'}</td>
                <td className="py-1 mono text-right pl-3">{r.mp_n ? <>{r.mp_n}<span className="text-[var(--dim)]"> ({r.mp_st || 0})</span></> : '–'}</td>
                <td className="py-1 pl-3 mono text-[10.5px]">{r.mp_sub ? Object.entries(r.mp_sub).map(([n, v]) => <span key={n} className="mr-2"><span className="text-[var(--dim)]">{n}-el</span> {v}</span>) : <span className="text-[var(--faint)]">none</span>}
                  {r.mp_out && <span className="text-[var(--warn,#d97706)]" title={`the Materials Project download covers only the explorer's 77 elements; compounds containing ${r.mp_out.join(', ')} are not counted`}> · not covered: {r.mp_out.join(', ')}</span>}</td>
                <td className="py-1 pl-3"><div className="flex items-center gap-1.5"><span className="mono text-[10.5px] text-[var(--dim)]">{e.a}/{e.t}</span>
                  {['isomorphous', 'partial', 'immiscible', 'intermetallic'].filter(c => e.c[c]).map(c => <span key={c} className="mono text-[10.5px]" title={`${e.c[c]} assessed edges ${CLASS_LABEL[c]}`} style={{ color: CLASS_COLOR[c] }}>●{e.c[c]}</span>)}</div></td>
                <td className="py-1 text-right"><button className="pill !py-0 text-[10.5px]" onClick={() => open(r)} title="open in the multicomponent designer (equiatomic)">open <ArrowRight size={10} /></button></td>
              </tr>
            })}</tbody>
          </table>
        </div>
        {vis.length > lim && <button className="pill self-start" onClick={() => setLim(lim + 200)}>show 200 more ({(vis.length - lim).toLocaleString()} left)</button>}
        <div className="text-[11px] text-[var(--dim)] leading-relaxed">
          Measured alloys: distinct nominal compositions (published rows in brackets) from Borg et al. 2020 and Machaka et al. 2021; the two overlap, so a composition reported in both counts once. Glasses: Afflerbach et al. 2022 and Morgan et al. 2021. ΔH<sub>f</sub>: Kim et al. 2017. MP: Materials Project release {M.mp.db_version} ({M.mp.license}), entries whose elements are all among the 77 of this explorer (systems with C, N, P or S, some glasses, are marked "not covered"); "(n)" and the subsystem counts are entries MP itself marks as on its convex hull, taken as served. Disordered solid solutions, which most of these alloys are, are not MP entries, so an empty MP column does not mean an unstable alloy. Binary edges: assessed/total, dots count the CALPHAD classes (v2.1) of the assessed edges. <b>open</b> loads the equiatomic composition into the designer; the measured compositions are listed there.
        </div>
      </div>
    </div>
  )
}
