import React, { useEffect, useMemo, useState } from 'react'
import { Grid3x3, ArrowUpRight, RotateCcw, Atom } from 'lucide-react'
import { viridis, textOn, prettyProp, fmt, CLASSES, CLASS_COLOR, CLASS_LABEL,
         sgToStructure, STRUCT_COLOR, STRUCT_ORDER, setLabel } from '../lib/util'
import { useApp, useBenchmark, useUnassessed } from '../lib/app'
import { Ev, PredSet } from './Evidence'
import PairDetail from './PairDetail'
import { ElPriceLine, useElPriceText } from './Cost'

export default function PeriodicTable({ elements, pairs, groups, labels, dft }) {
  const { openPair, route, navigate } = useApp()
  const priceText = useElPriceText()   // approximate price for the cell tooltip (cost.json)
  // the view is its own address: #/table?a=Ti&p=Al (element, partner) and #/table?m=accuracy | heatmap.
  // The partner was `b` before the design brief took that name (toHash drops it); an old link ?a=Ti&b=Al still opens.
  const P = route.params
  const Pp = P.p ?? P.b
  const okMode = m => (['classify', 'heatmap', 'accuracy'].includes(m) ? m : 'classify')
  const okEl = x => (x && elements[x] ? x : null)
  const [mode, setMode] = useState(() => okMode(P.m))   // 'classify' | 'heatmap' | 'accuracy'
  const [prop, setProp] = useState('MAGPIE_MeltingT')
  const [accSet, setAccSet] = useState('MAGPIE+hull')
  const bench = useBenchmark()
  const un = useUnassessed()
  const accMap = bench?.per_element?.[accSet] || {}
  const getUn = (a, b) => un?.pairs?.[`${a}-${b}`] || un?.pairs?.[`${b}-${a}`] || null
  const unKey = (a, b) => un?.pairs?.[`${a}-${b}`] ? `${a}-${b}` : `${b}-${a}`
  const [selA, setSelA] = useState(() => okEl(P.a))
  const [selB, setSelB] = useState(() => (okEl(P.a) ? okEl(Pp) : null))
  useEffect(() => { navigate('table', { m: mode === 'classify' ? '' : mode, a: selA, p: mode === 'classify' ? selB : '' }, true) }, [mode, selA, selB, navigate])
  useEffect(() => {      // a link followed while the table is open
    if (okMode(P.m) !== mode) setMode(okMode(P.m))
    if (okEl(P.a) !== selA) setSelA(okEl(P.a))
    const b = okEl(P.a) ? okEl(Pp) : null
    if (b !== selB && okMode(P.m) === 'classify') setSelB(b)
  }, [P.m, P.a, Pp])
  const [hover, setHover] = useState(null)

  const cells = useMemo(() => Object.values(elements), [elements])

  // pair lookup + per-element partner statistics (partner count, class mix)
  const pairIdx = useMemo(() => {
    const m = {}
    pairs.forEach(p => { m[`${p.A}|${p.B}`] = p; m[`${p.B}|${p.A}`] = p })
    return m
  }, [pairs])
  const getPair = (a, b) => pairIdx[`${a}|${b}`] || null
  const elStats = useMemo(() => {
    const m = {}
    const blank = () => ({ n: 0, mix: { isomorphous: 0, partial: 0, immiscible: 0, intermetallic: 0 }, partners: [], nStable: 0 })
    pairs.forEach(p => {
      for (const [me, other] of [[p.A, p.B], [p.B, p.A]]) {
        const s = m[me] || (m[me] = blank())
        s.n++; s.partners.push(other); s.nStable += dft?.[p.pair]?.n_stable || 0
        p.truth.forEach(t => { if (s.mix[t] != null) s.mix[t]++ })
      }
    })
    Object.values(m).forEach(s => s.partners.sort())
    return m
  }, [pairs, dft])

  // heatmap normalization
  const { min, max } = useMemo(() => {
    let mn = Infinity, mx = -Infinity
    cells.forEach(e => { const v = e[prop]; if (v != null && !isNaN(v)) { mn = Math.min(mn, v); mx = Math.max(mx, v) } })
    return { min: mn, max: mx }
  }, [cells, prop])
  const norm = v => (v == null || isNaN(v) || max === min) ? null : (v - min) / (max - min)

  function clickCell(sym) {
    if (mode !== 'classify') { setSelA(sym); return }
    if (!selA) { setSelA(sym); setSelB(null) }
    else if (sym === selA) { setSelA(null); setSelB(null) }
    else { setSelB(sym) }
  }

  // cell background + label color
  function cellStyle(e) {
    const sym = e.symbol
    if (mode === 'heatmap') {
      const t = norm(e[prop]); return { bg: viridis(t), fg: textOn(t) }
    }
    if (mode === 'accuracy') {
      const v = accMap[sym]; return v == null ? { bg: 'var(--cell)', fg: 'var(--dim)' } : { bg: viridis(v), fg: textOn(v) }
    }
    if (!selA) return { bg: e.has_data ? 'var(--cell-data)' : 'var(--cell)', fg: e.has_data ? 'var(--text)' : 'var(--dim)' }
    if (sym === selA) return { bg: 'var(--accent)', fg: '#04121f', ring: true }
    const pr = getPair(selA, sym)
    if (pr) {
      const labs = CLASSES.filter(c => pr.truth.includes(c))   // ordered iso,partial,immis,inter
      if (labs.length <= 1) return { bg: CLASS_COLOR[labs[0]] || '#39405c', fg: '#0b1020' }
      const n = labs.length
      const stops = labs.map((c, i) => `${CLASS_COLOR[c]} ${(i*100/n).toFixed(1)}% ${((i+1)*100/n).toFixed(1)}%`).join(', ')
      return { bg: `linear-gradient(135deg, ${stops})`, fg: '#0b1020' }
    }
    const u = getUn(selA, sym)
    if (u) {
      // colour only the classes the conformal set holds with certainty; an undecided pair stays neutral (hatched)
      const labs = CLASSES.filter((c, j) => u.MAGh.set[j] === 1)
      const n = labs.length || 1
      const stops = labs.length ? labs.map((c, i) => `${CLASS_COLOR[c]}55 ${(i*100/n).toFixed(1)}% ${((i+1)*100/n).toFixed(1)}%`).join(', ') : 'var(--cell) 0 100%'
      return { bg: `repeating-linear-gradient(45deg, transparent 0 3px, rgba(0,0,0,.18) 3px 4px), linear-gradient(135deg, ${stops})`, fg: 'var(--text)', dashed: true }
    }
    return { bg: 'var(--cell)', fg: 'var(--dim)' }
  }

  const selPair = (selA && selB) ? getPair(selA, selB) : null
  const detailEl = mode !== 'classify' ? ((hover && elements[hover]) || (selA && elements[selA])) : (hover && elements[hover])
  const sideSym = mode === 'classify' ? (selA || hover) : null
  const sideEl = sideSym ? elements[sideSym] : null
  const reset = () => { setSelA(null); setSelB(null) }

  return (
    <div className="flex flex-col gap-4">
      {/* mode + controls */}
      <div className="card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><Grid3x3 size={13} className="text-[var(--accent)]" /> Periodic table · {mode === 'classify' ? 'binary phase behaviour by element' : mode === 'accuracy' ? 'where the models are accurate' : 'element property heatmap'}</div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="seg">
            <button className={mode === 'classify' ? 'on' : ''} onClick={() => { setMode('classify'); reset() }}>Classify by element</button>
            <button className={mode === 'accuracy' ? 'on' : ''} onClick={() => { setMode('accuracy'); reset() }}>Model accuracy</button>
            <button className={mode === 'heatmap' ? 'on' : ''} onClick={() => { setMode('heatmap'); reset() }}>Property heatmap</button>
          </div>
          {mode === 'accuracy' ? (
            <>
              <select className="sel min-w-[200px]" value={accSet} onChange={e => setAccSet(e.target.value)}>
                {Object.keys(bench?.per_element || {}).map(k => <option key={k} value={k}>{setLabel(k)}</option>)}
              </select>
              <span className="text-xs text-[var(--dim)]">macro-F1 of the systems containing each element, leave-one-element-out</span>
              <div className="flex items-center gap-2 ml-auto text-xs text-[var(--dim)] mono"><span>0</span><div className="h-3 w-36 rounded" style={{ background: `linear-gradient(90deg, ${[0,.25,.5,.75,1].map(viridis).join(',')})` }} /><span>1</span></div>
            </>
          ) : mode === 'heatmap' ? (
            <>
              <select className="sel min-w-[min(240px,100%)]" value={prop} onChange={e => setProp(e.target.value)}>
                {Object.entries(groups).map(([g, arr]) => (
                  <optgroup key={g} label={g}>
                    {arr.map(p => <option key={p} value={p}>{prettyProp(p, labels)}</option>)}
                  </optgroup>
                ))}
              </select>
              <div className="flex items-center gap-2 ml-auto text-xs text-[var(--dim)] mono">
                <span>{Number.isFinite(min) ? fmt(min) : '–'}</span>
                <div className="h-3 w-36 rounded" style={{ background: `linear-gradient(90deg, ${[0,.25,.5,.75,1].map(viridis).join(',')})` }} />
                <span>{Number.isFinite(max) ? fmt(max) : '–'}</span>
              </div>
            </>
          ) : (
            <div className="text-sm text-[var(--text)] flex items-center gap-2 flex-wrap">
              {!selA && <>Click an element to colour every other by its <b>binary phase behaviour</b> with it. Hover for its partner statistics.</>}
              {selA && !selB && <>Showing <b className="text-[var(--accent)]">{selA}</b>–X classification — click another element for the <b>{selA}–X phase diagram</b>.</>}
              {selA && selB && <><b className="text-[var(--accent)]">{selA}–{selB}</b> selected.</>}
              {selA && <button className="pill hover:border-[var(--border-strong)]" onClick={reset}><RotateCcw size={11} /> reset</button>}
            </div>
          )}
        </div>
        {mode === 'classify' && (
          <div className="flex flex-wrap gap-3 text-xs text-[var(--text)]">
            {CLASSES.map(c => (
              <span key={c} className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded" style={{ background: CLASS_COLOR[c] }} /> {CLASS_LABEL[c]}
              </span>
            ))}
            <span className="flex items-center gap-1.5 text-[var(--dim)]"><span className="w-3 h-3 rounded bg-[var(--cell)]" /> no data</span>
            <span className="flex items-center gap-1.5 text-[var(--dim)]"><span className="w-3 h-3 rounded" style={{ background: `repeating-linear-gradient(45deg, transparent 0 3px, rgba(0,0,0,.25) 3px 4px), ${CLASS_COLOR.intermetallic}55`, outline: '1px dashed var(--dim)' }} /> hatched = no assessment; model prediction</span>
            <span className="flex items-center gap-1.5 text-[var(--dim)]">
              <span className="w-3 h-3 rounded" style={{ background: `linear-gradient(135deg, ${CLASS_COLOR.partial} 0 50%, ${CLASS_COLOR.intermetallic} 50% 100%)` }} />
              split = coexisting behaviours (e.g. partial + intermetallic)
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-col xl:flex-row gap-4 items-start">
        {/* the table */}
        <div className="flex-1 min-w-0 w-full">
          <div className="grid gap-[4px] overflow-x-auto pb-1" style={{ gridTemplateColumns: 'repeat(18, minmax(34px,1fr))' }}>
            {cells.map(e => {
              const st = cellStyle(e)
              const struct = sgToStructure(e['MAGPIE_SpaceGroupNumber'])
              const symColor = mode === 'classify' && struct ? STRUCT_COLOR[struct] : st.fg
              return (
                <div key={e.symbol} className="elem-cell rounded-md p-1 select-none text-center"
                  style={{ gridColumn: e.col, gridRow: e.row, background: st.bg,
                           outline: st.ring ? '2px solid var(--text)' : st.dashed ? '1px dashed var(--dim)' : 'none', outlineOffset: st.dashed ? -1 : 0 }}
                  role="button" tabIndex={0} aria-pressed={e.symbol === selA || e.symbol === selB}
                  aria-label={`${e.name || e.symbol}${mode === 'classify' && selA && getPair(selA, e.symbol) ? `, ${selA}-${e.symbol}: ${getPair(selA, e.symbol).truth.join(', ')}` : ''}`}
                  onKeyDown={ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); clickCell(e.symbol) } }}
                  onFocus={() => setHover(e.symbol)} onBlur={() => setHover(null)}
                  onMouseEnter={() => setHover(e.symbol)} onMouseLeave={() => setHover(null)}
                  onClick={() => clickCell(e.symbol)}
                  title={`${e.symbol}${struct ? ' · ' + struct : ''}${mode === 'classify' && selA && getPair(selA, e.symbol) ? ` · ${selA}-${e.symbol}: ${getPair(selA, e.symbol).truth.join(', ') || '—'}` : ''}${priceText(e.symbol) ? ` · ${priceText(e.symbol)}` : ''}`}>
                  <div className="text-[8px] leading-none" style={{ color: st.fg, opacity: .8 }}>{e.Z ?? ''}</div>
                  <div className="font-semibold text-[12px] leading-tight"
                       style={{ color: symColor, textShadow: '0 0 2px rgba(0,0,0,.85), 0 1px 1px rgba(0,0,0,.6)' }}>{e.symbol}</div>
                  {mode === 'heatmap' && <div className="text-[7px] leading-none mono" style={{ color: st.fg }}>{fmt(e[prop])}</div>}
                  {mode === 'accuracy' && accMap[e.symbol] != null && <div className="text-[7px] leading-none mono" style={{ color: st.fg }}>{accMap[e.symbol].toFixed(2)}</div>}
                </div>
              )
            })}
            {/* f-block spacer label */}
            <div style={{ gridColumn: 3, gridRow: 6 }} className="rounded-md flex items-center justify-center text-[8px] text-[var(--faint)]">57–71</div>
            <div style={{ gridColumn: 3, gridRow: 7 }} className="rounded-md flex items-center justify-center text-[8px] text-[var(--faint)]">89–103</div>
          </div>
          {/* structure legend (symbol text colour) */}
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--dim)] mt-2">
            <span className="uppercase tracking-wide">Symbol colour (classify mode) = ground-state structure:</span>
            {STRUCT_ORDER.map(s => (
              <span key={s} className="font-semibold" style={{ color: STRUCT_COLOR[s], textShadow: '0 0 2px rgba(0,0,0,.7)' }}>{s}</span>
            ))}
          </div>
        </div>

        {/* side card */}
        {mode === 'classify' && (
          <div className="card glow p-4 w-full xl:w-[300px] shrink-0 min-h-[160px]">
            {sideEl ? <ElementStats e={sideEl} stats={elStats[sideEl.symbol]} selected={!!selA} selB={selB} onPick={sym => { if (selA) setSelB(sym) }} />
              : <div className="text-[var(--dim)] text-sm flex items-start gap-2"><Atom size={16} className="shrink-0 mt-0.5 opacity-60" /> Hover an element to see how many labelled binaries it appears in and their class mix.</div>}
          </div>
        )}
        {mode !== 'classify' && (
          <div className="card glow p-4 w-full xl:w-[300px] shrink-0">
            {detailEl ? <ElementCard e={detailEl} labels={labels} acc={mode === 'accuracy' ? bench?.per_element : null} n={elStats[detailEl.symbol]?.n} /> :
              <div className="text-[var(--dim)] text-sm">Hover or click an element for its COMPASS inputs and properties{mode === 'heatmap' ? <>; the table is coloured by <b>{prettyProp(prop, labels)}</b></> : <>; the table is coloured by the {setLabel(accSet)} macro-F1</>}.</div>}
          </div>
        )}
      </div>

      {/* detail area */}
      {mode === 'classify' && selPair && (
        <div className="mt-1 flex flex-col gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-lg font-extrabold tracking-tight">{selPair.A}–{selPair.B}</h3>
            <button onClick={() => openPair(selPair.pair)} className="pill hover:border-[var(--border-strong)]" style={{ color: 'var(--accent)' }}>Open full page <ArrowUpRight size={12} /></button>
          </div>
          <PairDetail pair={selPair} allPairs={pairs} dft={dft} />
        </div>
      )}
      {mode === 'classify' && selA && selB && !selPair && (getUn(selA, selB)
        ? <UnassessedCard pairKey={unKey(selA, selB)} u={getUn(selA, selB)} meta={un.meta} />
        : <div className="card p-4 text-[var(--dim)] text-sm">No CALPHAD assessment and no prediction for <b>{selA}–{selB}</b>.</div>)}
      {mode === 'classify' && selA && !selB && (
        <div className="card p-4 text-[var(--dim)] text-sm">
          Solid cells are elements with a CALPHAD-assessed <b>{selA}</b>–X system, coloured by its labels. Hatched cells have no assessment: their colour shows the classes that are in the conformal set of the model (MAGPIE + hull) with certainty, and a hatched cell with no colour is undecided; click one for the full set. Grey = neither.
        </div>
      )}
    </div>
  )
}

function ElementStats({ e, stats, selected, selB, onPick }) {
  const s = stats || { n: 0, mix: { isomorphous: 0, partial: 0, immiscible: 0, intermetallic: 0 }, partners: [], nStable: 0 }
  const tot = CLASSES.reduce((a, c) => a + s.mix[c], 0) || 1
  return (
    <div className="fade-up">
      <div className="flex items-baseline gap-2 mb-1">
        <span className="text-3xl font-extrabold">{e.symbol}</span>
        <span className="text-[var(--dim)] text-sm">{e.name || ''} · Z=<span className="mono">{e.Z ?? '–'}</span></span>
      </div>
      <div className="flex gap-3 mt-2">
        <div className="stat flex-1 py-2"><div className="v mono">{s.n}</div><div className="k">labelled partners</div></div>
        <div className="stat flex-1 py-2"><div className="v mono">{s.nStable}</div><div className="k">DFT-stable compounds</div></div>
      </div>
      <ElPriceLine s={e.symbol} className="mt-2" />
      {s.n > 0 ? (
        <>
          <div className="k text-[11px] text-[var(--dim)] mt-3 mb-1">class mix of its systems (multi-label)</div>
          <div className="flex h-2.5 rounded-full overflow-hidden bg-[var(--cell)]">
            {CLASSES.map(c => s.mix[c] > 0 && <span key={c} title={`${CLASS_LABEL[c]}: ${s.mix[c]}`} style={{ width: `${s.mix[c] / tot * 100}%`, background: CLASS_COLOR[c] }} />)}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 mt-1.5 text-[10.5px]">
            {CLASSES.map(c => <span key={c} style={{ color: CLASS_COLOR[c] }}>● {CLASS_LABEL[c]} <span className="mono">{s.mix[c]}</span></span>)}
          </div>
          <div className="k text-[11px] text-[var(--dim)] mt-3 mb-1">{selected ? 'partners — click to open the pair' : 'partners'}</div>
          <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
            {s.partners.map(p => (
              <button key={p} onClick={() => onPick(p)} disabled={!selected}
                className="badge mono hover:border-[var(--accent)]"
                style={{ background: p === selB ? 'var(--accent)' : 'var(--panel2)', color: p === selB ? '#0b1020' : 'var(--text)', border: '1px solid var(--border)', cursor: selected ? 'pointer' : 'default' }}>{p}</button>
            ))}
          </div>
        </>
      ) : (
        <div className="text-[var(--dim)] text-xs mt-3">{e.has_data ? 'No labelled binaries.' : 'Outside the 69-element set.'}</div>
      )}
    </div>
  )
}

function ElementCard({ e, labels, acc, n }) {
  const c = e.compass
  const rows = [
    ['Melting T (K)', e['MAGPIE_MeltingT']], ['Covalent radius (pm)', e['MAGPIE_CovalentRadius']],
    ['Mendeleev number', e['MAGPIE_MendeleevNumber']], ['GS volume (Å³/atom)', e['MAGPIE_GSvolume_pa']],
    ['1st ionization (eV)', e['JARVIS_first_ion_en']], ['Thermal cond. (W/mK)', e['JARVIS_therm_cond']],
  ]
  return (
    <div className="fade-up">
      <div className="flex items-baseline gap-2 mb-2">
        <span className="text-3xl font-extrabold">{e.symbol}</span>
        <span className="text-[var(--dim)] text-sm">{e.name || ''} · Z=<span className="mono">{e.Z ?? '–'}</span></span>
        {!c && <span className="ml-auto text-[10px]" style={{ color: '#d97706' }}>outside the 69 elements</span>}
      </div>
      {acc && (
        <div className="grid grid-cols-2 gap-1.5 mb-3">
          {Object.entries(acc).map(([s, m]) => <div key={s} className="stat py-1.5"><div className="v mono text-[16px]">{m[e.symbol] != null ? m[e.symbol].toFixed(3) : '–'}</div><div className="k">{setLabel(s)}</div></div>)}
          {n != null && <div className="col-span-2 text-[10.5px] text-[var(--dim)]">macro-F1 over the {n} labelled systems that contain {e.symbol}</div>}
        </div>
      )}
      {c && (
        <>
          <div className="text-[11px] text-[var(--dim)] mb-1">COMPASS inputs (v9c)</div>
          <table className="tbl mb-2"><tbody>
            <tr><td className="text-[var(--dim)]">dominant orbital</td><td className="num">{c.dom} · {c.eps_dom} eV</td></tr>
            <tr><td className="text-[var(--dim)]">valence (s, p, d, f)</td><td className="num">{c.valence.join(', ')}</td></tr>
            <tr><td className="text-[var(--dim)]">Wigner–Seitz r₀ (Å)</td><td className="num">{c.r0}</td></tr>
            <tr><td className="text-[var(--dim)]">Harrison r_d (Å)</td><td className="num">{c.r_d ?? '–'}</td></tr>
            <tr><td className="text-[var(--dim)]">Allred–Rochow χ</td><td className="num">{c.EN}</td></tr>
            <tr><td className="text-[var(--dim)]">group (D13)</td><td className="num">{c.group ?? '–'}</td></tr>
            <tr><td className="text-[var(--dim)]">vacuum level V_vac (eV)</td><td className="num">{c.Vvac ?? '–'}</td></tr>
          </tbody></table>
          <div className="text-[11px] text-[var(--dim)] mb-1">aligned valence levels (eV, occupation)</div>
          <div className="flex flex-wrap gap-1 mb-3">{Object.entries(c.levels).map(([k, [o, x]]) => <span key={k} className="badge mono" style={{ background: k === c.dom ? 'var(--accent)' : 'var(--panel2)', color: k === c.dom ? '#04121f' : 'var(--text)' }}>{k}<sup>{o}</sup> {x ?? '–'}</span>)}</div>
        </>
      )}
      <table className="tbl"><tbody>
        {rows.map(([k, v]) => <tr key={k}><td className="text-[var(--dim)]">{k}</td><td className="num">{fmt(v)}</td></tr>)}
      </tbody></table>
    </div>
  )
}

function UnassessedCard({ pairKey, u, meta }) {
  const TXT = { 0: 'no', 1: 'yes', 2: 'yes or no', 3: 'empty' }
  return (
    <div className="card glow p-4 fade-up" data-testid="unassessed-card" data-pair={pairKey}>
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <h3 className="text-lg font-extrabold tracking-tight">{pairKey}</h3>
        <span className="badge" style={{ background: 'var(--panel3)', color: 'var(--dim)' }}>no CALPHAD assessment</span>
        <PredSet set={u.MAGh.set} alpha={meta.alpha} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="un-models">
        {[['MAGh', 'MAGPIE + hull'], ['C9h', 'COMPASS-9 + hull']].map(([m, name]) => (
          <div key={m}>
            <div className="text-[11px] text-[var(--dim)] mb-1.5">{name} · out-of-fold macro-F1 <span data-testid={`un-f1-${m}`}>{meta.oof_macro[m]?.toFixed(3)}</span></div>
            {CLASSES.map((c, j) => (
              <div key={c} className="flex items-center gap-2 mb-1.5">
                <span className="w-28 text-[11px] font-medium" style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</span>
                <div className="flex-1 h-2 rounded-full bg-[var(--panel2)] overflow-hidden relative">
                  <div className="h-full rounded-full" style={{ width: `${(u[m].p[j] * 100).toFixed(0)}%`, background: CLASS_COLOR[c] }} />
                  <div className="absolute top-0 bottom-0 w-px bg-[var(--faint)]" style={{ left: '50%' }} />
                </div>
                <span className="w-9 text-right text-xs font-mono" data-p={`${m}-${c}`}>{u[m].p[j].toFixed(2)}</span>
                <span className={`w-16 text-right text-[10.5px] mono ${u[m].set[j] === 2 ? 'text-amber-500' : 'text-[var(--dim)]'}`}>{TXT[u[m].set[j]]}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="text-[10.5px] text-[var(--dim)] mt-2 leading-relaxed">
        Trained on all {meta.n_train} labelled systems ({meta.seeds} seeds; hull features without the bulk modulus, as for the unassessed predictions in the paper). Right column: Mondrian conformal set at α = {meta.alpha}. These systems have no CALPHAD assessment, so nothing here has been checked against a phase diagram.
      </div>
    </div>
  )
}
