import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Triangle, AlertTriangle, ArrowRight, Download } from 'lucide-react'
import { Line, Scatter } from 'react-chartjs-2'
import { Chart as ChartJS, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend } from 'chart.js'
import { useApp } from '../lib/app'
import { PH_COLOR } from './AlloySpace'
import { Ev } from './Evidence'

ChartJS.register(LinearScale, PointElement, LineElement, Filler, Tooltip, Legend)

// Multicomponent phase maps extrapolated from the binary CALPHAD assessments only (multicomp/, LEDGER.md):
// the paper's 970 binary files merged with Muggianu-type Redlich-Kister sums; no ternary interaction parameters and no
// ternary (or higher) compounds exist in the merged database. Data: terngrid/<A-B-C>.json and ternindex.json
// (isothermal sections), multieq.json (equiatomic T scans of 4-6 element systems), mcvalid.json (validation against
// measured alloys). Builder: build_multicomp_site.py; verifier: verify_multicomp_site.py.

const N = 40
const SOLN = new Set(['FCC', 'BCC', 'HCP'])
const TS = [873.15, 1073.15, 1273.15, 1473.15]
const C = T => Math.round(T - 273.15)
const base = p => p.replace(/\*\d+$/, '')
// field family for the tint: single solution phase (by structure) / solid-solution mixture / liquid present / compound present
function family(set) {
  const ph = set.split('+')
  if (ph.some(p => base(p) === 'LIQUID')) return 'L' + Math.min(ph.length, 3)
  if (ph.some(p => !SOLN.has(base(p)))) return 'I' + Math.min(ph.length, 3)
  if (ph.length === 1) return ph[0]
  return 'S' + Math.min(ph.length, 3)
}
const TINT = {
  light: { FCC: '#cfe0fb', BCC: '#fbe3c2', HCP: '#e3d9fa', S2: '#e6e9f0', S3: '#d3d8e2', L1: '#d3eef5', L2: '#e4f4f8', L3: '#c4e3ec', I1: '#f9d9e0', I2: '#fbe9ed', I3: '#f1cdd6' },
  dark: { FCC: '#1e3a63', BCC: '#55401c', HCP: '#3a3263', S2: '#2c3650', S3: '#3b4664', L1: '#163f4b', L2: '#14323b', L3: '#1d4b58', I1: '#56243a', I2: '#3f1d2c', I3: '#652b44' },
}
const FAMILY_LABEL = [['FCC', 'single FCC'], ['BCC', 'single BCC'], ['HCP', 'single HCP'], ['S2', 'two solid solutions'], ['S3', 'three solid solutions'],
  ['I1', 'single compound'], ['I2', 'two phases, compound present'], ['I3', 'three phases, compound present'], ['L1', 'liquid'], ['L2', 'liquid + one phase'], ['L3', 'liquid + two phases']]
const short = s => s.split('+').map(p => {
  const m = p.match(/\*(\d+)$/); let q = base(p).replace('#ORD', '′').replace('LIQUID', 'L')
  q = q.replace(/_(C\d+[A-Z]?|D\d+\w*|L\d+\w*|A\d+|B\d+|SOLO|THETA|DELTA|HT|LT|AF|AD)\b/g, '')
  return q + (m ? `(${m[1]})` : '')
}).join(' + ')
const pretty = s => s.split('+').map(p => { const m = p.match(/\*(\d+)$/); return base(p).replace('#ORD', ' (ordered)').replace('LIQUID', 'liquid') + (m ? ` (${m[1]}nd of this structure: miscibility gap)` : '') }).join(' + ')

function decode(rle) {
  const out = new Int16Array((N + 1) * (N + 2) / 2); let o = 0
  for (let k = 0; k < rle.length; k += 2) for (let r = 0; r < rle[k + 1]; r++) out[o++] = rle[k]
  return out
}
// node (i, j) -> index in the grid order (i = 40 xB outer, j = 40 xC inner, i + j <= 40)
const nodeIdx = (() => { const m = []; let o = 0; for (let i = 0; i <= N; i++) { m[i] = []; for (let j = 0; i + j <= N; j++) m[i][j] = o++ } return m })()

function useTern(sys) {
  const [g, setG] = useState(null)
  useEffect(() => {
    if (!sys) return; let live = true; setG(null)
    fetch(`./terngrid/${sys}.json`).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => live && setG(j)).catch(() => live && setG(false))
    return () => { live = false }
  }, [sys])
  return g
}

// width of a box, so the triangle fits phone screens (capped at 560 px)
function useWidth(max = 560) {
  const ref = useRef(null), [w, setW] = useState(max)
  useEffect(() => {
    const el = ref.current; if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.min(max, Math.floor(e.contentRect.width)))))
    ro.observe(el); return () => ro.disconnect()
  }, [max])
  return [ref, w]
}

function TernaryCanvas({ g, T, dark, size = 560 }) {
  const cv = useRef(null)
  const [hover, setHover] = useState(null)
  const E = g.s.split('-')
  const idx = useMemo(() => decode(g.rle[String(T)]), [g, T])
  const W = size, Hh = Math.round(size * 0.9)
  const S = W - 80, x0 = 40, y0 = Hh - 34, h = S * Math.sqrt(3) / 2
  const P = (b, c) => [x0 + (b + c / 2) * S, y0 - c * h]             // A bottom-left, B bottom-right, C top
  const setAt = (i, j) => idx[nodeIdx[i][j]]
  const cells = useMemo(() => {
    const cs = []
    const mode = (a, b, c) => (a === b || a === c) ? a : (b === c ? b : a)
    for (let i = 0; i < N; i++) for (let j = 0; i + j < N; j++) {
      cs.push({ v: [[i, j], [i + 1, j], [i, j + 1]], s: mode(setAt(i, j), setAt(i + 1, j), setAt(i, j + 1)), up: true, i, j })
      if (i + j < N - 1) cs.push({ v: [[i + 1, j], [i, j + 1], [i + 1, j + 1]], s: mode(setAt(i + 1, j), setAt(i, j + 1), setAt(i + 1, j + 1)), up: false, i, j })
    }
    return cs
  }, [idx])
  const labels = useMemo(() => {
    const cnt = {}, sx = {}, sy = {}
    for (let i = 0; i <= N; i++) for (let j = 0; i + j <= N; j++) { const s = setAt(i, j); cnt[s] = (cnt[s] || 0) + 1; sx[s] = (sx[s] || 0) + i; sy[s] = (sy[s] || 0) + j }
    const tot = (N + 1) * (N + 2) / 2, placed = [], out = []
    Object.keys(cnt).map(Number).filter(s => cnt[s] >= 0.02 * tot).sort((a, b) => cnt[b] - cnt[a]).forEach(s => {
      const mi = sx[s] / cnt[s], mj = sy[s] / cnt[s]; let best = null, bd = 1e9
      for (let i = 0; i <= N; i++) for (let j = 0; i + j <= N; j++) if (setAt(i, j) === s) { const d = (i - mi) ** 2 + (j - mj) ** 2; if (d < bd) { bd = d; best = [i, j] } }
      const [X, Y] = P(best[0] / N, best[1] / N), lab = short(g.sets[s]), w = lab.length * 5.8
      if (placed.some(([px, py, pw]) => Math.abs(X - px) < (w + pw) / 2 + 4 && Math.abs(Y - py) < 13)) return
      placed.push([X, Y, w]); out.push({ X, Y, lab })
    })
    return out
  }, [idx, g, W])

  useEffect(() => {
    const c = cv.current; if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = W * dpr; c.height = Hh * dpr; c.style.width = W + 'px'; c.style.height = Hh + 'px'
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, Hh)
    const tint = TINT[dark ? 'dark' : 'light']
    cells.forEach(cl => {
      const col = tint[family(g.sets[cl.s])]
      ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 0.6; ctx.beginPath()
      cl.v.forEach(([i, j], k) => { const [X, Y] = P(i / N, j / N); k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }); ctx.closePath(); ctx.fill(); ctx.stroke()
    })
    // boundaries between neighbouring cells of different phase sets
    const key = (up, i, j) => `${up ? 'u' : 'd'}${i},${j}`
    const m = new Map(cells.map(cl => [key(cl.up, cl.i, cl.j), cl.s]))
    ctx.strokeStyle = dark ? 'rgba(230,233,240,.7)' : 'rgba(29,36,51,.75)'; ctx.lineWidth = 0.9; ctx.beginPath()
    const seg = (a, b) => { const [X1, Y1] = P(a[0] / N, a[1] / N), [X2, Y2] = P(b[0] / N, b[1] / N); ctx.moveTo(X1, Y1); ctx.lineTo(X2, Y2) }
    cells.filter(cl => cl.up).forEach(({ i, j, s }) => {
      const d0 = m.get(key(false, i, j)); if (d0 !== undefined && d0 !== s) seg([i + 1, j], [i, j + 1])
      const d1 = m.get(key(false, i, j - 1)); if (d1 !== undefined && d1 !== s) seg([i, j], [i + 1, j])
      const d2 = m.get(key(false, i - 1, j)); if (d2 !== undefined && d2 !== s) seg([i, j], [i, j + 1])
    })
    ctx.stroke()
    // frame, ticks (every 20 at.%), corner labels
    const ink = dark ? '#9aa3bd' : '#51607c'
    ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.beginPath(); const [ax, ay] = P(0, 0), [bx, by] = P(1, 0), [cx, cy] = P(0, 1)
    ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.closePath(); ctx.stroke()
    ctx.fillStyle = ink; ctx.font = '10px Inter, system-ui, sans-serif'
    for (let v = 0.2; v < 0.99; v += 0.2) {
      let [X, Y] = P(v, 0); ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(Math.round(v * 100), X, Y + 3)
      ;[X, Y] = P(1 - v, v); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(Math.round(v * 100), X + 4, Y)
      ;[X, Y] = P(0, 1 - v); ctx.textAlign = 'right'; ctx.fillText(Math.round(v * 100), X - 4, Y)
    }
    ctx.font = '600 13px Inter, system-ui, sans-serif'; ctx.fillStyle = dark ? '#e6e9f0' : '#1d2433'
    ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText(E[0], ax - 6, ay + 2)
    ctx.textAlign = 'left'; ctx.fillText(E[1], bx + 6, by + 2)
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(E[2], cx, cy - 6)
    // field labels
    ctx.font = '10.5px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    labels.forEach(l => { ctx.fillStyle = dark ? 'rgba(10,14,25,.55)' : 'rgba(255,255,255,.6)'; const w = l.lab.length * 5.8 + 6; ctx.fillRect(l.X - w / 2, l.Y - 7, w, 14); ctx.fillStyle = dark ? '#e6e9f0' : '#1d2433'; ctx.fillText(l.lab, l.X, l.Y) })
    // overlays: MP stable compounds (diamonds), measured alloys (circles, measured phase group)
    g.mp.forEach(q => { const [X, Y] = P(q.c[1], q.c[2]); ctx.beginPath(); ctx.moveTo(X, Y - 6); ctx.lineTo(X + 6, Y); ctx.lineTo(X, Y + 6); ctx.lineTo(X - 6, Y); ctx.closePath()
      ctx.fillStyle = dark ? '#f4f4f5' : '#18181b'; ctx.fill(); ctx.strokeStyle = dark ? '#0b1020' : '#ffffff'; ctx.lineWidth = 2; ctx.stroke() })
    g.meas.forEach(q => { const [X, Y] = P(q.c[1], q.c[2]); ctx.beginPath(); ctx.arc(X, Y, 4.5, 0, 2 * Math.PI); ctx.fillStyle = PH_COLOR[q.g] || '#6b7280'; ctx.fill(); ctx.strokeStyle = dark ? '#0b1020' : '#ffffff'; ctx.lineWidth = 2; ctx.stroke() })
  }, [cells, labels, dark, W, Hh])

  const onMove = e => {
    const r = cv.current.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top
    const c = (y0 - Y) / h, b = (X - x0) / S - c / 2, a = 1 - b - c
    if (a < -0.01 || b < -0.01 || c < -0.01) { setHover(null); return }
    const near = [...g.mp.map(q => ({ t: 'mp', q })), ...g.meas.map(q => ({ t: 'meas', q }))].map(o => { const [px, py] = P(o.q.c[1], o.q.c[2]); return { ...o, d: Math.hypot(px - X, py - Y) } }).filter(o => o.d < 8).sort((p, q) => p.d - q.d)[0]
    const i = Math.min(N, Math.max(0, Math.round(b * N))), j = Math.min(N - i, Math.max(0, Math.round(c * N)))
    setHover({ X, Y, i, j, near })
  }
  return (
    <div className="relative" style={{ width: W }}>
      <canvas ref={cv} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={e => e.pointerType === 'mouse' && setHover(null)} data-testid="ternary-canvas" />
      {hover && <div className="absolute pointer-events-none z-10 card px-2.5 py-1.5 text-[11px] leading-snug shadow-lg" style={{ left: Math.max(0, Math.min(hover.X + 14, W - Math.min(260, W))), top: hover.Y + 12, maxWidth: Math.min(260, W) }}>
        {hover.near ? (hover.near.t === 'mp'
          ? <><b>{hover.near.q.f}</b> · Materials Project {hover.near.q.id}<div className="text-[var(--dim)]">stable (on the MP hull){hover.near.q.icsd ? ', experimentally reported (ICSD)' : ', theoretical'}; a ternary compound, absent from the binary-only map</div></>
          : <><b>measured alloy</b> · {hover.near.q.c.map((x, k) => `${E[k]}${(100 * x).toFixed(1)}`).join(' ')}<div className="text-[var(--dim)]">reported: {hover.near.q.g} ({hover.near.q.s === 'B' ? 'Borg et al. 2020' : 'Machaka 2021'}); processing temperatures differ from this section</div></>)
          : <><span className="mono">{E[0]}{(100 * (N - hover.i - hover.j) / N).toFixed(1)} {E[1]}{(100 * hover.i / N).toFixed(1)} {E[2]}{(100 * hover.j / N).toFixed(1)}</span>
            <div>{pretty(g.sets[setAt(hover.i, hover.j)])}</div></>}
      </div>}
    </div>
  )
}

const TIER_TXT = {
  A: 'all binary edges are simple (no intermetallic) and Materials Project reports no stable compound with three or more of these elements',
  B: 'at least one binary edge has intermetallics, but no stable higher-order compound is reported',
  C: 'Materials Project reports a stable compound with three or more of these elements, which binary-only extrapolation cannot produce',
}
const pct = v => v == null ? '–' : `${Math.round(100 * v[0])}% (${Math.round(100 * v[1])}–${Math.round(100 * v[2])})`

function TierBadge({ t, V }) {
  const b = V?.posthoc?.by_tier?.[t]
  const col = { A: '#16a34a', B: '#d97706', C: '#e11d48' }[t]
  return <span className="inline-flex items-center gap-1.5 text-[11px]" title={TIER_TXT[t]}>
    <span className="mono font-semibold px-1.5 rounded whitespace-nowrap" style={{ border: `1px solid ${col}`, color: col }}>tier {t}</span>
    {b && <span className="text-[var(--dim)]">exact phase group on measured alloys of this tier: {pct(b.exact)}, n = {b.n}</span>}
  </span>
}

function Ternary({ I, V, sys0 }) {
  const { theme, openPair, navigate, pairIndex } = useApp()
  const [boxRef, tw] = useWidth(560)
  const dark = theme !== 'light'
  const els = useMemo(() => [...new Set(Object.keys(I.sys).flatMap(s => s.split('-')))].sort(), [I])
  const [sel, setSel] = useState(() => { const q = (sys0 || '').split('-'); return q.length === 3 && new Set(q).size === 3 && q.every(e => els.includes(e)) ? q : ['Co', 'Cr', 'Ni'] })
  const [T, setT] = useState(1273.15)
  const [q, setQ] = useState('')
  const sys = [...sel].sort().join('-')
  const rec = I.sys[sys]
  const g = useTern(rec?.ok ? sys : null)
  useEffect(() => { navigate('maps', { s: sys }, true) }, [sys])
  // a link followed while this view is open (quick jump, another page) changes the system too
  useEffect(() => { const q = (sys0 || '').split('-'); if (q.length === 3 && new Set(q).size === 3 && q.every(e => els.includes(e)) && [...q].sort().join('-') !== sys) setSel(q) }, [sys0])
  const fromText = t => { const m = t.match(/[A-Z][a-z]?/g); if (m && m.length === 3 && new Set(m).size === 3) setSel(m) }
  const edges = [[0, 1], [0, 2], [1, 2]].map(([a, b]) => [...[sel[a], sel[b]]].sort().join('-'))
  return (
    <div ref={boxRef} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        {[0, 1, 2].map(k => <select key={k} className="sel !py-1 text-[12px] mono" value={sel[k]} onChange={e => { const n = [...sel]; n[k] = e.target.value; if (new Set(n).size === 3) setSel(n) }}>
          {els.map(e => <option key={e} value={e}>{e}</option>)}</select>)}
        <input className="sel !py-1 text-[12px] w-36" placeholder="type e.g. CuFeNi" value={q} onChange={e => { setQ(e.target.value); fromText(e.target.value) }} />
        <span className="text-[var(--dim)] ml-2">examples</span>
        {['Co-Cr-Ni', 'Cu-Fe-Ni', 'Al-Ni-Ti', 'Mo-Nb-W', 'Fe-Mn-Ni', 'Hf-Ti-Zr'].map(s => <button key={s} className="pill !py-0.5 text-[11px]" onClick={() => setSel(s.split('-'))}>{s.replaceAll('-', '')}</button>)}
      </div>
      {!rec && <div className="text-[12px] text-[var(--dim)]">Not every binary edge of {sys.replaceAll('-', '')} is assessed in the 970-file set, so no extrapolation is possible. {edges.some(e => !pairIndex[e]) ? `Not assessed: ${edges.filter(e => !pairIndex[e]).join(', ')}.` : 'This system is outside the computed set.'}</div>}
      {rec && !rec.ok && <div className="flex gap-2 items-start text-[12px] rounded-lg border border-[var(--border)] p-3"><AlertTriangle size={15} className="text-[var(--warn,#d97706)] shrink-0 mt-0.5" />
        <div>The merged database for {sys.replaceAll('-', '')} does not reproduce all of its own binary diagrams, so no section is shown. {rec.why === 'error' ? 'The merged database could not be evaluated.' : <>Mismatch: {Object.entries(rec.why).map(([e, m]) => <span key={e} className="mono"> {m.dGM != null ? `${e}: same phases, Gibbs energy differs by up to ${m.dGM} J/mol.` : `${e} at ${m.T} K, x = ${m.x}: file ${m.binary ? short(m.binary) : 'no converged result'}, merged ${m.merged ? short(m.merged) : 'no converged result'}.`}</span>)}</>} {{ minority_unary: 'Cause: a binary file on a failing edge was assessed with different pure-element data than the version shared by most files.', foreign_phase: 'Cause: a phase from another binary file appears on a failing edge.' }[rec.cause] || ''} (See "How reliable".)</div></div>}
      {rec?.ok && <div className="flex flex-wrap gap-4 items-start">
        <div className="flex flex-col gap-2 w-full max-w-[560px] min-w-0">
          <div className="seg text-[11.5px] self-start max-w-full overflow-x-auto [&>button]:whitespace-nowrap [&>button]:shrink-0">{TS.map(t => <button key={t} className={T === t ? 'on' : ''} onClick={() => setT(t)}>{C(t)} °C</button>)}</div>
          {g ? <TernaryCanvas g={g} T={T} dark={dark} size={tw} /> : g === false ? <div className="text-[12px]">could not load the section</div> : <div className="skeleton" style={{ width: tw, height: Math.round(tw * 0.9) }} />}
        </div>
        <div className="flex flex-col gap-2 text-[12px] max-w-sm">
          <div className="text-sm font-semibold mono">{sys.replaceAll('-', '')} at {C(T)} °C ({T} K)</div>
          <TierBadge t={rec.tier} V={V} />
          <div className="text-[11px] text-[var(--dim)] leading-relaxed">{TIER_TXT[rec.tier]}.</div>
          <div className="text-[10.5px] uppercase tracking-wider text-[var(--dim)] mt-1">legend</div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
            {FAMILY_LABEL.map(([k, l]) => <span key={k} className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border border-[var(--border)]" style={{ background: TINT[dark ? 'dark' : 'light'][k] }} />{l}</span>)}
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rotate-45" style={{ background: dark ? '#f4f4f5' : '#18181b' }} />MP stable ternary compound</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: PH_COLOR.FCC }} />measured alloy (colour = reported phase)</span>
          </div>
          <div className="text-[11px] text-[var(--dim)] leading-relaxed">Field labels: ′ = ordered; (2) = a second phase of the same structure (miscibility gap). Hover for the phase set at any point.</div>
          {rec.mp > 0 && <div className="text-[11.5px]"><b>{rec.mp}</b> stable ternary compound{rec.mp > 1 ? 's' : ''} in Materials Project: {g?.mp?.map(q => <a key={q.id} className="link mono mr-1.5" href={`https://next-gen.materialsproject.org/materials/${q.id}`} target="_blank" rel="noreferrer">{q.f}</a>)}. Near these compositions the map is wrong by construction.</div>}
          {rec.ov && <div className="text-[11px] text-[var(--dim)]">Pure-element data taken from this system's own binary for {Object.entries(rec.ov).map(([k, p]) => `${k.replace(':', ' ')} (${p})`).join(', ')}: with the majority data the edges were not reproduced.</div>}
          <div className="flex flex-wrap gap-1.5 items-center"><span className="text-[11px] text-[var(--dim)]">binary edges</span>{edges.map(e => <button key={e} className="pill !py-0 text-[11px]" onClick={() => openPair(e)}>{e} <ArrowRight size={10} /></button>)}</div>
          <button className="pill self-start text-[11px]" onClick={() => navigate('design', sel.join(''))}>open {sel.join('')} in Alloy Design <ArrowRight size={10} /></button>
        </div>
      </div>}
    </div>
  )
}

// ------------------------------------------------------------------ 4-6 elements
// categorical slots (dataviz reference palette, fixed order); each chart takes slots 1..k in its own stacking order, so every
// chart is a prefix of the validated sequence (all prefixes pass validate_palette.js in both modes). Solutions stack first.
const SLOTS = { light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'] }
const SOLORD = ['FCC', 'BCC', 'HCP', 'LIQUID']
const unrle = a => { const o = []; for (let i = 0; i < a.length; i += 2) for (let r = 0; r < a[i + 1]; r++) o.push(a[i]); return o }
function useMultiGrid(sys) {
  const [g, setG] = useState(null)
  useEffect(() => {
    if (!sys) { setG(null); return } let live = true; setG(null)
    fetch(`./multigrid/${sys}.json`).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => live && setG(j)).catch(() => live && setG(false))
    return () => { live = false }
  }, [sys])
  return g
}
function scanStats(r, M) {
  // single solid-solution window: temperatures where the only phase is one FCC / BCC / HCP; solidus: first T with liquid
  const T = M.meta.T, sets = M.sets
  // window = longest run of consecutive temperatures with one and the same solution (computed in build_multicomp_site.py)
  const liq = r.k.findIndex(k => sets[k].split('+').some(p => base(p) === 'LIQUID'))
  const at = t => sets[r.k[T.indexOf(t)]]
  return { ss: r.ss ? [r.ss[0], r.ss[1]] : null, ssPh: r.ss ? r.ss[2] : null, ssSplit: !!r.ss_split, sol: liq < 0 ? null : T[liq], at1300: at(1300), nIM: r.k.filter(k => sets[k] && sets[k].split('+').some(p => !SOLN.has(base(p)) && base(p) !== 'LIQUID')).length }
}

function Population({ P }) {
  const { theme } = useApp(); const sl = SLOTS[theme !== 'light' ? 'dark' : 'light']
  const C4 = [['single SS', 'single solid solution', sl[0]], ['multi SS', 'two or more solid solutions', sl[1]], ['compound', 'compound present', sl[2]], ['liquid', 'liquid present', sl[3]], ['no result', 'no converged result', '#9ca3af']]
  const Ts = [['T_s', 'just below the first liquid'], ['900K', 'at 627 °C']]
  return <div className="flex flex-wrap gap-6 items-start text-[11.5px]">
    {Ts.map(([k, l]) => <div key={k} className="flex flex-col gap-1 min-w-[min(300px,100%)]">
      <div className="text-[var(--dim)]">equiatomic alloys {l}</div>
      {Object.entries(P.shares[k]).map(([n, sh]) => <div key={n} className="flex items-center gap-2"><span className="mono w-24 whitespace-nowrap">{n} elements</span>
        <div className="flex h-3 flex-1 rounded-sm overflow-hidden gap-[2px]">{C4.filter(([c]) => sh[c]).map(([c, cl, col]) => <span key={c} title={`${cl}: ${Math.round(100 * sh[c])}%`} style={{ flex: sh[c], background: col }} />)}</div>
        <span className="mono w-10 text-right" title="single solid solution">{Math.round(100 * (sh['single SS'] || 0))}%</span></div>)}
    </div>)}
    <div className="flex flex-col gap-1">{C4.map(([c, cl, col]) => <span key={c} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: col }} />{cl}</span>)}
      <span className="text-[var(--dim)] max-w-[260px] mt-1">Single solid solutions get rarer as elements are added, the trend Senkov et al. (Nat. Commun. 2015) found with a commercial database.</span></div>
  </div>
}

function Multi({ M, V, sys0 }) {
  const { theme, navigate } = useApp()
  const dark = theme !== 'light'
  const [ns, setNs] = useState(new Set([4, 5, 6]))
  const [pick, setPick] = useState([])
  const [tiers, setTiers] = useState(new Set(['A', 'B', 'C']))
  const [sort, setSort] = useState('ss')
  const [sel, setSel] = useState(() => (sys0 && M.sys[sys0] ? sys0 : null))
  const [lim, setLim] = useState(60)
  useEffect(() => { navigate('maps', { v: 'multi', s: sel }, true) }, [sel])
  useEffect(() => { if (sys0 && M.sys[sys0] && sys0 !== sel) setSel(sys0) }, [sys0])
  const rows = useMemo(() => Object.entries(M.sys).map(([k, r0]) => { const r = r0.ok ? { ...r0, k: unrle(r0.k) } : r0; return { key: k, E: k.split('-'), ...r, ...(r.ok ? scanStats(r, M) : {}) } }), [M])
  const vis = rows.filter(r => ns.has(r.E.length) && tiers.has(r.tier) && pick.every(e => r.E.includes(e)))
  const ok = vis.filter(r => r.ok)
  const key = { ss: r => -((r.ss ? r.ss[1] - r.ss[0] + 50 : 0)), sol: r => -(r.sol || 0), im: r => r.nIM, name: () => 0 }[sort]
  ok.sort((a, b) => key(a) - key(b) || a.key.localeCompare(b.key))
  const G = useMultiGrid(sel && M.sys[sel]?.ok ? sel : null)
  const cur = G ? { ...rows.find(r => r.key === sel), k: G.k, f: G.f } : null
  const chart = useMemo(() => {
    if (!cur) return null
    const T = M.meta.T, names = {}
    cur.k.forEach((k, i) => M.sets[k].split('+').map(base).forEach((p, j) => { names[p] = Math.max(names[p] || 0, cur.f[i][j] ?? 0) }))
    const rk = p => SOLORD.includes(p) ? SOLORD.indexOf(p) : 9
    const order = Object.keys(names).sort((a, b) => rk(a) - rk(b) || names[b] - names[a] || a.localeCompare(b))
    const main = order.slice(0, 8), rest = order.slice(8)
    const ds = [...main, ...(rest.length ? ['other'] : [])].map((p, i) => {
      const col = p === 'other' ? '#9ca3af' : SLOTS[dark ? 'dark' : 'light'][i]
      return { label: p === 'other' ? `other (${rest.length})` : short(p), fill: true, backgroundColor: col, borderColor: dark ? '#0b1020' : '#ffffff', borderWidth: 2, pointRadius: 0, tension: 0,
        data: T.map((t, i) => { if (!M.sets[cur.k[i]]) return { x: t - 273.15, y: null }; const ph = M.sets[cur.k[i]].split('+').map(base); const sum = q => ph.reduce((s, x, j) => s + (q.includes(x) ? cur.f[i][j] : 0), 0); return { x: t - 273.15, y: sum(p === 'other' ? rest : [p]) } }) }
    })
    return { datasets: ds }
  }, [cur, M, dark])
  const ink = dark ? '#9aa3bd' : '#51607c'
  const exportCSV = () => {
    const head = ['system', 'n', 'tier', 'gate_pass', 'single_solid_solution_from_C', 'single_solid_solution_to_C', 'single_phase', 'single_ss_also_outside_window', 'first_liquid_C', 'phases_at_1027C']
    const lines = vis.map(r => [r.key, r.E.length, r.tier, r.ok, r.ss ? r.ss[0] - 273.15 : '', r.ss ? r.ss[1] - 273.15 : '', r.ssPh || '', r.ssSplit ? 1 : 0, r.sol ? r.sol - 273.15 : '', r.ok ? (r.at1300 || 'no result') : ''].join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `equiatomic_scans_${pick.join('') || 'all'}.csv`; a.click()
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="text-[12px] leading-relaxed max-w-4xl">Every 4-, 5- and 6-element equiatomic alloy from the {M.meta.palette.length} elements most used in measured multi-principal-element alloys ({M.meta.palette.join(' ')}): {M.meta.n.toLocaleString()} systems, {M.meta.n_ok.toLocaleString()} of them with a merged database that reproduces all of its binary edges. Each is computed from {Math.round(M.meta.T[0] - 273.15)} to {Math.round(M.meta.T[M.meta.T.length - 1] - 273.15)} °C in 50 K steps. The single-solid-solution window is the temperature range where the only phase is one FCC, BCC or HCP solution.</div>
      {V.population && <Population P={V.population} />}
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="text-[var(--dim)]">components</span>
        <div className="seg text-[11.5px]">{[4, 5, 6].map(n => <button key={n} className={ns.has(n) ? 'on' : ''} onClick={() => { const s = new Set(ns); s.has(n) ? s.delete(n) : s.add(n); setNs(s) }}>{n}</button>)}</div>
        <span className="text-[var(--dim)] ml-2">tier</span>
        <div className="seg text-[11.5px]">{['A', 'B', 'C'].map(t => <button key={t} title={TIER_TXT[t]} className={tiers.has(t) ? 'on' : ''} onClick={() => { const s = new Set(tiers); s.has(t) ? s.delete(t) : s.add(t); setTiers(s) }}>{t}</button>)}</div>
        <span className="text-[var(--dim)] ml-2">contains</span>
        {M.meta.palette.map(e => <button key={e} className={`pill !py-0 !px-1.5 mono text-[11px] ${pick.includes(e) ? 'ring-1 ring-[var(--accent)]' : ''}`} onClick={() => setPick(pick.includes(e) ? pick.filter(x => x !== e) : [...pick, e])}>{e}</button>)}
      </div>
      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-1 min-w-[min(520px,100%)] flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-sm font-semibold">{ok.length.toLocaleString()} systems <span className="text-[11px] font-normal text-[var(--dim)]">({(vis.length - ok.length).toLocaleString()} more fail the edge check)</span></div>
            <div className="seg text-[11px]">{[['ss', 'widest solid-solution window'], ['sol', 'highest first liquid'], ['im', 'fewest compound temperatures'], ['name', 'name']].map(([k, l]) => <button key={k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>{l}</button>)}</div>
            <button className="pill ml-auto text-[11px]" onClick={exportCSV}><Download size={12} /> CSV ({vis.length})</button>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-[11.5px]" data-testid="multi-table">
            <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal">alloy</th><th className="text-left font-normal">tier</th><th className="text-left font-normal pl-2">single solid solution</th><th className="text-right font-normal">first liquid</th><th className="text-left font-normal pl-3">phases at 1027 °C</th></tr></thead>
            <tbody>{ok.slice(0, lim).map(r => <tr key={r.key} onClick={() => setSel(r.key)} className={`border-t border-[var(--border)] cursor-pointer hover:bg-[var(--panel2)] ${sel === r.key ? 'bg-[var(--panel2)]' : ''}`}>
              <td className="py-1 mono font-semibold">{r.E.join('')}</td><td className="mono">{r.tier}</td>
              <td className="pl-2 mono">{r.ss ? <>{r.ssPh} {r.ss[0] === M.meta.T[0] ? '≤ ' : ''}{Math.round(r.ss[0] - 273.15)}–{Math.round(r.ss[1] - 273.15)} °C{r.ssSplit ? <span title="single solid solution also at temperatures outside this window (interrupted by other phases)"> +</span> : null}</> : <span className="text-[var(--faint)]">none</span>}</td>
              <td className="mono text-right" title={r.sol && r.sol < 900 ? 'liquid below 627 °C: the extrapolated liquid of strongly bonding systems (Ni, Zr, Hf, Al, Cu) is probably over-stabilised here; real alloys form ternary compounds or glasses' : ''}>{r.sol ? `${Math.round(r.sol - 273.15)} °C` : '> 2327 °C'}{r.sol && r.sol < 900 && <span className="text-[var(--warn,#d97706)]"> ⚠</span>}</td>
              <td className="pl-3 text-[11px]">{r.at1300 ? short(r.at1300) : <span className="text-[var(--faint)]">no result</span>}</td></tr>)}</tbody>
          </table></div>
          {ok.length > lim && <button className="pill self-start" onClick={() => setLim(lim + 200)}>show 200 more</button>}
        </div>
        <div className="w-[460px] max-w-full flex flex-col gap-2">
          {cur ? <>
            <div className="text-sm font-semibold mono">equiatomic {cur.E.join('')}</div>
            <TierBadge t={cur.tier} V={V} />
            <div style={{ height: 300 }}><Line data={chart} options={{ animation: false, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
              scales: { x: { type: 'linear', min: Math.round(M.meta.T[0] - 273.15), max: Math.round(M.meta.T[M.meta.T.length - 1] - 273.15), title: { display: true, text: 'T (°C)', color: ink }, ticks: { color: ink }, grid: { color: dark ? '#1f2740' : '#eef0f4' } },
                y: { stacked: true, min: 0, max: 100, title: { display: true, text: 'phase fraction (% of atoms)', color: ink }, ticks: { color: ink }, grid: { color: dark ? '#1f2740' : '#eef0f4' } } },
              plugins: { legend: { position: 'bottom', labels: { color: ink, boxWidth: 10, font: { size: 10.5 } } }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(0)}%` } } } }} /></div>
            <div className="text-[11px] text-[var(--dim)] leading-relaxed">Fractions are summed per phase name; ordered phases are marked ′. {cur.k.filter(k => !M.sets[k]).length ? `${cur.k.filter(k => !M.sets[k]).length} temperature(s) without a converged equilibrium are left blank. ` : ''}{cur.mp > 0 ? `Materials Project reports ${cur.mp} stable compound(s) with three or more of these elements, which this map cannot contain.` : ''}</div>
            <button className="pill self-start text-[11px]" onClick={() => navigate('design', cur.E.join(''))}>open in Alloy Design <ArrowRight size={10} /></button>
          </> : <div className="text-[12px] text-[var(--dim)] card p-4">Click an alloy to see its phase fractions from {Math.round(M.meta.T[0] - 273.15)} to {Math.round(M.meta.T[M.meta.T.length - 1] - 273.15)} °C.</div>}
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ reliability
// number of elements is ordinal: one-hue ramp (validated --ordinal per mode) plus a marker shape per step
const NRAMP = { light: ['#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'], dark: ['#0f4a96', '#2370cd', '#519ced', '#84b9f3', '#cce3fd'] }
const NSHAPE = [['circle', 0], ['triangle', 0], ['rect', 0], ['rectRot', 0], ['triangle', 180]]   // filled shapes only (star/cross are stroke-only)
function Liquidus({ V }) {
  const { theme } = useApp(); const dark = theme !== 'light'; const ink = dark ? '#9aa3bd' : '#51607c'
  const L = V.liquidus, a = L.primary.n3plus, b = L.primary.n2
  const rows = V.liquidus_rows.filter(r => !r.fb)
  const ns = [...new Set(rows.map(r => Math.min(r.n, 6)))].sort()
  const lo = 500, hi = 2300
  const data = { datasets: [
    { type: 'line', label: 'calculated = measured', data: [{ x: lo, y: lo }, { x: hi, y: hi }], borderColor: ink, borderDash: [4, 4], borderWidth: 1, pointRadius: 0, pointStyle: 'line' },
    ...ns.map(n => ({ label: n >= 6 ? '6+ elements' : `${n} elements`, data: rows.filter(r => Math.min(r.n, 6) === n).map(r => ({ x: r.meas, y: r.calc, r })), backgroundColor: NRAMP[dark ? 'dark' : 'light'][n - 2], pointStyle: NSHAPE[n - 2][0], pointRotation: NSHAPE[n - 2][1], borderColor: dark ? '#0b1020' : '#ffffff', borderWidth: 1, pointRadius: 4, pointHoverRadius: 7 })) ] }
  const fmtK = v => `${Math.round(v[0])} K (${Math.round(v[1])}–${Math.round(v[2])})`
  return <div className="flex flex-wrap gap-4 items-start">
    <div style={{ width: 'min(420px, 100%)', height: 380 }}><Scatter data={data} options={{ animation: false, maintainAspectRatio: false,
      scales: { x: { min: lo, max: hi, title: { display: true, text: 'measured liquidus (K)', color: ink }, ticks: { color: ink }, grid: { color: dark ? '#1f2740' : '#eef0f4' } },
        y: { min: lo, max: hi, title: { display: true, text: 'binary-only CALPHAD liquidus (K)', color: ink }, ticks: { color: ink }, grid: { color: dark ? '#1f2740' : '#eef0f4' } } },
      plugins: { legend: { position: 'bottom', labels: { color: ink, boxWidth: 10, usePointStyle: true, font: { size: 10.5 } } },
        tooltip: { callbacks: { label: c => c.raw.r ? `${c.raw.r.sys}: measured ${Math.round(c.raw.r.meas)} K, calculated ${Math.round(c.raw.r.calc)} K${c.raw.r.flag ? ' (dataset flags Tg or Tx ≥ Tl)' : ''}` : '' } } } }} /></div>
    <div className="flex-1 min-w-[min(280px,100%)] text-[12px] leading-relaxed">
      <b>Liquidus against measured metallic glasses.</b> The glass datasets (Afflerbach et al. 2022, Morgan et al. 2021) report measured liquidus temperatures. For {a.n} compositions of 3 to {Math.max(...rows.map(r => r.n))} elements in {a.n_systems} systems (protocol fixed before computing), the calculated liquidus is off by <b>{fmtK(a.mae)}</b> on average (mean absolute error), {a.bias[1] > 0 || a.bias[2] < 0 ? 'with a mean bias of' : 'with no significant bias'} ({fmtK(a.bias)}) and rank correlation {a.rho[0].toFixed(2)}. A melting-point average of the elements is off by {fmtK(a.rom_mae)}. By number of elements (post hoc): {Object.entries(L.primary.by_n).filter(([n, v]) => v.mae && +n >= 3).map(([n, v]) => `${n}: ${Math.round(v.mae[0])} K`).join(', ')}. Binary alloys ({b.n}, where the result is the assessed file itself): {fmtK(b.mae)}.
      <div className="text-[11px] text-[var(--dim)] mt-1">Post hoc: {L.outliers_high.n} compositions are calculated more than {L.outliers_high.threshold_K} K too high: {L.outliers_high.n_with_Cu} of them contain Cu and {L.outliers_high.n_with_Nb_Si_Hf} contain Nb, Si or Hf (against {Math.round(100 * L.outliers_high.share_Cu_all)}% and {Math.round(100 * L.outliers_high.share_Nb_Si_Hf_all)}% of all compositions). Calculated too high means the extrapolated solids are too stable relative to the liquid. {L.missing['gate failed'] || 0} systems fail the edge check and are not scored.</div>
    </div>
  </div>
}

const GRP = { FCC: 'FCC', BCC: 'BCC', FB: 'FCC+BCC', IM: 'intermetallic', O: 'other', L: 'liquid' }
const sgn = v => { const r = Math.round(1000 * v) / 10; return r > 0 ? `+${r.toFixed(1)}` : r < 0 ? `−${(-r).toFixed(1)}` : '0.0' }
const dpp = d => d == null ? '' : `${sgn(d[0])} (${sgn(d[1])} to ${sgn(d[2])})`
const verdict = (d, rule) => d == null ? '' : d[1] > 0 ? `CALPHAD better than ${rule}` : d[2] < 0 ? `${rule} better than CALPHAD` : `no significant difference from ${rule}`

function Reliability({ V, I, M }) {
  const h = V.posthoc, A = h.all, R = h.relaxed_B2_as_BCC_gaps_merged, C = V.census, F = h.false_IM, X = h.missed_IM
  const nT = Object.keys(I.sys).length, nTok = Object.values(I.sys).filter(r => r.ok).length
  const row = (l, when, a, b, d, rule, note) => <tr className="border-t border-[var(--border)]"><td className="py-1 pr-3">{l}</td><td className="text-[11px] text-[var(--dim)] pr-3 whitespace-nowrap">{when}</td><td className="mono text-right pr-3 whitespace-nowrap">{a}</td><td className="mono text-right pr-3 whitespace-nowrap">{b}</td><td className="mono text-right pr-3 whitespace-nowrap">{dpp(d)}</td><td className="text-[11px] text-[var(--dim)]">{[verdict(d, rule), note].filter(Boolean).join('; ')}</td></tr>
  const B = V.preregistered.baselines, TM = h.tier_majority
  const pt = v => v == null ? '–' : `${Math.round(100 * v)}%`
  const tierRow = (k, l) => row(l, 'post hoc', pct(h.by_tier[k].exact), pct(h.by_tier[k].majority_exact), h.by_tier[k]['diff:exact-majority_exact'], 'the global guess',
    `n = ${h.by_tier[k].n}; guessing this tier's own most common group ("${GRP[TM[k][0]]}") scores ${pt(TM[k][1])}`)
  const list = xs => xs.map(([g, n]) => `${GRP[g] || g} ${n}`).join(', ')
  return (
    <div className="flex flex-col gap-3 text-[12.5px] leading-relaxed max-w-5xl">
      <div><b>What these maps are.</b> Every binary assessment in the explorer's 970-file set (Hallstedt 2025 SGTE collection) is merged into one database per system: the liquid, FCC, BCC and HCP solutions are combined with Muggianu-type Redlich-Kister sums, each binary's compounds and ordered phases are kept (without solubility for a third element), and the pure-element data come from the version most files share. Nothing ternary is added: <b>no ternary interaction parameters, no ternary compounds</b>. Commercial databases (TCHEA, PanHEA) add assessed ternaries; this is the binary-only baseline that the literature (Gorsse and Senkov 2018) shows works best for alloys whose binaries are simple solid solutions.</div>
      <div><b>Consistency check.</b> A system is shown only if its merged database reproduces every one of its own binary diagrams (phase set at 39 compositions × 6 temperatures, and molar Gibbs energy within 1 J/mol). {nTok.toLocaleString()} of {nT.toLocaleString()} ternaries and {M.meta.n_ok.toLocaleString()} of {M.meta.n.toLocaleString()} equiatomic 4–6 element systems pass. Of the {(C.n - C.n_pass).toLocaleString()} failing ternaries, {C.causes.minority_unary} fail on an edge whose binary file was assessed with different pure-element data than the shared choice, {C.causes.foreign_phase} because a phase of one file appears on another edge, and {C.causes.error} could not be evaluated; the other {C.causes.other} differ in phase set ({C.other_split.phase_set}) or only in Gibbs energy ({C.other_split.energy_only}). Where a system's own binary data make all edges consistent, those are used and the page says so.</div>
      <div><b>Test against measured alloys</b> ({A.n} cases in {A.n_systems} systems; Borg et al. 2020, Machaka et al. 2021). Predicted phase group at the reported anneal or homogenisation temperature, otherwise at the highest temperature without liquid. Rows marked "before" were fixed in the protocol before any alloy was scored (multicomp/LEDGER.md); "post hoc" rows were added after seeing the results. The 95% intervals and paired differences (CALPHAD minus the rule, percentage points, same alloys) were all computed afterwards and resample whole alloy systems.</div>
      <div className="overflow-x-auto"><table className="text-[12px]"><thead className="text-[var(--dim)]"><tr><th className="text-left font-normal">measure</th><th className="text-left font-normal pr-3">fixed</th><th className="text-right font-normal pr-3">binary-only CALPHAD</th><th className="text-right font-normal pr-3">simple rule</th><th className="text-right font-normal pr-3">difference</th><th /></tr></thead><tbody>
        {row('exact phase group (FCC / BCC / FCC+BCC / intermetallic / other)', 'before', pct(A.exact), pct(A.majority_exact), A['diff:exact-majority_exact'], 'the guess', `rule: always "${GRP[B.majority_class]}", the most common group`)}
        {row(`solid solution vs intermetallic (the ${B.yang_zhang.n} cases Yang-Zhang can score)`, 'before', pct(A.cal_ss_vs_im_on_yz_units), pct(A.yz_ss_vs_im), A['diff:cal_ss_vs_im_on_yz_units-yz_ss_vs_im'], 'Yang-Zhang', 'rule: Yang and Zhang (Ω ≥ 1.1, δ ≤ 6.6%)')}
        {row('intermetallic predicted and measured (precision)', 'before', pct(A.im_precision), pt(B.yang_zhang.im_precision), null, '', 'rule: Yang and Zhang, point value')}
        {row('intermetallic found when one was measured (recall)', 'before', pct(A.im_recall), pt(B.yang_zhang.im_recall), null, '', `Yang and Zhang point value; the ${X.n} missed are predicted as ${list(X.predicted_as)}`)}
        {row(`FCC / BCC / FCC+BCC where measured and predicted are both solid solutions (n = ${A.n_cond})`, 'before', pct(A.struct_cond_cal), pct(A.struct_cond_vec), A['diff:struct_cond_cal-struct_cond_vec'], 'VEC', 'rule: VEC (≥ 8 FCC, < 6.87 BCC)')}
        {row(`exact, systems whose binaries have no intermetallics (n = ${h.simple_edges.n})`, 'before', pct(h.simple_edges.exact), pct(h.simple_edges.majority_exact), h.simple_edges['diff:exact-majority_exact'], 'the global guess', 'the Gorsse-Senkov condition; compare tier A below')}
        {row(`exact, systems with intermetallic binaries (n = ${h.with_intermetallic_edges.n})`, 'before', pct(h.with_intermetallic_edges.exact), pct(h.with_intermetallic_edges.majority_exact), h.with_intermetallic_edges['diff:exact-majority_exact'], 'the global guess', '')}
        {row(`FCC / BCC / FCC+BCC, all measured solid solutions (n = ${A.n_meas_ss})`, 'post hoc', pct(A.struct_all_meas_ss_cal), pct(A.struct_all_meas_ss_vec), A['diff:struct_all_meas_ss_cal-struct_all_meas_ss_vec'], 'VEC', 'rule: VEC; counts CALPHAD calls of intermetallic as wrong')}
        {tierRow('A', 'tier A systems (no intermetallic binary)')}
        {tierRow('B', 'tier B')}
        {tierRow('C', 'tier C (higher-order compound known)')}
        {row('exact, B2 counted as BCC and miscibility gaps merged', 'post hoc', pct(R.exact), pct(R.majority_exact), R['diff:exact-majority_exact'], 'the guess', 'labelling-convention sensitivity')}
      </tbody></table></div>
      <Liquidus V={V} />
      <div className="text-[11.5px] text-[var(--dim)]">Best possible exact score: {Math.round(100 * h.ceiling_exact)}% (the same composition is reported with different phases in different papers). Of the {F.n} wrong "intermetallic" calls, {F.n_with_B2_order} contain B2 order, and the binaries contributing most of the wrong compounds are {F.by_source_binary.slice(0, 2).map(x => x[0]).join(' and ')}; those alloys were measured as {list(F.by_measured)}. Use the maps as a physically consistent first look, most trustworthy in tier A, and check tier C systems against ternary assessments or experiments.</div>
    </div>
  )
}

export default function PhaseMaps() {
  const { useLazy, route } = useApp()
  const I = useLazy('ternindex'), M = useLazy('multieq'), V = useLazy('mcvalid')
  const { navigate } = useApp()
  const [view, setView] = useState(route.params.v || 'tern')
  // the view is part of the link (#/maps?v=rel); the ternary and multi views add their own system
  useEffect(() => { setView(route.params.v || 'tern') }, [route.params.v])
  useEffect(() => { if (view === 'rel') navigate('maps', { v: 'rel' }, true) }, [view])
  if (!I || !M || !V) return <div className="card p-4"><div className="skeleton h-40" /></div>
  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><Triangle size={13} className="text-[var(--accent)]" /> Phase maps · extrapolated from binary CALPHAD assessments</div>
        <span><Ev k="sketch" /></span>
        <div className="flex flex-wrap items-center gap-2">
          <div className="seg text-[12px]">{[['tern', 'Ternary sections'], ['multi', '4–6 elements (equiatomic)'], ['rel', 'How reliable']].map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}</div>
          <span className="text-[11px] text-[var(--warn,#d97706)] flex items-center gap-1"><AlertTriangle size={12} /> binary-only: no ternary parameters, no ternary compounds</span>
        </div>
      </div>
      <div className="card p-4">
        {view === 'tern' && <Ternary I={I} V={V} sys0={route.params.s} />}
        {view === 'multi' && <Multi M={M} V={V} sys0={route.params.s} />}
        {view === 'rel' && <Reliability V={V} I={I} M={M} />}
      </div>
    </div>
  )
}
