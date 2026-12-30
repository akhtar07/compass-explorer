import React, { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ClipboardList, Cog, Download, FileText, FlaskConical, GitCompare, Link2, ListChecks, Plus, Printer, Upload as UploadIcon, Wrench, X } from 'lucide-react'
import { useApp, useUnassessed, shareUrl, briefNow, lastBrief } from '../lib/app'
import { CLASS_COLOR, CLASS_LABEL, ARXIV } from '../lib/util'
import { fmtProp, fmtNum, FAMILIES, COMP, compId, CONSTRAINT_LABEL, OBJECTIVES, indexOf, indexText, rankAll, isMix } from '../lib/design'
import { KIND, EDGE, PTYPE, SK } from '../lib/windows'
import { STEPS, MAX_SOL, BASE_OF, ALT, pk, makeData, condCounts, alloFlag, winAt, compOf, formulaOf, edgesOf, verifyItems, candInfo, precedent, homOf } from '../lib/thread'
import { FreezeBlock } from './Freezing'
import { useSolubility, useWindows, pct } from './SolubilityPanel'
import { Ev, EvidenceLegend, PredSet } from './Evidence'
import { BasisBadge } from './EngChart'
import { parseFormula, params } from './Multicomponent'
import SoluteFinder from './SoluteFinder'
import WindowCard from './WindowCard'
import { ElPrice, CostNote, CompCost } from './Cost'

// Design thread (#/thread), report (#/report) and alloy compare (#/alloys). The state of the thread is the design brief
// in the address (b=): part and requirement (written by Machine elements or the Component designer), service
// conditions (recorded, not assessed), base, solutes and one [composition, temperature] per solute. Every number shown
// is read from the served files through src/lib/thread.js and src/lib/windows.js; scripts/verify_thread.py checks the
// logic against an independent Python implementation.
const K0 = 273.15
const tK = t => `${t.toFixed(0)} K (${(t - K0).toFixed(0)} °C)`
const PROCESSES = ['cast', 'wrought', 'powder', 'additive']

export function useThreadData() {
  const app = useApp()
  const sol = useSolubility(), win = useWindows(), un = useUnassessed()
  const recs = app.useLazy('alloyrecs'), mpea = app.useLazy('mpea'), engmat = app.useLazy('engmat'), machine = app.useLazy('machine'), mcvalid = app.useLazy('mcvalid'), multi = app.useLazy('multi'), freezing = app.useLazy('freezing')
  const ready = !!(sol && win && un && recs && mpea && engmat && machine && mcvalid && multi && freezing)
  return useMemo(() => (ready ? makeData({ pairs: app.pairs, unassessed: un, solubility: sol, windows: win, elements: app.elements, alloyrecs: recs, mpea, engmat, machine, mcvalid, multi, freezing }) : null), [ready])   // eslint-disable-line
}
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)))
// which steps hold a decision
export const stepDone = b => ({ need: !!b?.part, base: !!b?.base, elements: !!b?.sol?.length, window: !!b?.sol?.length && b.sol.every(s => b.win?.[s]) })

// six-step stepper: number, word and a tick, never colour alone
export function Stepper({ cur, onGo, brief, compact = false }) {
  const done = stepDone(brief)
  return (
    <ol className={`stepper ${compact ? 'compact' : ''}`} aria-label="Steps of the design thread" data-testid="stepper">
      {STEPS.map((s, i) => (
        <li key={s.id}>
          <button className={cur === i ? 'on' : ''} aria-current={cur === i ? 'step' : undefined} onClick={() => onGo(s.id)} title={`Step ${i + 1} of ${STEPS.length}: ${s.label}. ${s.q}`} data-step={s.id}>
            <span className="num">{done[s.id] ? <Check size={11} aria-label="done" /> : i + 1}</span><span className="lab">{s.label}</span>
          </button>
        </li>))}
    </ol>
  )
}

const Row = ({ k, children }) => <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] leading-relaxed"><span className="text-[var(--dim)] w-28 shrink-0">{k}</span><span className="min-w-0 flex-1">{children}</span></div>
const Head = ({ n, title, children }) => <div className="flex flex-wrap items-center gap-2"><div className="text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]">{n}</div><div className="text-sm font-semibold">{title}</div>{children}</div>
const Classes = ({ list }) => <span className="inline-flex flex-wrap gap-x-1.5">{list.map(c => <span key={c} style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</span>)}</span>

// ---------------------------------------------------------------- shared blocks (thread steps and report use the same ones)
export function NeedSummary({ brief: b, D }) {
  const m = b.m && D ? D.materials[b.m] : null
  if (!b.part) return <div className="text-[12px] text-[var(--dim)]" data-testid="need-none">No part has been sized in this thread: nothing here says how strong or stiff the alloy must be.</div>
  return (
    <div className="flex flex-col gap-1" data-testid="need-summary">
      <Row k="Part">{b.part}{b.ml ? `, ${b.ml}` : ''} <Ev k="estimate" note="Closed-form sizing from the loads and geometry you entered; the source of each formula is on the page that computed it.">sizing</Ev></Row>
      {b.load?.length > 0 && <Row k="Loads">{b.load.join(' · ')}</Row>}
      {b.req?.length > 0 && <Row k="Required">{b.req.join(' · ')}</Row>}
      {b.fs != null && <Row k="Factor of safety">at least {b.fs}</Row>}
      {m && <Row k="Sized with">{m.name}{m.props.sy && <> · σ_y {fmtProp(m.props.sy)} MPa <BasisBadge basis={m.props.sy.basis} title={D.basis[m.props.sy.basis]} /></>}{m.props.uts && <> · σ_u {fmtProp(m.props.uts)} MPa <BasisBadge basis={m.props.uts.basis} title={D.basis[m.props.uts.basis]} /></>}</Row>}
      {(b.ts != null || b.env || b.proc) && <Row k="Service">{[b.ts != null && `${b.ts} °C`, b.env, b.proc].filter(Boolean).join(' · ')} <span className="text-[var(--dim)]">(recorded, not assessed)</span></Row>}
    </div>
  )
}

// ---------------------------------------------------------------- the need, evaluated again from the brief (steps 1 and 2)
// A Machine elements need is evaluated by that page's own function (needOf: defaults merged with the inputs of the
// brief); a Component designer need by the ranking of src/lib/design.js with the index and the limits of the brief.
function useNeed(b, D) {
  const { useLazy } = useApp()
  const engmat = useLazy('engmat')
  const [fn, setFn] = useState(null)
  useEffect(() => { let live = true; if (b.el) import('./MachineElements').then(m => { if (live) setFn(() => m.needOf) }); return () => { live = false } }, [b.el])
  return useMemo(() => {
    if (!D || !engmat) return null
    if (b.el) return fn ? { kind: 'machine', ...(fn(b, engmat, D.machine) || {}) } : null
    const comp = b.cd ? compId(b.cd[0]) : null
    if (!comp || !COMP[comp].cons[b.cd[1]]) return null
    const obj = b.cd[2] === 'co2' ? 'co2' : 'mass', idx = indexOf(comp, b.cd[1], obj), lim = b.lim && typeof b.lim === 'object' ? b.lim : {}
    const mats = engmat.materials.filter(m => !(obj === 'co2' && isMix(m.props.co2)))
    const { ranked, na, failed } = rankAll(mats, idx.e, lim)
    const byFam = FAMILIES.map(f => { const rs = ranked.filter(r => r.m.family === f.id); return { f, n: mats.filter(m => m.family === f.id).length, ranked: rs.length, best: rs.length ? Math.min(...rs.map(r => r.rank)) : null } }).filter(x => x.n)
    return { kind: 'designer', comp, cons: b.cd[1], obj, idx, lim, ranked, nNA: na.length, nFail: failed.length, n: mats.length, byFam, sel: ranked.find(r => r.m.id === b.m) || null }
  }, [D, engmat, fn, JSON.stringify([b.el, b.mode, b.in, b.m, b.cd, b.lim])])   // eslint-disable-line
}
const LIM_TXT = { sy: ['σ', 'MPa'], E: ['E', 'GPa'], kic: ['K_Ic', 'MPa·m^0.5'], rho: ['ρ', 'g/cm³'], co2: ['CO₂', 'kg/kg'] }

// step 1: what the brief's need is, as the page that wrote it computes it, with links to change it
function NeedDetail({ N, b, toMachine, toDesigner }) {
  if (!N) return null
  if (N.kind === 'machine' && N.inputs) {
    const groups = [...new Set(N.inputs.map(i => i.group))], r = N.sel
    return (
      <div className="rounded-lg border border-[var(--border)] px-3 py-2 flex flex-col gap-1.5 text-[12px] leading-relaxed" data-testid="need-detail" data-kind="machine">
        <div className="flex flex-wrap items-center gap-2"><b>{N.label}: {N.modeLabel}</b><span className="text-[var(--dim)]">as sized in Machine elements</span><button className="link ml-auto" onClick={toMachine} data-testid="need-edit">edit the loads and geometry <ArrowRight size={10} className="inline" /></button></div>
        {groups.map(g => <div key={g}><span className="text-[var(--dim)]">{g}: </span>{N.inputs.filter(i => i.group === g).map((i, q) => <span key={i.k}>{q ? ' · ' : ''}{i.label} <span className={`mono ${i.changed ? 'font-semibold' : ''}`}>{typeof i.v === 'number' ? fmtNum(i.v) : String(i.v)}</span>{i.unit ? ` ${i.unit}` : ''}</span>)}</div>)}
        <div className="text-[11px] text-[var(--dim)]">Values in bold differ from the defaults of the page.</div>
        {r && <div data-testid="need-result">With <b>{r.m.name}</b>: {r.nS != null && <>static factor of safety <span className="mono">{fmtNum(r.nS)}</span></>}{N.fatigueMode && r.nF != null && <>, fatigue <span className="mono">{fmtNum(r.nF)}</span></>}{r.nS != null ? ', ' : ''}required <span className="mono">{fmtNum(N.FS)}</span>: <b>{r.status === 'pass' ? 'pass' : r.status === 'fail' ? 'fail' : r.status === 'static' ? 'static check only' : r.status === 'partial' ? 'elastic check only' : 'not assessable'}</b>{r.why ? ` (${r.why})` : ''}. <button className="link" onClick={toMachine}>change the material</button></div>}
        {N.rows?.length > 0 && <div><span className="mono">{N.nPass}</span> of <span className="mono">{N.rows.length}</span> material records pass this check <Ev k="estimate" note="Closed-form sizing with the handbook or published property values of each record; the formulas and their sources are on the Machine elements page." /></div>}
      </div>)
  }
  if (N.kind === 'designer') {
    const C = COMP[N.comp], lims = Object.entries(N.lim).filter(([k, l]) => LIM_TXT[k] && (l?.min != null || l?.max != null))
    return (
      <div className="rounded-lg border border-[var(--border)] px-3 py-2 flex flex-col gap-1.5 text-[12px] leading-relaxed" data-testid="need-detail" data-kind="designer">
        <div className="flex flex-wrap items-center gap-2"><b>{C.label}: {CONSTRAINT_LABEL[N.cons]}{C.cons[N.cons].name ? `, ${C.cons[N.cons].name}` : ''}</b><span className="text-[var(--dim)]">as ranked in the Component designer</span><button className="link ml-auto" onClick={toDesigner} data-testid="need-edit">edit the component, constraint and limits <ArrowRight size={10} className="inline" /></button></div>
        <div>{C.what}. Objective: {OBJECTIVES.find(o => o.id === N.obj)?.label.toLowerCase()}. Index to maximise: <span className="mono">M = {indexText(N.idx.e)}</span> (Ashby, Table {N.idx.table}).</div>
        <div>Hard limits: {lims.length ? lims.map(([k, l], q) => <span key={k}>{q ? ' · ' : ''}<span className="mono">{LIM_TXT[k][0]} {l.min != null ? `≥ ${l.min}` : `≤ ${l.max}`} {LIM_TXT[k][1]}</span></span>) : <span className="text-[var(--dim)]">none carried in this brief</span>}.</div>
        {N.sel ? <div data-testid="need-result">Selected: <b>{N.sel.m.name}</b>, rank <span className="mono">{N.sel.rank}</span>{N.sel.tie ? ' (shared: its range overlaps the leader of its group)' : ''} of <span className="mono">{N.ranked.length}</span> ranked records. <button className="link" onClick={toDesigner}>change the material</button></div> : b.mn ? <div>Selected: <b>{b.mn}</b> (not among the ranked records with these limits).</div> : null}
        <div><span className="mono">{N.ranked.length}</span> of <span className="mono">{N.n}</span> records are ranked, <span className="mono">{N.nFail}</span> fail a limit, <span className="mono">{N.nNA}</span> lack a property the index or a limit needs <Ev k="estimate" note="A performance index computed from the handbook or published property values of each record." /></div>
      </div>)
  }
  return null
}

// step 2: the base metals of the alloy families, in the order of what the need of step 1 says about each family
function BaseCandidates({ N, b, setBase, toMachine, toDesigner }) {
  if (!N || !N.byFam) return null
  const rows = N.byFam.filter(x => BASE_OF[x.f.id])
  const others = N.byFam.filter(x => !BASE_OF[x.f.id] && (N.kind === 'machine' ? x.pass > 0 : x.ranked > 0))
  const mach = N.kind === 'machine'
  rows.sort((x, y) => (mach ? y.pass - x.pass || y.stat - x.stat : (x.best ?? 1e9) - (y.best ?? 1e9)) || FAMILIES.indexOf(x.f) - FAMILIES.indexOf(y.f))
  return (
    <div className="flex flex-col gap-1.5" data-testid="base-cands" data-kind={N.kind}>
      <div className="text-[12px] font-semibold">Base candidates for this need</div>
      <div className="overflow-x-auto" role="region" aria-label="Base candidates" tabIndex={0}>
        <table className="w-full text-[12px]" style={{ minWidth: 420 }}>
          <thead className="text-[var(--dim)]"><tr className="align-bottom"><th className="text-left font-normal py-1">base</th><th className="text-left font-normal">family</th>
            {mach ? <><th className="text-right font-normal">records that pass</th>{N.fatigueMode && <th className="text-right font-normal pl-2">static only</th>}</> : <><th className="text-right font-normal">best rank</th><th className="text-right font-normal pl-2">ranked</th></>}
            <th className="text-right font-normal pl-2">records</th><th /></tr></thead>
          <tbody>{rows.map(x => { const base = BASE_OF[x.f.id]; return (
            <tr key={x.f.id} className="border-t border-[var(--border)]" data-base={base} data-pass={mach ? x.pass : x.ranked} data-best={mach ? undefined : x.best ?? ''}>
              <td className="py-1 mono font-semibold">{base}</td><td className="py-1">{x.f.label}</td>
              {mach ? <><td className="py-1 mono text-right">{x.pass}</td>{N.fatigueMode && <td className="py-1 mono text-right pl-2">{x.stat}</td>}</> : <><td className="py-1 mono text-right">{x.best ?? '–'}</td><td className="py-1 mono text-right pl-2">{x.ranked}</td></>}
              <td className="py-1 mono text-right pl-2">{x.n}</td>
              <td className="py-1 pl-2 text-right">{b.base === base ? <span className="text-[var(--dim)]">chosen</span> : <button className="link" onClick={() => setBase(base)}>use {base}</button>}</td>
            </tr>) })}</tbody>
        </table>
      </div>
      <div className="text-[11.5px] text-[var(--dim)] leading-relaxed">{mach
        ? <>Ordered by the number of records of each family that pass the check of step 1 (the same counts as section 7 of <button className="link" onClick={toMachine}>Machine elements</button>). A count of existing alloys with open data, not a ranking of merit: the families do not hold the same number of records.</>
        : <>Ordered by the best rank a record of each family reaches on the index of step 1 (the ranking of the <button className="link" onClick={toDesigner}>Component designer</button>, with the limits carried in the brief). The rank is that of an existing alloy, not of a new composition.</>}
        {others.length > 0 && <> Families without a base metal in the binary data that also {mach ? 'pass' : 'are ranked'}: {others.map(x => `${x.f.label} (${mach ? x.pass : x.ranked})`).join(', ')}.</>}</div>
    </div>
  )
}

export function BaseSummary({ brief: b, D }) {
  const { elements } = useApp()
  const e = elements[b.base]
  if (!b.base || !e) return <div className="text-[12px] text-[var(--dim)]">No base metal chosen.</div>
  const cc = D ? condCounts(D.win, b.base) : null
  const nUn = D ? Object.keys(D.un.pairs).filter(k => k.split('-').includes(b.base)).length : null
  const H = D ? homOf(D, b) : null
  return (
    <div className="flex flex-col gap-1" data-testid="base-summary">
      <Row k="Base metal"><b>{b.base}</b> ({e.name}){e.MAGPIE_MeltingT ? ` · melts at ${e.MAGPIE_MeltingT.toFixed(0)} K` : ''}{e.density != null ? ` · ${e.density.toFixed(2)} g/cm³` : ''}</Row>
      <Row k="Approx. price"><ElPrice s={b.base} label={false} /> <CostNote inline /></Row>
      {cc && <Row k="Binary data"><span className="mono">{cc.n}</span> partners with a CALPHAD assessment <Ev k="assessed" />, <span className="mono">{nUn}</span> with a model prediction only <Ev k="predicted" /></Row>}
      {H && H.ref === 'solidus' && <Row k="Service temperature"><span data-testid="hom" data-ref="solidus">{b.ts} °C is <span className="mono">{H.hom.toFixed(2)}</span> of the solidus read for the alloy (<span className="mono">{H.T.toFixed(0)} K</span>: {H.so.by} at {pct(H.so.c)} at.% in its binary with {b.base}{H.so.read.length > 1 ? ', the lowest of the solutes read' : ''}) <Ev k={(b.sol || []).filter(x => x !== b.base).length > 1 ? 'sketch' : 'assessed'} note="Service temperature in kelvin divided by the lowest binary solidus among the window compositions of step 4 (freezing.json). Each solute is read alone in its binary with the base." />
        {H.flag ? <b className="text-amber-500"> above {H.line}: creep flag</b> : <span className="text-[var(--dim)]"> not above {H.line}</span>} <span className="text-[var(--dim)]">({H.line} is a screening convention of this site, not a material property; creep is not computed)</span></span></Row>}
      {H && H.ref === 'base' && <Row k="Service temperature"><span data-testid="hom" data-ref="base">{b.ts} °C is <span className="mono">{H.hom.toFixed(2)}</span> of the melting point of pure {b.base} <Ev k="na" note="Service temperature in kelvin divided by the melting point of the pure base metal (elements.json). An alloy melts below its base: set a window composition in step 4 and the ratio is taken against the solidus read there." /> <span className="text-[var(--dim)]">(recorded, not assessed: {H.so.unread.length ? `no solidus was read for ${H.so.unread.join(', ')} at the window composition` : 'no solidus of the alloy is read until a window composition is set in step 4'})</span></span></Row>}
    </div>
  )
}

// one row per chosen solute: what the assessed binary allows (the solute finder's columns), or the conformal set
export function ElementsTable({ brief: b, D }) {
  const sols = (b.sol || []).filter(s => s !== b.base)
  if (!b.base || !sols.length) return <div className="text-[12px] text-[var(--dim)]">No alloying element chosen.</div>
  return (
    <div className="overflow-x-auto" role="region" aria-label="Chosen elements" tabIndex={0}>
      <table className="w-full text-[11.5px]" style={{ minWidth: 620 }} data-testid="elements-table">
        <thead className="text-[var(--dim)]"><tr className="align-bottom"><th className="text-left font-normal py-1">solute in {b.base}</th><th className="text-left font-normal">evidence</th><th className="text-right font-normal">limit at T_ref (at.%)</th><th className="text-left font-normal pl-2">bounded by</th><th className="text-right font-normal">solvus max (at.% at K)</th><th className="text-right font-normal">solvus drop</th><th className="text-right font-normal">window at c½ (K)</th></tr></thead>
        <tbody>{sols.map(s => {
          const e = edgesOf(D, [b.base, s])[0], w = e.kind === 'assessed' ? winAt(D, b.base, s, b.win?.[s]) : null, r = w?.v.w.ref, al = w ? alloFlag(D.win, b.base, s) : null
          return (
            <tr key={s} className="border-t border-[var(--border)] align-top">
              <td className="py-1 mono font-semibold">{s}</td>
              <td className="py-1">{e.kind === 'assessed' ? <span className="inline-flex flex-wrap items-center gap-1"><Ev k="assessed" note={`${e.p.tdb || ''}${e.p.year ? `, ${e.p.year}` : ''}`} /><Classes list={e.p.truth} /></span> : e.kind === 'pred' ? <PredSet set={e.set} alpha={D.un.meta.alpha} /> : <span className="text-[var(--dim)]">not in the binary data</span>}</td>
              {w ? <>
                <td className="py-1 mono text-right whitespace-nowrap">{!r ? '–' : r.kind === 'c' ? 'continuous' : r.s == null ? '–' : `${r.ph}: ${pct(r.s)}`}</td>
                <td className="py-1 pl-2">{r && r.kind !== 'c' ? <>{KIND[r.kind]?.label}{r.partner && !'lg'.includes(r.kind) ? <span className="text-[var(--dim)]"> · {r.partner}{PTYPE[r.ptype] ? ` (${PTYPE[r.ptype]})` : ''}</span> : ''}</> : <span className="text-[var(--dim)]">{r ? 'nothing: one phase' : `no solid ${b.base}-rich phase at T_ref`}</span>}</td>
                <td className="py-1 mono text-right whitespace-nowrap">{r?.cmax ? `${pct(r.cmax[0])} at ${r.cmax[1].toFixed(0)}` : '–'}</td>
                <td className="py-1 mono text-right whitespace-nowrap">{r?.drop != null ? pct(r.drop) : '–'}{al && <span className="font-sans text-amber-500"> (allotrope: see verify)</span>}</td>
                <td className="py-1 mono text-right whitespace-nowrap">{r?.win && r.win[2] === 'v' ? `${r.win[0].toFixed(0)}–${r.win[1].toFixed(0)}` : r?.win ? <span className="font-sans text-[var(--dim)]">no solvus crossing</span> : '–'}</td>
              </> : <td className="py-1 text-[var(--dim)]" colSpan={5}>{e.kind === 'pred' ? 'no assessment, so no window' : '–'}</td>}
            </tr>) })}</tbody>
      </table>
    </div>
  )
}

// the window of one base-solute binary at the brief's composition and temperature, as text (the report prints this)
export function WindowSummary({ base, s, w, fz }) {
  const st = w.st, X = s
  const state = st.state === 'two phase' ? <>two phases in equilibrium: {st.phase} with {pct(st.s)} at.% {X} and {st.partner}{PTYPE[st.ptype] ? ` (${PTYPE[st.ptype]})` : ''} at {pct(st.xp)} at.% {X}; supersaturation over the {KIND[st.kind].label} <span className="mono">{pct(w.c0 - st.s)} at.%</span>, equilibrium fraction of {st.partner} <span className="mono">{(st.f * 100).toFixed(1)} %</span> (lever rule)</>
    : st.state === 'single phase' ? (st.kind === 'c' ? <>single phase: {st.phase} is a continuous solid solution at this temperature</> : <>single phase {st.phase}: below the limit of {pct(st.s)} at.% ({KIND[st.kind].label}{st.partner && st.kind !== 'l' ? ` against ${st.partner}` : ''})</>)
      : st.state === 'beyond the first two-phase field' ? <>beyond the first two-phase field (partner {st.partner} at {pct(st.xp)} at.% {X})</>
        : st.state === 'beyond the single-phase field' ? <>beyond the {st.phase} field ({pct(st.s)} at.%, a grid coordinate: boundary not resolved)</>
          : st.state === 'no solid terminal phase' ? <>the {base} end is molten at this temperature</> : st.state === 'unresolved' ? <>single-phase, but the structure changes along the composition and the grid resolves no two-phase field</> : <>outside the temperature range of the grid</>
  return (
    <div className="text-[12px] leading-relaxed" data-testid="window-summary" data-solute={s}>
      <div><b>{s} in {base}</b> <Ev k="assessed" /> at <span className="mono">{pct(w.c0)} at.% {s}</span>, <span className="mono">{tK(w.Ta)}</span>{!w.set && <span className="text-[var(--dim)]"> (the card's starting point: not chosen in this thread)</span>}: {state}.</div>
      {fz && <FreezeBlock fz={fz} pair={pk(base, s)} base={base} solute={s} c0={w.c0} compact />}
      <div>Single-phase {w.run ? w.run[2] : base} at that composition: {!w.run ? `no solid ${base}-rich phase at this temperature` : !w.iv.length ? 'never, within the range of that phase' : w.iv.map((a, i) => <span key={i}>{i ? '; ' : ''}<span className="mono">{a[0].toFixed(0)}–{a[1].toFixed(0)} K</span> ({(a[1] - a[0]).toFixed(0)} K wide, from the {EDGE[a[2]] || a[2]} to the {EDGE[a[3]] || a[3]}{SK.includes(a[2]) && a[2] !== 'l' && a[3] === 'l' ? ': a solution-treatment window' : ''})</span>)}.</div>
    </div>
  )
}

export function EvidenceTable({ brief: b, D }) {
  const els = b.base ? [b.base, ...(b.sol || []).filter(s => s !== b.base)] : []
  const edges = edgesOf(D, els.filter(e => D.elements[e]?.has_data))
  const c = compOf(D, b), pr = c ? precedent(D, c) : null
  const A = D.mcvalid?.preregistered?.all, B = D.mcvalid?.preregistered?.baselines
  if (els.length < 2) return <div className="text-[12px] text-[var(--dim)]">Choose a base and at least one element to see the evidence for each binary.</div>
  return (
    <div className="flex flex-col gap-2" data-testid="evidence-table">
      <div className="overflow-x-auto" role="region" aria-label="Evidence for every binary of the alloy" tabIndex={0}>
        <table className="w-full text-[11.5px]" style={{ minWidth: 640 }}>
          <thead className="text-[var(--dim)]"><tr className="align-bottom"><th className="text-left font-normal py-1">binary</th><th className="text-left font-normal">grade and class</th><th className="text-left font-normal pl-2">source</th><th className="text-left font-normal pl-2">out-of-fold model</th><th className="text-left font-normal pl-2">other labelling conventions</th></tr></thead>
          <tbody>{edges.map(e => (
            <tr key={e.k} className="border-t border-[var(--border)] align-top" data-edge={e.k} data-kind={e.kind}>
              <td className="py-1 mono font-semibold whitespace-nowrap">{e.k}</td>
              {e.kind === 'assessed' ? <>
                <td className="py-1"><span className="inline-flex flex-wrap items-center gap-1"><Ev k="assessed" /><Classes list={e.p.truth} /></span></td>
                <td className="py-1 pl-2 text-[var(--dim)]">{e.p.tdb}{e.p.year ? `, ${e.p.year}` : ''}</td>
                <td className="py-1 pl-2">{e.p.in_learning === false ? <span className="text-[var(--dim)]">not in the learning set</span> : <span className="inline-flex flex-wrap items-center gap-1"><PredSet set={e.p.conformal} oof compact />{e.differs && <span className="text-amber-500">differs from the label</span>}</span>}</td>
                <td className="py-1 pl-2">{e.alt.length ? e.alt.map(t => <div key={t}>{ALT[t]}: {e.p.labels_alt[t].length ? e.p.labels_alt[t].map(x => CLASS_LABEL[x]).join(' + ') : 'no class'}</div>) : <span className="text-[var(--dim)]">same class under all four</span>}</td>
              </> : e.kind === 'pred' ? <><td className="py-1" colSpan={2}><PredSet set={e.set} alpha={D.un.meta.alpha} /></td><td className="py-1 pl-2 text-[var(--dim)]" colSpan={2}>no assessment: never checked against a diagram</td></>
                : <td className="py-1 text-[var(--dim)]" colSpan={4}>no label and no prediction</td>}
            </tr>))}</tbody>
        </table>
      </div>
      {els.length >= 3 && A && <div className="text-[12px] leading-relaxed"><Ev k="sketch" /> More than two elements: each solute is read in its own binary with {b.base}. The site's binary-only extrapolation names the exact phase group of <span className="mono">{(100 * A.exact).toFixed(0)} %</span> of <span className="mono">{A.n}</span> measured multicomponent alloys, against <span className="mono">{(100 * B.majority_exact).toFixed(0)} %</span> for the majority guess.</div>}
      {pr && <div className="text-[12px] leading-relaxed"><Ev k="measured" /> Served measured alloys with exactly these elements: <span className="mono">{pr.conv.n}</span> conventional-alloy records, <span className="mono">{pr.mpea.n}</span> multicomponent rows.{pr.conv.n > 0 && pr.conv.best ? <> Nearest conventional record: {pr.conv.best.r.name} (composition distance <span className="mono">{pr.conv.best.d.toFixed(3)}</span>, half the summed |Δc|).</> : ''}</div>}
    </div>
  )
}

export function VerifyList({ items, onGo }) {
  return (
    <div className="flex flex-col gap-2" data-testid="verify-list">
      <div className="text-[12px] leading-relaxed rounded-lg px-3 py-2" style={{ borderLeft: '3px solid var(--accent)', background: 'var(--panel2)' }} role="note">
        <b>An empty or short list does not mean the design is safe.</b> The list holds what this site can see in its own data: which numbers are assessed, predicted, rules or estimates, and where the grid or a convention limits them. The checks are generic good practice, not a test plan, and carry no cost or time.
      </div>
      {!items.length && <div className="text-[12px] text-[var(--dim)]">Nothing to list yet: choose a base and elements.</div>}
      <ol className="flex flex-col gap-1.5">{items.map((x, i) => (
        <li key={`${x.id}|${x.key}`} className="verify-item rounded-lg border border-[var(--border)] px-3 py-2 text-[12px] leading-relaxed" data-verify={x.id} data-key={x.key}>
          <div className="flex flex-wrap items-start gap-x-2 gap-y-1"><span className="mono text-[var(--dim)] w-5 shrink-0">{i + 1}</span><Ev k={x.grade} /><b className="min-w-0 basis-full sm:basis-0 sm:flex-1 order-last sm:order-none pl-7 sm:pl-0">{x.what}</b>
            {onGo && x.link && <button className="pill no-print ml-auto hover:border-[var(--border-strong)]" onClick={() => onGo(x.link)}>open <ArrowRight size={10} /></button>}</div>
          <div className="pl-7">{x.why}</div>
          <div className="pl-7"><span className="text-[var(--dim)]">To settle it:</span> {x.check}</div>
          <div className="pl-7 text-[11px] text-[var(--dim)]">Source: {x.src}</div>
        </li>))}</ol>
    </div>
  )
}

// ---------------------------------------------------------------- the thread page
export default function Thread() {
  const { brief, setBrief, navigate, route, elements, pairIndex } = useApp()
  const D = useThreadData()
  const b = brief || {}
  const cur = Math.max(0, STEPS.findIndex(s => s.id === route.params.step))
  const step = STEPS[cur].id
  const go = id => navigate('thread', { step: id })
  const patch = p => setBrief(clean({ v: 1, ...(briefNow() || {}), ...p }))
  const syms = useMemo(() => Object.values(elements).filter(e => e.has_data).map(e => e.symbol).sort(), [elements])
  const sols = (b.sol || []).filter(s => s !== b.base)
  const saved = !brief ? lastBrief() : null
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard?.writeText(shareUrl()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })
  const setBase = x => patch({ base: x, sol: sols.filter(s => s !== x), win: undefined })
  const toggle = s => {
    const cur2 = briefNow() || {}, list = (cur2.sol || []).filter(x => x !== cur2.base)
    if (list.includes(s)) { const w = { ...(cur2.win || {}) }; delete w[s]; patch({ sol: list.filter(x => x !== s), win: w }) }
    else if (list.length < MAX_SOL) patch({ sol: [...list, s] })
  }
  const setWin = (s, c0, Ta) => { const cur2 = briefNow() || {}; if ((cur2.sol || []).includes(s)) patch({ win: { ...(cur2.win || {}), [s]: [c0, Ta] } }) }
  const items = useMemo(() => (D ? verifyItems(b, D) : []), [D, route.params.b])   // eslint-disable-line
  const comp = D ? compOf(D, b) : null
  const formula = formulaOf(comp)
  const openLink = l => navigate(l[0], l[1])
  const toMachine = () => navigate('machine', b.el ? { el: b.el, mode: b.mode, m: b.m, base: b.base } : undefined, false, clean({ v: 1, ...b }))
  const toDesigner = () => navigate('designer', b.cd ? { c: b.cd[0], k: b.cd[1], o: b.cd[2], m: b.m } : undefined, false, clean({ v: 1, ...b }))
  const N = useNeed(b, D)

  return (
    <div className="flex flex-col gap-3" data-testid="thread" data-step={step}>
      <div className="card p-3 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><ListChecks size={13} className="text-[var(--accent)]" /> Design thread</div>
          <div className="text-[11.5px] text-[var(--dim)]">From a part to an alloy choice, and to what must be verified. Step {cur + 1} of {STEPS.length}: {STEPS[cur].q}</div>
          <div className="ml-auto flex flex-wrap gap-1.5">
            <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('report')} data-testid="to-report"><FileText size={12} /> Report</button>
            <button className="pill hover:border-[var(--border-strong)]" onClick={copy} disabled={!brief} title="The link holds the whole thread">{copied ? <Check size={12} /> : <Link2 size={12} />} {copied ? 'Link copied' : 'Copy link'}</button>
          </div>
        </div>
        <Stepper cur={cur} onGo={go} brief={b} />
        {saved && <div className="text-[12px] flex flex-wrap items-center gap-2" data-testid="resume"><span className="text-[var(--dim)]">A brief from an earlier visit is saved in this browser{saved.part ? `: ${saved.part}` : ''}{saved.base ? `, base ${saved.base}` : ''}.</span><button className="pill hover:border-[var(--border-strong)]" onClick={() => setBrief(saved)}>Resume it</button></div>}
      </div>

      {step === 'need' && (
        <div className="card p-3 sm:p-4 flex flex-col gap-3">
          <Head n="1 · Need" title="What must the part do?" />
          <NeedSummary brief={b} D={D} />
          <NeedDetail N={N} b={b} toMachine={toMachine} toDesigner={toDesigner} />
          <div className="flex flex-wrap gap-1.5">
            <button className="pill hover:border-[var(--border-strong)]" onClick={toMachine} data-testid="need-machine"><Cog size={12} /> {b.el ? 'Change the part in Machine elements' : 'Size a part: Machine elements'} <ArrowRight size={11} /></button>
            <button className="pill hover:border-[var(--border-strong)]" onClick={toDesigner} data-testid="need-designer"><Wrench size={12} /> {b.cd ? 'Change the component in the Component designer' : 'Rank materials for a component: Component designer'} <ArrowRight size={11} /></button>
          </div>
          <div className="text-[11.5px] text-[var(--dim)] leading-relaxed">Machine elements turns loads and geometry into a required strength and lists the materials that carry it; the Component designer ranks materials by a performance index. Both write the need into this thread; the bar under the header brings you back here. You can also go on without a part: the verify list will then say that nothing checks strength.</div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[11.5px]"><span className="text-[var(--dim)]">Service temperature (°C)</span><input className="inp" type="number" inputMode="decimal" value={b.ts ?? ''} onChange={e => patch({ ts: e.target.value === '' ? undefined : +e.target.value })} data-testid="in-ts" /></label>
            <label className="flex flex-col gap-1 text-[11.5px]"><span className="text-[var(--dim)]">Environment (your words)</span><input className="inp" type="text" maxLength={40} value={b.env ?? ''} onChange={e => patch({ env: e.target.value })} placeholder="salt air, hydrogen, …" data-testid="in-env" /></label>
            <label className="flex flex-col gap-1 text-[11.5px]"><span className="text-[var(--dim)]">Process</span><select className="sel" value={b.proc ?? ''} onChange={e => patch({ proc: e.target.value })} data-testid="in-proc"><option value="">not stated</option>{PROCESSES.map(p => <option key={p}>{p}</option>)}</select></label>
          </div>
          <div className="text-[11.5px] text-[var(--dim)]"><b style={{ color: 'var(--text)' }}>Recorded, not assessed.</b> Nothing on this site is computed from the environment or the process, and every strength is a room-temperature value; the three fields are carried into the verify list and the report so that they are not forgotten.</div>
        </div>)}

      {step === 'base' && (
        <div className="card p-3 sm:p-4 flex flex-col gap-3">
          <Head n="2 · Base" title="Which base metal?" />
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-[var(--dim)]" htmlFor="th-base">Base metal</label>
            <select id="th-base" className="sel" value={b.base || ''} onChange={e => e.target.value && setBase(e.target.value)} data-testid="in-base"><option value="">choose…</option>{syms.map(s => <option key={s}>{s}</option>)}</select>
            <div className="seg text-[12px]" role="group" aria-label="Base metals of the handbook alloy families">{Object.values(BASE_OF).map(x => <button key={x} className={b.base === x ? 'on' : ''} aria-pressed={b.base === x} onClick={() => setBase(x)}>{x}</button>)}</div>
          </div>
          {b.base ? <BaseSummary brief={b} D={D} /> : <div className="text-[12px] text-[var(--dim)]">The six buttons are the base metals of the alloy families in the materials layer (steels, aluminium, titanium, nickel, magnesium, copper alloys); the list holds every element with binary data.</div>}
          <BaseCandidates N={N} b={b} setBase={setBase} toMachine={toMachine} toDesigner={toDesigner} />
          {b.part && <div className="text-[12px] leading-relaxed">{b.mn ? <>The part was sized with <b>{b.mn}</b>.</> : b.m && D?.materials[b.m] ? <>The part was sized with <b>{D.materials[b.m].name}</b>{b.base && BASE_OF[D.materials[b.m].family] !== b.base ? <span className="text-amber-500">, which is not a {b.base}-base record: see the verify list</span> : ''}.</> : null} <button className="link" onClick={toMachine}>Families that pass for this part, and their base metals (Machine elements, section 7) <ArrowRight size={10} className="inline" /></button></div>}
          <div className="text-[11.5px] text-[var(--dim)] leading-relaxed">The base is the solvent of every window that follows. Property values of a family are handbook minimum or typical values of existing alloys; they say what the family reaches, not what a new composition will.</div>
        </div>)}

      {step === 'elements' && (!b.base ? <Prompt text="Choose a base metal first." to="base" go={go} /> : <>
        <div className="card p-3 sm:p-4 flex flex-col gap-2">
          <Head n="3 · Elements" title={`Which elements go into ${b.base}?`} />
          <div className="flex flex-wrap items-center gap-1.5 text-[12px]" data-testid="picked"><span className="text-[var(--dim)]">Chosen ({sols.length} of {MAX_SOL}):</span>{sols.length ? sols.map(s => <span key={s} className="pill !gap-1">{s}<button onClick={() => toggle(s)} aria-label={`Remove ${s}`}><X size={11} /></button></span>) : <span className="text-[var(--dim)]">none yet: tick the “use” box of a row below</span>}</div>
          <div className="text-[11.5px] text-[var(--dim)] leading-relaxed">Every element as a row, with what the assessed binary diagram of {b.base} allows. Nothing is scored and no element is recommended: you choose the order and tick the elements to carry on with.</div>
        </div>
        <SoluteFinder ctl={{ base: b.base, setBase, picked: sols, toggle }} />
      </>)}

      {step === 'window' && (!b.base || !sols.length ? <Prompt text="Choose a base metal and at least one element first." to={b.base ? 'elements' : 'base'} go={go} /> : <>
        <div className="card p-3 sm:p-4 flex flex-col gap-2">
          <Head n="4 · Window" title="How much, and at what temperature?" />
          <div className="text-[11.5px] text-[var(--dim)] leading-relaxed">One card per chosen element, each read in its own binary with {b.base}. Move the composition and the holding temperature: the setting is stored in the link. Equilibrium only: no kinetics, no third element.</div>
          {comp && <div className="text-[12px]" data-testid="thread-comp">Alloy of this thread (each solute at its window composition, {b.base} as balance): <b className="mono">{Object.entries(comp).map(([e, x]) => `${e} ${(x * 100).toFixed(1)}`).join(' · ')} at.%</b>
            <span className="inline-flex flex-wrap gap-1.5 ml-2 align-middle">
              <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('design', formula)}><FlaskConical size={11} /> multicomponent designer</button>
              <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('alloys', { c: formula })}><GitCompare size={11} /> compare with other compositions</button>
            </span></div>}
          {comp && <CompCost comp={comp} />}
        </div>
        {sols.map(s => {
          const p = pairIndex[pk(b.base, s)], u = D?.un.pairs[pk(b.base, s)]
          return p ? <WindowCard key={`${b.base}-${s}`} pair={p} ctl={{ base: b.base, init: b.win?.[s], onChange: (c0, Ta) => setWin(s, c0, Ta) }} />
            : <div key={s} className="card p-3 sm:p-4 text-[12px] flex flex-wrap items-center gap-2" data-testid="window-none"><b>{s} in {b.base}</b>{u ? <><PredSet set={u.MAGh.set} alpha={D.un.meta.alpha} /><span className="text-[var(--dim)]">no assessment, so no window: the model predicts a class, not a diagram.</span></> : <span className="text-[var(--dim)]">not in the binary data: no window.</span>}</div>
        })}
      </>)}

      {step === 'evidence' && (
        <div className="card p-3 sm:p-4 flex flex-col gap-3">
          <Head n="5 · Evidence" title="How sure is the phase behaviour?" />
          <EvidenceLegend />
          {!D ? <div className="skeleton h-32" /> : <EvidenceTable brief={b} D={D} />}
          <div className="text-[11.5px] text-[var(--dim)] leading-relaxed">The CALPHAD label is computed from a published assessment and is the reference; an assessment is itself a model fitted to measurements. The out-of-fold set is the paper's classifier with that system held out of training: where it differs from the label, the label stands. Conformal coverage holds on average over systems, per class; unassessed systems are the less studied ones, so it may be weaker there.</div>
        </div>)}

      {step === 'verify' && (
        <div className="card p-3 sm:p-4 flex flex-col gap-3">
          <Head n="6 · Verify" title="What must be measured or checked first?"><span className="text-[11.5px] text-[var(--dim)]" data-testid="verify-count">{items.length} items</span></Head>
          {!D ? <div className="skeleton h-32" /> : <VerifyList items={items} onGo={openLink} />}
          <div className="flex flex-wrap gap-1.5">
            <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('report')}><FileText size={12} /> Open the report (print or save as PDF) <ArrowRight size={11} /></button>
            {formula && <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('alloys', { c: formula })}><GitCompare size={12} /> Compare this alloy with other compositions</button>}
          </div>
        </div>)}

      <div className="flex items-center gap-2">
        {cur > 0 && <button className="pill hover:border-[var(--border-strong)]" onClick={() => go(STEPS[cur - 1].id)} data-testid="step-back"><ArrowLeft size={12} /> {STEPS[cur - 1].label}</button>}
        {cur < STEPS.length - 1 ? <button className="pill ml-auto hover:border-[var(--border-strong)]" style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }} onClick={() => go(STEPS[cur + 1].id)} data-testid="step-next">Next: {STEPS[cur + 1].label} <ArrowRight size={12} /></button>
          : <button className="pill ml-auto hover:border-[var(--border-strong)]" style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }} onClick={() => navigate('report')} data-testid="step-next">Report <ArrowRight size={12} /></button>}
      </div>
    </div>
  )
}
const Prompt = ({ text, to, go }) => <div className="card p-6 text-center text-[12.5px] text-[var(--dim)]">{text} <button className="link" onClick={() => go(to)}>Go to step “{STEPS.find(s => s.id === to).label}”</button></div>

// ---------------------------------------------------------------- report (print stylesheet: browser "Save as PDF")
export function Report() {
  const { brief, navigate, meta, pairIndex } = useApp()
  const D = useThreadData()
  const [elSrc, setElSrc] = useState(null)
  useEffect(() => { let live = true; if (brief?.el) import('./MachineElements').then(m => { if (live) setElSrc(m.ELSRC?.[brief.el] || null) }); return () => { live = false } }, [brief?.el])
  if (!brief) return <div className="card p-8 text-center text-sm text-[var(--dim)]" data-testid="report-empty">No design brief in the address, so there is nothing to report. <button className="link" onClick={() => navigate('thread')}>Start a design thread</button> or <label className="link cursor-pointer">open a saved brief (JSON)<input type="file" accept="application/json,.json" className="hidden" onChange={e => openBrief(e, navigate)} /></label>.</div>
  if (!D) return <div className="card p-4"><div className="skeleton h-64" /></div>
  const b = brief, sols = (b.sol || []).filter(s => s !== b.base)
  const items = verifyItems(b, D), comp = compOf(D, b)
  const m = b.m ? D.materials[b.m] : null
  const pairs = b.base ? sols.map(s => pairIndex[pk(b.base, s)]).filter(Boolean) : []
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' })); a.download = `compass_brief_${(b.part || 'thread').replace(/[^A-Za-z0-9]+/g, '_')}_${b.base || ''}.json`; a.click() }
  const src = [
    m && D.engmeta.sources?.[m.src] && `Material record ${m.name}: ${D.engmeta.sources[m.src].cite}${D.engmeta.sources[m.src].licence ? ` (${D.engmeta.sources[m.src].licence})` : ''}.`,
    elSrc && `Sizing formulas (${b.part}): ${elSrc}.`,
    ...pairs.map(p => `${p.pair}: CALPHAD assessment ${p.tdb || 'as served'}${p.year ? ` (${p.year})` : ''}; equilibrium grid by pycalphad.`),
    pairs.length > 0 && `Windows: ${D.win.meta.grid}.`,
    `Predictions and conformal sets: ${D.un.meta.models.MAGh}; α = ${D.un.meta.alpha}; out-of-fold macro-F1 on the labelled systems ${D.un.meta.oof_macro.MAGh}.`,
    sols.length >= 2 && `Multicomponent validation: mcvalid.json (built ${D.mcvalid.meta.built}).`,
    comp && D.recs.meta.sources && `Conventional-alloy records: ${Object.values(D.recs.meta.sources).map(s => `${s.cite} (${s.licence})`).join('; ')}.`,
    comp && D.mpea.meta.sources && `Measured multicomponent alloys: ${Object.values(D.mpea.meta.sources).map(s => `${s.cite}${s.license ? ` (${s.license})` : ''}`).join('; ')}.`,
  ].filter(Boolean)
  return (
    <div className="report flex flex-col gap-3" data-testid="report">
      <div className="card p-3 flex flex-wrap items-center gap-2 no-print">
        <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('thread', { step: 'verify' })} data-testid="report-back"><ArrowLeft size={12} /> Back to the thread</button>
        <button className="pill hover:border-[var(--border-strong)]" style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }} onClick={() => window.print()} data-testid="report-print"><Printer size={12} /> Print or save as PDF</button>
        <button className="pill hover:border-[var(--border-strong)]" onClick={download} data-testid="report-json"><Download size={12} /> Brief as JSON</button>
        <label className="pill hover:border-[var(--border-strong)] cursor-pointer"><UploadIcon size={12} /> Open a brief<input type="file" accept="application/json,.json" className="hidden" onChange={e => openBrief(e, navigate)} /></label>
        <span className="text-[11px] text-[var(--dim)]">The page prints as it is shown, in the light theme; the browser's print dialog saves it as PDF.</span>
      </div>
      <div className="card p-4 sm:p-6 flex flex-col gap-4 report-sheet">
        <div>
          <div className="text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]">COMPASS Explorer · design report</div>
          <h1 className="text-xl font-extrabold tracking-tight">{b.part || 'Alloy screening'}{b.base ? `: ${b.base}${sols.length ? ` + ${sols.join(', ')}` : ''}` : ''}</h1>
          <div className="text-[11.5px] text-[var(--dim)]" data-testid="report-stamp">Data build {meta?.built}; labels {meta?.labels}; paper commit {meta?.paper_commit}; head model {meta?.head_model}. Printed {new Date().toLocaleDateString('en-CA')}.</div>
        </div>
        <div className="text-[12px] leading-relaxed rounded-lg px-3 py-2" style={{ borderLeft: '3px solid #f59e0b', background: 'var(--panel2)' }} role="note" data-testid="report-warning">
          <b>First-pass screening, not design allowables.</b> This is a record of what the site showed for one brief on one data build. It is not a qualification document: phase data are binary equilibrium, property values are handbook or published values of existing alloys, and nothing here predicts the strength of a new alloy.
        </div>
        <section className="flex flex-col gap-2"><h2 className="rep-h">1 · Need</h2><NeedSummary brief={b} D={D} /></section>
        <section className="flex flex-col gap-2"><h2 className="rep-h">2 · Base</h2><BaseSummary brief={b} D={D} /></section>
        <section className="flex flex-col gap-2"><h2 className="rep-h">3 · Elements</h2><ElementsTable brief={b} D={D} />
          {comp && <div className="text-[12px]" data-testid="report-comp">Alloy of this thread (each solute at its window composition, {b.base} as balance): <b className="mono">{Object.entries(comp).map(([e, x]) => `${e} ${(x * 100).toFixed(1)}`).join(' · ')} at.%</b></div>}
          {comp && <CompCost comp={comp} />}</section>
        <section className="flex flex-col gap-2"><h2 className="rep-h">4 · Windows</h2>
          {!sols.length ? <div className="text-[12px] text-[var(--dim)]">No element chosen.</div> : sols.map(s => { const w = pairIndex[pk(b.base, s)] ? winAt(D, b.base, s, b.win?.[s]) : null; return w ? <WindowSummary key={s} base={b.base} s={s} w={w} fz={D.fz} /> : <div key={s} className="text-[12px]"><b>{s} in {b.base}</b>: no assessed diagram, so no window.</div> })}
          <div className="text-[11px] text-[var(--dim)]">Equilibrium of each binary assessment only: no kinetics, no metastable phases, no third element. Phase names are the database's.</div></section>
        <section className="flex flex-col gap-2"><h2 className="rep-h">5 · Evidence</h2><EvidenceLegend /><EvidenceTable brief={b} D={D} /></section>
        <section className="flex flex-col gap-2"><h2 className="rep-h">6 · What to verify ({items.length})</h2><VerifyList items={items} /></section>
        <section className="flex flex-col gap-1"><h2 className="rep-h">Sources</h2>
          <ul className="text-[11.5px] leading-relaxed list-disc pl-5" data-testid="report-sources">{src.map((t, i) => <li key={i}>{t}</li>)}</ul>
          <div className="text-[11.5px] leading-relaxed">Phase-behaviour benchmark, labels and model: the COMPASS paper, {ARXIV} (commit {meta?.paper_commit}); every number on this page is generated from the paper's result files and the open sources above by builder scripts with independent verifiers.</div>
          <div className="text-[11px] text-[var(--dim)] break-all" data-testid="report-link">Link to this thread: {shareUrl(window.location.hash.replace('#/report', '#/thread'))}</div></section>
      </div>
    </div>
  )
}
function openBrief(e, navigate) {
  const f = e.target.files?.[0]
  if (!f) return
  f.text().then(t => { try { const o = JSON.parse(t); if (o && typeof o === 'object' && !Array.isArray(o)) navigate('report', undefined, false, o) } catch { /* not a brief */ } })
}

// ---------------------------------------------------------------- alloy compare (#/alloys?c=Ti90Al6V4,Ti86Al10V4)
const MAXC = 4
export function AlloyCompare() {
  const { route, navigate, brief, elements } = useApp()
  const D = useThreadData()
  const list = (route.params.c || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, MAXC)
  const [txt, setTxt] = useState(''), [err, setErr] = useState('')
  const setList = l => navigate('alloys', { c: l.join(',') }, true)
  const mine = D && brief ? formulaOf(compOf(D, brief)) : null
  const add = f => {
    const c = parseFormula((f || '').trim())
    if (!c) { setErr('could not read that formula'); return }
    const unk = Object.keys(c).filter(e => !elements[e]?.has_data)
    if (unk.length) { setErr(`not in the element set: ${unk.join(', ')}`); return }
    if (list.length >= MAXC) { setErr(`at most ${MAXC} compositions`); return }
    if (list.includes(f.trim())) { setErr('already in the comparison'); return }
    setErr(''); setTxt(''); setList([...list, f.trim()])
  }
  const EX = ['Ti90Al6V4', 'Ti86Al10V4', 'Al95.5Cu4.5', 'CoCrFeMnNi']
  return (
    <div className="flex flex-col gap-3" data-testid="alloy-compare">
      <div className="card p-3 sm:p-4 flex flex-col gap-2">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><GitCompare size={13} className="text-[var(--accent)]" /> Alloy compare</div>
        <div className="text-[11.5px] text-[var(--dim)] leading-relaxed">Two to four candidate compositions side by side, from data already served: the binary window of each solute in the base (dilute alloys), every binary edge with its evidence grade, the empirical solid-solution parameters (concentrated alloys), and the nearest measured and conventional records. Nothing is ranked and no composition is recommended.</div>
        <div className="flex flex-wrap items-center gap-2">
          <input className="inp !w-52 mono text-[12px]" placeholder="formula in at.%, e.g. Ti90Al6V4" value={txt} onChange={e => setTxt(e.target.value)} onKeyDown={e => e.key === 'Enter' && add(txt)} aria-label="Composition to add" data-testid="cmp-input" />
          <button className="pill hover:border-[var(--border-strong)]" onClick={() => add(txt)} data-testid="cmp-add"><Plus size={12} /> Add</button>
          {mine && !list.includes(mine) && <button className="pill hover:border-[var(--border-strong)]" onClick={() => add(mine)} data-testid="cmp-mine"><ClipboardList size={12} /> the alloy of the thread ({mine})</button>}
          {EX.filter(f => !list.includes(f)).map(f => <button key={f} className="pill hover:border-[var(--border-strong)]" onClick={() => add(f)}>{f}</button>)}
          {err && <span className="text-[11px]" style={{ color: '#ef4444' }} role="alert">{err}</span>}
        </div>
        <EvidenceLegend />
      </div>
      {!list.length ? <div className="card p-6 text-center text-[12.5px] text-[var(--dim)]">Add a composition above (atomic amounts, any scale: Ti90Al6V4 or CoCrFeMnNi).</div>
        : !D ? <div className="card p-4"><div className="skeleton h-48" /></div>
          : <div className="grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-4">{list.map(f => <Candidate key={f} f={f} D={D} onRemove={() => setList(list.filter(x => x !== f))} />)}</div>}
      {list.length > 0 && <div className="text-[11px] text-[var(--dim)] leading-relaxed px-1">Dilute or concentrated is decided by the largest atomic fraction against the limit served with the conventional-alloy records. Windows of a dilute alloy: each solute read alone in its binary with the base, at the reference temperature of the base (half its melting point): interactions between solutes are in no binary. Composition distance: half the summed |Δc| in atomic fractions. Conventional records exist for {Object.keys(D?.recs.meta.n_by_family || {}).map(f => BASE_OF[f] || f).join(', ') || '…'} alloys only; measured multicomponent rows hold alloys of three or more elements.</div>}
    </div>
  )
}
function Candidate({ f, D, onRemove }) {
  const { navigate } = useApp()
  const comp = parseFormula(f)
  if (!comp) return <div className="card p-3 text-[12px]">Could not read “{f}”. <button className="link" onClick={onRemove}>remove</button></div>
  const c = candInfo(D, comp)
  const P = !c.dilute && D.multi ? params(D.multi, comp) : null
  const H = D.multi?.meta?.hits
  const pv = q => (!q ? null : q.v != null ? `${Math.round(q.v)}` : `${Math.round(q.lo)}–${Math.round(q.hi)}`)
  const conv = c.prec.conv.best && c.top in c.prec.conv.best.r.c ? c.prec.conv.best : null, mp = c.prec.mpea.best   // a conventional record is shown only if it holds the largest element of the candidate
  const S = ({ t, children }) => <div className="border-t border-[var(--border)] pt-2 flex flex-col gap-1"><div className="text-[10.5px] uppercase tracking-[.1em] text-[var(--dim)]">{t}</div>{children}</div>
  return (
    <div className="card p-3 flex flex-col gap-2 text-[12px] leading-relaxed min-w-0" data-testid="candidate" data-formula={f}>
      <div className="flex items-start gap-2"><b className="mono text-[13px] break-all">{f}</b><button className="tab !p-1 ml-auto shrink-0" onClick={onRemove} aria-label={`Remove ${f}`}><X size={13} /></button></div>
      <div className="mono text-[11.5px]">{c.els.map(e => `${e} ${(c.c[e] * 100).toFixed(1)}`).join(' · ')} at.%</div>
      <div data-testid="cand-kind">{c.dilute ? <><b>Dilute alloy</b> of {c.top} ({(c.c[c.top] * 100).toFixed(1)} at.%, above the {(c.threshold * 100).toFixed(0)} at.% limit)</> : <><b>Concentrated alloy</b> (largest fraction {(c.c[c.top] * 100).toFixed(1)} at.%, not above the {(c.threshold * 100).toFixed(0)} at.% limit)</>}</div>
      <S t="Binary edges">
        <div><span className="mono">{c.edges.length}</span> {c.edges.length === 1 ? 'edge' : 'edges'}: <span className="mono">{c.nAssessed}</span> <Ev k="assessed" />, <span className="mono">{c.nPred}</span> <Ev k="predicted" />{c.nNone ? <>, <span className="mono">{c.nNone}</span> without data</> : ''}; <span className="mono">{c.nInter}</span> assessed edges form intermetallics.</div>
        {c.edges.filter(e => e.kind === 'pred').map(e => <div key={e.k}><span className="mono">{e.k}</span> <PredSet set={e.set} alpha={D.un.meta.alpha} compact /></div>)}
      </S>
      {c.dilute ? <S t={`Each solute in ${c.top} at T_ref`}>
        {c.wins.map(w => w.st ? (
          <div key={w.s} data-win={w.s}><button className="link mono" onClick={() => navigate('pair', { pair: w.pair, base: c.top })}>{w.s} {(w.c * 100).toFixed(1)}</button> at {w.Ta.toFixed(0)} K: {w.st.state === 'two phase' ? <>two phases, {w.st.partner} <span className="mono">{(w.st.f * 100).toFixed(1)} %</span> at equilibrium (limit {pct(w.st.s)} at.%)</> : w.st.state === 'single phase' ? <>single phase {w.st.phase}{w.st.kind !== 'c' && w.st.s != null ? ` (limit ${pct(w.st.s)} at.%)` : ' (continuous)'}</> : w.st.state}
            {w.iv.length > 0 && w.st.state !== 'single phase' && <> · single phase {w.iv.map(a => `${a[0].toFixed(0)}–${a[1].toFixed(0)} K`).join(', ')}</>}
            {w.allo && <span className="text-amber-500"> · allotrope caveat: {w.allo.partner} is a phase of {w.s} itself</span>}</div>
        ) : <div key={w.s}><span className="mono">{w.s}</span> {w.edge?.kind === 'pred' ? <PredSet set={w.edge.set} alpha={D.un.meta.alpha} compact /> : <span className="text-[var(--dim)]">no window</span>} <span className="text-[var(--dim)]">no assessed diagram</span></div>)}
        <div><Ev k="assessed" /> <Ev k="rule">rules not applied</Ev> <span className="text-[var(--dim)]">the solid-solution rules were scored on concentrated alloys.</span></div>
      </S> : <S t="Empirical parameters">
        {P ? <div className="mono text-[11.5px]">δ {P.delta != null ? `${P.delta.toFixed(2)} %` : '–'} · ΔH_mix {P.dH != null ? `${P.dH.toFixed(1)} kJ/mol` : '–'} · Ω {P.Omega != null ? P.Omega.toFixed(2) : '–'} · VEC {P.VEC != null ? P.VEC.toFixed(2) : '–'}</div> : <div className="skeleton h-5" />}
        <div><Ev k="estimate" /> <Ev k="rule" note={H ? `Yang–Zhang rule on ${H.n_rows_used} published rows: precision ${(100 * H.yz_precision).toFixed(0)} %, recall ${(100 * H.yz_recall).toFixed(0)} % for solid solutions.` : ''} /> <span className="text-[var(--dim)]">parameters computed from element tables; the verdicts of the rules are in the designer. Binary windows of one base are not shown for a concentrated alloy.</span></div>
      </S>}
      <S t="Nearest records">
        <div><Ev k="measured" /> Conventional: {conv ? <><b>{conv.r.name}</b>, distance <span className="mono">{conv.d.toFixed(3)}</span>{conv.r.sy ? <>, σ_y {pv(conv.r.sy)} MPa <BasisBadge basis={conv.r.sy.basis} title={D.recs.meta.basis?.[conv.r.sy.basis]} /></> : ''}{(conv.r.cond || []).length ? ` (${conv.r.cond.join(', ')})` : ''}</> : `none that contains ${c.top}`} · <span className="mono">{c.prec.conv.n}</span> with exactly these elements.</div>
        <div><Ev k="measured" /> Multicomponent: {mp ? <><b className="mono">{mp.r.f}</b>, distance <span className="mono">{mp.d.toFixed(3)}</span>{mp.r.ph || mp.r.micro ? `, phases as published: ${mp.r.micro || mp.r.ph}` : ''}</> : 'none'} · <span className="mono">{c.prec.mpea.n}</span> with exactly these elements.</div>
      </S>
      <div className="flex flex-wrap gap-1.5 mt-auto pt-1"><button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('design', f)}><FlaskConical size={11} /> designer <ArrowRight size={10} /></button></div>
    </div>
  )
}
