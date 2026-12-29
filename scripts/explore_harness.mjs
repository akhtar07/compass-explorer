// Test harness for src/lib/explore.js: reads [{fn, args}] as JSON on stdin, calls the function with the served data files
// exactly as the page does, prints the results as JSON (NaN as null). Used by scripts/verify_explore.py.
// argv[2]: module path (default: the real one); argv[3]: data directory (default public/data).
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
const here = path.dirname(new URL(import.meta.url).pathname)
const X = await import(pathToFileURL(path.resolve(process.argv[2] || path.join(here, '../src/lib/explore.js'))))
const dir = process.argv[3] || path.join(here, '../public/data')
const J = n => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'))
const D = { multi: J('multi'), explore: J('explore'), pairs: J('pairs'), unassessed: J('unassessed'), mpea: J('mpea'), alloyrecs: J('alloyrecs'), cost: J('cost') }
const C = await import(pathToFileURL(path.join(here, '../src/lib/cost.js')))
const arr = a => Array.from(a)
const cols = c => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, arr(v)]))
const F = {
  count: (step, lo, hi) => X.countGrid(step, lo, hi),
  // one full run as the page makes it: grid, columns, screen, Pareto set of the passes
  run: (els, opts, scr, par) => {
    const ctx = X.makeCtx(D, els), r = X.runExplore(ctx, opts, () => 0)
    const s = X.screen(ctx, r.cols, r.N, scr)
    const pass = []; for (let q = 0; q < r.N; q++) if (s.st[q] === 0) pass.push(q)
    return { E: ctx.E, step: r.step, why: r.why, N: r.N, tot: r.tot, units: arr(r.units), cols: cols(r.cols), st: arr(s.st), counts: s.counts,
      pareto: par ? X.pareto(r.cols[par[0]], r.cols[par[1]], par[2], par[3], pass).sort((a, b) => a - b) : null,
      meas: ctx.meas.map(m => ({ c: m.c, n: m.n, g: X.phaseGroup(m.ph) })) }
  },
  // the fallback: a clock that makes every evaluation look `msPer` ms per point
  slow: (els, opts, msPer, budget, maxPoints) => {
    const ctx = X.makeCtx(D, els); let t = 0, calls = 0
    const r = X.runExplore(ctx, opts, () => { calls++; if (calls > 1 && calls % 2 === 1) t += 2000 * msPer; return t }, budget ?? undefined, maxPoints ?? undefined)
    return { step: r.step, asked: r.asked, why: r.why, N: r.N }
  },
  explain: (els, c) => { const ctx = X.makeCtx(D, els), e = X.edgeExplain(ctx, c); return { tot: e.tot, pred: e.pred, none: e.none, edges: e.edges.map(x => ({ k: x.k, kind: x.kind, w: x.w, contrib: x.contrib })), order: X.CLASSES.map((_, k) => e.by(k).map(x => x.k)) } },
  ternary: (els, tri, fixed, m) => { const ctx = X.makeCtx(D, els), t = X.ternaryFrac(ctx, tri, fixed, m); return { N: t.N, free: t.free, frac: arr(t.frac), cols: cols(X.evalFrac(ctx, t.frac, t.N)) } },
  params: comp => { const p = X.params(D.multi, comp); return [p.dS, p.dH, p.delta, p.Tm, p.Omega, p.VEC, p.dX] },
  // the same composition through the designer's raw-material estimate (src/lib/cost.js mixCost) and through the explorer column
  mix: (els, cs) => { const ctx = X.makeCtx(D, els), el = J('elements'); return { fx: ctx.fx, rows: cs.map(c => { const m = C.mixCost(D.cost, Object.fromEntries(ctx.E.map((e, i) => [e, c[i]])), el, 'at'); return { col: X.evalFrac(ctx, Float64Array.from(c), 1).cost[0], raw: m.none ? null : m.raw, lower: m.none ? true : m.lower, usd: m.none ? null : m.usd, inr: m.none ? null : m.inr, unpriced: m.unpriced } }) } },
  measured: els => { const ctx = X.makeCtx(D, els); return { n: ctx.nMeas, cols: ctx.nMeas ? cols(X.measuredCols(ctx)) : null } },
}
let s = ''
for await (const c of process.stdin) s += c
const enc = (k, v) => (typeof v === 'number' && !isFinite(v) ? (isNaN(v) ? null : v > 0 ? 'inf' : '-inf') : v)
const out = JSON.parse(s).map(({ fn, args }) => { try { return { ok: F[fn](...args) } } catch (e) { return { err: String(e && e.stack || e) } } })
process.stdout.write(JSON.stringify(out, enc))
