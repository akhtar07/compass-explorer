import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { LineChart, Wrench, BookOpen, ArrowRight, AlertTriangle, Download, ExternalLink, Box, Info, X, Ruler } from 'lucide-react'
import { useApp } from '../lib/app'
import { BASE_OF as THREAD_BASE } from '../lib/thread'
import { StoryList } from './Story'
import EngChart, { FamilyLegend, BasisBadge, LcaBadge, Marker } from './EngChart'
import { FAMILIES, FAM, famColor, lo, hi, mid, fmtProp, fmtNum, AXIS_ORDER, PROP_SYMBOL, COMPONENTS, COMP, compId, CONSTRAINT_LABEL, OBJECTIVES, indexOf, indexText, evalIndex, rankAll, basesOf,
  guideSlope, CHART_GUIDES, axesFor, SIZING_INPUTS, INPUT_META, sizeComponent, INDEX_SOURCE, isMix, lcaText, objOf } from '../lib/design'

const Component3D = lazy(() => import('./Component3D'))   // three.js: fetched only when a 3D view is actually shown
import { useEngmatCost, CostAxisNote, SizedCostStat, CostTierBadge, MatCostLine, withoutBase } from './Cost'
export const useEngmat = useEngmatCost   // engmat.json with the approximate cost property laid over it (cost.json)

const ASHBY = 'M. F. Ashby, Materials Selection in Mechanical Design (Butterworth-Heinemann)'

export function Disclaimer() {
  return (
    <div className="card px-4 py-2.5 text-[12px] leading-relaxed flex gap-2.5" style={{ borderLeft: '3px solid #f59e0b' }} role="note">
      <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-500" />
      <div><b>First-pass screening, not design allowables.</b> Use it to shortlist candidates and to see why they rank as they do. A real design needs current, certified property data for the exact product form, temper and thickness, plus joints, fatigue, corrosion, temperature and manufacturing. The MIL-HDBK-5J values here are the 2003 edition, superseded by MMPDS.</div>
    </div>
  )
}
export function BiasNote() {
  return <div className="text-[11.5px] text-[var(--dim)] leading-relaxed"><b style={{ color: 'var(--text)' }}>Mind the basis.</b> Handbook metals carry <BasisBadge basis="minimum" /> strengths (statistical design minima), while woods, pure elements, literature alloys and polymers carry <BasisBadge basis="typical" /> or <BasisBadge basis="measured" /> values, and ceramics carry <BasisBadge basis="evaluated" /> values, the oxides for a fully dense body. A minimum is lower than a typical value of the same material, so a mixed ranking is biased against the handbook metals. Compare like with like, or read the gap as a lower bound.</div>
}
// shown by the designer and the case studies: how an index treats the brittle families (ceramics)
export function BrittleNote({ usesSigma, nBrittle, nRanked }) {
  if (!nBrittle || (!usesSigma && !nRanked)) return null
  return <div className="text-[11.5px] text-[var(--dim)] leading-relaxed" role="note"><b style={{ color: 'var(--text)' }}>Ceramics and glasses are brittle.</b> {usesSigma
    ? <>This index contains σ, a yield strength. A ceramic or glass has none: its flexural strength (modulus of rupture) and compressive strength are separate properties and are not put in σ's place, so the {nBrittle} ceramics and glasses are listed as not assessable, not ranked against metal yield.</>
    : <>This index uses stiffness only, so {nRanked} ceramics and glasses are ranked. It says nothing about fracture: such a part fails from flaws, its strength in tension or bending scatters and is far below its compressive strength. Look at flexural strength and K<sub>Ic</sub> on the material card before trusting a rank.</>}</div>
}
// shown wherever CO2 or cumulative energy demand is plotted or ranked
export function LcaNote({ n, of }) {
  return <div className="text-[11.5px] text-[var(--dim)] leading-relaxed" role="note"><b style={{ color: 'var(--text)' }}>Two kinds of CO₂ and energy value.</b> Most rest on primary production in the source. Where the source gives no single primary-production value for an element (no primary row, or production split by route including recycled metal), its supply-weighted value is used instead, marked <LcaBadge p={{ lca: 'supply_mix', mix_w: 1, mix_els: [] }} title="supply mix: no single primary-production value in the source" /> (an alloy containing such an element: <LcaBadge p={{ lca: 'supply_mix', mix_w: 0.5, mix_els: [] }} title="part of the composition rests on supply-mix rows" />). Supply-mix values are not directly comparable with primary-production values{n != null ? <>; {n} of the {of} materials here carry one</> : null}.</div>
}
export function DesignSkeleton({ h = 420 }) {
  return (
    <div className="flex flex-col gap-3" role="status" aria-label="Loading engineering materials">
      <div className="skeleton h-10" /><div className="skeleton" style={{ height: h }} /><div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[0, 1, 2, 3].map(i => <div key={i} className="skeleton h-16" />)}</div>
    </div>
  )
}
function csv(name, header, rows) {
  const esc = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[header, ...rows].map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv' })); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
// several handbook tables share a name (one table per product form, temper group or page): the table number or tested condition tells them apart
const subTag = m => (m.id.startsWith('mil:') ? `Table ${m.id.slice(4)}` : m.kind === 'fracture record' ? m.cond?.[0] : m.sub || null)
const FamDot = ({ id, size = 12 }) => { const { theme } = useApp(); return <svg width={size} height={size} className="shrink-0" aria-hidden="true"><Marker shape={FAM[id].shape} x={size / 2} y={size / 2} r={size * 0.3} fill={famColor(id, theme)} stroke="none" /></svg> }

// ---- everything known about one material, with basis, source and locator per value, and links into the phase pages
export function MaterialCard({ m, data, onClose }) {
  const { navigate, pairIndex, useLazyIf } = useApp()
  const ax = data.meta.axes, src = data.meta.sources
  const pr = (m.principal || []).slice(0, 3)
  const TI = useLazyIf('ternindex', pr.length === 3)
  const binaries = []
  for (let i = 0; i < pr.length; i++) for (let j = i + 1; j < pr.length; j++) { const p = pairIndex[`${pr[i]}-${pr[j]}`]; if (p) binaries.push(p.pair) }
  const tern = pr.length === 3 ? [...pr].sort().join('-') : null
  const hasTern = tern && TI?.sys?.[tern]
  const isAlloy = m.family !== 'wood' && m.family !== 'element'
  const keys = AXIS_ORDER.filter(k => m.props[k])
  const where = p => `${p.lca ? `${lcaText(p)}. ` : ''}${src[p.src]?.cite.split(',')[0]}: ${p.loc}${p.orig ? ` (printed: ${p.orig.v ?? `${p.orig.lo}–${p.orig.hi}`} ${p.orig.unit})` : ''}${p.how ? `. ${p.how}` : ''}${p.note ? `. ${p.note}` : ''}`
  return (
    <div className="card p-3 sm:p-4 flex flex-col gap-2 fade-up">
      <div className="flex items-start gap-2">
        <FamDot id={m.family} size={16} />
        <div className="min-w-0">
          <div className="font-semibold text-[14px] leading-tight break-words">{m.name}</div>
          <div className="text-[11.5px] text-[var(--dim)]">{FAM[m.family].label}{m.cond?.length ? ` · ${m.cond.join(', ')}` : ''}{m.kind === 'fracture record' ? ' · fracture-toughness record' : ''}{m.kind === 'literature' ? ' · one published measurement' : ''}{m.kind === 'evaluation' ? ' · evaluated trend values' : ''}{m.kind === 'study' ? ' · measured in one published study' : ''}{m.kind === 'reference material' ? ' · reference material' : ''}</div>
        </div>
        {onClose && <button className="ml-auto tab !p-1.5" onClick={onClose} aria-label="Close"><X size={14} /></button>}
      </div>
      {/* phone: one stacked block per property, nothing to scroll sideways */}
      <dl className="sm:hidden flex flex-col text-[11.5px]" aria-label={`Properties of ${m.name}`}>
        {keys.map(k => { const p = m.props[k]; return (
          <div key={k} className="border-t border-[var(--border)] py-1.5 min-w-0">
            <dt className="text-[var(--dim)]">{ax[k].label.split(' (')[0]}</dt>
            <dd className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className="mono">{fmtProp(p)} <span className="text-[var(--dim)]">{p.fmt ? "per kg" : ax[k].unit}</span>{p.err ? <span className="text-[var(--dim)]"> ±{p.err}</span> : null}</span><BasisBadge basis={p.basis} title={data.meta.basis[p.basis]} /><LcaBadge p={p} both title={data.meta.lca?.[p.lca]} /><CostTierBadge p={p} /></dd>
            <dd className="text-[10.5px] text-[var(--dim)] leading-snug mt-0.5" style={{ overflowWrap: 'anywhere' }}>{where(p)}</dd>
          </div>) })}
      </dl>
      <div className="hidden sm:block overflow-x-auto" role="region" aria-label={`Properties of ${m.name}, with basis and source`} tabIndex={0}>
        <table className="w-full text-[11.5px]">
          <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal py-1">property</th><th className="text-right font-normal">value</th><th className="text-left font-normal pl-2">basis</th><th className="text-left font-normal pl-2">source and locator</th></tr></thead>
          <tbody>{keys.map(k => { const p = m.props[k]; return (
            <tr key={k} className="border-t border-[var(--border)] align-top">
              <td className="py-1 pr-2 whitespace-nowrap">{ax[k].label.split(' (')[0]}</td>
              <td className="py-1 text-right mono whitespace-nowrap">{fmtProp(p)} <span className="text-[var(--dim)]">{p.fmt ? "per kg" : ax[k].unit}</span>{p.err ? <span className="text-[var(--dim)]"> ±{p.err}</span> : null}</td>
              <td className="py-1 pl-2"><span className="inline-flex flex-wrap gap-1"><BasisBadge basis={p.basis} title={data.meta.basis[p.basis]} /><LcaBadge p={p} both title={data.meta.lca?.[p.lca]} /><CostTierBadge p={p} /></span></td>
              <td className="py-1 pl-2 text-[10.5px] text-[var(--dim)] min-w-[180px]">{where(p)}</td>
            </tr>) })}
          </tbody>
        </table>
      </div>
      {!m.props.cost && <MatCostLine id={m.id} />}
      {FAM[m.family].brittle && <div className="text-[11px] text-[var(--dim)] leading-snug flex gap-1.5"><Info size={12} className="mt-0.5 shrink-0" /><span><b style={{ color: 'var(--text)' }}>Brittle material: no yield strength.</b> Its flexural strength (modulus of rupture) and compressive strength are listed as their own properties and are not used as σ. Indices that contain σ report it as not assessable; indices built on stiffness rank it.</span></div>}
      {m.flags?.map((f, i) => <div key={i} className="text-[11px] text-amber-500 flex gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{f}</div>)}
      {m.doi && <a className="link text-[11.5px] inline-flex items-center gap-1" href={`https://doi.org/${m.doi}`} target="_blank" rel="noreferrer"><ExternalLink size={11} /> original paper (doi:{m.doi})</a>}
      {isAlloy && (pr.length > 1 || m.base) && (
        <div className="text-[11.5px] border-t border-[var(--border)] pt-2">
          <div className="text-[var(--dim)] mb-1">Phase behaviour of the constituent binaries, not of the grade{pr.length > 1 ? ` (principal elements by mass: ${pr.join(', ')})` : ''}:</div>
          <div className="flex flex-wrap gap-1.5">
            {binaries.map(b => <button key={b} className="pill mono hover:border-[var(--border-strong)]" onClick={() => navigate('pair', b)}>{b}</button>)}
            {pr.length > 1 && !binaries.length && <span className="text-[var(--dim)]">none of these binaries is in the assessed set</span>}
            {hasTern && <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('maps', { s: tern })}>Phase map {tern} <ArrowRight size={11} /></button>}
            {(m.base || pr[0]) && <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('table', { a: m.base || pr[0] })}>{m.base || pr[0]} with every partner <ArrowRight size={11} /></button>}
          </div>
        </div>)}
    </div>
  )
}

// =====================================================================================================
// Materials chart: the engineering-materials layer of the Ashby page
export function EngLayer({ seg }) {
  const data0 = useEngmat()
  const [baseIn, setBaseIn] = useState(true)   // cost axis: base-metal estimates (aluminium, magnesium, beryllium records) are plotted, marked, unless switched off
  const data = baseIn ? data0 : withoutBase(data0)
  const { route, navigate } = useApp()
  const [xKey, setX] = useState(route.params.x && AXIS_ORDER.includes(route.params.x) ? route.params.x : 'rho')
  const [yKey, setY] = useState(route.params.y && AXIS_ORDER.includes(route.params.y) ? route.params.y : 'E')
  const [hidden, setHidden] = useState(new Set())
  const [gi, setGi] = useState(-1)
  const [c, setC] = useState(null)
  const [sel, setSel] = useState(null)
  const guides = CHART_GUIDES.map((g, i) => ({ ...g, i })).filter(g => g.x === xKey && g.y === yKey)
  useEffect(() => { setGi(guides.length ? guides[Math.min(1, guides.length - 1)].i : -1); setC(null) }, [xKey, yKey])   // eslint-disable-line
  const G = gi >= 0 ? CHART_GUIDES[gi] : null
  const guide = G ? { e: G.e, slope: guideSlope(G.e, xKey, yKey), c } : null
  const rows = useMemo(() => {
    if (!data) return []
    const ms = data.materials.filter(m => m.props[xKey] && m.props[yKey] && !hidden.has(m.family))
    if (!G) return ms.map(m => ({ m })).sort((a, b) => mid(b.m.props[yKey]) - mid(a.m.props[yKey]))
    return ms.map(m => ({ m, ...evalIndex(m, G.e) })).filter(r => !r.missing).sort((a, b) => b.mid - a.mid)
  }, [data, xKey, yKey, hidden, gi])   // eslint-disable-line
  if (!data) return <div className="flex flex-col gap-3">{seg}<DesignSkeleton /></div>
  const ax = data.meta.axes
  const M0 = G && c != null ? Math.pow(10, G.e[yKey] * c) : null
  const nPass = M0 != null ? rows.filter(r => r.lo >= M0).length : null, nStr = M0 != null ? rows.filter(r => r.lo < M0 && r.hi >= M0).length : null
  const counts = Object.fromEntries(FAMILIES.map(f => [f.id, data.materials.filter(m => m.family === f.id && m.props[xKey] && m.props[yKey]).length]))
  const selM = sel && data.materials.find(m => m.id === sel)
  const lcaAx = [xKey, yKey].filter(k => k === 'co2' || k === 'ced')
  const pick = k => <select className="sel min-w-0 flex-1" value={k === 'x' ? xKey : yKey} onChange={e => (k === 'x' ? setX : setY)(e.target.value)} aria-label={`${k} axis`}>
    {AXIS_ORDER.filter(a => ax[a]).map(a => <option key={a} value={a}>{ax[a].label} ({ax[a].n})</option>)}</select>
  return (
    <div className="flex flex-col gap-3">
      <div className="card p-3 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1 mr-auto">
            <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><LineChart size={13} className="text-[var(--accent)]" /> Materials chart · engineering materials</div>
            <div className="text-[12px] text-[var(--dim)] max-w-3xl leading-relaxed">{data.meta.n} materials from open, citable sources. A point is one value, a bar or ellipse is a published range, the shaded field is the family. Hover for the basis and source of every number.</div>
          </div>
          {seg}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px]">
          <label className="flex items-center gap-1.5 min-w-0 max-w-full"><span className="text-[var(--dim)]">y</span>{pick('y')}</label>
          <label className="flex items-center gap-1.5 min-w-0 max-w-full"><span className="text-[var(--dim)]">x</span>{pick('x')}</label>
          {guides.length > 0 && (
            <label className="flex items-center gap-1.5 min-w-0 max-w-full"><span className="text-[var(--dim)] shrink-0">index line</span>
              <select className="sel min-w-0 flex-1" value={gi} onChange={e => { setGi(+e.target.value); setC(null) }}>
                <option value={-1}>none</option>{guides.map(g => <option key={g.i} value={g.i}>{indexText(g.e)} · {g.use}</option>)}
              </select></label>)}
          <button className="pill hover:border-[var(--border-strong)] ml-auto" onClick={() => csv(`materials_${yKey}_vs_${xKey}.csv`, ['name', 'family', `${xKey}_lo`, `${xKey}_hi`, `${xKey}_basis`, `${yKey}_lo`, `${yKey}_hi`, `${yKey}_basis`, 'x_source', 'y_source'],
            rows.map(({ m }) => [m.name, m.family, lo(m.props[xKey]), hi(m.props[xKey]), m.props[xKey].basis, lo(m.props[yKey]), hi(m.props[yKey]), m.props[yKey].basis, m.props[xKey].loc, m.props[yKey].loc]))}><Download size={12} /> CSV</button>
        </div>
        <FamilyLegend data={data} hidden={hidden} setHidden={setHidden} counts={counts} />
        {rows.length ? <EngChart data={data} xKey={xKey} yKey={yKey} hidden={hidden} guide={guide} onGuide={v => setC(v.c)} selected={sel} onPick={m => setSel(m.id)} labelIds={sel ? [sel] : []} />
          : <div className="text-sm text-[var(--dim)] py-16 text-center">No material in the shown families has both properties from an open source.</div>}
        {G && M0 != null && (
          <div className="text-[12px] leading-relaxed" aria-live="polite">
            <b>{nPass}</b> of {rows.length} pass above the line <span className="mono">{indexText(G.e)} ≥ {fmtNum(M0)}</span> (whole range above it){nStr ? <>, <b>{nStr}</b> straddle it (dashed ring)</> : null}. Drag the line, or focus it and use ↑ ↓. Slope from the index for a {G.use}: {INDEX_SOURCE}, Table {G.t}.
          </div>)}
        {lcaAx.length > 0 && <LcaNote n={rows.filter(r => lcaAx.some(k => isMix(r.m.props[k]))).length} of={rows.length} />}
        {(xKey === 'cost' || yKey === 'cost') && <CostAxisNote data={data} baseIn={baseIn} setBaseIn={setBaseIn} />}
        <BiasNote />
      </div>
      {selM && <MaterialCard m={selM} data={data} onClose={() => setSel(null)} />}
      <div className="card p-3 sm:p-4 overflow-x-auto" role="region" aria-label="Materials shown on the chart, as a table" tabIndex={0}>
        <div className="sm:hidden text-[10.5px] text-[var(--dim)] mb-1">Wide table: swipe sideways to see every column.</div>
        <div className="text-xs font-semibold mb-2">{G ? `Ranked by ${indexText(G.e)}` : `Sorted by ${ax[yKey].label.toLowerCase()}`} · first {Math.min(40, rows.length)} of {rows.length}</div>
        <table className="w-full text-[12px]">
          <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal py-1">material</th><th className="text-left font-normal">family</th>
            <th className="text-right font-normal">{ax[yKey].label} ({ax[yKey].unit})</th><th className="text-right font-normal">{ax[xKey].label} ({ax[xKey].unit})</th>{G && <th className="text-right font-normal">{indexText(G.e)}</th>}</tr></thead>
          <tbody>{rows.slice(0, 40).map(r => (
            <tr key={r.m.id} className="border-t border-[var(--border)] cursor-pointer hover:bg-[var(--panel2)]" onClick={() => setSel(r.m.id)}>
              <td className="py-1 pr-2"><button className="text-left hover:text-[var(--accent)]" onClick={() => setSel(r.m.id)}>{r.m.name}</button>{subTag(r.m) && <span className="block text-[10.5px] text-[var(--dim)]">{subTag(r.m)}</span>}</td>
              <td className="pr-2 whitespace-nowrap"><span className="inline-flex items-center gap-1.5"><FamDot id={r.m.family} />{FAM[r.m.family].label}</span></td>
              <td className="text-right mono whitespace-nowrap">{fmtProp(r.m.props[yKey])} <BasisBadge basis={r.m.props[yKey].basis} /><LcaBadge p={r.m.props[yKey]} /><CostTierBadge p={r.m.props[yKey]} /></td>
              <td className="text-right mono whitespace-nowrap">{fmtProp(r.m.props[xKey])} <BasisBadge basis={r.m.props[xKey].basis} /><LcaBadge p={r.m.props[xKey]} /><CostTierBadge p={r.m.props[xKey]} /></td>
              {G && <td className="text-right mono whitespace-nowrap">{fmtNum(r.lo)}{r.hi !== r.lo ? `–${fmtNum(r.hi)}` : ''}</td>}
            </tr>))}</tbody>
        </table>
      </div>
      <div className="card p-4 text-[11.5px] text-[var(--dim)] leading-relaxed flex flex-col gap-1.5">
        <div><b style={{ color: 'var(--text)' }}>What is here.</b> {data.meta.families.map(f => `${f.label} ${f.n}`).join(' · ')}. Sources: {Object.values(data.meta.sources).map(s => s.cite.split(',').slice(0, 2).join(',')).join('; ')}. Licences, files and verifier are on the Data page.</div>
        <div><b style={{ color: 'var(--text)' }}>Ceramics, glasses and polymers.</b> The {data.meta.n_ceramic} ceramics are NIST evaluations: oxide ceramics with density and elastic moduli of the fully dense body only, and titanium diboride with flexural and compressive strength and K<sub>Ic</sub> as well. The {data.meta.n_glass} glasses are soda-lime-silicate float glasses measured by the US Army Research Laboratory. A ceramic or glass has no yield strength: its flexural strength (modulus of rupture) and compressive strength are separate chart axes and enter no index. The {data.meta.n_polymer} polymers are single measured grades from three open-access studies and one NIST reference material, each on its own specimens (stated on the card), not generic values for the polymer type; none has a CO₂ value, because Nuss and Eckelman cover metals only.</div>
        <div><b style={{ color: 'var(--text)' }}>What is not.</b> Carbide and nitride ceramics, other glasses, elastomers, foams and composites are absent, and so are strengths of the oxide ceramics: no open, redistributable and machine-readable source has passed the licence check yet (candidates and reasons: docs/DATA_LICENCES_design.md). Thermal conductivity and K<sub>Ic</sub> exist for a minority of materials; a material without a property is left off that chart, never guessed.</div>
        <div><button className="link" onClick={() => navigate('designer')}>Open the component designer</button> to rank these materials for a tie, beam, panel, shaft, column, pressure vessel or spring.</div>
      </div>
      <Disclaimer />
    </div>
  )
}

// =====================================================================================================
// static sketch of a component (SVG): used without WebGL, under prefers-reduced-motion, and as the loading state of the 3D view
export function ComponentSketch({ kind, color }) {
  const ink = 'var(--text)', soft = 'var(--border-strong)'
  const A = ({ x1, y1, x2, y2 }) => <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={ink} strokeWidth="2" markerEnd="url(#ah)" />
  const tri = (x, y) => <path d={`M${x} ${y}l-9 14h18z`} fill={soft} />
  return (
    <svg viewBox="0 0 300 200" className="w-full h-full" role="img" aria-label={`Sketch of a ${COMP[kind].label.toLowerCase()}: ${COMP[kind].what}`}>
      <defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill={ink} /></marker></defs>
      {kind === 'tie' && <><rect x="28" y="60" width="10" height="80" fill={soft} /><rect x="38" y="93" width="180" height="14" rx="7" fill={color} /><A x1={222} y1={100} x2={278} y2={100} /></>}
      {kind === 'beam' && <><rect x="40" y="96" width="220" height="20" fill={color} />{tri(52, 118)}{tri(248, 118)}<A x1={150} y1={40} x2={150} y2={92} /></>}
      {kind === 'panel' && <><path d="M40 110L110 80H270L200 110Z" fill={color} /><path d="M40 110H200V117H40Z" fill={color} opacity=".7" /><path d="M200 110L270 80V87L200 117Z" fill={color} opacity=".5" />{tri(52, 119)}{tri(190, 119)}<A x1={155} y1={36} x2={155} y2={90} /></>}
      {kind === 'shaft' && <><rect x="28" y="60" width="10" height="80" fill={soft} /><rect x="38" y="88" width="190" height="24" rx="5" fill={color} /><path d="M246 76a26 26 0 1 1 -2 46" fill="none" stroke={ink} strokeWidth="2" markerEnd="url(#ah)" /></>}
      {kind === 'column' && <><rect x="110" y="170" width="80" height="8" fill={soft} /><rect x="143" y="52" width="14" height="118" fill={color} /><A x1={150} y1={8} x2={150} y2={48} /></>}
      {kind === 'vessel' && <><rect x="60" y="60" width="180" height="84" rx="42" fill={color} opacity=".55" stroke={color} strokeWidth="3" />{[100, 150, 200].map(x => <g key={x}><A x1={x} y1={96} x2={x} y2={70} /><A x1={x} y1={108} x2={x} y2={134} /></g>)}{tri(100, 146)}{tri(200, 146)}</>}
      {kind === 'spring' && <><rect x="100" y="172" width="100" height="7" fill={soft} /><path d={`M120 170${Array.from({ length: 7 }).map((_, i) => `L180 ${162 - i * 16}L120 ${154 - i * 16}`).join('')}`} fill="none" stroke={color} strokeWidth="6" strokeLinejoin="round" /><A x1={150} y1={6} x2={150} y2={44} /></>}
    </svg>
  )
}
function webglOK() { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))) } catch { return false } }
export function ComponentView({ kind, family }) {
  const { theme } = useApp()
  const color = famColor(family || 'steel', theme)
  const [mode, setMode] = useState(() => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'reduced' : webglOK() ? '3d' : 'nogl'))
  return (
    <div className="flex flex-col gap-1">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--panel2)] overflow-hidden" style={{ height: 250 }}>
        {mode === '3d'
          ? <Suspense fallback={<ComponentSketch kind={kind} color={color} />}><Component3D kind={kind} color={color} theme={theme} onFail={() => setMode('nogl')} /></Suspense>
          : <ComponentSketch kind={kind} color={color} />}
      </div>
      <div className="text-[10.5px] text-[var(--dim)] flex items-center gap-1.5 flex-wrap"><Box size={11} />
        {mode === '3d' ? 'Schematic, not to scale. Drag to turn, scroll or pinch to zoom. Arrows: loads; grey: supports.' : mode === 'reduced' ? 'Static sketch (your system asks for reduced motion).' : 'Static sketch (WebGL is not available).'}
        {mode === 'reduced' && webglOK() && <button className="link" onClick={() => setMode('3d')}>show the 3D view</button>}
        {mode === '3d' && <button className="link" onClick={() => setMode('reduced')}>static sketch</button>}
      </div>
    </div>
  )
}

// =====================================================================================================
const LIMITS = [['sy', 'min', 'σ ≥', 'MPa'], ['E', 'min', 'E ≥', 'GPa'], ['kic', 'min', 'K_Ic ≥', 'MPa·m^0.5'], ['rho', 'max', 'ρ ≤', 'g/cm³'], ['co2', 'max', 'CO₂ ≤', 'kg/kg']]

export function ComponentDesigner() {
  const data0 = useEngmat()
  const [baseIn, setBaseIn] = useState(true)   // cost objective: base-metal estimates are ranked, marked, unless switched off
  const data = baseIn ? data0 : withoutBase(data0)
  const { route, navigate, brief } = useApp()
  const q = route.params
  const comp = compId(q.c) || 'beam'
  const cons = COMP[comp].cons[q.k] ? q.k : Object.keys(COMP[comp].cons)[0]
  const obj = objOf(q.o)
  const set = patch => navigate('designer', { c: comp, k: cons, o: obj, m: q.m, ...patch }, true)
  const [hidden, setHidden] = useState(new Set())
  const [limits, setLimits] = useState(() => (brief?.cd && compId(brief.cd[0]) === comp && brief.lim && typeof brief.lim === 'object' ? brief.lim : {}))   // limits of a designer need come back with its brief
  const [nShow, setNShow] = useState(25)
  const [inp, setInp] = useState(() => Object.fromEntries(Object.entries(INPUT_META).map(([k, v]) => [k, v.def])))
  const [showNA, setShowNA] = useState(false)
  const [mixIn, setMixIn] = useState(false)   // CO2 objective: supply-mix values are ranked separately unless asked for
  const idx = indexOf(comp, cons, obj)
  const mixOut = m => obj === 'co2' && !mixIn && isMix(m.props.co2)
  const res = useMemo(() => (data ? rankAll(data.materials.filter(m => !hidden.has(m.family) && !mixOut(m)), idx.e, limits) : null), [data, comp, cons, obj, hidden, limits, mixIn])   // eslint-disable-line
  const nMixOut = data ? data.materials.filter(m => !hidden.has(m.family) && obj === 'co2' && isMix(m.props.co2)).length : 0
  if (!data) return <DesignSkeleton h={520} />
  const { ranked, na, failed } = res
  const selR = ranked.find(r => r.m.id === q.m) || ranked[0]
  const selM = selR?.m
  const [xKey, yKey] = axesFor(idx.e)
  const slope = guideSlope(Object.fromEntries(Object.entries(idx.e).filter(([k]) => k === xKey || k === yKey)), xKey, yKey)
  // on the small chart the line goes through the selected material; with three properties (CO2 objective, spring per mass) no single line exists
  const twoProp = Object.keys(idx.e).length === 2 && slope != null
  const guide = twoProp && selM ? { e: idx.e, slope, c: Math.log10(mid(selM.props[yKey])) - slope * Math.log10(mid(selM.props[xKey])) } : null
  const gmin = Math.min(...ranked.slice(0, nShow).map(r => r.lo)), gmax = Math.max(...ranked.slice(0, nShow).map(r => r.hi))
  const bar = v => (gmax > gmin ? (Math.log10(v) - Math.log10(gmin)) / (Math.log10(gmax) - Math.log10(gmin)) * 100 : 50)
  const C = COMP[comp]
  const naBy = {}
  na.forEach(x => x.missing.forEach(k => { naBy[k] = (naBy[k] || 0) + 1 }))
  const sizeKeys = SIZING_INPUTS[comp][cons] || []
  const siz = selM ? sizeComponent(comp, cons === 'strengthV' ? 'strength' : cons, selM, Object.fromEntries(Object.entries(inp).map(([k, v]) => [k, v * INPUT_META[k].k]))) : null
  const consName = k => `${CONSTRAINT_LABEL[k]}${C.cons[k].name ? `: ${C.cons[k].name}` : ''}`

  return (
    <div className="flex flex-col gap-3">
      <div className="card p-3 sm:p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><Wrench size={13} className="text-[var(--accent)]" /> Component designer · rank materials by an Ashby performance index</div>
        <div className="text-[11.5px] text-[var(--dim)]">Need stresses, fatigue life and a factor of safety for a real part (shaft, spring, bolted joint, pressure cylinder, flywheel, column, gear)? <button className="link" onClick={() => navigate('machine')}>Machine elements <ArrowRight size={11} className="inline" /></button> sizes it and links the passing materials to alloy design.</div>
        <div className="text-[11.5px] flex flex-wrap items-center gap-2" data-testid="designer-thread"><button className="pill hover:border-[var(--border-strong)]" disabled={!selM} title="Writes the component, the constraint, the index, the limits and the selected material into the design brief and opens step 2 (base metal)"
          onClick={() => navigate('thread', { step: 'base' }, false, { ...(brief || {}), v: 1, el: undefined, mode: undefined, in: undefined, load: undefined, fs: undefined, part: C.label, ml: consName(cons), cd: [comp, cons, obj], lim: (L => (Object.keys(L).length ? L : undefined))(Object.fromEntries(Object.entries(limits).filter(([, l]) => l?.min != null || l?.max != null))),
            req: [`maximise M = ${indexText(idx.e)}`, ...LIMITS.filter(([k, mm]) => limits[k]?.[mm] != null).map(([k, mm, lab, unit]) => `${lab} ${limits[k][mm]} ${unit}`)], m: selM.id, mn: selM.name, base: brief?.base || THREAD_BASE[selM.family] })}>
          <ArrowRight size={11} /> {brief ? 'Use this component as the need of the design thread' : 'Design an alloy for this component: start a design thread'}</button>
          <span className="text-[var(--dim)]">carries the component, the index and the selected material ({selM?.name || 'none'}) on to base, elements, windows and the verify list.</span></div>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-3 items-start">
          <div className="flex flex-col gap-2.5 min-w-0">
            <div><div className="text-[11px] text-[var(--dim)] mb-1">1 · Component</div>
              <div className="seg flex-wrap" role="group" aria-label="Component">{COMPONENTS.map(c => <button key={c.id} className={comp === c.id ? 'on' : ''} aria-pressed={comp === c.id} onClick={() => set({ c: c.id, k: undefined, m: undefined })}>{c.label}</button>)}</div>
              <div className="text-[11.5px] text-[var(--dim)] mt-1">{C.what}.</div></div>
            <div className="flex flex-wrap gap-x-5 gap-y-2.5">
              <div className="max-w-full min-w-0"><div className="text-[11px] text-[var(--dim)] mb-1">2 · Constraint (what must not happen)</div>
                <div className="seg flex-wrap" role="group" aria-label="Constraint">{Object.keys(C.cons).map(k => <button key={k} className={cons === k ? 'on' : ''} aria-pressed={cons === k} onClick={() => set({ k, m: undefined })}>{consName(k)}</button>)}</div></div>
              <div className="max-w-full min-w-0"><div className="text-[11px] text-[var(--dim)] mb-1">3 · Objective</div>
                <div className="seg flex-wrap" role="group" aria-label="Objective">
                  {idx.noMass ? <button className="on" aria-pressed="true">{cons.startsWith('fracture') ? 'Largest tolerable flaw' : 'Smallest volume'}</button>
                    : OBJECTIVES.map(o => <button key={o.id} disabled={!!o.off} title={o.off ? `Not available: ${o.off}` : undefined} className={obj === o.id ? 'on' : ''} aria-pressed={obj === o.id} style={o.off ? { opacity: 0.45, cursor: 'not-allowed' } : undefined} onClick={() => !o.off && set({ o: o.id, m: undefined })}>{o.label}</button>)}
                </div></div>
            </div>
          </div>
          <div className="stat lg:max-w-[340px]">
            <div className="text-[11px] text-[var(--dim)]">Maximise the index</div>
            <div className="text-[22px] font-extrabold tracking-tight mono leading-tight mt-0.5">M = {indexText(idx.e)}</div>
            <div className="text-[10.5px] text-[var(--dim)] mt-1 leading-snug">{PROP_SYMBOL.rho} density, E Young's modulus, G shear modulus, σ yield strength (woods: crushing strength along the grain; ceramics and glasses have none and are not ranked by an index that contains σ), K_Ic fracture toughness{obj === 'co2' && !idx.noMass ? ', CO₂ per kg of material made (primary production where the source gives it, otherwise supply mix, marked; mass × CO₂ per kg is minimised)' : ''}. Index as tabulated in {INDEX_SOURCE}, Table {idx.table}{obj === 'co2' && !idx.noMass ? ', with ρ replaced by ρ × CO₂ as that appendix prescribes' : ''}; derivation in docs/DESIGN_INDICES.md of the repository.</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px] border-t border-[var(--border)] pt-2.5">
          <span className="text-[var(--dim)]">Hard limits</span>
          {LIMITS.map(([k, mm, lab, unit]) => (
            <label key={k} className="flex items-center gap-1"><span className="mono">{lab}</span>
              <input className="inp w-[72px]" type="number" min="0" step="any" inputMode="decimal" placeholder="any" aria-label={`${lab} ${unit}`} value={limits[k]?.[mm] ?? ''}
                onChange={e => setLimits(l => ({ ...l, [k]: { [mm]: e.target.value === '' ? null : +e.target.value } }))} /><span className="text-[var(--dim)] text-[11px]">{unit}</span></label>))}
          {Object.values(limits).some(l => l.min != null || l.max != null) && <button className="link" onClick={() => setLimits({})}>clear</button>}
        </div>
        <FamilyLegend data={data} hidden={hidden} setHidden={setHidden} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-3 items-start">
        <div className="card p-3 sm:p-4 flex flex-col gap-2 min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <div className="text-xs font-semibold">Ranking · {ranked.length} assessable</div>
            <div className="text-[11.5px] text-[var(--dim)]">{failed.length} screened out by the limits · <button className="link" onClick={() => setShowNA(v => !v)} aria-expanded={showNA}>{na.length} not assessable</button>{obj === 'co2' && nMixOut > 0 && <> · <button className="link" onClick={() => setMixIn(v => !v)} aria-pressed={mixIn}>{mixIn ? `${nMixOut} supply-mix CO₂ values included (show primary production only)` : `${nMixOut} with a supply-mix CO₂ value not ranked (include them)`}</button></>}{idx.e.cost != null && <> · <button className="link" data-testid="cost-base-link" onClick={() => setBaseIn(v => !v)} aria-pressed={baseIn}>{baseIn ? `${ranked.filter(r => r.m.props.cost?.tier === 'base').length} base-metal cost estimates ranked, marked (leave them out)` : 'base-metal cost estimates not ranked (include them)'}</button></>}</div>
            <button className="pill hover:border-[var(--border-strong)] ml-auto" onClick={() => csv(`ranking_${comp}_${cons}_${obj}.csv`, ['rank', 'tie', 'material', 'family', 'M_low', 'M_high', 'bases'],
              ranked.map(r => [r.rank, r.tie ? 'tie' : '', r.m.name, r.m.family, r.lo, r.hi, basesOf(r.m, idx.e).map(([s, b, p]) => `${s} ${b}${p.lca ? `, ${p.lca === 'primary' ? 'primary production' : 'supply mix'}` : ''}${p.tier === 'base' ? ', base metal only' : ''}`).join('; ')]))}><Download size={12} /> CSV</button>
          </div>
          {showNA && (
            <div className="stat text-[11.5px] leading-relaxed">
              <b>Not assessable is not a fail.</b> These materials lack a property the index or a limit needs, so they are neither passed nor ranked:{' '}
              {Object.entries(naBy).map(([k, n]) => `${n} without ${data.meta.axes[k].label.toLowerCase()}`).join(', ')}.
            </div>)}
          <div className="text-[11px] text-[var(--dim)]">The bar spans the index at the two ends of each property range (log scale). Overlapping bars are a tie and share a rank.</div>
          <ol className="flex flex-col">
            {ranked.slice(0, nShow).map(r => { const on = selM?.id === r.m.id; return (
              <li key={r.m.id}>
                <button onClick={() => set({ m: r.m.id })} aria-pressed={on} className="w-full text-left grid grid-cols-[34px_minmax(0,1fr)] sm:grid-cols-[34px_minmax(0,1.2fr)_minmax(90px,1fr)] gap-x-2 items-center px-2 py-1.5 rounded-lg border-t border-[var(--border)] hover:bg-[var(--panel2)]"
                  style={on ? { background: 'var(--panel2)', boxShadow: 'inset 3px 0 0 var(--accent)' } : undefined}>
                  <span className="mono text-[12px] text-[var(--dim)]">{r.tie ? '=' : ''}{r.rank}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-[12.5px] font-medium"><FamDot id={r.m.family} /><span className="truncate">{r.m.name}</span></span>
                    <span className="flex flex-wrap items-center gap-1 mt-0.5 text-[10.5px] text-[var(--dim)]">{subTag(r.m) && <span className="mr-1">{subTag(r.m)}</span>}{basesOf(r.m, idx.e).map(([s, b, p]) => <span key={s} className="inline-flex items-center gap-0.5"><span className="mono">{s}</span><BasisBadge basis={b} /><LcaBadge p={p} /><CostTierBadge p={p} /></span>)}</span>
                  </span>
                  <span className="col-span-2 sm:col-span-1 flex items-center gap-2 mt-1 sm:mt-0">
                    <span className="relative flex-1 h-3 rounded bg-[var(--cell)]" aria-hidden="true">
                      <span className="absolute top-0.5 bottom-0.5 rounded" style={{ left: `${bar(r.lo)}%`, width: `max(4px, ${bar(r.hi) - bar(r.lo)}%)`, background: 'var(--accent)' }} />
                    </span>
                    <span className="mono text-[11px] whitespace-nowrap w-[92px] text-right">{fmtNum(r.lo)}{r.hi !== r.lo ? `–${fmtNum(r.hi)}` : ''}</span>
                  </span>
                </button>
              </li>) })}
          </ol>
          {!ranked.length && <div className="text-sm text-[var(--dim)] py-8 text-center">No material is assessable with these limits and families.</div>}
          {ranked.length > nShow && <button className="link text-[12px] self-start" onClick={() => setNShow(n => n + 50)}>show {Math.min(50, ranked.length - nShow)} more of {ranked.length - nShow}</button>}
          {idx.e.co2 != null && <LcaNote n={ranked.filter(r => isMix(r.m.props.co2)).length} of={ranked.length} />}
          {idx.e.cost != null && <CostAxisNote data={data} ranked baseIn={baseIn} setBaseIn={setBaseIn} />}
          <BrittleNote usesSigma={idx.e.sy != null} nBrittle={data.materials.filter(m => FAM[m.family].brittle && !hidden.has(m.family)).length} nRanked={ranked.filter(r => FAM[r.m.family].brittle).length} />
          <BiasNote />
        </div>

        <div className="flex flex-col gap-3 min-w-0">
          {selM && (
            <div className="card p-3 sm:p-4 flex flex-col gap-2">
              <div className="text-xs font-semibold">{data.meta.axes[yKey].label} against {data.meta.axes[xKey].label.toLowerCase()}{guide ? ` · line of equal ${indexText(idx.e)} through the selection` : ''}</div>
              <EngChart data={data} xKey={xKey} yKey={yKey} hidden={hidden} height={300} compact guide={guide} selected={selM.id} onPick={m => set({ m: m.id })} labelIds={[selM.id]} dimBelow={false} />
              <div className="text-[11px] text-[var(--dim)] leading-snug">{guide ? 'Materials above the dashed line beat the selected one on this index; a dashed ring marks those whose range crosses it.' : 'This index combines three properties, so no single line on a two-property chart represents it; use the ranking.'}</div>
            </div>)}
          {selM && (
            <div className="card p-3 sm:p-4 flex flex-col gap-2.5">
              <div className="text-xs font-semibold flex items-center gap-1.5"><Ruler size={13} className="text-[var(--accent)]" /> {C.label} in {selM.name.length > 34 ? selM.name.slice(0, 32) + '…' : selM.name}</div>
              <ComponentView kind={comp} family={selM.family} />
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[12px]">
                {sizeKeys.map(k => <label key={k} className="flex items-center gap-1"><span className="text-[var(--dim)]">{INPUT_META[k].label}</span>
                  <input className="inp w-[76px]" type="number" min="0" step="any" inputMode="decimal" value={inp[k]} onChange={e => setInp(v => ({ ...v, [k]: e.target.value === '' ? '' : Math.max(0, +e.target.value) }))} /><span className="text-[var(--dim)] text-[11px]">{INPUT_META[k].unit}</span></label>)}
              </div>
              {siz ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {siz.dims.map(([l, v, u]) => <div key={l} className="stat"><div className="v mono !text-[17px]">{fmtNum(v)} <span className="text-[11px] font-normal text-[var(--dim)]">{u}</span></div><div className="k">{l}</div></div>)}
                  {siz.mass != null && <div className="stat"><div className="v mono !text-[17px]">{fmtNum(siz.mass)} <span className="text-[11px] font-normal text-[var(--dim)]">kg</span></div><div className="k">Estimated mass</div></div>}
                  <SizedCostStat usd={siz.cost} id={selM.id} p={selM.props.cost} />
                  {siz.co2 != null && <div className="stat"><div className="v mono !text-[17px]">{fmtNum(siz.co2)} <span className="text-[11px] font-normal text-[var(--dim)]">kg CO₂e</span></div><div className="k">Estimated embodied CO₂ of the material ({isMix(selM.props.co2) ? 'supply-mix value, not comparable with primary production' : 'primary production'})</div></div>}
                </div>
              ) : <div className="text-[11.5px] text-[var(--dim)]">Enter positive values to size the section.</div>}
              {siz?.thin > 0.1 && <div className="text-[11px] text-amber-500">Wall / radius = {fmtNum(siz.thin)}: the thin-wall formula no longer applies.</div>}
              <div className="text-[10.5px] text-[var(--dim)] leading-snug flex gap-1.5"><Info size={11} className="shrink-0 mt-0.5" /><span><b>Illustrative estimate.</b> Textbook formulas (axial bar; simply supported beam or panel with a central load; solid round shaft, Tresca; pinned Euler column; thin-walled cylinder with hemispherical caps; elastic energy σ²/2E). No safety factor, no stress concentration, self-weight ignored. Uses the weak end of each property range and the high end of the density.</span></div>
            </div>)}
        </div>
      </div>
      {selM && <MaterialCard m={selM} data={data} />}
      <Disclaimer />
    </div>
  )
}

// =====================================================================================================
// Case studies: presets that open the designer; the text explains the reasoning, the leaders are computed from the data
const CASES = [
  { id: 'beam', c: 'beam', k: 'stiffness', o: 'mass', title: 'A light, stiff beam',
    text: 'A beam of fixed length must not deflect more than a set amount, and its section may grow as needed. For a section of fixed shape, stiffness in bending rises with the square of the section area, so a low-density material can afford a much larger section and still weigh less. The mass of the lightest beam that meets the stiffness scales as ρ/E^½, which is why low density counts for more than high modulus here, and why woods and light alloys compete with steel.',
    ref: 'Index: Ashby, Material and Process Selection Charts (2010), Table A1, beam, section area free.' },
  { id: 'tie', c: 'tie', k: 'strength', o: 'mass', title: 'A light, strong tie',
    text: 'A rod in pure tension fails when the stress reaches the strength. The section needed is the load divided by the strength, so the mass scales as ρ/σ: specific strength decides. There is no geometric leverage in tension, so unlike the beam, density and strength count equally.',
    ref: 'Index: Ashby, Material and Process Selection Charts (2010), Table A2, tie.' },
  { id: 'panel', c: 'panel', k: 'stiffness', o: 'mass', title: 'A light, stiff panel',
    text: 'A flat panel of fixed length and width may only change its thickness. Bending stiffness then rises with the cube of the thickness, and the mass of the lightest adequate panel scales as ρ/E^⅓. Density matters even more than for the beam: a material of half the density can have one eighth of the modulus and still give a panel of the same mass.',
    ref: 'Index: Ashby, Material and Process Selection Charts (2010), Table A1, panel, thickness free.' },
  { id: 'spring', c: 'spring', k: 'strengthV', o: 'mass', title: 'A compact spring',
    text: 'A spring must store elastic energy and give it back, so it must not yield. The energy stored per unit volume at the yield point is σ²/2E: high strength helps twice, and a low modulus helps too, which is why both hardened steels and some low-modulus alloys make good springs. Where weight matters more than space, divide by density as well.',
    ref: 'Index: Ashby, Material and Process Selection Charts (2010), Table A3, springs.' },
  { id: 'lbb', c: 'vessel', k: 'fracture', o: 'mass', title: 'A pressure vessel that leaks before it breaks',
    text: 'A crack in a vessel wall can grow until it penetrates the wall. If the wall is still stable at that point the vessel leaks, the pressure drops and the failure is found; if not, it bursts. Requiring a through-wall crack to be stable while the wall carries its working stress gives the index K_Ic²/σ. A related, simpler test asks only that the wall yields before a crack of given size runs: K_Ic/σ. Both reward toughness and penalise very high strength, the opposite of the lightest-wall index σ/ρ. Only materials with a sourced K_Ic can be ranked.',
    ref: 'Indices: Ashby, Material and Process Selection Charts (2010), Table A5, pressure vessel.' },
  { id: 'co2', c: 'beam', k: 'stiffness', o: 'co2', title: 'A stiff beam with the least embodied CO₂', primaryOnly: true,
    text: 'To minimise the CO₂ released in making the material rather than the mass, multiply the mass of the beam by the CO₂ per kilogram: the density in the index is replaced by ρ × CO₂. The figures are cradle-to-gate values; alloys are composition-weighted estimates, and woods, ceramics, glasses and polymers have no value from this source (it covers metals only), so they are listed as not assessable rather than ranked. Elements for which the source gives no single primary-production value carry a supply-mix value, which is not directly comparable, so the leaders named below are taken from the primary-production values only.',
    ref: 'Index: Ashby, Material and Process Selection Charts (2010), Table A1 with ρ replaced by ρ × CO₂ (appendix introduction). CO₂ data: Nuss and Eckelman, PLoS ONE 9, e101298 (2014), Table S38.' },
]
export function CaseStudies() {
  const data = useEngmat()
  const { navigate } = useApp()
  if (!data) return <DesignSkeleton h={300} />
  return (
    <div className="flex flex-col gap-3">
      <div className="card p-3 sm:p-4 flex flex-col gap-1.5">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><BookOpen size={13} className="text-[var(--accent)]" /> Case studies · worked selections that open in the designer</div>
        <div className="text-[12.5px] text-[var(--dim)] max-w-4xl leading-relaxed">Each case states the function, the constraint and the objective, and the performance index that follows. The method is Ashby's ({ASHBY}); each index was checked against the table of {INDEX_SOURCE}, and re-derived in docs/DESIGN_INDICES.md; the words are ours. The leaders listed under each case are computed in your browser from the current data, so they change when the data does.</div>
      </div>
      <div className="card p-3 sm:p-4 flex flex-col gap-2" data-testid="cases-tours">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><BookOpen size={13} className="text-[var(--accent)]" /> Guided tours · stories told on the real pages</div>
        <div className="text-[12.5px] text-[var(--dim)] max-w-4xl leading-relaxed">A tour opens the pages of the site one after another, marks what to look at and says two sentences about it. Every number in those sentences is read from the page as you see it, so it changes when the data does. Each tour ends where you can start with a part of your own.</div>
        <StoryList />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {CASES.map(cs => {
          const idx = indexOf(cs.c, cs.k, cs.o)
          const pool = cs.primaryOnly ? data.materials.filter(m => !isMix(m.props.co2)) : data.materials
          const nMix = data.materials.length - pool.length
          const { ranked, na } = rankAll(pool, idx.e, {})
          const top = ranked.filter(r => r.rank === 1).filter((r, i, a) => a.findIndex(x => x.m.name === r.m.name) === i)   // handbook tables that share a name are named once
          return (
            <article key={cs.id} className="card entry p-4 flex flex-col gap-2">
              <div className="flex items-start gap-3">
                <div className="w-[92px] h-[64px] shrink-0 rounded-lg bg-[var(--panel2)] border border-[var(--border)] p-1"><ComponentSketch kind={cs.c} color="var(--accent)" /></div>
                <div className="min-w-0"><h2 className="font-semibold text-[15px] leading-tight">{cs.title}</h2>
                  <div className="text-[11.5px] text-[var(--dim)] mt-0.5">{COMP[cs.c].label} · {CONSTRAINT_LABEL[cs.k].toLowerCase()}{COMP[cs.c].cons[cs.k].name ? ` (${COMP[cs.c].cons[cs.k].name})` : ''} · maximise <span className="mono text-[var(--text)]">{indexText(idx.e)}</span></div></div>
              </div>
              <p className="text-[12.5px] leading-relaxed">{cs.text}</p>
              <div className="text-[11.5px]"><span className="text-[var(--dim)]">Sharing the top rank in the current data{cs.primaryOnly ? `, primary-production CO₂ values only (${ranked.length} assessable, ${na.length} not; ${nMix} with a supply-mix value left out, ranked in the designer with a badge)` : ` (${ranked.length} assessable, ${na.length} not)`}: </span>
                {top.slice(0, 5).map((r, i) => <React.Fragment key={r.m.id}>{i > 0 && ', '}<button className="hover:text-[var(--accent)] underline decoration-dotted" onClick={() => navigate('designer', { c: cs.c, k: cs.k, o: cs.o, m: r.m.id })}>{r.m.name}</button></React.Fragment>)}{top.length > 5 ? ` and ${top.length - 5} more` : ''}.</div>
              <div className="flex items-center gap-2 flex-wrap mt-auto pt-1">
                <button className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium chip-grad inline-flex items-center gap-1.5" onClick={() => navigate('designer', { c: cs.c, k: cs.k, o: cs.o })}>Open in the designer <ArrowRight size={13} /></button>
                <span className="text-[10.5px] text-[var(--dim)]">{cs.ref}</span>
              </div>
            </article>)
        })}
      </div>
      <BiasNote />
      <Disclaimer />
    </div>
  )
}
