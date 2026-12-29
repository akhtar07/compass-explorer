// Design thread: pure logic of the six-step page (#/thread), the "what to verify" list, the report and the alloy compare.
// No React and no typed data: every number an item quotes is read from the served JSON files passed in as `D`
// (see makeData). Independent Python re-implementation with mutation test: scripts/verify_thread.py, which calls
// this file through scripts/thread_harness.mjs and compares every item and number on constructed and seeded random briefs.
import { sideView, limitAt, runAt, intervals, age, conditions, SK } from './windows.js'
import { FAMILIES } from './design.js'
import { fzSide, freezeAt, scheil, rankAt } from './freezing.js'

export const STEPS = [
  { id: 'need', label: 'Need', q: 'What must the part do?' },
  { id: 'base', label: 'Base', q: 'Which base metal?' },
  { id: 'elements', label: 'Elements', q: 'Which elements go into it?' },
  { id: 'window', label: 'Window', q: 'How much, and at what temperature?' },
  { id: 'evidence', label: 'Evidence', q: 'How sure is the phase behaviour?' },
  { id: 'verify', label: 'Verify', q: 'What must be measured first?' },
]
export const MAX_SOL = 5
export const BASE_OF = { steel: 'Fe', al: 'Al', ti: 'Ti', ni: 'Ni', mg: 'Mg', cu: 'Cu' }
export const pk = (a, b) => [a, b].sort().join('-')
const same = (a, b) => [...a].sort().join() === [...b].sort().join()
const K0 = 273.15
// label variants served per system (pairs.json labels_alt): the class under another threshold or reference temperature
export const ALT = { thr1: 'solubility threshold of 1 at.%', thr5: 'threshold of 5 at.%', thr10: 'threshold of 10 at.%', halfTm: 'reference temperature T_m/2' }

// bundle of the served files, the same in the browser and in the test harness
export function makeData({ pairs, unassessed, solubility, windows, elements, alloyrecs, mpea, engmat, machine, mcvalid, multi, freezing }) {
  const pairIndex = {}
  ;(pairs || []).forEach(p => { pairIndex[p.pair] = p })
  const materials = {}
  ;(engmat?.materials || []).forEach(m => { materials[m.id] = m })
  return { pairIndex, un: unassessed, sol: solubility, win: windows, elements, recs: alloyrecs, mpea, materials, basis: engmat?.meta?.basis || {}, engmeta: engmat?.meta || {}, machine, mcvalid, multi, fz: freezing,
    brittle: FAMILIES.filter(f => f.brittle).map(f => f.id) }
}

// ---------------------------------------------------------------- solute finder helpers (queue items a and c)
// how many assessed partners of a base meet each of the three nested diagram conditions at T_ref
export function condCounts(win, base) {
  const out = { n: 0, noref: 0, solvus: 0, falls: 0, window: 0 }
  for (const [k, W] of Object.entries(win?.sys || {})) {
    const [A, B] = k.split('-')
    const side = A === base ? 'A' : B === base ? 'B' : null
    if (!side) continue
    out.n++
    const c = conditions(W[side])
    if (!c) { out.noref++; continue }
    if (c[0]) out.solvus++
    if (c[1]) out.falls++
    if (c[2]) out.window++
  }
  return out
}
// The boundary at T_ref is counted as a solvus, but the second phase is another allotrope of the solute itself and the
// phase of the base runs continuously to the solute: it is the solute's own transformation (as gamma / alpha in Ni-Fe),
// not a precipitation solvus of a base-rich alloy. Returns { ph, partner } or null.
export function alloFlag(win, base, solute) {
  const k = pk(base, solute), W = win?.sys?.[k]
  if (!W) return null
  const mine = k.split('-')[0] === base ? 'A' : 'B', me = W[mine], ot = W[mine === 'A' ? 'B' : 'A'], r = me.ref
  if (!r || r.kind !== 'v' || !r.partner || r.partner === r.ph) return null
  const theirs = new Set(ot.phases.map(p => p.ph))
  const cont = me.phases.some(p => p.ph === r.ph && p.cont)
  return cont && theirs.has(r.ph) && theirs.has(r.partner) ? { ph: r.ph, partner: r.partner } : null
}

// ---------------------------------------------------------------- window of one base-solute binary at the brief's setting
// w = [c0, Ta] stored in the brief, else the window card's own start: half the largest solvus composition, at T_ref
export function winAt(D, base, solute, w) {
  const v = sideView(D.sol, D.win, pk(base, solute), base)
  if (!v) return null
  const r = v.w.ref, top = Math.max(0, ...v.s.filter(x => x != null))
  const c0 = w?.[0] ?? r?.c_half ?? (top > 0 ? +(Math.min(top, 0.5) / 2).toFixed(4) : 0.05)
  const Ta = w?.[1] ?? Math.min(Math.max(v.w.Tref, v.T[0]), v.T[v.T.length - 1])
  const run = runAt(v, Ta)
  const iv = run ? intervals(v, run[0], run[1], c0) : []
  return { v, c0, Ta, set: !!w, run, iv, st: age(v, c0, Ta), L: limitAt(v, Ta), step: (v.T[v.T.length - 1] - v.T[0]) / (v.T.length - 1) }
}
// composition of the thread's alloy in atomic fractions: each solute at its window composition, the base as balance
export function compOf(D, brief) {
  const base = brief?.base, sols = (brief?.sol || []).filter(s => s !== base)
  if (!base || !sols.length) return null
  const c = {}
  let sum = 0
  for (const s of sols) {
    const w = winAt(D, base, s, brief.win?.[s])
    const x = w ? w.c0 : brief.win?.[s]?.[0]
    if (x == null) return null
    c[s] = x; sum += x
  }
  if (!(sum < 1)) return null
  return { [base]: 1 - sum, ...c }
}
// Solidus of the thread's alloy for the service-temperature screen: the lowest binary solidus among the solutes whose
// window composition is set in the brief (each solute alone in its binary with the base; where the solidus is the
// invariant that ends the branch, the lower end of its bracket). read / unread: solutes with and without a reading.
export function solidusOf(D, brief) {
  const base = brief?.base, out = { Ts: null, by: null, c: null, bracket: null, read: [], unread: [] }
  if (!base || !D.fz) return out
  for (const s of (brief.sol || []).filter(x => x !== base)) {
    const w = brief.win?.[s]
    if (!w || !D.pairIndex[pk(base, s)]) continue
    const e = freezeAt(fzSide(D.fz, pk(base, s), base), w[0])
    const t = e.status === 'ok' ? e.TS[0] : null
    if (t == null) { out.unread.push(s); continue }
    out.read.push(s)
    if (out.Ts == null || t < out.Ts) { out.Ts = t; out.by = s; out.c = w[0]; out.bracket = e.TS[1] > e.TS[0] ? e.TS : null }
  }
  return out
}
// homologous temperature of the service condition: against that solidus when one is read, else against the melting
// point of the pure base (elements.json). flag: above the site's own screening line (freezing.json meta.hom_flag).
export function homOf(D, brief) {
  const ts = brief?.ts
  if (ts == null || ts === '' || !isFinite(+ts)) return null
  const so = solidusOf(D, brief), line = D.fz?.meta?.hom_flag ?? null
  if (so.Ts != null) { const hom = (+ts + K0) / so.Ts; return { hom, ref: 'solidus', T: so.Ts, so, line, flag: line != null && hom > line } }
  const Tm = brief.base ? D.elements[brief.base]?.MAGPIE_MeltingT : null
  return Tm ? { hom: (+ts + K0) / Tm, ref: 'base', T: Tm, so, line, flag: null } : { hom: null, ref: null, T: null, so, line, flag: null }
}
// processes in which the liquid freezes in the part itself: the freezing range is listed for them
export const FREEZE_PROC = ['cast', 'additive']
export const rangeTxt = r => (r[1] == null ? `at least ${r[0].toFixed(0)}` : r[1] - r[0] < 0.05 ? r[0].toFixed(0) : `${r[0].toFixed(0)} to ${r[1].toFixed(0)}`)

export const formulaOf = c => (c ? Object.entries(c).map(([e, x]) => `${e}${+(x * 100).toFixed(2)}`).join('') : null)

// one binary edge: assessed (CALPHAD label), predicted (conformal set of the head model) or absent
export function edgeOf(D, a, b) {
  const k = pk(a, b), p = D.pairIndex[k]
  if (p) return { k, kind: 'assessed', p, differs: p.in_learning !== false && !!p.pred && !same(p.pred, p.truth), alt: Object.keys(ALT).filter(t => p.labels_alt?.[t] && !same(p.labels_alt[t], p.truth)) }
  const u = D.un?.pairs?.[k]
  if (u) return { k, kind: 'pred', set: u.MAGh.set, undecided: !u.MAGh.set.includes(1) }
  return { k, kind: 'none' }
}
export function edgesOf(D, els) {
  const out = []
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) out.push(edgeOf(D, els[i], els[j]))
  return out
}
// which fatigue model a material record gets on the Machine elements page (same rule as there)
export function fatKind(D, m) {
  if (!m) return null
  if (['ceramic', 'polymer', 'wood'].includes(m.family)) return 'none'
  if (D.machine?.by_id?.[m.id]) return 'sn'
  return m.family === 'steel' && m.props.uts ? 'steel' : 'none'
}
const dist = (a, b) => { const u = new Set([...Object.keys(a), ...Object.keys(b)]); let d = 0; u.forEach(e => { d += Math.abs((a[e] || 0) - (b[e] || 0)) }); return d / 2 }
// served measured records (multi-principal-element table and conventional-alloy records) against a composition
export function precedent(D, c) {
  const E = Object.keys(c).sort().join()
  const scan = rows => {
    let n = 0, best = null
    for (const r of rows || []) {
      if (Object.keys(r.c).sort().join() === E) n++
      const d = dist(r.c, c)
      if (!best || d < best.d) best = { d, r }
    }
    return { n, best }
  }
  return { mpea: scan(D.mpea?.rows), conv: scan(D.recs?.rows) }
}

// ---------------------------------------------------------------- what to verify
// Every item: id, key (the object it is about), pri (0 first), grade (evidence badge), num (the numbers it quotes),
// what / why / check / src (text) and link ([tab, extra] of the page that shows the object).
export function verifyItems(brief, D) {
  const out = []
  const add = (id, key, pri, grade, o) => out.push({ id, key, pri, grade, num: {}, ...o })
  const b = brief || {}
  const base = b.base, sols = (b.sol || []).filter(s => s !== base), els = base ? [base, ...sols] : []
  const pc = x => `${+(x * 100).toPrecision(3)}`

  // ---- need
  const m = b.m ? D.materials[b.m] : null
  if (!b.part) add('no-need', '', 3, 'na', { what: 'No part was sized in this thread', why: 'Without a requirement nothing here says how strong or stiff the alloy must be: the thread then only screens phase behaviour.', check: 'Size the part in Machine elements or the Component designer, or state the required properties yourself.', src: 'this thread', link: ['machine'] })
  if (m) {
    if (base && BASE_OF[m.family] !== base) add('need-other-family', m.id, 2, 'estimate', { what: `The requirement was computed with ${m.name}, which is not a ${base}-base record`, why: 'Required strength depends on the geometry only, but mass, factor of safety and fatigue strength were those of that material.', check: `Choose a ${base}-base record in Machine elements and read the factors again.`, src: 'engmat.json (scripts/build_engmat.py)', link: ['machine'] })
    const sy = m.props.sy
    if (sy) add('need-strength-basis', `${m.id}|${sy.basis}`, 2, sy.basis === 'estimate' ? 'estimate' : 'measured', { what: `Yield strength of ${m.name} is a "${sy.basis}" value`, why: `${D.basis[sy.basis] || sy.basis}. It is a screening value, not a design allowable for your product form and heat treatment.`, check: 'Certified data for the product form, thickness and temper (current handbook or supplier certificate), or tensile tests.', src: `${sy.src === 'mil' ? 'MIL-HDBK-5J' : sy.src}${sy.loc ? `, ${sy.loc}` : ''}`, link: ['machine'] })
    if (D.brittle.includes(m.family)) add('need-brittle', m.id, 1, 'estimate', { what: `${m.name} is a brittle solid: no yield strength`, why: 'Flexural and compressive strength are not put in the place of a yield strength, so every index and check that needs σ_y lists it as not assessable.', check: 'Design by fracture statistics (Weibull strength of the real volume and surface finish), not by a yield criterion.', src: 'engmat.json family flag', link: ['machine'] })
    if (b.el && b.mode && b.mode !== 'static') {
      const fk = fatKind(D, m)
      if (fk === 'sn') { const fig = D.machine.by_id[m.id][0]; add('need-fatigue-mean', `${m.id}|${fig}`, 2, 'measured', { what: `Fatigue strength of ${m.name} is a best-fit (mean) S/N curve`, why: 'A mean curve of small axial specimens: half of the specimens failed below it, and it holds only for the stress ratios and lives that were tested.', check: 'S/N tests of the real product form and surface, or a design curve with a stated survival probability.', src: `MIL-HDBK-5J Fig. ${fig}`, link: ['machine'] }) }
      else if (fk === 'steel') add('need-fatigue-estimate', m.id, 1, 'estimate', { what: `No S/N curve is mapped to ${m.name}: its fatigue strength is the steel rule of NASA RP-1123`, why: 'The rule estimates the fatigue limit from the tensile strength; scatter between steels and heat treatments is large.', check: 'An S/N curve of this steel in its heat-treated condition.', src: 'NASA RP-1123 (1984), steel fatigue-limit rule', link: ['machine'] })
      else add('need-fatigue-none', m.id, 0, 'na', { what: `${m.name} was not assessed for fatigue`, why: 'No open S/N curve is mapped to this record and no sourced rule exists for its family, so the cyclic load case was checked statically only.', check: 'S/N data for this alloy and condition; until then the fatigue check is open.', src: 'machine.json (scripts/build_machine.py)', link: ['machine'] })
    }
    const co2 = m.props.co2
    if (co2?.lca === 'supply_mix') add('need-co2-mix', m.id, 3, 'estimate', { what: `CO₂ footprint of ${m.name} is a supply-mix value`, num: { co2: co2.v }, why: 'It includes recycled content of today’s market, so it is not comparable with the primary-production values of other records and is not ranked with them by default.', check: 'A life-cycle inventory for your own supply route.', src: `${co2.src}${co2.loc ? `, ${co2.loc}` : ''}`, link: ['designer'] })
    else if (co2?.basis === 'estimate') add('need-co2-estimate', m.id, 3, 'estimate', { what: `CO₂ footprint of ${m.name} is computed from its elements`, num: { co2: co2.v }, why: `Primary production of the elements, weighted by mass${co2.how ? ` (${co2.how})` : ''}: alloying, melting and forming are not included.`, check: 'A life-cycle inventory of the alloy product.', src: `${co2.src}${co2.loc ? `, ${co2.loc}` : ''}`, link: ['designer'] })
  }
  // ---- service conditions: environment and process are recorded, never assessed; the temperature is set against the solidus when one is read
  const H = homOf(D, b)
  if (H) {
    if (H.ref === 'solidus') {
      const so = H.so, multi = sols.length > 1
      add('service-temp', base, H.flag ? 0 : 1, multi ? 'sketch' : 'assessed', { num: { hom: H.hom, Ts: H.T, flag: H.flag }, what: `Service temperature ${b.ts} °C is ${H.hom.toFixed(2)} of the solidus read for the alloy${H.flag ? ': above the creep flag of this site' : ''}`,
        why: `Solidus ${H.T.toFixed(0)} K: ${so.by} at ${pc(so.c)} at.% in its binary with ${base}${so.bracket ? ` (the alloy is fully solid somewhere between ${so.bracket[0].toFixed(0)} and ${so.bracket[1].toFixed(0)} K; the lower value is used)` : ''}${multi ? `, the lowest of the solutes read (${so.read.join(', ')})${so.unread.length ? `; not read for ${so.unread.join(', ')}` : ''}. Each solute is read alone: an alloy of several solutes starts to melt lower` : ''}. Every strength here is a room-temperature value. ${H.flag ? `The ratio is above ${H.line}` : `The ratio is not above ${H.line}`}, the line at which this site flags creep: a screening convention of this site, not a material property. Creep and softening are not computed.`,
        check: 'Elevated-temperature tensile and creep data for the alloy; DSC for its solidus.', src: 'freezing.json (build_freezing.py); meta.hom_flag', link: ['thread', { step: 'base' }] })
    } else {
      add('service-temp', base || '', 1, 'na', { num: H.hom == null ? {} : { hom: H.hom }, what: `Service temperature ${b.ts} °C is recorded, not assessed`, why: `Every strength here is a room-temperature value.${H.hom != null ? ` ${b.ts} °C is ${H.hom.toFixed(2)} of the melting point of pure ${base} (${H.T.toFixed(0)} K); an alloy melts below its base. No solidus of the alloy was read${H.so.unread.length ? ` (${H.so.unread.join(', ')}: the grid does not resolve the liquidus of ${base} there, the first solid is not a solid of ${base}, or the liquid outlasts the branch)` : ': set a window composition in step 4'}.` : ''}`, check: 'Elevated-temperature tensile and creep data for the alloy; the solidus of the alloy on its diagram.', src: 'elements.json (melting point)', link: ['thread', { step: 'need' }] })
    }
  }
  if (b.env) add('service-env', '', 1, 'na', { what: `Environment “${b.env}” is recorded, not assessed`, why: 'The site holds no corrosion, oxidation or embrittlement data.', check: 'Corrosion or oxidation testing in that environment, or specialist data.', src: 'this thread', link: ['thread', { step: 'need' }] })
  if (b.proc) add('service-process', '', 2, 'na', { what: `Process “${b.proc}” is recorded, not assessed`, why: 'Phase data here are equilibrium: cooling rate, segregation, texture and defects of a process are not in them.', check: 'Microstructure and properties of material made by that process.', src: 'this thread', link: ['thread', { step: 'need' }] })

  // ---- base and elements
  if (base === 'Fe') add('base-steel', 'Fe', 1, 'assessed', { what: 'Steels: carbon and nitrogen are not in the binary data', why: 'The strength of a steel comes from carbon; Fe–C is not among the assessed systems, so the Fe–X classes say nothing about hardenability, carbides or tempering.', check: 'A steel thermodynamic database (with C and N) and the heat-treatment data of the grade.', src: 'pairs.json element set', link: ['design', { s: 'Fe', v: 'finder' }] })
  for (const s of sols) if (!D.elements[s]?.has_data) add('sol-nodata', s, 0, 'na', { what: `${s} is outside the element set`, why: 'No binary of it is assessed or predicted here.', check: `The published ${base}–${s} diagram.`, src: 'elements.json', link: ['table'] })
  for (const e of edgesOf(D, els.filter(x => D.elements[x]?.has_data))) {
    const link = e.kind === 'assessed' ? ['pair', e.k] : ['design', { v: 'unassessed' }]
    if (e.kind === 'pred') {
      const alpha = D.un.meta.alpha
      add(e.undecided ? 'edge-undecided' : 'edge-unassessed', e.k, e.undecided ? 0 : 1, 'predicted', { num: { set: e.set, alpha }, what: e.undecided ? `${e.k} is not assessed and the model cannot decide its class` : `${e.k} is not assessed: its class is a model output`,
        why: `No CALPHAD assessment is served for this pair. The conformal set (α = ${alpha}) of the MAGPIE + hull classifier ${e.undecided ? 'holds no class with certainty' : 'is shown instead of a label'}; out-of-fold macro-F1 of that model on the labelled systems is ${D.un.meta.oof_macro.MAGh}. No composition window can be given.`,
        check: 'Literature search for a published diagram first; then arc-melt, anneal and characterise (XRD, SEM-EDS) at the composition of interest.', src: 'unassessed.json (paper head model)', link })
    } else if (e.kind === 'none') add('edge-nodata', e.k, 0, 'na', { what: `${e.k}: no label and no prediction`, why: 'The pair is in neither the assessed nor the predicted set.', check: 'The published diagram, or an experiment.', src: 'pairs.json, unassessed.json', link: ['table'] })
    else {
      if (e.alt.length) add('edge-convention', e.k, 2, 'assessed', { num: { alt: e.alt }, what: `${e.k}: the class changes with the labelling convention`, why: `Served label: ${e.p.truth.join(' + ')}. With ${e.alt.map(t => `${ALT[t]}: ${e.p.labels_alt[t].join(' + ') || 'none'}`).join('; ')}. The class near your composition depends on where the threshold is put.`, check: 'Read the solvus on the window card at your composition; measure it (DSC, resistivity) if it decides the design.', src: `pairs.json labels_alt; assessment ${e.p.tdb || ''}${e.p.year ? `, ${e.p.year}` : ''}`, link })
      if (e.differs) add('edge-model-differs', e.k, 2, 'predicted', { what: `${e.k}: the out-of-fold prediction differs from the CALPHAD label`, why: `Label ${e.p.truth.join(' + ')}, prediction ${e.p.pred.join(' + ') || 'none'} (made with this system held out). Either an unusual system or an assessment worth a second look; the label is the reference.`, check: `Read the source of the assessment (${e.p.tdb || 'database'}${e.p.year ? `, ${e.p.year}` : ''}) and a second published diagram.`, src: 'pairs.json (truth, pred)', link })
    }
  }
  // ---- windows of base + each solute
  for (const s of base ? sols : []) {
    const k = pk(base, s)
    if (!D.pairIndex[k]) continue
    const w = winAt(D, base, s, b.win?.[s]), link = ['pair', { pair: k, base }], p = D.pairIndex[k]
    const src = `windows.json (build_solubility.py); assessment ${p.tdb || ''}${p.year ? `, ${p.year}` : ''}`
    if (!w) { add('win-none', k, 1, 'assessed', { what: `${k}: no window could be read`, why: 'No equilibrium grid is served for this side.', check: 'The published diagram.', src, link }); continue }
    const r = w.v.w.ref, at = `${pc(w.c0)} at.% ${s}, ${w.Ta.toFixed(0)} K`
    if (!w.set) add('win-default', k, 3, 'assessed', { num: { c0: w.c0, Ta: w.Ta }, what: `${k}: composition and temperature were not chosen`, why: `The items below use the card’s starting point (${at}), not a choice of yours.`, check: 'Set the composition and the holding temperature in step 4.', src, link: ['thread', { step: 'window' }] })
    const al = alloFlag(D.win, base, s)
    if (al) add('win-allotrope', k, 1, 'assessed', { what: `${k}: the boundary counted as a solvus is the ${s} transformation`, why: `The second phase (${al.partner}) is an allotrope of ${s} itself and ${al.ph} runs continuously from ${base} to ${s}, so the “solvus drop” is not a supersaturation that an ageing treatment of a ${base}-rich alloy can use.`, check: `Read the ${base}-rich corner of the diagram directly; ignore the solvus drop of this row.`, src, link })
    if (r?.kind === 'v' && r.cmax) add('win-grid-max', k, 3, 'assessed', { num: { cmax: r.cmax[0], T: r.cmax[1] }, what: `${k}: the largest solvus composition (${pc(r.cmax[0])} at.% at ${r.cmax[1].toFixed(0)} K) is a grid value`, why: `It is read on isotherms ${w.step.toFixed(1)} K apart, so at an invariant it is a lower bound, and the true maximum lies between two isotherms.`, check: 'The invariant temperature and composition in the assessment paper, or DSC.', src, link })
    const narrow = w.iv.filter(a => SK.includes(a[2]) && a[2] !== 'l' && a[3] === 'l' && a[1] - a[0] < 2 * w.step)
    if (narrow.length) add('win-narrow', k, 0, 'assessed', { num: { lo: narrow[0][0], hi: narrow[0][1] }, what: `${k}: solution-treatment window only ${(narrow[0][1] - narrow[0][0]).toFixed(0)} K wide at ${pc(w.c0)} at.% ${s}`, why: `Under two grid steps (${(2 * w.step).toFixed(0)} K): the window is not resolved, and a furnace overshoot reaches the first liquid.`, check: 'DSC of the as-cast alloy for the solvus and the incipient-melting temperature.', src, link })
    if (w.run && !w.iv.length) add('win-never', k, 1, 'assessed', { num: { c0: w.c0 }, what: `${k}: ${pc(w.c0)} at.% ${s} is never single-phase ${w.run[2]}`, why: 'At this composition the alloy cannot be taken fully into solution in that phase at any temperature of the grid.', check: 'Lower the composition, or accept a second phase after solution treatment and characterise it.', src, link })
    if (w.L && 'ux'.includes(w.L.kind)) add('win-unresolved', k, 1, 'assessed', { num: { Ta: w.Ta }, what: `${k}: the boundary at ${w.Ta.toFixed(0)} K is not resolved by the grid`, why: 'The limit shown there is a grid coordinate, not a tie-line end.', check: 'The published diagram at that temperature.', src, link })
    if (w.v.w.phases.some(ph => ph.solo)) add('win-solo', k, 2, 'assessed', { what: `${k}: a terminal-phase name occurs for ${base} in this system only`, why: 'It is probably a degenerate vertex at the pure end, not an allotrope; ranges read for that phase may not be real.', check: 'Compare with the published diagram.', src, link })
    if (w.st.state === 'two phase') add('win-two-phase', k, 1, 'assessed', { num: { f: w.st.f, s: w.st.s }, what: `${k}: two phases at ${at}; equilibrium fraction of ${w.st.partner} ${(w.st.f * 100).toFixed(1)} %`, why: w.st.kind === 't' ? `The fraction is the lever rule at equilibrium, and the boundary is a transus: ${w.st.partner} is another terminal phase of ${base}, a transformation product and not a precipitate. Its morphology depends on the cooling path, which no equilibrium diagram contains.` : 'The fraction is the lever rule at equilibrium. Which precipitate actually forms (often a metastable one), its size and the time it takes are not in any equilibrium diagram, and they decide the hardening.', check: w.st.kind === 't' ? 'Microstructure after the intended heat treatment (phase fractions by XRD or metallography).' : 'Ageing curves (hardness against time) at that temperature, with TEM or XRD of the precipitate.', src, link })
    else if (w.st.state === 'beyond the first two-phase field' || w.st.state === 'beyond the single-phase field') add('win-beyond', k, 1, 'assessed', { num: { c0: w.c0 }, what: `${k}: ${at} lies beyond the first field of the ${base}-rich phase`, why: 'The window card reads only the terminal solid solution and its first partner.', check: 'Read the full phase diagram on the system page for that composition.', src, link })
  }
  // ---- freezing range, listed when the stated process freezes the liquid in the part
  if (base && D.fz && FREEZE_PROC.includes(b.proc)) for (const s of sols) {
    const k = pk(base, s), w = b.win?.[s]
    if (!w || !D.pairIndex[k]) continue
    const side = fzSide(D.fz, k, base), e = freezeAt(side, w[0])
    if (e.status !== 'ok') continue
    const sc = scheil(side, w[0]), R = rankAt(D.fz, base, w[0]), pos = R.pos(s)
    add('freeze-range', k, 2, 'estimate', { num: { eq0: e.eq[0], eq1: e.eq[1], sch0: sc.range[0], sch1: sc.range[1], pos, n: R.n }, what: `${k}: freezing range at ${pc(w[0])} at.% ${s}: ${rangeTxt(e.eq)} K at equilibrium, ${rangeTxt(sc.range)} K by the Scheil estimate`,
      why: `Process “${b.proc}”: the liquid freezes in the part. Among the ${R.n} partners of ${base} with a liquidus read at the same atomic fraction, this equilibrium range is number ${pos} (1 = widest). A wide range goes with hot tearing and segregation, but the site sets no limit for “wide”: cracking also depends on restraint, grain structure and the process, so this is a prompt, not a prediction. The Scheil estimate (no diffusion in the solid, complete mixing in the liquid) is an upper bound of the range.`,
      check: 'A hot-tearing or weldability test of the alloy in that process; DSC for liquidus and solidus.', src: 'freezing.json (build_freezing.py); src/lib/freezing.js', link: ['pair', { pair: k, base }] })
  }
  // ---- more than one solute
  if (els.length >= 3) {
    const A = D.mcvalid?.preregistered?.all, B = D.mcvalid?.preregistered?.baselines
    add('multi-sketch', els.slice().sort().join('-'), 1, 'sketch', { num: A ? { exact: A.exact, majority: B.majority_exact, n: A.n } : {}, what: `${els.join('–')}: each solute was read in its own binary with ${base}`, why: `Interaction between the solutes and ternary compounds appear in no binary.${A ? ` The site’s binary-only extrapolation names the exact phase group of ${(100 * A.exact).toFixed(0)} % of ${A.n} measured multicomponent alloys, against ${(100 * B.majority_exact).toFixed(0)} % for the majority guess.` : ''}`, check: 'CALPHAD with a multicomponent database for this base, or anneal and characterise the alloy.', src: 'mcvalid.json (multicomp validation)', link: ['maps', { v: 'rel' }] })
  }
  const c = compOf(D, b)
  if (c) {
    const top = Object.keys(c).sort((x, y) => c[y] - c[x])[0], DL = D.recs?.meta?.dilute
    if (DL && c[top] > DL.threshold) add('rules-dilute', top, 3, 'rule', { num: { top: c[top], threshold: DL.threshold }, what: `Empirical solid-solution rules are not applied: ${top} is ${(100 * c[top]).toFixed(1)} at.% of the thread's alloy (each solute at its step 4 window composition)`, why: `The Yang–Zhang and Guo rules were scored on multi-principal-element alloys; only ${DL.all.n_above} of the ${DL.all.n_rows} served measured rows have a largest fraction above ${(100 * DL.threshold).toFixed(0)} at.%.`, check: 'Read the binary windows (step 4) instead of the rules.', src: 'alloyrecs.json meta.dilute', link: ['design', formulaOf(c)] })
    else if (DL) add('rules-mpea', top, 2, 'rule', { num: { top: c[top], threshold: DL.threshold }, what: 'A concentrated alloy: the binary windows of one base do not describe it', why: 'No element is above the dilute limit, so the window of each solute in the base is not the right picture; the empirical rules of the designer apply, with their measured hit rates.', check: 'Open the multicomponent designer for this composition.', src: 'alloyrecs.json meta.dilute; multi.json', link: ['design', formulaOf(c)] })
    const pr = precedent(D, c)
    if (!pr.mpea.n && !pr.conv.n) add('no-precedent', Object.keys(c).sort().join('-'), 2, 'measured', { num: { d_conv: pr.conv.best?.d ?? null, d_mpea: pr.mpea.best?.d ?? null }, what: `No served measured alloy has exactly the elements ${Object.keys(c).sort().join(', ')}`, why: `The measured tables (${D.mpea?.rows?.length ?? 0} multicomponent rows, ${D.recs?.rows?.length ?? 0} conventional-alloy records) hold no alloy of this element set; the conventional records cover ${Object.keys(D.recs?.meta?.n_by_family || {}).map(f => BASE_OF[f] || f).join(', ') || 'no'} alloys only. That is a gap in the open tables, not proof that the alloy is new.`, check: 'Literature and standards search for the alloy family; hardness and XRD before any mechanical claim.', src: 'mpea.json, alloyrecs.json', link: ['design', formulaOf(c)] })
  }
  return out.map((x, i) => [x, i]).sort((x, y) => x[0].pri - y[0].pri || x[1] - y[1]).map(x => x[0])
}

// ---------------------------------------------------------------- alloy compare: one candidate composition
// comp: { El: amount }. Each solute of a dilute alloy is read in its own binary with the base at T_ref of the base.
export function candInfo(D, comp) {
  const E = Object.keys(comp).filter(e => comp[e] > 0)
  const tot = E.reduce((s, e) => s + comp[e], 0)
  const c = Object.fromEntries(E.map(e => [e, comp[e] / tot]))
  const order = E.slice().sort((x, y) => c[y] - c[x] || x.localeCompare(y)), top = order[0]
  const DL = D.recs?.meta?.dilute, dilute = DL ? c[top] > DL.threshold : null
  const edges = edgesOf(D, E.slice().sort())
  const wins = dilute ? order.slice(1).map(s => {
    if (!D.pairIndex[pk(top, s)]) return { s, edge: edgeOf(D, top, s) }
    const v = sideView(D.sol, D.win, pk(top, s), top)
    if (!v) return { s, none: true }
    const Ta = Math.min(Math.max(v.w.Tref, v.T[0]), v.T[v.T.length - 1])
    const run = runAt(v, Ta)
    return { s, c: c[s], Ta, st: age(v, c[s], Ta), iv: run ? intervals(v, run[0], run[1], c[s]) : [], ref: v.w.ref || null, allo: alloFlag(D.win, top, s), pair: pk(top, s) }
  }) : null
  return { els: order, c, top, dilute, threshold: DL?.threshold ?? null, edges, nAssessed: edges.filter(e => e.kind === 'assessed').length, nPred: edges.filter(e => e.kind === 'pred').length, nNone: edges.filter(e => e.kind === 'none').length,
    nInter: edges.filter(e => e.kind === 'assessed' && e.p.truth.includes('intermetallic')).length, wins, prec: precedent(D, c) }
}
