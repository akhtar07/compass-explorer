// Freezing range of a base-rich binary alloy, read from freezing.json (build_freezing.py): liquidus, solidus, the
// equilibrium freezing range, and a Scheil-Gulliver estimate. No React, no typed data. Compositions are atomic fractions
// of the solute, so every fraction of solid or liquid below is a fraction of the atoms. A branch is the liquidus and
// solidus of one solid of the base, tie line by tie line on the isotherms of the grid; between two isotherms both are
// taken as straight lines in temperature. Independent Python implementation with mutation test: verify_freezing.py,
// which calls this file through scripts/freezing_harness.mjs.

// one base-solute side: { pair, base, solute, br: [branch] } or null when the system is not served
export function fzSide(fz, pairKey, base) {
  const S = fz?.sys?.[pairKey]
  if (!S) return null
  const [A, B] = pairKey.split('-')
  const side = base === A ? 'A' : base === B ? 'B' : null
  return side ? { pair: pairKey, base, solute: side === 'A' ? B : A, br: S[side] } : null
}
// points of a branch from the base end outward: [T, cs, cl], with the meeting points at the pure base and at a pure or congruent end
export function points(br) {
  const p = []
  if (br.T0) p.push([br.T0[0], 0, 0])
  br.T.forEach((t, i) => p.push([t, br.cs[i], br.cl[i]]))
  if (br.end.a) p.push([br.end.a[0], br.end.a[1], br.end.a[1]])
  return p
}
// first segment of the points on which column `col` (1 solid, 2 liquid) passes c: [j, w] with w the fraction along it
function cross(p, col, c) {
  for (let j = 0; j + 1 < p.length; j++) {
    const a = p[j][col], b = p[j + 1][col]
    if ((a <= c && c <= b) || (b <= c && c <= a)) return [j, a === b ? 0 : (c - a) / (b - a)]
  }
  return p.length === 1 && p[0][col] === c ? [0, 0] : null
}
const lerp = (p, j, w, col) => (j + 1 < p.length ? p[j][col] + w * (p[j + 1][col] - p[j][col]) : p[j][col])

// Solidus of composition c below a starting state, on dn branches: the alloy holds liquid on a tie line where
// cs < c < cl. The tie lines of branch q0 from point j0 are followed, and those of the branches that continue it below
// an invariant with liquid still present; the solidus is the crossing of the solid line just below the last tie line
// with liquid (a retrograde solidus, or a second solid that dissolves less, puts it below the first crossing).
// first = [T, cs, branch, holds liquid]: the state the scan starts from. Returns [low, high]: equal for a crossing;
// a bracket between two isotherms where an invariant ends the liquid; low null when liquid is, or may be, present
// below the last tie line read (the chain ends with liquid still there and c is not below end.lq).
function solidusBelow(br, q0, j0, c, first) {
  const chain = [first]
  for (let q = q0; q < br.length && br[q].dir === 'dn'; q++) {
    const p = points(br[q])
    for (let j = q === q0 ? j0 : 0; j < p.length; j++) chain.push([p[j][0], p[j][1], q, p[j][1] < c && c < p[j][2]])
    if (br[q].end.kind !== 'liquid') break
  }
  let m = 0
  chain.forEach((x, i) => { if (x[3]) m = i })
  const a = chain[m], n = chain[m + 1], E = br[chain[chain.length - 1][2]].end
  const open = (E.kind === 'liquid' || E.kind === 'unread') && E.lq != null && c >= E.lq
  if (!a[3]) return [open ? null : a[0], a[0]]                 // no tie line with liquid below the start
  if (!n) return [E.kind === 'eutectic' || E.kind === 'solid' ? E.T : null, a[0]]
  if (n[2] !== a[2]) return [open ? null : n[0], a[0]]
  const t = n[1] === a[1] ? n[0] : a[0] + (c - a[1]) / (n[1] - a[1]) * (n[0] - a[0])
  return [open ? null : t, t]
}

// Equilibrium reading at composition c: which branch, liquidus TL, solidus TS = [low, high] (equal when the solidus
// line is crossed; a bracket when the alloy is solid only below an invariant that lies between two isotherms; low is
// null when liquid is still present below the last tie line read) and the equilibrium freezing range
// eq = [low, high] (high null: "at least").
// status: 'ok'; 'none' no liquidus of the base solid was read on this side; 'gap' c lies between two branches or
// between the pure base and the first tie line (a stretch the grid does not resolve); 'beyond' c lies past the last
// liquidus point of a solid of the base (the first solid at c is another phase).
export function freezeAt(side, c) {
  const br = side?.br
  if (!br || !br.length) return { status: 'none' }
  for (let bi = 0; bi < br.length; bi++) {
    const b = br[bi], p = points(b), L = cross(p, 2, c)
    if (!L) continue
    const TL = lerp(p, L[0], L[1], 0), cs0 = lerp(p, L[0], L[1], 1)
    const r = { status: 'ok', bi, ph: b.ph, dir: b.dir, TL, end: b.end, j: L[0], w: L[1], cs0, k0: c > 0 ? cs0 / c : null }
    if (b.dir === 'up') { const S = cross(p, 1, c), t = lerp(p, S[0], S[1], 0); r.TS = solidusBelow(br, bi + 1, 0, c, [t, c, bi, false]) }
    else r.TS = cs0 >= c ? [TL, TL] : solidusBelow(br, bi, L[0] + 1, c, [TL, cs0, bi, true])
    r.eq = [TL - r.TS[1], r.TS[0] == null ? null : TL - r.TS[0]]
    return r
  }
  const lo = Math.min(...br.map(b => Math.min(...points(b).map(q => q[2]))))
  const hi = Math.max(...br.map(b => Math.max(...points(b).map(q => q[2]))))
  return { status: c > hi ? 'beyond' : 'gap' }
}

// integral of dC / (C - Cs) along one straight piece of the liquidus (a, sa) -> (b, sb); Infinity where liquid and solid meet
function piece(a, sa, b, sb) {
  if (a === b) return 0
  const Da = a - sa, Db = b - sb
  if (Db === 0 || Da === 0) return Infinity
  const m = (sb - sa) / (b - a)
  return Math.abs(1 - m) < 1e-12 ? (b - a) / Da : Math.log(Db / Da) / (1 - m)
}

// Scheil-Gulliver estimate for composition c: no diffusion in the solid, complete mixing in the liquid, equilibrium at
// the interface, so dC_L / (C_L - C_S) = df_s / (1 - f_s) along the liquidus, with C_S(C_L) from the tie lines. Followed
// from the liquidus down to the end of the branch (the first invariant). Returns
//   TL, Tend (last isotherm of the branch), cL and fL there (liquid composition and fraction of liquid remaining),
//   range = [low, high]: liquidus minus the temperature where the last liquid freezes (high null: "at least", where
//   liquid is still present below the first invariant and is not followed),
//   last: 'invariant' (the remaining liquid meets the invariant between Tend and end.T), 'pure' / 'congruent' (the
//   liquid runs to the meeting point: no liquid remains there), 'base' (k > 1: the last liquid is the pure base),
//   ext: { T, cL, fL } liquidus and solidus extended linearly one isotherm further (to end.T), for invariant ends.
export function scheil(side, c) {
  const e = freezeAt(side, c)
  if (e.status !== 'ok') return { status: e.status }
  const b = side.br[e.bi], p = points(b), n = b.T.length, o = { status: 'ok', bi: e.bi, ph: b.ph, dir: b.dir, TL: e.TL, end: b.end }
  if (c === 0 || e.cs0 === c) return { ...o, last: 'none', range: [0, 0], Tend: e.TL, cL: c, fL: 0 }
  if (b.dir === 'up') return { ...o, last: 'base', range: [e.TL - b.T0[0], e.TL - b.T0[0]], Tend: b.T0[0], cL: 0, fL: 0 }
  const first = b.T0 ? 1 : 0, lastRow = first + n - 1          // indices of the first and last tie line among the points
  let I = 0, a = c, sa = e.cs0
  for (let j = e.j + 1; j <= lastRow; j++) { I += piece(a, sa, p[j][2], p[j][1]); a = p[j][2]; sa = p[j][1] }
  const started = e.j + 1 <= lastRow         // false: c lies between the last tie line and the meeting point
  if (b.end.a) {
    const Ta = b.end.a[0]
    return { ...o, last: b.end.kind, range: [e.TL - Ta, e.TL - Ta], Tend: started ? p[lastRow][0] : null, cL: started ? p[lastRow][2] : null, fL: started ? Math.exp(-I) : null }
  }
  const r = { ...o, last: 'invariant', Tend: p[lastRow][0], cL: p[lastRow][2], fL: Math.exp(-I), range: [e.TL - p[lastRow][0], b.end.kind === 'eutectic' || b.end.kind === 'solid' ? e.TL - b.end.T : null], ext: null }
  if (b.end.T != null && lastRow >= 1) {
    const q0 = p[lastRow - 1], q1 = p[lastRow], g = (b.end.T - q1[0]) / (q1[0] - q0[0])
    const cl = q1[2] + g * (q1[2] - q0[2]), cs = q1[1] + g * (q1[1] - q0[1])
    if (cl > q1[2] && cl <= 1 && cs >= 0 && cs < cl) r.ext = { T: b.end.T, cL: cl, fL: r.fL * Math.exp(-piece(q1[2], q1[1], cl, cs)) }
  }
  return r
}

// Rank of one solute among the partners of a base at the same atomic fraction c, by the lower bound of the equilibrium
// freezing range (1 = widest). Only sides on which a range can be read at c are counted. No threshold: a position, not a verdict.
export function rankAt(fz, base, c) {
  const rows = []
  for (const k of Object.keys(fz?.sys || {})) {
    const [A, B] = k.split('-')
    if (A !== base && B !== base) continue
    const e = freezeAt(fzSide(fz, k, base), c)
    if (e.status === 'ok') rows.push({ s: A === base ? B : A, v: e.eq[0] })
  }
  rows.sort((x, y) => y.v - x.v || (x.s < y.s ? -1 : 1))
  return { n: rows.length, rows, pos: s => { const r = rows.find(x => x.s === s); return r ? 1 + rows.filter(x => x.v > r.v).length : null } }
}
// partition coefficient of the tie line nearest the pure base (dilute limit read on the grid)
export const kDilute = side => { const b = side?.br?.[0]; return b && b.k[0] != null ? b.k[0] : null }
