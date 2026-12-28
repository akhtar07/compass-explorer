// Test harness for src/lib/machine.js: reads [{fn, args}] as JSON on stdin, calls the exported function, prints the results as JSON.
// Used by scripts/verify_machine.py (shared input vectors, worked examples, mutation test). argv[2]: module path (default: the real one).
import { pathToFileURL } from 'node:url'
import path from 'node:path'
const mod = await import(pathToFileURL(path.resolve(process.argv[2] || new URL('../src/lib/machine.js', import.meta.url).pathname)))
let s = ''
for await (const c of process.stdin) s += c
const enc = (k, v) => (typeof v === 'number' && !isFinite(v) ? (isNaN(v) ? 'nan' : v > 0 ? 'inf' : '-inf') : v)
const out = JSON.parse(s).map(({ fn, args }) => { try { return { ok: mod[fn](...args) } } catch (e) { return { err: String(e) } } })
process.stdout.write(JSON.stringify(out, enc))
