// Composition explorer for multi-principal-element alloys (F7): enumerate the composition simplex of 3 to 6 elements and
// compute, for every grid point, the empirical parameters of the designer, rule-of-mixtures estimates, the binary-edge
// weights and the distance to the nearest measured alloy. Pure functions, no React and no DOM: the page, the Web Worker
// (explore.worker.js) and the Node harness (scripts/explore_harness.mjs) run this same file.
// Inputs are served files only: multi.json (pair enthalpies, radii, VEC, T_m), explore.json (atomic weight, density, CO2
// per element; build_explore.py), pairs.json / unassessed.json (edge classes), mpea.json (measured alloys),
// alloyrecs.json (dilute threshold), cost.json (element prices; build_cost.py). Checked against an independent Python implementation by scripts/verify_explore.py.

export const CLASSES = ['isomorphous', 'partial', 'immiscible', 'intermetallic']   // order of pairs.json truth and unassessed.json p
export const STEP_CHOICES = [1, 2, 2.5, 4, 5, 10, 20, 25]   // at.%; each divides 100
export const MAX_POINTS = 250000   // above this the step is coarsened whatever the speed (memory of the result columns)
export const BUDGET_MS = 1000      // target for one enumeration; a slower device gets a coarser step and a notice

// the designer's parameters for one composition (moved here unchanged from Multicomponent.jsx, which re-exports it)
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

// ---------------------------------------------------------------- the grid
// Compositions are integer multiples of the step: n_i units, sum n_i = 100 / step, lo_i <= n_i * step <= hi_i.
const EPS = 1e-9
export function unitBounds(step, lo, hi) {
  const tot = Math.round(100 / step)
  return { tot, lo: lo.map(v => Math.max(0, Math.ceil(v / step - EPS))), hi: hi.map(v => Math.min(tot, Math.floor(v / step + EPS))) }
}
// number of grid points, without listing them
export function countGrid(step, lo, hi) {
  const b = unitBounds(step, lo, hi), n = lo.length
  let ways = new Float64Array(b.tot + 1); ways[0] = 1
  for (let i = 0; i < n; i++) {
    const nx = new Float64Array(b.tot + 1)
    for (let s = 0; s <= b.tot; s++) if (ways[s]) for (let u = b.lo[i]; u <= b.hi[i] && s + u <= b.tot; u++) nx[s + u] += ways[s]
    ways = nx
  }
  return ways[b.tot]
}
// all grid points, row-major Uint8Array (n per row), in lexicographic order of the units (first element slowest)
export function enumerate(step, lo, hi) {
  const b = unitBounds(step, lo, hi), n = lo.length, N = countGrid(step, lo, hi)
  const out = new Uint8Array(N * n), cur = new Uint8Array(n)
  // smallest and largest total the elements after i can still take
  const minR = new Int32Array(n + 1), maxR = new Int32Array(n + 1)
  for (let i = n - 1; i >= 0; i--) { minR[i] = minR[i + 1] + b.lo[i]; maxR[i] = maxR[i + 1] + b.hi[i] }
  let o = 0
  const rec = (i, left) => {
    if (i === n - 1) { if (left >= b.lo[i] && left <= b.hi[i]) { cur[i] = left; out.set(cur, o); o += n } return }
    const a = Math.max(b.lo[i], left - maxR[i + 1]), z = Math.min(b.hi[i], left - minR[i + 1])
    for (let u = a; u <= z; u++) { cur[i] = u; rec(i + 1, left - u) }
  }
  if (N > 0) rec(0, b.tot)
  return { units: out, n, N, tot: b.tot }
}

// ---------------------------------------------------------------- per-element-set context (small, structured-cloneable)
const pkey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`)
const num = v => (v == null ? NaN : v)
export const compKey = (E, c) => E.map((e, i) => `${e}${Math.round(c[i] * 1e4)}`).join(' ')
// D: { multi, explore, pairs (array of pairs.json), unassessed, mpea, alloyrecs, cost (cost.json; optional) }
// price: unrounded element price in USD/kg (cost.json usd_kg_raw; NaN = no price in source), fx: rupees per dollar
export function makeCtx(D, elsIn) {
  const E = [...new Set(elsIn)].sort(), n = E.length
  const M = D.multi, X = D.explore
  const me = f => E.map(e => num(M.el[e]?.[f])), xe = f => E.map(e => num(X.el[e]?.[f]))
  const pidx = D.pairIndex || Object.fromEntries(D.pairs.map(p => [p.pair, p]))
  const edges = []
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const k = pkey(E[i], E[j]), p = pidx[k], u = D.unassessed?.pairs?.[k]
    const s = p ? CLASSES.map(c => (p.truth.includes(c) ? 1 : 0)) : u ? u.MAGh.p.slice() : [NaN, NaN, NaN, NaN]
    edges.push({ i, j, k, kind: p ? 'assessed' : u ? 'pred' : 'none', s, set: !p && u ? u.MAGh.set : null, dH: num(M.dH[k]) })
  }
  // measured alloys whose elements all lie in the set, one entry per distinct composition
  const pos = Object.fromEntries(E.map((e, i) => [e, i])), seen = new Map()
  for (const r of D.mpea.rows) {
    const ks = Object.keys(r.c)
    if (!ks.every(e => e in pos)) continue
    const c = new Array(n).fill(0); ks.forEach(e => { c[pos[e]] = r.c[e] })
    const key = compKey(E, c)
    if (!seen.has(key)) seen.set(key, { c, n: 0, ph: {} })
    const m = seen.get(key); m.n++; const ph = r.ph || r.micro || ''; if (ph) m.ph[ph] = (m.ph[ph] || 0) + 1
  }
  const meas = [...seen.values()], mc = new Float64Array(meas.length * n)
  meas.forEach((m, a) => mc.set(m.c, a * n))
  return {
    E, n, R: M.meta.R, r: me('r'), Tm: me('Tm'), VEC: me('VEC'), X: me('X'), A: xe('A'), rho: xe('rho'),
    co2: E.map(e => num(X.el[e]?.co2?.v)), mix: E.map(e => (X.el[e]?.co2?.lca === 'supply_mix' ? 1 : 0)),
    price: E.map(e => num(D.cost?.elements?.[e]?.usd_kg_raw)), fx: num(D.cost?.meta?.fx?.mean),
    edges, meas, mc, nMeas: meas.length,
    yz: M.meta.rules.find(r => r.id === 'yz'), guo: M.meta.rules.find(r => r.id === 'guo'),
    dilute: D.alloyrecs.meta.dilute.threshold,
  }
}

// ---------------------------------------------------------------- evaluation
// columns of the result. NaN = not computable for that composition. co2 = primary-production values only (NaN when a
// constituent has only a supply-mix value), co2all = every served value, mixw = mass fraction resting on supply-mix values;
// cost = raw-material estimate in USD/kg: sum of mass fraction x element price (NaN when a constituent has no price: a
// lower bound is not a value and is not ranked);
// w* = edge weights by class, wPred / wNone = pair weight on predicted / uncovered edges; near = index into ctx.meas.
export const COLS = ['dS', 'dH', 'delta', 'Tm', 'Omega', 'VEC', 'dX', 'rho', 'co2', 'co2all', 'mixw', 'cost', 'wInter', 'wImm', 'wIso', 'wPart', 'wPred', 'wNone', 'dist', 'near', 'cmax']
// frac: row-major atomic fractions (n per row, each row sums to 1); returns { name: Float64Array(N) }
export function evalFrac(ctx, frac, N) {
  const { n, R, r, Tm, VEC, X, A, rho, co2, mix, price, edges, mc, nMeas } = ctx
  const o = Object.fromEntries(COLS.map(k => [k, new Float64Array(N)]))
  const c = new Float64Array(n)
  for (let q = 0; q < N; q++) {
    const b = q * n
    let dS = 0, rb = 0, tm = 0, vec = 0, xb = 0, mass = 0, vol = 0, cmax = 0
    for (let i = 0; i < n; i++) {
      const x = frac[b + i]; c[i] = x
      if (x > 0) { dS -= x * Math.log(x); rb += x * r[i]; tm += x * Tm[i]; vec += x * VEC[i]; xb += x * X[i]; mass += x * A[i]; vol += x * A[i] / rho[i]; if (x > cmax) cmax = x }
    }
    dS *= R
    let d2 = 0, x2 = 0, cm = 0, call = 0, mw = 0, cst = 0
    for (let i = 0; i < n; i++) {
      const x = c[i]
      if (x > 0) {
        d2 += x * (1 - r[i] / rb) ** 2; x2 += x * (X[i] - xb) ** 2
        const w = x * A[i] / mass
        call += w * co2[i]; if (mix[i]) { mw += w; cm = NaN } else cm += w * co2[i]
        cst += w * price[i]
      }
    }
    let dH = 0, sw = 0, wI = 0, wM = 0, wO = 0, wP = 0, wPr = 0, wN = 0
    for (let e = 0; e < edges.length; e++) {
      const ed = edges[e], w = c[ed.i] * c[ed.j]
      if (w > 0) {
        dH += 4 * ed.dH * w; sw += w
        if (ed.kind === 'none') wN += w
        else { wO += w * ed.s[0]; wP += w * ed.s[1]; wM += w * ed.s[2]; wI += w * ed.s[3]; if (ed.kind === 'pred') wPr += w }
      }
    }
    let dist = NaN, near = -1   // nearest measured composition (half the summed |dc|); the first one wins a tie
    if (nMeas) {
      dist = Infinity
      for (let a = 0; a < nMeas; a++) { let d = 0; const ab = a * n; for (let i = 0; i < n && d <= dist; i++) d += Math.abs(mc[ab + i] - c[i]); if (d < dist) { dist = d; near = a } }
      dist /= 2
    }
    o.dS[q] = dS; o.dH[q] = dH; o.delta[q] = 100 * Math.sqrt(d2); o.Tm[q] = tm
    o.Omega[q] = dH === 0 ? NaN : tm * dS / Math.abs(dH * 1000)
    o.VEC[q] = vec; o.dX[q] = Math.sqrt(x2)
    o.rho[q] = mass / vol; o.co2[q] = cm; o.co2all[q] = call; o.mixw[q] = mw; o.cost[q] = cst
    o.wInter[q] = wI / sw; o.wImm[q] = wM / sw; o.wIso[q] = wO / sw; o.wPart[q] = wP / sw; o.wPred[q] = wPr / sw; o.wNone[q] = wN / sw
    o.dist[q] = dist; o.near[q] = near; o.cmax[q] = cmax
  }
  return o
}
export function unitsToFrac(units, tot) { const f = new Float64Array(units.length); for (let i = 0; i < units.length; i++) f[i] = units[i] / tot; return f }

// One run: count, coarsen the step if the grid is too large or (from a timed calibration batch) too slow for this device,
// enumerate, evaluate. `now` is a clock in ms (performance.now in the browser), `budget` the time target.
export function runExplore(ctx, { step, lo, hi }, now = () => 0, budget = BUDGET_MS, maxPoints = MAX_POINTS) {
  const t0 = now(), asked = step
  let why = null
  const coarser = s => STEP_CHOICES.find(x => x > s)
  let N = countGrid(step, lo, hi)
  while (N > maxPoints && coarser(step)) { step = coarser(step); N = countGrid(step, lo, hi); why = 'size' }
  // calibration: time an evenly spaced sample of the grid itself on this device; if the whole grid would take longer
  // than the budget, move to the next coarser step and try again
  let perPoint = null, g = enumerate(step, lo, hi)
  while (g.N > 4000) {
    const m = 2000, st = Math.floor(g.N / m), f = new Float64Array(m * ctx.n)
    for (let q = 0; q < m; q++) for (let i = 0; i < ctx.n; i++) f[q * ctx.n + i] = g.units[q * st * ctx.n + i] / g.tot
    const a = now(); evalFrac(ctx, f, m); perPoint = (now() - a) / m
    if (perPoint * g.N <= budget || !coarser(step)) break
    step = coarser(step); why = 'time'; g = enumerate(step, lo, hi)
  }
  const cols = evalFrac(ctx, unitsToFrac(g.units, g.tot), g.N)
  return { step, asked, why, N: g.N, tot: g.tot, units: g.units, cols, ms: now() - t0, perPoint }
}

// ---------------------------------------------------------------- screens
// Status of every grid point: 0 pass · 1 dilute (rules not applied) · 2 a rule cannot be computed · 3 fails the
// Yang-Zhang rule · 4 outside the chosen VEC band · 5 a quantity with a range set is not assessable · 6 outside a range.
// scr: { yz: bool, vec: 'any' | 'fcc' | 'bcc' | 'mixed', ranges: { col: [min|null, max|null] } }. The first failing stage wins,
// so the counts are those of a stack of stages.
export const STATUS = ['pass', 'dilute', 'rule not computable', 'fails Yang-Zhang', 'outside VEC band', 'not assessable', 'outside a range']
export function vecClass(guo, v) { return Number.isNaN(v) ? null : v >= guo.fcc_min ? 'fcc' : v < guo.bcc_max ? 'bcc' : 'mixed' }
export function screen(ctx, cols, N, scr) {
  const st = new Uint8Array(N), counts = new Array(STATUS.length).fill(0)
  const rg = Object.entries(scr.ranges || {}).filter(([k, v]) => cols[k] && v && (v[0] != null || v[1] != null))
  for (let q = 0; q < N; q++) {
    let s = 0
    if (cols.cmax[q] > ctx.dilute + EPS) s = 1
    else if ((scr.yz && (Number.isNaN(cols.Omega[q]) || Number.isNaN(cols.delta[q]))) || (scr.vec && scr.vec !== 'any' && Number.isNaN(cols.VEC[q]))) s = 2
    else if (scr.yz && !(cols.Omega[q] >= ctx.yz.Omega_min && cols.delta[q] <= ctx.yz.delta_max)) s = 3
    else if (scr.vec && scr.vec !== 'any' && vecClass(ctx.guo, cols.VEC[q]) !== scr.vec) s = 4
    else {
      for (const [k, [a, b]] of rg) { if (Number.isNaN(cols[k][q])) { s = 5; break } }
      if (!s) for (const [k, [a, b]] of rg) { const v = cols[k][q]; if ((a != null && v < a) || (b != null && v > b)) { s = 6; break } }
    }
    st[q] = s; counts[s]++
  }
  return { st, counts }
}

// ---------------------------------------------------------------- Pareto set
// Non-dominated points among idx for two objectives. dir: +1 = larger is better, -1 = smaller is better. A point is
// dominated when another is at least as good in both and strictly better in one; points with a NaN objective are left out.
export function pareto(xs, ys, dx, dy, idx) {
  const P = []
  for (const q of idx) if (!Number.isNaN(xs[q]) && !Number.isNaN(ys[q])) P.push(q)
  P.sort((a, b) => dx * (xs[b] - xs[a]) || dy * (ys[b] - ys[a]) || a - b)
  const out = []; let best = -Infinity, i = 0
  while (i < P.length) {
    let j = i; const x = xs[P[i]], top = dy * ys[P[i]]
    while (j < P.length && xs[P[j]] === x) j++
    if (top > best) { for (let k = i; k < j && dy * ys[P[k]] === top; k++) out.push(P[k]); best = top }
    i = j
  }
  return out
}

// ---------------------------------------------------------------- binary-edge explanation for one composition
// c: fractions in the order of ctx.E. Each edge: share of the pair weight c_i c_j, and what it contributes to each class
// (1 or 0 for an assessed label, the model probability for an unassessed edge). An edge can carry several labels, so
// the class weights overlap and do not sum to 1.
export function edgeExplain(ctx, c) {
  let sw = 0
  for (const e of ctx.edges) sw += c[e.i] * c[e.j]
  const edges = ctx.edges.filter(e => c[e.i] * c[e.j] > 0).map(e => {
    const w = c[e.i] * c[e.j] / sw
    return { k: e.k, a: ctx.E[e.i], b: ctx.E[e.j], kind: e.kind, set: e.set, w, s: e.s, contrib: e.kind === 'none' ? [0, 0, 0, 0] : e.s.map(v => v * w) }
  })
  const tot = [0, 1, 2, 3].map(k => edges.reduce((s, e) => s + e.contrib[k], 0))
  const by = k => edges.filter(e => e.contrib[k] > 0).sort((p, q) => q.contrib[k] - p.contrib[k] || (p.k < q.k ? -1 : 1))
  return { edges, tot, by, pred: edges.filter(e => e.kind === 'pred').reduce((s, e) => s + e.w, 0), none: edges.filter(e => e.kind === 'none').reduce((s, e) => s + e.w, 0) }
}

// ---------------------------------------------------------------- measured alloys with the same quantities
// the distinct measured compositions of the element set, evaluated like grid points (for the plots)
export function measuredCols(ctx) { return ctx.nMeas ? evalFrac(ctx, ctx.mc, ctx.nMeas) : null }
// reported phase of a measured composition, reduced for colouring: structures named by the sources
export function phaseGroup(ph) {
  const names = Object.keys(ph)
  if (!names.length) return 'nr'
  const g = new Set(names.map(p => {
    if (p === 'Im') return 'im'
    if (p === 'BCC_SS') return 'bcc'; if (p === 'FCC_SS') return 'fcc'; if (p === 'FCC_PLUS_BCC') return 'fb'
    const t = new Set(p.split('+').map(x => x.trim()))
    if (t.has('Other')) return 'other'
    if ([...t].some(x => !['FCC', 'BCC', 'HCP'].includes(x))) return 'im'
    if (t.size === 1) return t.has('FCC') ? 'fcc' : t.has('BCC') ? 'bcc' : 'other'
    return t.has('HCP') ? 'other' : 'fb'
  }))
  return g.size === 1 ? [...g][0] : 'mixed'
}

// ---------------------------------------------------------------- ternary section
// Three elements of the set vary (indices tri = [a, b, c] into ctx.E), the others are held at `fixed` (fractions, by
// index); node (i, j) of a grid with m divisions: x_b = i/m, x_c = j/m, x_a = 1 - x_b - x_c of the free share.
export function ternaryFrac(ctx, tri, fixed, m) {
  const free = 1 - fixed.reduce((s, v, i) => (tri.includes(i) ? s : s + (v || 0)), 0)
  const nn = (m + 1) * (m + 2) / 2, f = new Float64Array(nn * ctx.n)
  let o = 0
  for (let i = 0; i <= m; i++) for (let j = 0; i + j <= m; j++) {
    for (let e = 0; e < ctx.n; e++) if (!tri.includes(e)) f[o * ctx.n + e] = fixed[e] || 0
    f[o * ctx.n + tri[1]] = free * i / m; f[o * ctx.n + tri[2]] = free * j / m; f[o * ctx.n + tri[0]] = free * (m - i - j) / m
    o++
  }
  return { frac: f, N: nn, free }
}
