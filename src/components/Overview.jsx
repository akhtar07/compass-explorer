import React, { lazy, Suspense, useMemo, useState } from 'react'
import { Grid3x3, ArrowRight, Shuffle, FlaskConical, ScatterChart, BarChart3, Triangle, Database, Search, AlertTriangle, Target, PencilRuler } from 'lucide-react'
import { CLASSES, CLASS_COLOR, CLASS_LABEL } from '../lib/util'
import { useApp } from '../lib/app'
const EngChart = lazy(() => import('./EngChart'))   // the mini chart and its data arrive after the landing page has painted

// Landing overview shown on the Search page while no query or filter is active. Everything is computed in the
// browser from the files the page has already loaded (pairs.json, elements.json, dft_by_system.json, meta.json):
// no number is typed in here, so a data rebuild changes this page with it.

// ---- per-element statistics over the labelled binaries ----
export function useElementStats(pairs, dft) {
  return useMemo(() => {
    const m = {}
    const blank = () => ({ n: 0, mix: Object.fromEntries(CLASSES.map(c => [c, 0])), nStable: 0 })
    pairs.forEach(p => {
      for (const me of [p.A, p.B]) {
        const s = m[me] || (m[me] = blank())
        s.n++; s.nStable += dft?.[p.pair]?.n_stable || 0
        p.truth.forEach(t => { if (s.mix[t] != null) s.mix[t]++ })
      }
    })
    return m
  }, [pairs, dft])
}

const METRICS = [
  { id: 'n', label: 'Assessed systems', color: 'var(--accent)' },
  ...CLASSES.map(c => ({ id: c, label: CLASS_LABEL[c], color: CLASS_COLOR[c] })),
]
const pct = v => `${Math.round(100 * v)}%`

function ElementAtlas({ elements, stats }) {
  const { navigate } = useApp()
  const [metric, setMetric] = useState('intermetallic')
  const [hover, setHover] = useState(null)
  const [sel, setSel] = useState(null)
  const M = METRICS.find(m => m.id === metric)
  const cells = useMemo(() => Object.values(elements), [elements])
  const value = sym => { const s = stats[sym]; if (!s || !s.n) return null; return metric === 'n' ? s.n : s.mix[metric] / s.n }
  const vmax = useMemo(() => Math.max(0, ...cells.map(e => value(e.symbol) ?? 0)), [cells, stats, metric])
  const shown = hover || sel
  const s = shown ? stats[shown] : null
  const e = shown ? elements[shown] : null
  const fmtV = v => (metric === 'n' ? String(v) : pct(v))

  return (
    <section className="card p-3 sm:p-4 flex flex-col gap-3" aria-label="Element atlas">
      <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><Grid3x3 size={13} className="text-[var(--accent)]" /> Element atlas · how each element behaves across its assessed binaries</div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="seg flex-wrap" role="group" aria-label="Colour the atlas by">
          {METRICS.map(m => (
            <button key={m.id} className={metric === m.id ? 'on' : ''} aria-pressed={metric === m.id} onClick={() => setMetric(m.id)}>
              <span className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle" style={{ background: m.color }} />{m.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-[var(--dim)] mono sm:ml-auto">
          <span>{metric === 'n' ? '0' : '0%'}</span>
          <div className="h-2.5 w-28 rounded" style={{ background: `linear-gradient(90deg, var(--cell), ${M.color})`, border: '1px solid var(--border)' }} />
          <span>{vmax ? fmtV(vmax) : '–'}</span>
        </div>
      </div>
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        <div className="flex-1 min-w-0 w-full">
          <div className="atlas-grid" onMouseLeave={() => setHover(null)}>
            {cells.map(el => {
              const v = value(el.symbol)
              const t = v == null || !vmax ? null : v / vmax
              const st = stats[el.symbol]
              const bg = t == null ? 'var(--cell)' : `color-mix(in srgb, ${M.color} ${Math.round(8 + 92 * t)}%, var(--cell))`
              const active = el.symbol === shown
              return (
                <button key={el.symbol} type="button" className={`atlas-cell ${st ? '' : 'off'} ${active ? 'on' : ''}`} disabled={!st}
                  style={{ gridColumn: el.col, gridRow: el.row, background: bg, color: t != null && t > 0.6 ? '#0b1020' : undefined }}
                  onMouseEnter={() => st && setHover(el.symbol)} onFocus={() => st && setHover(el.symbol)} onBlur={() => setHover(null)}
                  onClick={() => setSel(x => (x === el.symbol ? null : el.symbol))}
                  aria-pressed={sel === el.symbol}
                  aria-label={st ? `${el.name || el.symbol}: ${st.n} assessed systems${metric === 'n' ? '' : `, ${pct(st.mix[metric] / st.n)} ${CLASS_LABEL[metric].toLowerCase()}`}` : `${el.name || el.symbol}: no assessed systems`}>
                  {el.symbol}
                </button>
              )
            })}
          </div>
          <p className="text-[11px] text-[var(--dim)] leading-relaxed mt-2">
            {metric === 'n'
              ? <>Colour: number of CALPHAD-assessed binaries that contain the element (0 to {vmax}).</>
              : <>Colour: share of the element's assessed binaries labelled <b style={{ color: 'var(--text)' }}>{CLASS_LABEL[metric].toLowerCase()}</b> (0 to {pct(vmax)}, the largest share of any element). Labels are multi-label, so the four shares of one element can add to more than 100%.</>}
            {' '}Which binaries have an assessment is not a random sample, and a share over a handful of systems is noisy: check the count before reading a colour. Grey: no assessed system.
          </p>
        </div>
        <div className="w-full lg:w-[290px] shrink-0 stat min-h-[150px]" aria-live="polite">
          {e && s ? (
            <div key={shown} className="fade-up">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold">{e.symbol}</span>
                <span className="text-[var(--dim)] text-sm">{e.name || ''} · Z=<span className="mono">{e.Z}</span></span>
              </div>
              <div className="text-[11.5px] text-[var(--dim)] mt-1"><span className="mono text-[var(--text)]">{s.n}</span> assessed systems · <span className="mono text-[var(--text)]">{s.nStable}</span> DFT-stable compounds</div>
              <div className="flex flex-col gap-1 mt-2.5">
                {CLASSES.map(c => (
                  <div key={c} className="flex items-center gap-2 text-[11px]">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: CLASS_COLOR[c] }} />
                    <span className="w-[92px] shrink-0">{CLASS_LABEL[c]}</span>
                    <span className="flex-1 h-1.5 rounded-full bg-[var(--cell)] overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${s.mix[c] / s.n * 100}%`, background: CLASS_COLOR[c] }} /></span>
                    <span className="mono w-6 text-right">{s.mix[c]}</span>
                    <span className="mono w-9 text-right text-[var(--dim)]">{pct(s.mix[c] / s.n)}</span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-3">
                <button className="pill hover:border-[var(--border-strong)]" style={{ color: 'var(--accent)' }} onClick={() => navigate('table', { a: e.symbol })}>{e.symbol} with every partner <ArrowRight size={11} /></button>
                <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('search', e.symbol)}>list its systems</button>
              </div>
            </div>
          ) : (
            <div className="text-[12.5px] text-[var(--dim)] leading-relaxed">
              Hover or tap an element for its label mix; tap again to release it. From there, open the periodic table coloured by that element's behaviour with every partner.
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

// ---- guided entry points ----
function StartHere({ pairs, meta }) {
  const { navigate, openPair, pairIndex } = useApp()
  const examples = ['Cu-Ni', 'Al-Ni', 'Ag-Cu', 'Cr-Fe'].filter(k => pairIndex[k])
  const random = () => { const p = pairs[Math.floor(Math.random() * pairs.length)]; if (p) openPair(p.pair) }
  const cards = [
    { icon: FlaskConical, title: 'Open one system', go: () => openPair(examples[0] || pairs[0].pair),
      text: 'Interactive phase diagram from the equilibrium grid the labels were read from, label provenance, out-of-fold prediction with a conformal set, attribution and DFT compounds.',
      extra: <span className="flex flex-wrap gap-1 mt-2">{examples.map(k => <button key={k} className="pill mono hover:border-[var(--border-strong)]" onClick={ev => { ev.stopPropagation(); openPair(k) }}>{k}</button>)}
        <button className="pill hover:border-[var(--border-strong)]" onClick={ev => { ev.stopPropagation(); random() }}><Shuffle size={11} /> random</button></span> },
    { icon: Grid3x3, title: 'Scan one element', go: () => navigate('table', { a: 'Ti' }),
      text: `Colour the periodic table by an element's behaviour with every partner. Hatched cells are model predictions for the ${meta?.n_unassessed ?? ''} binaries without an assessment: unchecked, shown with conformal sets.` },
    { icon: ScatterChart, title: 'See the descriptor space', go: () => navigate('map'),
      text: 'Every system on any two COMPASS descriptors, coloured by label. Where the classes overlap, the descriptors alone cannot separate them.' },
    { icon: BarChart3, title: 'Check how good the models are', go: () => navigate('benchmark'),
      text: 'Primary comparisons with intervals, weak baselines, calibration, ablations and study-bias controls. Every prediction on the site is out-of-fold (leave-one-element-out).' },
    { icon: Triangle, title: 'Go beyond binaries, with care', go: () => navigate('maps', { v: 'rel' }), warn: true,
      text: 'Ternary sections and 4–6 element scans extrapolated from the binary assessments only (no ternary parameters, no ternary compounds). Start with "How reliable": it scores them against measured alloys and simple rules.' },
    { icon: Database, title: 'Trace every number', go: () => navigate('data'),
      text: 'Each served file with its builder, its independent verifier, its sources and their terms.' },
  ]
  return (
    <section aria-label="Start here">
      <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)] mb-2 px-1"><Search size={13} className="text-[var(--accent)]" /> Start here</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {cards.map(c => { const I = c.icon; return (
          <div key={c.title} role="link" tabIndex={0} onClick={c.go} onKeyDown={ev => { if (ev.key === 'Enter' && ev.target === ev.currentTarget) c.go() }}
            className="card entry p-4 cursor-pointer flex flex-col">
            <div className="flex items-center gap-2 font-semibold text-[14px]">
              <span className="w-7 h-7 rounded-lg chip-grad flex items-center justify-center shrink-0"><I size={15} className="text-[var(--accent)]" /></span>
              {c.title}
              {c.warn && <AlertTriangle size={13} className="text-amber-500" aria-label="read the reliability page first" />}
              <ArrowRight size={14} className="ml-auto arrow text-[var(--faint)]" />
            </div>
            <p className="text-[12px] text-[var(--dim)] leading-relaxed mt-2">{c.text}</p>
            {c.extra}
          </div>
        ) })}
      </div>
    </section>
  )
}

// ---- where the head model and the CALPHAD labels disagree most ----
function Surprises({ pairs, meta }) {
  const { openPair } = useApp()
  const { rows, nScored, nExact } = useMemo(() => {
    const out = []; let nScored = 0, nExact = 0
    pairs.forEach(p => {
      if (!p.prob) return
      nScored++
      if (CLASSES.every(c => p.truth.includes(c) === (p.pred || []).includes(c))) nExact++
      let best = null
      CLASSES.forEach(c => { const y = p.truth.includes(c); const gap = Math.abs((y ? 1 : 0) - p.prob[c]); if (!best || gap > best.gap) best = { c, y, gap, prob: p.prob[c] } })
      out.push({ p, ...best })
    })
    out.sort((a, b) => b.gap - a.gap || a.p.pair.localeCompare(b.p.pair))
    return { rows: out.slice(0, 8), nScored, nExact }
  }, [pairs])
  if (!rows.length) return null
  const model = (meta?.head_model || 'MAGPIE+hull').replace('+', ' + ')
  return (
    <section className="card p-3 sm:p-4 flex flex-col gap-2.5" aria-label="Largest disagreements between model and labels">
      <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><Target size={13} className="text-[var(--accent)]" /> Where the model is most wrong</div>
      <p className="text-[12px] text-[var(--dim)] leading-relaxed max-w-4xl">
        The eight systems with the largest gap between a CALPHAD label and its out-of-fold probability ({model}). Each is either a model failure or a label worth a second look; the system page shows the diagram to judge.
        Over the {nScored} scored systems the stored prediction matches all four labels exactly in {nExact} ({pct(nExact / nScored)}).
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
        {rows.map(r => (
          <button key={r.p.pair} onClick={() => openPair(r.p.pair)} className="stat text-left hover:border-[var(--border-strong)] transition-colors">
            <div className="flex items-center gap-2"><span className="font-semibold text-[13.5px]">{r.p.pair}</span>
              <span className="flex gap-1 flex-wrap">{r.p.truth.map(c => <span key={c} className="w-2 h-2 rounded-full" title={CLASS_LABEL[c]} style={{ background: CLASS_COLOR[c] }} />)}</span>
              <ArrowRight size={12} className="ml-auto text-[var(--faint)]" /></div>
            <div className="text-[11px] text-[var(--dim)] mt-1 leading-snug">
              {r.y ? 'labelled' : 'not labelled'} <span className="text-[var(--text)]">{CLASS_LABEL[r.c].toLowerCase()}</span>, model p = <span className="mono text-[var(--text)]">{r.prob.toFixed(2)}</span>
            </div>
          </button>
        ))}
      </div>
    </section>
  )
}

// entry to the Design group: a live mini materials chart drawn from engmat.json (nothing is typed in here)
function DesignEntry() {
  const { navigate, useLazy } = useApp()
  const data = useLazy('engmat')
  const go = () => navigate('designer')
  return (
    <section aria-label="Design a component" className="card entry p-4 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-4 items-center" style={{ borderTop: '3px solid #f59e0b' }}>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 font-semibold text-[15px]">
          <span className="w-7 h-7 rounded-lg chip-grad flex items-center justify-center shrink-0"><PencilRuler size={15} className="text-[var(--accent)]" /></span>
          Design a component
        </div>
        <p className="text-[12.5px] text-[var(--dim)] leading-relaxed">Pick a tie, beam, panel, shaft, column, pressure vessel or spring, state what must not happen, and rank {data ? data.meta.n : ''} engineering materials by the matching Ashby performance index. Every value carries its basis, source and table reference; a material without the needed property is reported as not assessable.</p>
        <div className="flex flex-wrap gap-2 mt-1">
          <button className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium chip-grad inline-flex items-center gap-1.5" onClick={go}>Open the designer <ArrowRight size={13} className="arrow" /></button>
          <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('ashby')}>Materials chart</button>
          <button className="pill hover:border-[var(--border-strong)]" onClick={() => navigate('cases')}>Case studies</button>
        </div>
        <div className="text-[11px] text-[var(--faint)]">First-pass screening, not design allowables.</div>
      </div>
      <div className="min-w-0 cursor-pointer" onClick={() => navigate('ashby')} title="Open the materials chart">
        {data ? <Suspense fallback={<div className="skeleton" style={{ height: 230 }} />}><EngChart data={data} xKey="rho" yKey="E" height={230} compact /></Suspense>
          : <div className="skeleton" style={{ height: 230 }} role="status" aria-label="Loading the materials chart" />}
      </div>
    </section>
  )
}

export default function Overview({ pairs, elements, dft }) {
  const { meta } = useApp()
  const stats = useElementStats(pairs, dft)
  return (
    <div className="flex flex-col gap-4 fade-up">
      <StartHere pairs={pairs} meta={meta} />
      <DesignEntry />
      <ElementAtlas elements={elements} stats={stats} />
      <Surprises pairs={pairs} meta={meta} />
    </div>
  )
}
