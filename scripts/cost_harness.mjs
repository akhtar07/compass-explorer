// Test harness for src/lib/cost.js: reads [{fn, args}] as JSON on stdin, calls the function with the served files of public/data
// (or of the directory given as argv[2]), prints the results as JSON. Used by scripts/verify_cost.py.
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
const here = path.dirname(new URL(import.meta.url).pathname)
const mod = await import(pathToFileURL(path.join(here, '../src/lib/cost.js')))
const design = await import(pathToFileURL(path.join(here, '../src/lib/design.js')))
const dir = process.argv[2] || path.join(here, '../public/data')
const J = n => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'))
const cost = J('cost'), elements = J('elements'), engmat = J('engmat')
const F = {
  mixCost: (comp, basis) => { const r = mod.mixCost(cost, comp, elements, basis); return r && !r.none ? { usd: r.usd, inr: r.inr, raw: r.raw, covered: r.covered, unpriced: r.unpriced, lower: r.lower, est: r.est } : r },
  matCost: id => mod.matCost(cost, id),
  labelOf: id => mod.labelOf(cost, mod.matCost(cost, id)),
  tierText: id => mod.tierText(cost, mod.matCost(cost, id)),
  noneWhy: id => mod.noneWhy(cost, id),
  withoutBase: () => { const d = mod.withCost(engmat, cost), w = mod.withoutBase(d); return { n: w.meta.axes.cost.n, baseOut: w.meta.axes.cost.baseOut, same: mod.withoutBase(d) === w, ids: w.materials.filter(m => m.props.cost).map(m => m.id), left: d.materials.filter(m => m.props.cost?.tier === 'base').length } },
  partCost: (id, mass) => { const r = mod.partCost(cost, id, mass); return r && { usd: r.usd, inr: r.inr, lower: r.lower } },
  elPrice: s => { const r = mod.elPrice(cost, s); return r && { usd: r.usd, inr: r.inr } },
  withCost: () => { const d = mod.withCost(engmat, cost); return { n: d.meta.axes.cost.n, same: mod.withCost(engmat, cost) === d, untouched: !engmat.meta.axes.cost && !engmat.materials.some(m => m.props.cost),
    props: Object.fromEntries(d.materials.filter(m => m.props.cost).map(m => [m.id, m.props.cost.v])), tiers: Object.fromEntries(d.materials.filter(m => m.props.cost).map(m => [m.id, m.props.cost.tier])), byTier: d.meta.axes.cost.byTier,
    srcs: Object.fromEntries(d.materials.filter(m => m.props.cost).map(m => [m.id, m.props.cost.src])), locs: Object.fromEntries(d.materials.filter(m => m.props.cost).map(m => [m.id, m.props.cost.loc])), census: !!d.meta.sources.census } },
  fmt: (u, i) => [mod.fmtUSD(u), mod.fmtINR(i)],
  // designer: exponents of the index under the cost objective, and the order of the ranking it gives (ids, with rank)
  indexOf: (c, k, o) => design.indexOf(c, k, o),
  rank: (c, k, o) => { const d = mod.withCost(engmat, cost); return design.rankAll(d.materials, design.indexOf(c, k, o).e, {}).ranked.map(r => [r.m.id, r.rank, r.mid]) },
  size: (c, k, id, inp) => { const d = mod.withCost(engmat, cost); const s = design.sizeComponent(c, k, d.materials.find(m => m.id === id), inp); return s && { mass: s.mass, cost: s.cost ?? null } },
}
let s = ''
for await (const c of process.stdin) s += c
const out = JSON.parse(s).map(({ fn, args }) => { try { return { ok: F[fn](...args) } } catch (e) { return { err: String(e && e.stack || e) } } })
process.stdout.write(JSON.stringify(out))
