// Shared logic of the Design pages: families, property ranges, Ashby performance indices, ranking and sizing.
// No number about a material is typed in here: values come from public/data/engmat.json (scripts/build_engmat.py).

// ---- material families: categorical slots in a fixed order (validated in both themes with the dataviz palette validator;
// see docs/DATA_LICENCES_design.md). A further family is one more row here plus one row in FAMILIES of scripts/build_engmat.py
// (scripts/verify_engmat.py lists the ids it accepts). Eleven slots is the end of the palette: the two added for ceramics and
// polymers were the only two hues found that clear the validator's floors against every other slot in both themes, so any further
// class must be grouped into an existing family, not given a new hue. Colour is never the only cue: each family also has its own
// marker shape and a text label on its envelope. These are separate from the four phase-class colours (lib/util.js CLASS_COLOR).
export const FAMILIES = [
  { id: 'steel', label: 'Steels', light: '#257de0', dark: '#338ced', shape: 'square' },
  { id: 'al', label: 'Aluminium alloys', light: '#f47230', dark: '#e76624', shape: 'circle' },
  { id: 'ti', label: 'Titanium alloys', light: '#00b894', dark: '#00a888', shape: 'diamond' },
  { id: 'ni', label: 'Ni / Co alloys', light: '#f2a600', dark: '#d28e05', shape: 'triangle' },
  { id: 'mg', label: 'Magnesium alloys', light: '#ee7fac', dark: '#e24d8b', shape: 'tridown' },
  { id: 'cu', label: 'Copper alloys', light: '#008a17', dark: '#0aac23', shape: 'plus' },
  { id: 'be', label: 'Beryllium', light: '#7c376f', dark: '#8c467e', shape: 'star' },
  { id: 'wood', label: 'Woods (along grain)', light: '#6a4ce2', dark: '#9887ef', shape: 'hex' },
  { id: 'element', label: 'Pure elements', light: '#ec4647', dark: '#eb6263', shape: 'cross' },
  { id: 'ceramic', label: 'Ceramics and glasses', light: '#884a03', dark: '#945617', shape: 'pentagon', brittle: true },
  { id: 'polymer', label: 'Polymers', light: '#024e9a', dark: '#195daa', shape: 'bowtie' },
]
export const FAM = Object.fromEntries(FAMILIES.map(f => [f.id, f]))
export const famColor = (id, theme) => (FAM[id] ? FAM[id][theme === 'light' ? 'light' : 'dark'] : '#888')

export const BASIS_LABEL = { minimum: 'minimum', typical: 'typical', range: 'range', measured: 'measured', evaluated: 'evaluated', estimate: 'estimate', DFT: 'DFT' }
export const BASIS_COLOR = { minimum: '#0ea5e9', typical: '#8b5cf6', range: '#f59e0b', measured: '#10b981', evaluated: '#6366f1', estimate: '#ef4444', DFT: '#14b8a6' }

// ---- a property as an interval
export const lo = p => (p == null ? null : p.lo ?? p.v)
export const hi = p => (p == null ? null : p.hi ?? p.v)
export const mid = p => (p == null ? null : p.v ?? Math.sqrt(p.lo * p.hi))
export function fmtNum(v) {
  if (v == null || !isFinite(v)) return '–'
  const a = Math.abs(v)
  if (a === 0) return '0'
  if (a >= 1000) return v.toLocaleString(undefined, { maximumFractionDigits: 0 })
  if (a >= 100) return v.toFixed(0)
  if (a >= 10) return v.toFixed(1)
  if (a >= 1) return v.toFixed(2)
  return v.toPrecision(2)
}
// a property may carry its own rough display string (the price layer: two significant figures, USD and INR)
export const fmtProp = p => (p == null ? '–' : p.fmt ? p.fmt : lo(p) === hi(p) ? fmtNum(lo(p)) : `${fmtNum(lo(p))}–${fmtNum(hi(p))}`)

export const PROP_SYMBOL = { rho: 'ρ', E: 'E', G: 'G', sy: 'σ', uts: 'σ_u', kic: 'K_Ic', kappa: 'λ', co2: 'CO₂', ced: 'CED', mor: 'σ_fl', sc: 'σ_c', cost: 'C_m' }
export const AXIS_ORDER = ['rho', 'E', 'sy', 'uts', 'mor', 'sc', 'kic', 'G', 'kappa', 'co2', 'ced', 'cost']

// ---- Ashby performance indices: M = Π property^exponent, to be maximised.
// Every exponent and load case below was read first-hand in M. F. Ashby, "Material and Process Selection Charts" (CES EduPack
// Resource Booklet 2, Granta Design, January 2010), Appendix: material indices; `t` names the table (A1 stiffness-limited,
// A2 strength-limited, A3 springs, A5 damage-tolerant design). Row by row, with a derivation of each: docs/DESIGN_INDICES.md.
// σ is the failure strength σ_f of the tables, taken here as the yield strength (woods: crushing strength along the grain).
// Brittle families (ceramics) have no yield strength in engmat.json: their flexural strength (modulus of rupture, `mor`) and
// compressive strength (`sc`) are separate properties and are never substituted for σ. Every index that contains σ therefore
// reports them as "not assessable" (missing σ), and the designer says so; stiffness indices rank them like any other material.
export const COMPONENTS = [
  { id: 'tie', label: 'Tie', what: 'Rod in tension; length fixed, section area free',
    cons: { stiffness: { e: { E: 1, rho: -1 }, t: 'A1' }, strength: { e: { sy: 1, rho: -1 }, t: 'A2' } } },
  { id: 'beam', label: 'Beam', what: 'Loaded in bending; length and section shape fixed, section area free',
    cons: { stiffness: { e: { E: 0.5, rho: -1 }, t: 'A1' }, strength: { e: { sy: 2 / 3, rho: -1 }, t: 'A2' } } },
  { id: 'panel', label: 'Plate / panel', what: 'Flat plate in bending; length and width fixed, thickness free',
    cons: { stiffness: { e: { E: 1 / 3, rho: -1 }, t: 'A1' }, strength: { e: { sy: 0.5, rho: -1 }, t: 'A2' } } },
  { id: 'shaft', label: 'Shaft', what: 'Solid round bar in torsion; length and section shape fixed, section area free',
    cons: { stiffness: { e: { G: 0.5, rho: -1 }, t: 'A1' }, strength: { e: { sy: 2 / 3, rho: -1 }, t: 'A2' } } },
  { id: 'column', label: 'Column', what: 'Strut in compression; length and section shape fixed, section area free',
    cons: { stiffness: { e: { E: 0.5, rho: -1 }, t: 'A1', name: 'elastic buckling (slender column)' }, strength: { e: { sy: 1, rho: -1 }, t: 'A2', name: 'crushing (short column)' } } },
  { id: 'vessel', label: 'Pressure vessel', what: 'Thin-walled cylinder under internal pressure; pressure and radius fixed, wall thickness free',
    cons: { strength: { e: { sy: 1, rho: -1 }, t: 'A2' },
      fracture: { e: { kic: 2, sy: -1 }, t: 'A5', name: 'leak before break', noMass: true },
      fracture2: { e: { kic: 1, sy: -1 }, t: 'A5', name: 'yield before break', noMass: true } } },
  { id: 'spring', label: 'Spring', what: 'Stores elastic energy without failing',
    cons: { strength: { e: { sy: 2, E: -1, rho: -1 }, t: 'A3', name: 'no yield, energy per unit mass' },
      strengthV: { e: { sy: 2, E: -1 }, t: 'A3', name: 'no yield, energy per unit volume', noMass: true } } },
]
export const INDEX_SOURCE = 'M. F. Ashby, Material and Process Selection Charts (Granta Design, 2010), Appendix: material indices'
export const COMP = Object.fromEntries(COMPONENTS.map(c => [c.id, c]))
// component of an address (#/designer?c=plate): its id, or a word of its label ("plate" and "panel" are the same component)
export const compId = q => (!q ? null : COMP[q] ? q : COMPONENTS.find(c => c.label.toLowerCase().split(/[^a-z]+/).includes(String(q).toLowerCase()))?.id ?? null)
export const CONSTRAINT_LABEL = { stiffness: 'Stiffness', strength: 'Strength', fracture: 'Fracture', fracture2: 'Fracture', strengthV: 'Strength' }
export const OBJECTIVES = [
  { id: 'mass', label: 'Minimum mass' },
  { id: 'co2', label: 'Minimum embodied CO₂' },
  { id: 'cost', label: 'Minimum material cost' },
]
// exponents of the index for a component / constraint / objective. For the CO2 objective ρ is replaced by ρ·CO2, as the same
// appendix states ("To minimize energy content or CO2 burden, replace ρ by ... CO2 ρ"). Each CO2 value says whether it rests on
// primary-production rows of the source (lca: 'primary') or on a supply-mix row (lca: 'supply_mix'); the two are not directly comparable
export const objOf = o => (o === 'co2' || o === 'cost' ? o : 'mass')
export function indexOf(compId, consId, objective = 'mass') {
  const c = COMP[compId]?.cons[consId]
  if (!c) return null
  const e = { ...c.e }
  if (objective === 'co2' && !c.noMass && e.rho) e.co2 = e.rho
  // cost objective: material cost of the part = mass x price per kg, so ρ is replaced by ρ·C_m in the same way. C_m is the
  // raw-material estimate of public/data/cost.json (element prices only), laid over the records by lib/cost.js withCost()
  if (objective === 'cost' && !c.noMass && e.rho) e.cost = e.rho
  return { e, noMass: !!c.noMass, table: c.t, name: c.name }
}
const FRAC = { 0.5: '½', [1 / 3]: '⅓', [2 / 3]: '⅔' }
const sup = x => (x === 1 ? '' : FRAC[x] ? `^${FRAC[x]}` : x === 2 ? '²' : `^${x}`)
export function indexText(e) {
  const num = Object.entries(e).filter(([, x]) => x > 0).map(([k, x]) => `${PROP_SYMBOL[k]}${sup(x)}`)
  const den = Object.entries(e).filter(([, x]) => x < 0).map(([k, x]) => `${PROP_SYMBOL[k]}${sup(-x)}`)
  return `${num.join(' ')}${den.length ? ` / ${den.length > 1 ? `(${den.join(' ')})` : den[0]}` : ''}`
}
// interval of the index for one material: every property at the end of its range that makes M smallest / largest.
// A missing property makes the material not assessable (never passed, never ranked).
export function evalIndex(m, e) {
  let a = 1, b = 1, c = 1
  const missing = []
  for (const [k, x] of Object.entries(e)) {
    const p = m.props[k]
    if (!p) { missing.push(k); continue }
    const l = lo(p), h = hi(p)
    if (!(l > 0) || !(h > 0)) { missing.push(k); continue }
    a *= Math.pow(x > 0 ? l : h, x); b *= Math.pow(x > 0 ? h : l, x); c *= Math.pow(mid(p), x)
  }
  return missing.length ? { missing } : { lo: a, hi: b, mid: c }
}
// screening on hard limits {prop: {min, max}}: 'pass' | 'fail' | 'na' (a limited property is missing: not assessable)
export function screen(m, limits) {
  let na = false
  for (const [k, l] of Object.entries(limits || {})) {
    if (l.min == null && l.max == null) continue
    const p = m.props[k]
    if (!p) { na = true; continue }
    if (l.min != null && lo(p) < l.min) return 'fail'       // the low end must clear a minimum
    if (l.max != null && hi(p) > l.max) return 'fail'       // the high end must stay under a maximum
  }
  return na ? 'na' : 'pass'
}
// rank with ties: a material whose interval overlaps the interval of the leader of the current group shares its rank
export function rankAll(materials, e, limits) {
  const ranked = [], na = [], failed = []
  for (const m of materials) {
    const s = screen(m, limits)
    if (s === 'fail') { failed.push(m); continue }
    const v = evalIndex(m, e)
    if (v.missing || s === 'na') { na.push({ m, missing: v.missing || Object.keys(limits).filter(k => !m.props[k]) }); continue }
    ranked.push({ m, ...v })
  }
  ranked.sort((x, y) => y.mid - x.mid)
  let leader = null, rank = 0
  ranked.forEach((r, i) => {
    if (!leader || r.hi < leader.lo) { leader = r; rank = i + 1 }
    r.rank = rank; r.tie = false
  })
  const n = {}
  ranked.forEach(r => { n[r.rank] = (n[r.rank] || 0) + 1 })
  ranked.forEach(r => { r.tie = n[r.rank] > 1 })
  return { ranked, na, failed }
}
// bases of the properties an index uses, e.g. [['σ', 'minimum'], ['ρ', 'typical']]
export const basesOf = (m, e) => Object.keys(e).map(k => [PROP_SYMBOL[k], m.props[k]?.basis, m.props[k]]).filter(x => x[1])
// CO2 / CED only: does the value rest on a supply-mix row of the source instead of a primary-production row?
export const isMix = p => p?.lca === 'supply_mix'
export const lcaText = p => (!p?.lca ? null : p.lca === 'primary' ? 'primary production' : p.mix_w >= 0.999 ? 'supply mix' : `part supply mix (${p.mix_els.join(', ')}: ${p.mix_w < 0.01 ? '<1' : Math.round(p.mix_w * 100)}% of the mass)`)

// ---- chart guideline: for a two-property index M = y^a / x^b the line of constant M has slope b/a on log-log axes
export function guideSlope(e, xKey, yKey) {
  const keys = Object.keys(e)
  if (keys.length !== 2 || e[xKey] == null || e[yKey] == null || e[yKey] === 0) return null
  return -e[xKey] / e[yKey]
}
export const CHART_GUIDES = [   // offered on the Materials chart when the axes match; `t` = table of the appendix cited above
  { x: 'rho', y: 'E', e: { E: 1, rho: -1 }, use: 'light stiff tie', t: 'A1' },
  { x: 'rho', y: 'E', e: { E: 0.5, rho: -1 }, use: 'light stiff beam, column', t: 'A1' },
  { x: 'rho', y: 'E', e: { E: 1 / 3, rho: -1 }, use: 'light stiff panel', t: 'A1' },
  { x: 'rho', y: 'G', e: { G: 0.5, rho: -1 }, use: 'light stiff shaft', t: 'A1' },
  { x: 'rho', y: 'sy', e: { sy: 1, rho: -1 }, use: 'light strong tie, vessel', t: 'A2' },
  { x: 'rho', y: 'sy', e: { sy: 2 / 3, rho: -1 }, use: 'light strong beam, shaft', t: 'A2' },
  { x: 'rho', y: 'sy', e: { sy: 0.5, rho: -1 }, use: 'light strong panel', t: 'A2' },
  { x: 'sy', y: 'kic', e: { kic: 1, sy: -1 }, use: 'vessel, yield before break', t: 'A5' },
  { x: 'sy', y: 'kic', e: { kic: 2, sy: -1 }, use: 'vessel, leak before break', t: 'A5' },
  { x: 'E', y: 'sy', e: { sy: 2, E: -1 }, use: 'spring, energy per volume', t: 'A3' },
]
// best axes to show an index on the small chart beside the ranking
export function axesFor(e) {
  if (e.kic != null) return ['sy', 'kic']
  if (e.sy != null && e.E != null) return ['E', 'sy']
  if (e.G != null) return ['rho', 'G']
  if (e.E != null) return ['rho', 'E']
  return ['rho', 'sy']
}

// ---- illustrative sizing with textbook formulas. SI inside: N, m, Pa, kg/m³. Uses the low end of each range.
// tie: A = F/σ or F L/(E δ) · beam (simply supported, central load, square b×b): δ = F L³/(48 E I), σ = 3 F L/(2 b³)
// panel (width w, same loading): I = w t³/12 · shaft (solid, torque T): θ = T L/(G J), τ = 16 T/(π d³) ≤ σ/2 (Tresca)
// column (solid round, pinned ends): F = π² E I/L² · vessel (thin wall): t = p R/σ, hemispherical caps t/2
// spring: stored energy per volume σ²/(2E)
export const SIZING_INPUTS = {
  tie: { stiffness: ['F', 'L', 'delta'], strength: ['F', 'L'] },
  beam: { stiffness: ['F', 'L', 'delta'], strength: ['F', 'L'] },
  panel: { stiffness: ['F', 'L', 'w', 'delta'], strength: ['F', 'L', 'w'] },
  shaft: { stiffness: ['T', 'L', 'theta'], strength: ['T', 'L'] },
  column: { stiffness: ['F', 'L'], strength: ['F', 'L'] },
  vessel: { strength: ['p', 'R', 'L'], fracture: ['p', 'R', 'L'], fracture2: ['p', 'R', 'L'] },
  spring: { strength: ['U'], strengthV: ['U'] },
}
export const INPUT_META = {
  F: { label: 'Load F', unit: 'kN', def: 10, k: 1e3 }, L: { label: 'Length L', unit: 'm', def: 1, k: 1 },
  delta: { label: 'Max deflection δ', unit: 'mm', def: 5, k: 1e-3 }, w: { label: 'Width w', unit: 'm', def: 0.5, k: 1 },
  T: { label: 'Torque T', unit: 'N·m', def: 500, k: 1 }, theta: { label: 'Max twist θ', unit: '°', def: 1, k: Math.PI / 180 },
  p: { label: 'Pressure p', unit: 'MPa', def: 10, k: 1e6 }, R: { label: 'Radius R', unit: 'm', def: 0.25, k: 1 },
  U: { label: 'Stored energy U', unit: 'J', def: 100, k: 1 },
}
export function sizeComponent(compId, consId, m, inp) {
  const P = m.props, v = k => (P[k] ? lo(P[k]) : null)
  const E = v('E') && v('E') * 1e9, G = v('G') && v('G') * 1e9, s = v('sy') && v('sy') * 1e6, K = v('kic') && v('kic') * 1e6
  const rho = P.rho ? hi(P.rho) * 1000 : null
  const { F, L, delta, w, T, theta, p, R, U } = inp
  const out = { dims: [], mass: null, shape: {} }
  const need = (...xs) => xs.every(x => x != null && isFinite(x) && x > 0)
  const stiff = consId === 'stiffness'
  if (compId === 'tie') {
    if (!need(stiff ? E : s)) return null
    const A = stiff ? F * L / (E * delta) : F / s; const r = Math.sqrt(A / Math.PI)
    out.dims = [['Section area', A * 1e6, 'mm²'], ['Round bar diameter', 2 * r * 1e3, 'mm']]; out.vol = A * L; out.shape = { r, L }
  } else if (compId === 'beam') {
    if (!need(stiff ? E : s)) return null
    const b = stiff ? Math.pow(F * L ** 3 / (4 * E * delta), 0.25) : Math.cbrt(3 * F * L / (2 * s))
    out.dims = [['Square section side', b * 1e3, 'mm']]; out.vol = b * b * L; out.shape = { b, L }
  } else if (compId === 'panel') {
    if (!need(stiff ? E : s)) return null
    const t = stiff ? Math.cbrt(F * L ** 3 / (4 * E * w * delta)) : Math.sqrt(3 * F * L / (2 * w * s))
    out.dims = [['Thickness', t * 1e3, 'mm']]; out.vol = t * w * L; out.shape = { t, w, L }
  } else if (compId === 'shaft') {
    if (!need(stiff ? G : s)) return null
    const d = stiff ? Math.pow(32 * T * L / (Math.PI * G * theta), 0.25) : Math.cbrt(32 * T / (Math.PI * s))
    out.dims = [['Diameter', d * 1e3, 'mm']]; out.vol = Math.PI * d * d / 4 * L; out.shape = { r: d / 2, L }
  } else if (compId === 'column') {
    if (!need(stiff ? E : s)) return null
    const d = stiff ? Math.pow(64 * F * L * L / (Math.PI ** 3 * E), 0.25) : Math.sqrt(4 * F / (Math.PI * s))
    out.dims = [['Diameter', d * 1e3, 'mm']]; out.vol = Math.PI * d * d / 4 * L; out.shape = { r: d / 2, L }
  } else if (compId === 'vessel') {
    if (!need(s)) return null
    const t = p * R / s
    out.dims = [['Wall thickness (hoop stress = σ)', t * 1e3, 'mm']]
    if (K) {
      out.dims.push(['Crack half-length that fails at yield, (K_Ic/σ)²/π', (K / s) ** 2 / Math.PI * 1e3, 'mm'])
      out.dims.push(['Thickest wall that leaks before it breaks, 2 K_Ic²/(π σ²)', 2 * K * K / (Math.PI * s * s) * 1e3, 'mm'])
    }
    out.vol = 2 * Math.PI * R * L * t + 4 * Math.PI * R * R * (t / 2); out.shape = { R, L, t }
    out.thin = t / R
  } else if (compId === 'spring') {
    if (!need(s, E)) return null
    out.vol = 2 * E * U / (s * s)
    out.dims = [['Material volume, 2 E U/σ²', out.vol * 1e6, 'cm³']]; out.shape = {}
  }
  out.mass = rho && out.vol ? rho * out.vol : null
  out.co2 = out.mass != null && P.co2 ? out.mass * mid(P.co2) : null
  out.cost = out.mass != null && P.cost ? out.mass * mid(P.cost) : null     // USD, raw-material estimate (lib/cost.js)
  return out
}

// convex hull of [x, y] points (monotone chain)
export function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower = [], upper = []
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q) }
  for (const q of p.slice().reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q) }
  return lower.slice(0, -1).concat(upper.slice(0, -1))
}
