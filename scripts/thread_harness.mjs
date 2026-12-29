// Test harness for src/lib/thread.js: reads [{fn, args}] as JSON on stdin, calls the function with the served data files
// (public/data) bundled exactly as the browser bundles them (makeData), prints reduced results as JSON.
// Used by scripts/verify_thread.py. argv[2]: module path (default: the real one); argv[3]: data directory (default public/data).
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
const here = path.dirname(new URL(import.meta.url).pathname)
const mod = await import(pathToFileURL(path.resolve(process.argv[2] || path.join(here, '../src/lib/thread.js'))))
const dir = process.argv[3] || path.join(here, '../public/data')
const J = n => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'))
const D = mod.makeData({ pairs: J('pairs'), unassessed: J('unassessed'), solubility: J('solubility'), windows: J('windows'), elements: J('elements'), alloyrecs: J('alloyrecs'), mpea: J('mpea'), engmat: J('engmat'), machine: J('machine'), mcvalid: J('mcvalid'), freezing: J('freezing') })
const win = w => (w ? { c0: w.c0, Ta: w.Ta, set: w.set, state: w.st.state, f: w.st.f ?? null, s: w.st.s ?? null, kind: w.L ? w.L.kind : null, iv: w.iv.map(a => [a[0], a[1], a[2], a[3]]), step: w.step } : null)
const best = b => (b.best ? { n: b.n, d: b.best.d } : { n: b.n, d: null })
const F = {
  verifyItems: brief => mod.verifyItems(brief, D).map(x => ({ id: x.id, key: x.key, pri: x.pri, grade: x.grade, num: x.num, ok: !!(x.what && x.why && x.check && x.src && x.link) })),
  condCounts: base => mod.condCounts(D.win, base),
  alloFlag: (base, sol) => mod.alloFlag(D.win, base, sol),
  winAt: (base, sol, w) => win(mod.winAt(D, base, sol, w)),
  compOf: brief => mod.compOf(D, brief),
  hom: brief => { const h = mod.homOf(D, brief); return h ? { hom: h.hom, ref: h.ref, T: h.T, flag: h.flag, by: h.so.by, read: h.so.read, unread: h.so.unread } : null },
  cand: comp => { const c = mod.candInfo(D, comp); return { top: c.top, dilute: c.dilute, c: c.c, nAssessed: c.nAssessed, nPred: c.nPred, nNone: c.nNone, nInter: c.nInter, mpea: best(c.prec.mpea), conv: best(c.prec.conv), wins: c.wins ? c.wins.map(w => ({ s: w.s, state: w.st ? w.st.state : null, f: w.st?.f ?? null, allo: !!w.allo })) : null } },
}
let s = ''
for await (const c of process.stdin) s += c
const enc = (k, v) => (typeof v === 'number' && !isFinite(v) ? (isNaN(v) ? 'nan' : v > 0 ? 'inf' : '-inf') : v)
const out = JSON.parse(s).map(({ fn, args }) => { try { return { ok: F[fn](...args) } } catch (e) { return { err: String(e && e.stack || e) } } })
process.stdout.write(JSON.stringify(out, enc))
