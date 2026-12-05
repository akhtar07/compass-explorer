import React, { useEffect, useMemo, useRef, useState } from 'react'
import { usePhaseGrid, useApp } from '../lib/app'

// Interactive binary phase diagram drawn from the pycalphad vertex grid the labels were extracted from
// (public/phasegrid/<pair>.json, build_phase.py). Every cell carries the list of coexisting phases, so a
// miscibility gap between two FCC (BCC, HCP) solutions is a field of its own. Hover reads out the phases and,
// in a multi-phase field, the tie-line end compositions.

const TINT_L = ['#cce3fd', '#fde0cf', '#c9f0e4', '#fcebbf', '#fbdcea', '#cfe8d3', '#dcd5f8', '#fbd3d3', '#d6eef5', '#efe3cf']
const TINT_D = ['#1f3f66', '#5a3a26', '#1d4a3e', '#57491f', '#55304a', '#264a2f', '#3b3463', '#5a2a2e', '#204c58', '#4d4233']
const FLUID = /^(LIQUID|LIQ|GAS|IONIC_LIQ)/

function decode(g) {
  const NT = g.T.length, NX = g.x.length
  const idx = new Int16Array(NT * NX)
  const runs = []                                    // per row: [{x0, x1, fid, v:[x...]}]
  g.rows.forEach((row, ti) => {
    let xi = 0; const rr = []
    row.forEach(r => {
      const [fid, len, ...v] = r
      for (let k = 0; k < len; k++) idx[ti * NX + xi + k] = fid
      rr.push({ x0: xi, x1: xi + len - 1, fid, v: v.map(z => z / 1000) }); xi += len
    })
    runs.push(rr)
  })
  return { NT, NX, idx, runs }
}

const pretty = (s, A, B) => {
  if (!s) return 'not resolved by the solver'
  return s.split(' + ').map(p => {
    let q = p.replace('#ORD', ' (ordered)').replaceAll('LIQUID', 'liquid')
    if (/\d/.test(q) || q === (A + B).toUpperCase() || q === (B + A).toUpperCase()) [A, B].forEach(e => { q = q.replaceAll(e.toUpperCase(), e) })
    return q
  }).join(' + ')
}
const short = (s, A, B) => pretty(s, A, B).replaceAll(' (ordered)', "′").replaceAll('liquid', 'L')
  .replace(/_(C15B|D8L|A\d+|B\d+|C\d+|D\d+\w*|L\d+\w*)\b/g, '')

function niceTicks(lo, hi, n = 6) {
  const span = hi - lo, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || mag * 10
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6))
  return out
}

export default function PhaseDiagram({ pair, A, B, img, height = 430, compact = false }) {
  const g = usePhaseGrid(pair)
  const { theme } = useApp()
  const dark = theme !== 'light'
  const [unit, setUnit] = useState('C')
  const [hover, setHover] = useState(null)
  const [pin, setPin] = useState(null)
  const wrap = useRef(null), cv = useRef(null)
  const [W, setW] = useState(520)
  useEffect(() => {
    if (!wrap.current) return
    const ro = new ResizeObserver(e => setW(Math.max(260, Math.floor(e[0].contentRect.width))))
    ro.observe(wrap.current); return () => ro.disconnect()
  }, [])

  const dec = useMemo(() => g ? decode(g) : null, [g])
  const colors = useMemo(() => {
    if (!g) return null
    const T = dark ? TINT_D : TINT_L
    const solid1 = g.fields.filter(f => f && !f.includes(' + ') && !FLUID.test(f))
    return g.fields.map(f => !f ? (dark ? '#20263a' : '#f1f1f1') : f.includes(' + ') ? (dark ? '#141b30' : '#ffffff')
      : FLUID.test(f) ? (dark ? '#2a3147' : '#ececec') : T[solid1.indexOf(f) % T.length])
  }, [g, dark])

  const M = { l: 52, r: 12, t: 10, b: 38 }
  const H = height
  const pw = W - M.l - M.r, ph = H - M.t - M.b
  const tconv = t => unit === 'C' ? t - 273.15 : t

  // field labels: the larger fields, placed at the cell nearest the field's centroid, skipping collisions
  const labels = useMemo(() => {
    if (!dec || !g) return []
    const { NT, NX, idx } = dec, n = g.fields.length
    const cnt = new Float64Array(n), sx = new Float64Array(n), sy = new Float64Array(n)
    for (let ti = 0; ti < NT; ti++) for (let xi = 0; xi < NX; xi++) { const f = idx[ti * NX + xi]; cnt[f]++; sx[f] += xi; sy[f] += ti }
    const order = [...Array(n).keys()].filter(f => g.fields[f] && cnt[f] >= 0.025 * NT * NX).sort((a, b) => cnt[b] - cnt[a])
    const placed = [], out = []
    order.forEach(f => {
      const mx = sx[f] / cnt[f], my = sy[f] / cnt[f]
      let best = null, bd = 1e9
      for (let ti = 0; ti < NT; ti++) for (let xi = 0; xi < NX; xi++) if (idx[ti * NX + xi] === f) {
        const d = ((ti - my) / NT) ** 2 + ((xi - mx) / NX) ** 2; if (d < bd) { bd = d; best = [xi, ti] }
      }
      const lab = short(g.fields[f], A, B), fx = best[0] / NX, fy = best[1] / NT, wf = lab.length * 6.2 / pw
      if (placed.some(([px, py, w]) => Math.abs(fx - px) < (wf + w) / 2 + 0.02 && Math.abs(fy - py) < 0.055)) return
      placed.push([fx, fy, wf]); out.push({ lab, fx: Math.min(Math.max(fx, wf / 2 + 0.01), 1 - wf / 2 - 0.01), fy })
    })
    return out
  }, [dec, g, A, B, pw])

  useEffect(() => {
    if (!dec || !cv.current || !colors) return
    const c = cv.current, dpr = window.devicePixelRatio || 1
    c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px'
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H)
    const { NT, NX, idx } = dec
    // field image at grid resolution, scaled without smoothing
    const off = document.createElement('canvas'); off.width = NX; off.height = NT
    const octx = off.getContext('2d'), img = octx.createImageData(NX, NT)
    const rgb = colors.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)))
    for (let ti = 0; ti < NT; ti++) for (let xi = 0; xi < NX; xi++) {
      const o = ((NT - 1 - ti) * NX + xi) * 4, col = rgb[idx[ti * NX + xi]]
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255
    }
    octx.putImageData(img, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(off, M.l, M.t, pw, ph)
    // boundaries
    const cw = pw / NX, chh = ph / NT
    ctx.strokeStyle = dark ? 'rgba(230,233,240,.75)' : 'rgba(29,36,51,.8)'; ctx.lineWidth = 0.9; ctx.beginPath()
    for (let ti = 0; ti < NT; ti++) for (let xi = 0; xi < NX; xi++) {
      const f = idx[ti * NX + xi]
      if (xi + 1 < NX && idx[ti * NX + xi + 1] !== f) { const X = M.l + (xi + 1) * cw, Y = M.t + ph - (ti + 1) * chh; ctx.moveTo(X, Y); ctx.lineTo(X, Y + chh) }
      if (ti + 1 < NT && idx[(ti + 1) * NX + xi] !== f) { const X = M.l + xi * cw, Y = M.t + ph - (ti + 1) * chh; ctx.moveTo(X, Y); ctx.lineTo(X + cw, Y) }
    }
    ctx.stroke()
    // frame + ticks
    const ink = dark ? '#9aa3bd' : '#51607c'
    ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.strokeRect(M.l, M.t, pw, ph)
    ctx.fillStyle = ink; ctx.font = '10.5px Inter, system-ui, sans-serif'
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'
    ;[0, 20, 40, 60, 80, 100].forEach(v => { const X = M.l + v / 100 * pw; ctx.fillText(v, X, M.t + ph + 4); ctx.beginPath(); ctx.moveTo(X, M.t + ph); ctx.lineTo(X, M.t + ph + 3); ctx.stroke() })
    ctx.fillText(`at.% ${B}`, M.l + pw / 2, M.t + ph + 20)
    const T0 = tconv(g.T[0]), T1 = tconv(g.T[g.T.length - 1])
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
    niceTicks(T0, T1).forEach(v => { const Y = M.t + ph - (v - T0) / (T1 - T0) * ph; ctx.fillText(v, M.l - 6, Y); ctx.beginPath(); ctx.moveTo(M.l - 3, Y); ctx.lineTo(M.l, Y); ctx.stroke() })
    ctx.save(); ctx.translate(12, M.t + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText(unit === 'C' ? 'T (°C)' : 'T (K)', 0, 0); ctx.restore()
    // labels
    if (!compact) {
      ctx.fillStyle = dark ? '#e6e9f0' : '#1d2433'; ctx.font = '10.5px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'
      labels.forEach(l => ctx.fillText(l.lab, M.l + l.fx * pw, M.t + ph - (l.fy + 0.5 / NT) * ph))
    }
    // reading line: 298.15 K, or the highest fully solid isotherm below it (labels v2.1)
    const Y298 = M.t + ph - (tconv(g.T_read ?? 298.15) - T0) / (T1 - T0) * ph
    if (Y298 > M.t && Y298 < M.t + ph) { ctx.setLineDash([4, 3]); ctx.strokeStyle = '#f59e0b'; ctx.beginPath(); ctx.moveTo(M.l, Y298); ctx.lineTo(M.l + pw, Y298); ctx.stroke(); ctx.setLineDash([]) }
    // crosshair
    const cur = pin || hover
    if (cur) {
      const X = M.l + (cur.xi + 0.5) * cw, Y = M.t + ph - (cur.ti + 0.5) * chh
      ctx.strokeStyle = dark ? '#38bdf8' : '#0ea5e9'; ctx.lineWidth = 1.2; ctx.beginPath()
      ctx.moveTo(M.l, Y); ctx.lineTo(M.l + pw, Y); ctx.moveTo(X, M.t); ctx.lineTo(X, M.t + ph); ctx.stroke()
      const run = dec.runs[cur.ti].find(r => cur.xi >= r.x0 && cur.xi <= r.x1)
      if (run?.v?.length > 1) {                       // tie-line ends
        ctx.strokeStyle = dark ? '#a78bfa' : '#7c3aed'; ctx.lineWidth = 2.4; ctx.beginPath()
        ctx.moveTo(M.l + run.v[0] * pw, Y); ctx.lineTo(M.l + run.v[run.v.length - 1] * pw, Y); ctx.stroke()
        ctx.fillStyle = ctx.strokeStyle; run.v.forEach(v => { ctx.beginPath(); ctx.arc(M.l + v * pw, Y, 3.5, 0, 7); ctx.fill() })
      }
    }
  }, [dec, colors, W, H, unit, hover, pin, dark, labels, compact]) // eslint-disable-line react-hooks/exhaustive-deps

  const onMove = e => {
    if (!dec) return
    const r = cv.current.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top
    if (mx < M.l || mx > M.l + pw || my < M.t || my > M.t + ph) { setHover(null); return }
    const xi = Math.min(dec.NX - 1, Math.floor((mx - M.l) / pw * dec.NX)), ti = Math.min(dec.NT - 1, Math.floor((M.t + ph - my) / ph * dec.NT))
    setHover({ xi, ti })
  }
  const cur = pin || hover
  const read = useMemo(() => {
    if (!cur || !dec || !g) return null
    const run = dec.runs[cur.ti].find(r => cur.xi >= r.x0 && cur.xi <= r.x1)
    const f = g.fields[run.fid], phases = f ? f.split(' + ') : []
    return { T: g.T[cur.ti], x: g.x[cur.xi], f, phases, v: run.v }
  }, [cur, dec, g])

  if (g === false) return (
    <div>
      <div className="text-[11px] text-amber-500 mb-1.5">No converged equilibrium grid for this system; showing the earlier rendering, and the label is the corrected manual reading (v1.1).</div>
      {img && <img src={`./phase/${img}`} alt={`${A}-${B} phase diagram`} className="w-full rounded-lg border border-[var(--border)] bg-white" />}
    </div>
  )
  return (
    <div>
      {!compact && (
        <div className="flex items-center gap-2 mb-1.5 text-[11px]">
          <div className="seg"><button className={unit === 'C' ? 'on' : ''} onClick={() => setUnit('C')}>°C</button><button className={unit === 'K' ? 'on' : ''} onClick={() => setUnit('K')}>K</button></div>
          <span className="text-[var(--dim)]">hover to read · click to pin</span>
          {pin && <button className="pill ml-auto" onClick={() => setPin(null)}>unpin</button>}
        </div>
      )}
      <div ref={wrap} className="relative w-full">
        {!g ? <div className="skeleton" style={{ height }} /> : (
          <canvas ref={cv} onMouseMove={onMove} onMouseLeave={() => setHover(null)}
            onClick={() => setPin(p => p ? null : hover)} style={{ cursor: 'crosshair', display: 'block' }}
            role="img" aria-label={`${A}–${B} phase diagram from the pycalphad equilibrium grid`} />
        )}
      </div>
      {!compact && (
        <div className="min-h-[54px] mt-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-1.5 text-[11.5px] leading-relaxed">
          {read ? (
            <>
              <div><span className="mono">{unit === 'C' ? `${(read.T - 273.15).toFixed(0)} °C` : `${read.T.toFixed(0)} K`}</span>
                <span className="text-[var(--dim)]"> · </span><span className="mono">{(read.x * 100).toFixed(1)} at.% {B}</span>
                <span className="text-[var(--dim)]"> · </span><b>{pretty(read.f, A, B)}</b></div>
              {read.v?.length > 1 && <div className="text-[var(--dim)]">
                coexisting compositions: {read.v.map((v, i) => <span key={i} className="mono text-[var(--text)]">{read.phases[i] ? `${pretty(read.phases[i], A, B)} ` : ''}{(v * 100).toFixed(1)}%{i < read.v.length - 1 ? ' | ' : ''}</span>)} {B}
              </div>}
              {read.v?.length === 2 && read.v[1] > read.v[0] && read.x >= read.v[0] && read.x <= read.v[1] && <div className="text-[var(--dim)]">
                lever rule at {(read.x * 100).toFixed(1)} at.% {B}: {read.phases.map((ph, i) => {
                  const f = i === 0 ? (read.v[1] - read.x) / (read.v[1] - read.v[0]) : (read.x - read.v[0]) / (read.v[1] - read.v[0])
                  return <span key={i} className="mono text-[var(--text)]">{pretty(ph, A, B)} {(f * 100).toFixed(0)}%{i === 0 ? ' · ' : ''}</span>
                })} <span className="text-[10.5px]">(mole fractions of phase, from the tie-line ends)</span>
              </div>}
            </>
          ) : <span className="text-[var(--dim)]">The dashed amber line is {g && g.T_read != null && Math.abs(g.T_read - 298.15) > 0.1 ? `${g.T_read.toFixed(0)} K, the highest fully solid isotherm below 298 K (the system is not fully solid at 298 K)` : '298 K'}, where the immiscible class is read. Fields with two phases of the same name (e.g. FCC + FCC) are miscibility gaps.</span>}
        </div>
      )}
    </div>
  )
}
