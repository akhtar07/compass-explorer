// Test harness for src/lib/freezing.js: reads [{fn, args}] as JSON on stdin, calls the function with the served
// public/data/freezing.json (or with a side object passed in the call), prints reduced results as JSON.
// Used by verify_freezing.py. argv[2]: module path (default: the real one); argv[3]: data directory (default public/data).
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
const here = path.dirname(new URL(import.meta.url).pathname)
const mod = await import(pathToFileURL(path.resolve(process.argv[2] || path.join(here, '../src/lib/freezing.js'))))
const dir = process.argv[3] || path.join(here, '../public/data')
const FZ = JSON.parse(fs.readFileSync(path.join(dir, 'freezing.json'), 'utf8'))
const sideOf = a => (typeof a === 'string' ? mod.fzSide(FZ, a.split('|')[0], a.split('|')[1]) : a)
const F = {
  at: (a, c) => { const e = mod.freezeAt(sideOf(a), c); return e.status === 'ok' ? { status: 'ok', bi: e.bi, TL: e.TL, TS: e.TS, eq: e.eq, cs0: e.cs0 } : { status: e.status } },
  scheil: (a, c) => { const r = mod.scheil(sideOf(a), c); return r.status === 'ok' ? { status: 'ok', bi: r.bi, last: r.last, range: r.range, Tend: r.Tend, cL: r.cL, fL: r.fL, ext: r.ext || null } : { status: r.status } },
  rank: (base, c) => { const R = mod.rankAt(FZ, base, c); return { n: R.n, rows: R.rows.map(x => [x.s, x.v, R.pos(x.s)]) } },
  kdil: a => mod.kDilute(sideOf(a)),
}
let s = ''
for await (const c of process.stdin) s += c
const enc = (k, v) => (typeof v === 'number' && !isFinite(v) ? (isNaN(v) ? 'nan' : v > 0 ? 'inf' : '-inf') : v)
const out = JSON.parse(s).map(({ fn, args }) => { try { return { ok: F[fn](...args) } } catch (e) { return { err: String(e && e.stack || e) } } })
process.stdout.write(JSON.stringify(out, enc))
