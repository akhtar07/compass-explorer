// Composition windows read from the classified solubility curves (solubility.json segA / segB, windows.json).
// This file is the browser twin of the functions of the same names in build_solubility.py; the reference cases in
// windows.json `check` are rendered with data-js / data-py attributes on the system page so the smoke test can
// compare the two. Everything is equilibrium of a binary assessment on a 17.8 K x 0.67 at.% grid.

export const SK = 'vtglu'   // kinds that carry a composition
export const KIND = {
  v: { label: 'solvus', color: '#0ea5e9', text: 'the phase ends against a different solid phase' },
  t: { label: 'transus', color: '#a855f7', text: 'the phase ends against another terminal phase of the same element (an allotrope): a transformation boundary, not a precipitation solvus' },
  g: { label: 'miscibility gap', color: '#ef4444', text: 'the same phase separates into two compositions' },
  l: { label: 'solidus', color: '#f59e0b', text: 'the phase ends against the liquid' },
  u: { label: 'unresolved', color: '#94a3b8', text: 'the next grid cell holds no vertex of this phase: the value is a grid coordinate, not a tie-line end' },
  c: { label: 'continuous', color: '#22c55e', text: 'one solid phase at every composition' },
  x: { label: 'structure change', color: '#94a3b8', text: 'single-phase at every composition, but the structure changes along it with no resolved two-phase field' },
  m: { label: 'molten', color: '#64748b', text: 'no solid terminal phase at this temperature' },
}
export const EDGE = { ...Object.fromEntries(Object.entries(KIND).map(([k, v]) => [k, v.label])), floor: 'bottom of the grid (298 K)', top: 'top of the grid', ph: 'phase change of the base', m: 'melting of the base end', x: 'unresolved structure change' }
export const PTYPE = { ord: 'ordered phase', int: 'intermediate phase', sol: 'solid solution', liq: 'liquid', same: 'same phase' }

export function expand(seg, n) {
  const ph = Array(n).fill(null), kd = Array(n).fill(null), pt = Array(n).fill(null), ty = Array(n).fill(null)
  for (const [i0, i1, a, k, p, t] of seg) for (let i = i0; i <= i1; i++) { ph[i] = a; kd[i] = k; pt[i] = p; ty[i] = t }
  return { ph, kd, pt, ty }
}
export function phaseRuns(ph) {
  const out = []
  ph.forEach((p, i) => {
    if (p == null) return
    const last = out[out.length - 1]
    if (last && last[2] === p && last[1] === i - 1) last[1] = i; else out.push([i, i, p])
  })
  return out
}
const rowAt = (T, Tq) => { let i = -1; for (let j = 0; j < T.length; j++) if (T[j] <= Tq) i = j; return i }

// single-phase limit of the terminal phase at Tq: { ph, kind, s, partner, xp, i } or null outside the grid
export function limitAt(v, Tq) {
  const { T, s, ph, kd, pt, xp } = v
  if (Tq < T[0] || Tq > T[T.length - 1]) return null
  const i = rowAt(T, Tq)
  if (i + 1 < T.length && SK.includes(kd[i]) && ph[i] === ph[i + 1] && kd[i] === kd[i + 1] && pt[i] === pt[i + 1] && xp[i] != null && xp[i + 1] != null) {
    const w = (Tq - T[i]) / (T[i + 1] - T[i])
    return { ph: ph[i], kind: kd[i], s: s[i] + w * (s[i + 1] - s[i]), partner: pt[i], xp: xp[i] + w * (xp[i + 1] - xp[i]), i }
  }
  return { ph: ph[i], kind: kd[i], s: s[i], partner: pt[i], xp: xp[i], i }
}

// temperature intervals inside one terminal-phase run [i0, i1] where composition c0 lies in the single-phase field
export function intervals(v, i0, i1, c0) {
  const { T, s, kd } = v
  const ins = i => kd[i] === 'c' || (SK.includes(kd[i]) && s[i] >= c0)
  const outKind = i => (i < 0 ? 'floor' : i >= T.length ? 'top' : 'mx'.includes(kd[i]) ? kd[i] : 'ph')
  const edge = (a, b) => (SK.includes(kd[a]) && SK.includes(kd[b]) && s[a] !== s[b] ? T[a] + (c0 - s[a]) / (s[b] - s[a]) * (T[b] - T[a]) : T[a])
  const out = []
  let i = i0
  while (i <= i1) {
    if (!ins(i)) { i++; continue }
    let j = i
    while (j + 1 <= i1 && ins(j + 1)) j++
    const lo = i === i0 ? [T[i], outKind(i - 1)] : [edge(i, i - 1), kd[i - 1]]
    const hi = j === i1 ? [T[j], outKind(j + 1)] : [edge(j, j + 1), kd[j + 1]]
    out.push([lo[0], hi[0], lo[1], hi[1]])
    i = j + 1
  }
  return out
}

// equilibrium state of composition c0 at Ta against the terminal-phase boundary; f = lever-rule fraction of the partner phase
export function age(v, c0, Ta) {
  const L = limitAt(v, Ta)
  if (!L) return { state: 'outside the grid' }
  const d = { phase: L.ph, kind: L.kind, s: L.s, partner: L.partner, ptype: v.ty[L.i], xp: L.xp, f: null }
  if (L.kind === 'm') d.state = 'no solid terminal phase'
  else if (L.kind === 'c') d.state = 'single phase'
  else if (L.kind === 'x') d.state = 'unresolved'
  else if (c0 <= L.s) d.state = 'single phase'
  else if (L.kind === 'u' || L.xp == null) d.state = 'beyond the single-phase field'
  else if (c0 >= L.xp) d.state = 'beyond the first two-phase field'
  else { d.state = 'two phase'; d.f = (c0 - L.s) / (L.xp - L.s) }
  return d
}

// one base-solute side of an assessed system, oriented so that compositions are fractions of the solute
export function sideView(sol, win, pairKey, base) {
  const S = sol?.sys?.[pairKey], W = win?.sys?.[pairKey]
  if (!S || !W) return null
  const [A, B] = pairKey.split('-')
  const side = base === A ? 'A' : base === B ? 'B' : null
  if (!side) return null
  const n = S.T.length, seg = S['seg' + side]
  return { pair: pairKey, side, base, solute: side === 'A' ? B : A, T: S.T, s: S['s' + side], seg, xp: W[side].xp, ...expand(seg, n), w: W[side], Tm: S['Tm' + side], dr: S['dr_' + side], S }
}
export function runAt(v, Tq) {
  const i = rowAt(v.T, Tq)
  return i < 0 ? null : phaseRuns(v.ph).find(r => r[0] <= i && i <= r[1]) || null
}

// What a designer may read as "the solubility" of a side: a continuous range if any phase of the base has one, and the
// largest single-phase extent of the phase the base has at the reference temperature, with the kind of boundary there.
export function headline(w) {
  if (!w?.phases?.length) return null
  const cont = w.phases.filter(p => p.cont)
  const at = w.ref ? w.phases.find(p => p.ph === w.ref.ph && p.T[0] <= w.Tref && w.Tref <= p.T[1] + 18) : w.phases[0]
  let best = null
  if (at) for (const [k, m] of Object.entries(at.max || {})) if (!best || m[0] > best.s) best = { k, s: m[0], T: m[1], partner: m[2], ptype: m[3], ph: at.ph }
  return { cont: cont.length ? cont : null, best, at }
}
// the number the solubility map colours by: 1 for a continuous range, else the largest extent of the reference phase
export const headlineValue = h => (!h ? null : h.cont ? 1 : h.best ? h.best.s : null)

// one sentence per terminal phase of the base (tooltip, card)
export function phaseLines(w, pc, solute) {
  return (w?.phases || []).map(p => {
    const parts = []
    if (p.cont) parts.push(`continuous solid solution from ${p.cont[0].toFixed(0)} to ${p.cont[1].toFixed(0)} K`)
    for (const k of 'vtglu') if (p.max?.[k]) parts.push(`${KIND[k].label}: up to ${pc(p.max[k][0])} at.% ${solute} at ${p.max[k][1].toFixed(0)} K${p.max[k][2] && k !== 'l' && k !== 'g' ? ` (against ${p.max[k][2]})` : ''}`)
    return `${p.ph}, ${p.T[0].toFixed(0)}–${p.T[1].toFixed(0)} K${p.solo ? ' (name seen for this element in this system only: probably a degenerate vertex, check the diagram)' : ''}: ${parts.join('; ') || 'no boundary read'}`
  })
}

// three conditions a binary diagram can show for precipitation from solid solution (necessary, not sufficient)
export function conditions(w) {
  const r = w?.ref
  if (!r) return null
  const c1 = r.kind === 'v', c2 = c1 && r.drop != null && r.drop > 0
  const c3 = c2 && !!r.win && r.win[2] === 'v' && r.win[1] - r.win[0] > 0
  return [c1, c2, c3]
}

// first isotherm of the served field map with liquid at a grid column
const FLUID = p => { const u = p.toUpperCase(); return u.startsWith('LIQUID') || u.startsWith('GAS') || u.includes('LIQ') || u === 'ION' }
export function firstLiquid(grid, col) {
  if (!grid?.rows) return null
  for (let ti = 0; ti < grid.rows.length; ti++) {
    let x = 0
    for (const r of grid.rows[ti]) {
      if (col < x + r[1]) { if (grid.fields[r[0]].split(' + ').some(p => p && FLUID(p))) return grid.T[ti]; break }
      x += r[1]
    }
  }
  return null
}
export const nearestCol = (grid, xB) => { let b = 0; grid.x.forEach((v, i) => { if (Math.abs(v - xB) < Math.abs(grid.x[b] - xB)) b = i }); return b }

// at.% -> wt.% of the solute in a base-solute binary
export const wtFrac = (c, Msol, Mbase) => (Msol && Mbase ? c * Msol / (c * Msol + (1 - c) * Mbase) : null)
