import React, { useEffect, useMemo, useState } from 'react'
import { Radar } from 'react-chartjs-2'
import {
  Chart as ChartJS, RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend,
} from 'chart.js'
import {
  AlertTriangle, Layers, Sparkles, Database, Table2, Radar as RadarIcon,
  ArrowUpRight, CheckCircle2, XCircle, Info, History, Sigma, ShieldCheck, Image as ImageIcon, MousePointer2,
} from 'lucide-react'
import { CLASSES, CLASS_COLOR, CLASS_LABEL, dominantClass, SET_LABEL, conformalSet } from '../lib/util'
import { useApp, useChartTheme, usePredictions, useAttribution } from '../lib/app'
import { nearestSystems } from '../lib/metrics'
import PhaseDiagram from './PhaseDiagram'
import SolubilityPanel from './SolubilityPanel'
import WindowCard from './WindowCard'
import { Ev, PredSet } from './Evidence'
import ExptPanel from './ExptPanel'
ChartJS.register(RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend)

const C9 = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D13']
const LEGACY = ['D9', 'D10', 'D11', 'D12']
const DL = [...C9, ...LEGACY]

// descriptor glossary (definitions as in the paper, Table I)
export const DESC_INFO = {
  D1: 'Dominant-level offset |ε_A − ε_B| (vacuum-aligned PBE centroids, priority d > p > s).',
  D2: 'Occupation-weighted offset over all occupied valence levels.',
  D3: 'Mean dominant-orbital energy.',
  D4: 'Cosine of the valence-occupation vectors (acts mainly as a block indicator).',
  D5: 'Harrison σ coupling |H_AB| for the channel set by the two dominant orbitals.',
  D6: 'Two-level coupling energy n_b|H|²/√(D1² + 4|H|²), n_b = 1/2.',
  D7: 'Size mismatch |r0A − r0B|/(r0A + r0B), Wigner–Seitz radii.',
  D8: 'Allred–Rochow electronegativity difference.',
  D9: 'Legacy per-element LOBSTER bonding (|ICOHP|), not part of COMPASS-9.',
  D10: 'Legacy per-element LOBSTER bonding (|ICOHP| difference), not part of COMPASS-9.',
  D11: 'Legacy per-element LOBSTER bond index (ICOBI), not part of COMPASS-9.',
  D12: 'Legacy per-element LOBSTER bond index (ICOBI difference), not part of COMPASS-9.',
  D13: 'Periodic-group distance |G_A − G_B| (f block in group 3).',
}
export const DESC_SHORT = {
  D1: 'level offset', D2: 'weighted offset', D3: 'mean level', D4: 'valence cosine',
  D5: 'Harrison coupling', D6: 'two-level energy', D7: 'size mismatch', D8: 'EN difference',
  D9: 'legacy ICOHP', D10: 'legacy ICOHP Δ', D11: 'legacy ICOBI', D12: 'legacy ICOBI Δ', D13: 'group distance',
}
const alpha = (hex, a) => hex + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x))
const VARIANT_LABEL = {
  'v1.0': 'v1.0 · manual reading, preliminary', 'v1.1': 'v1.1 · manual, corrected', 'v2.0': 'v2.0 · algorithmic, previous version',
  thr1: 'v2.1 · 1 at.% threshold', thr5: 'v2.1 · 5 at.% threshold', thr10: 'v2.1 · 10 at.% threshold', halfTm: 'v2.1 · immiscible read at T_m/2',
}
export default function PairDetail({ pair, allPairs, dft }) {
  const { theme, openPair } = useApp()
  const ct = useChartTheme()
  const attr = useAttribution()
  const preds = usePredictions()
  const [invert, setInvert] = useState(theme !== 'light')
  const [diagView, setDiagView] = useState('live')
  const [descView, setDescView] = useState('radar')
  useEffect(() => { setInvert(theme !== 'light') }, [theme])
  const d = dft?.[pair.pair]
  const hasDesc = pair.D?.D1 != null
  const learn = pair.in_learning !== false
  const changed = pair.labels_alt?.['v1.0'] && !sameSet(pair.labels_alt['v1.0'], pair.truth)
  const algo = !pair.label_source || pair.label_source === 'algorithmic'

  // ranges + percentiles of every descriptor across the systems that have it
  const stats = useMemo(() => {
    const r = {}
    DL.forEach(k => {
      const v = allPairs.map(p => p.D?.[k]).filter(x => x != null).sort((a, b) => a - b)
      r[k] = { min: v[0], max: v[v.length - 1], sorted: v }
    })
    return r
  }, [allPairs])
  const ranges = useMemo(() => Object.fromEntries(DL.map(k => [k, [stats[k].min, stats[k].max]])), [stats])
  const pct = k => {
    const v = pair.D?.[k]; const s = stats[k].sorted
    if (v == null || !s.length) return null
    let lo = 0, hi = s.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (s[m] <= v) lo = m + 1; else hi = m }
    return (lo / s.length) * 100
  }
  const norm = k => { const v = pair.D?.[k], [mn, mx] = ranges[k]; return (v == null || mx === mn) ? 0 : (v - mn) / (mx - mn) }

  const radar = useMemo(() => ({
    labels: C9,
    datasets: [{
      data: C9.map(k => (pct(k) ?? 0) / 100),
      backgroundColor: alpha(ct.accent, 0.2), borderColor: ct.accent,
      pointBackgroundColor: ct.accent, pointBorderColor: ct.panel, borderWidth: 2, pointRadius: 3,
    }],
  }), [pair, ranges, ct]) // eslint-disable-line react-hooks/exhaustive-deps
  const radarOpts = useMemo(() => ({
    responsive: true, maintainAspectRatio: true,
    scales: { r: { min: 0, max: 1, grid: { color: ct.grid }, angleLines: { color: ct.grid },
      pointLabels: { color: ct.dim, font: { size: 11, family: ct.font } }, ticks: { display: false } } },
    plugins: { legend: { display: false }, tooltip: {
      backgroundColor: ct.panel, titleColor: ct.ink, bodyColor: ct.ink, borderColor: ct.grid, borderWidth: 1,
      callbacks: { label: c => { const k = C9[c.dataIndex]; const v = pair.D?.[k]; return ` ${k} = ${v?.toFixed?.(3) ?? v} · ${pct(k)?.toFixed(0)}th pct` } },
    } },
  }), [ct, pair]) // eslint-disable-line react-hooks/exhaustive-deps

  // stored out-of-fold probabilities for this system across every run
  const runs = useMemo(() => {
    const rec = preds?.pairs?.[pair.pair]
    if (!rec || !preds?.sets) return null
    const rows = preds.sets.map((s, i) => {
      const p = rec[i]; const ok = p && p.every(v => v != null)
      const predicted = ok ? CLASSES.filter((c, j) => p[j] >= 0.5) : []
      return { key: s, p: ok ? p : null, predicted, exact: ok ? sameSet(predicted, pair.truth) : null }
    })
    const valid = rows.filter(r => r.p)
    return { rows, nExact: valid.filter(r => r.exact).length, nValid: valid.length }
  }, [preds, pair])

  const similar = useMemo(() => nearestSystems(allPairs, pair, C9, 6), [allPairs, pair])

  return (
    <div className="flex flex-col gap-4">
      {!learn && (
        <Banner color="#64748b" icon={Info}>
          <b>Not in the learning set.</b> Am systems are labelled but excluded from every model in the paper (963 systems are learned),
          so no prediction or attribution is shown for {pair.pair}.
        </Banner>
      )}
      {changed && (
        <Banner color="#f59e0b" icon={History}>
          <b>Label changed in the revision.</b> The preliminary manual reading (v1.0) was{' '}
          {pair.labels_alt['v1.0'].length ? pair.labels_alt['v1.0'].map(c => <Chip key={c} c={c} small />) : <i>none</i>};
          the label used now ({algo ? 'v2.1, read from the equilibrium grid below' : pair.label_source}) is {pair.truth.map(c => <Chip key={c} c={c} small solid />)}.
        </Banner>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* phase diagram */}
        <div className="card glow p-4">
          <div className="flex items-center justify-between mb-2 gap-2">
            <h3 className="text-[11px] uppercase tracking-wider text-[var(--dim)] font-semibold">{pair.A}–{pair.B} phase diagram</h3>
            <div className="seg">
              <button className={diagView === 'live' ? 'on' : ''} onClick={() => setDiagView('live')} title="Interactive, from the equilibrium grid"><MousePointer2 size={12} /></button>
              <button className={diagView === 'img' ? 'on' : ''} onClick={() => setDiagView('img')} title="Static image"><ImageIcon size={12} /></button>
            </div>
          </div>
          {diagView === 'live' ? <PhaseDiagram pair={pair.pair} A={pair.A} B={pair.B} img={pair.phase_img} /> : (
            <>
              <div className="flex justify-end mb-1"><div className="seg">
                <button className={invert ? 'on' : ''} onClick={() => setInvert(true)}>dark</button>
                <button className={!invert ? 'on' : ''} onClick={() => setInvert(false)}>original</button>
              </div></div>
              <div className="rounded-xl overflow-hidden border border-[var(--border)]" style={{ background: invert ? '#0b1020' : '#fff' }}>
                <img src={`./phase/${pair.phase_img}`} alt={`${pair.A}-${pair.B} phase diagram`} loading="lazy" className="w-full object-contain"
                  style={invert ? { filter: 'invert(1) hue-rotate(180deg)', mixBlendMode: 'screen' } : {}} />
              </div>
            </>
          )}
          <div className="text-[10px] text-[var(--dim)] mt-1.5 leading-relaxed">
            {algo ? 'pycalphad equilibrium grid of' : 'From'} the CALPHAD assessment{pair.tdb ? <> <span className="mono">{pair.tdb}</span></> : ''}{pair.year ? ` (${pair.year})` : ''}; {algo ? 'the labels are extracted algorithmically from this grid.' : `the label is the corrected manual reading (${pair.label_source}).`}
          </div>
        </div>

        {/* phase behaviour */}
        <div className="card glow p-4">
          <h3 className="text-[11px] uppercase tracking-wider text-[var(--dim)] font-semibold mb-3">Phase behaviour</h3>
          <div data-testid="pair-classes" data-classes={pair.truth.map(c => CLASS_LABEL[c]).join(' + ')}>
          <Block title={algo ? 'CALPHAD label(s) · v2.1 (2 at.% solubility threshold, immiscible read at 298 K, or at the highest fully solid isotherm below it)' : `CALPHAD label(s) · ${pair.label_source}`}>
            {pair.truth.length ? pair.truth.map(c => <Chip key={c} c={c} solid />) : <Dash />}
          </Block>
          </div>
          {learn && pair.prob ? (
            <>
              <Block title="Out-of-fold prediction · XGBoost on MAGPIE + hull (leave-one-element-out, p ≥ 0.5)">
                {pair.pred.length ? pair.pred.map(c => <Chip key={c} c={c} />) : <span className="text-[var(--dim)] text-sm">none above threshold</span>}
                <PredSet set={pair.conformal} oof note="The α switch below shows the set at other levels." />
                {sameSet(pair.pred, pair.truth)
                  ? <span className="badge" style={{ background: alpha('#22c55e', 0.15), color: '#22c55e' }}><CheckCircle2 size={11} /> exact match</span>
                  : <span className="badge" style={{ background: alpha('#f59e0b', 0.15), color: '#f59e0b' }}><XCircle size={11} /> differs from label</span>}
              </Block>
              <div className="text-[11px] text-[var(--dim)] mb-1.5 mt-3">Per-class probability</div>
              {CLASSES.map(c => (
                <div key={c} className="flex items-center gap-2 mb-1.5">
                  <span className="w-28 text-[11px] font-medium" style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</span>
                  <div className="flex-1 h-2 rounded-full bg-[var(--panel2)] overflow-hidden relative">
                    <div className="h-full rounded-full" style={{ width: `${(pair.prob[c] * 100).toFixed(0)}%`, background: CLASS_COLOR[c], transition: 'width .3s ease' }} />
                    <div className="absolute top-0 bottom-0 w-px bg-[var(--faint)]" style={{ left: '50%' }} title="0.5 operating point" />
                  </div>
                  <span className="w-10 text-right text-xs font-mono">{pair.prob[c].toFixed(2)}</span>
                </div>
              ))}
              <ConformalBlock pair={pair} preds={preds} />
            </>
          ) : <div className="text-[12px] text-[var(--dim)] mt-2">No model output for this system.</div>}
        </div>

        {/* descriptors */}
        <div className="card glow p-4">
          <div className="flex items-center justify-between mb-1 gap-2">
            <h3 className="text-[11px] uppercase tracking-wider text-[var(--dim)] font-semibold">COMPASS-9 descriptors</h3>
            <div className="seg">
              <button className={descView === 'radar' ? 'on' : ''} onClick={() => setDescView('radar')} title="Radar"><RadarIcon size={13} /></button>
              <button className={descView === 'table' ? 'on' : ''} onClick={() => setDescView('table')} title="Percentile table"><Table2 size={13} /></button>
            </div>
          </div>
          <div className="text-[10px] text-[var(--dim)] mb-2">
            radius = percentile among the {stats.D1.sorted.length} learned systems{pair.dom ? <> · dominant orbitals <span className="mono">{pair.dom[0]}</span>/<span className="mono">{pair.dom[1]}</span>, channel <span className="mono">{pair.channel}</span></> : ''}
          </div>
          {!hasDesc ? (
            <div className="text-xs text-[var(--dim)] py-8 text-center leading-relaxed">No COMPASS-9 descriptors: Am is outside the learning set.</div>
          ) : descView === 'radar' ? (
            <Radar data={radar} options={radarOpts} />
          ) : (
            <div className="overflow-y-auto max-h-[360px] rounded-lg border border-[var(--border)]">
              <table className="tbl">
                <thead><tr><th>D</th><th>value</th><th style={{ textAlign: 'left' }}>percentile</th></tr></thead>
                <tbody>
                  {DL.map(k => {
                    const v = pair.D?.[k]; const q = pct(k)
                    return (
                      <tr key={k} className={C9.includes(k) ? '' : 'opacity-60'} title={DESC_INFO[k]}>
                        <td><span className="font-semibold">{k}</span> <span className="text-[var(--dim)] text-[10.5px]">{DESC_SHORT[k]}</span></td>
                        <td className="num">{v == null ? '—' : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(3)}</td>
                        <td style={{ textAlign: 'left', minWidth: 110 }}>
                          {q == null ? '—' : (
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 rounded-full bg-[var(--panel2)] relative">
                                <div className="absolute -top-[2.5px] w-2 h-2 rounded-full" style={{ left: `calc(${q.toFixed(0)}% - 4px)`, background: C9.includes(k) ? ct.accent : ct.accent2 }} />
                              </div>
                              <span className="num text-[10.5px] w-8 text-right">{q.toFixed(0)}</span>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="text-[10px] text-[var(--dim)] px-2 py-1.5">D9–D12 (dimmed) are legacy per-element LOBSTER quantities, not part of COMPASS-9.</div>
            </div>
          )}
        </div>
      </div>

      {learn && <RunsPanel runs={runs} preds={preds} pair={pair} />}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-3">{learn ? <AttributionPanel pair={pair} attr={attr} /> : <ProvenancePanel pair={pair} />}</div>
        <div className="xl:col-span-2"><SimilarPanel pair={pair} similar={similar} openPair={openPair} /></div>
      </div>
      {learn && <ProvenancePanel pair={pair} />}

      <SolubilityPanel pair={pair} />
      <WindowCard pair={pair} />
      <ExptPanel pair={pair} />
      {d && <DftPanel pair={pair} d={d} />}
    </div>
  )
}

const Banner = ({ color, icon: Icon, children }) => (
  <div className="card p-3.5 fadein flex gap-3 items-start" style={{ borderColor: alpha(color, 0.55), background: alpha(color, 0.08) }}>
    <Icon size={18} className="shrink-0 mt-0.5" style={{ color }} />
    <div className="text-sm leading-relaxed">{children}</div>
  </div>
)

// ---- conformal prediction set (Mondrian split-conformal, quantiles from the 963 out-of-fold rows) ----
function ConformalBlock({ pair, preds }) {
  const [a, setA] = useState('0.1')
  if (!preds?.conformal) return null
  const si = preds.sets.indexOf('MAGPIE+hull'); const p = preds.pairs[pair.pair]?.[si]
  const q = preds.conformal['MAGPIE+hull']?.[a]
  const s = conformalSet(p, q)
  if (!s) return null
  const TXT = { 0: 'no', 1: 'yes', 2: 'yes or no', 3: 'empty' }
  return (
    <div className="mt-4 pt-3 border-t border-[var(--border)]">
      <div className="flex items-center gap-2 mb-1.5">
        <ShieldCheck size={13} className="text-[var(--accent)]" />
        <span className="text-[11px] text-[var(--dim)]">Conformal set, miscoverage α</span>
        <div className="seg ml-auto">{Object.keys(preds.conformal['MAGPIE+hull']).map(k => <button key={k} className={a === k ? 'on' : ''} onClick={() => setA(k)}>{k}</button>)}</div>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {CLASSES.map((c, j) => (
          <div key={c} className="flex items-center justify-between rounded-md px-2 py-1 text-[11px]" style={{ background: s[j] === 1 ? alpha(CLASS_COLOR[c], 0.18) : s[j] === 2 ? 'var(--panel3)' : 'var(--panel2)' }}>
            <span style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</span>
            <span className={`mono ${s[j] === 2 ? 'text-amber-500' : ''}`}>{TXT[s[j]]}</span>
          </div>
        ))}
      </div>
      <div className="text-[10px] text-[var(--dim)] mt-1.5 leading-relaxed">Per class, the set contains every answer whose non-conformity is within the (1 − α) quantile of the out-of-fold systems with that answer; "yes or no" marks a class the model cannot decide at this α.</div>
    </div>
  )
}

// ---- out-of-fold probability across the ten stored feature-set runs ----
function RunsPanel({ runs, preds, pair }) {
  if (!preds) return <div className="skeleton h-40" />
  if (!runs) return null
  return (
    <div className="card glow p-4 fadein">
      <div className="flex items-center gap-2 mb-1 flex-wrap">
        <Layers size={15} className="text-[var(--accent)]" />
        <h3 className="text-[11px] uppercase tracking-wider text-[var(--dim)] font-semibold">Out-of-fold probability across the stored runs</h3>
        <span className="ml-auto text-[11px] text-[var(--dim)]"><b className="text-[var(--text)]">{runs.nExact}</b> of {runs.nValid} feature sets reproduce the label set exactly</span>
      </div>
      <p className="text-[11px] text-[var(--dim)] mb-3 leading-relaxed">{preds.meta.protocol} Cells show p(class); bold cells are above 0.5; outlined cells are the labelled classes.</p>
      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table className="tbl">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>Feature set (XGBoost)</th>
              {CLASSES.map(c => <th key={c} style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</th>)}
              <th style={{ textAlign: 'left' }}>Predicted (p ≥ 0.5)</th><th>Exact</th>
            </tr>
          </thead>
          <tbody>
            {runs.rows.map(r => (
              <tr key={r.key} className={/hull/.test(r.key) ? '' : ''}>
                <td style={{ textAlign: 'left' }} className="whitespace-nowrap">{SET_LABEL[r.key] || r.key}{r.key === 'MAGPIE+hull' && <span className="ml-1.5 text-[9.5px] text-[var(--accent)]">shown above</span>}</td>
                {CLASSES.map((c, j) => {
                  const p = r.p?.[j]; const truth = pair.truth.includes(c)
                  return (
                    <td key={c} className="num">
                      {p == null ? '—' : (
                        <span className="inline-block min-w-[52px] px-1.5 py-0.5 rounded-md"
                          style={{ background: alpha(CLASS_COLOR[c], 0.08 + 0.55 * p), color: p >= 0.5 ? '#0b1020' : 'inherit', fontWeight: p >= 0.5 ? 700 : 400,
                            outline: truth ? `1.5px solid ${CLASS_COLOR[c]}` : 'none', outlineOffset: -1 }}>
                          {p.toFixed(3)}
                        </span>
                      )}
                    </td>
                  )
                })}
                <td style={{ textAlign: 'left' }}>
                  <span className="flex flex-wrap gap-1">{r.p == null ? <span className="text-[var(--dim)] text-[10.5px]">no Miedema parameters</span> : r.predicted.length ? r.predicted.map(c => <Chip key={c} c={c} small />) : <span className="text-[var(--dim)] text-[10.5px]">none</span>}</span>
                </td>
                <td>{r.exact == null ? '—' : r.exact ? <CheckCircle2 size={15} className="inline" style={{ color: '#22c55e' }} /> : <XCircle size={15} className="inline" style={{ color: '#f59e0b' }} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-[10px] text-[var(--dim)] mt-2 flex items-center gap-1.5 flex-wrap">
        <Info size={11} /> Stored out-of-fold values of the paper's runs ({preds.meta.date}); nothing is retrained in the browser.
      </div>
    </div>
  )
}

// ---- per-system TreeSHAP of the COMPASS-9 model (out-of-fold) ----
function AttributionPanel({ pair, attr }) {
  const [cls, setCls] = useState(() => dominantClass(pair.truth) || 'intermetallic')
  useEffect(() => { setCls(dominantClass(pair.truth) || 'intermetallic') }, [pair.pair]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!attr) return <div className="skeleton h-56" />
  const sv = attr.pairs?.[pair.pair]
  if (!sv) return null
  const ci = CLASSES.indexOf(cls)
  const vals = attr.features.map((f, i) => ({ f, v: sv[ci][i], x: pair.D?.[f] })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))
  const mx = Math.max(...vals.map(v => Math.abs(v.v)), 1e-9)
  const tot = vals.reduce((a, v) => a + v.v, 0)
  const glob = attr.grouped?.[cls] || {}
  return (
    <div className="card glow p-4 fadein h-full">
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <Sigma size={15} className="text-[var(--accent2)]" />
        <h3 className="text-[11px] uppercase tracking-wider text-[var(--dim)] font-semibold">Attribution · COMPASS-9 model</h3>
        <div className="seg ml-auto">{CLASSES.map(c => <button key={c} className={cls === c ? 'on' : ''} style={cls === c ? { color: CLASS_COLOR[c] } : {}} onClick={() => setCls(c)}>{CLASS_LABEL[c].split(' ')[0]}</button>)}</div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <div className="md:col-span-3">
          <div className="text-[11px] text-[var(--dim)] mb-1.5">Contribution of each descriptor to the log-odds of <b style={{ color: CLASS_COLOR[cls] }}>{CLASS_LABEL[cls].toLowerCase()}</b> for {pair.pair} (sum {tot >= 0 ? '+' : '−'}{Math.abs(tot).toFixed(2)})</div>
          {vals.map(({ f, v, x }) => (
            <div key={f} className="flex items-center gap-2 mb-1 text-[11px]" title={DESC_INFO[f]}>
              <span className="w-[92px] truncate"><b>{f}</b> <span className="text-[var(--dim)]">{DESC_SHORT[f]}</span></span>
              <div className="flex-1 h-3 relative">
                <div className="absolute top-0 bottom-0 w-px bg-[var(--faint)]" style={{ left: '50%' }} />
                <div className="absolute top-0.5 bottom-0.5 rounded-sm" style={{
                  left: v >= 0 ? '50%' : `${50 - Math.abs(v) / mx * 50}%`, width: `${Math.abs(v) / mx * 50}%`,
                  background: v >= 0 ? CLASS_COLOR[cls] : 'var(--faint)' }} />
              </div>
              <span className="mono w-12 text-right">{v >= 0 ? '+' : '−'}{Math.abs(v).toFixed(2)}</span>
              <span className="mono w-14 text-right text-[var(--dim)]">{x == null ? '' : Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(2)}</span>
            </div>
          ))}
        </div>
        <div className="md:col-span-2">
          <div className="text-[11px] text-[var(--dim)] mb-1.5">Mean |SHAP| over all 963 systems, by descriptor group</div>
          {Object.entries(glob).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
            const m = Math.max(...Object.values(glob))
            return (
              <div key={k} className="mb-1.5 text-[11px]">
                <div className="flex justify-between"><span>{k}</span><span className="mono text-[var(--dim)]">{v.toFixed(2)}</span></div>
                <div className="h-1.5 rounded-full bg-[var(--panel2)] overflow-hidden"><div className="h-full rounded-full" style={{ width: `${v / m * 100}%`, background: alpha(CLASS_COLOR[cls], 0.8) }} /></div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="text-[10px] text-[var(--dim)] mt-3 leading-relaxed">
        {attr.variant}. Attribution describes what the fitted model uses; it is not a causal statement about the alloy, and correlated descriptors share credit.
      </div>
    </div>
  )
}

// ---- label provenance: v2.1 against the manual readings and the threshold / temperature variants ----
function ProvenancePanel({ pair }) {
  const alt = pair.labels_alt || {}
  const keys = ['v1.0', 'v1.1', 'v2.0', 'thr1', 'thr5', 'thr10', 'halfTm'].filter(k => alt[k])
  if (!keys.length) return null
  const nSame = keys.filter(k => sameSet(alt[k], pair.truth)).length
  return (
    <div className="card glow p-4 fadein h-full">
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <History size={15} className="text-[var(--accent)]" />
        <h3 className="text-[11px] uppercase tracking-wider text-[var(--dim)] font-semibold">Label provenance</h3>
        <span className="ml-auto text-[11px] text-[var(--dim)]"><b className="text-[var(--text)]">{nSame}</b> of {keys.length} variants agree with the primary label</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table className="tbl">
          <thead><tr><th style={{ textAlign: 'left' }}>Reading</th>{CLASSES.map(c => <th key={c} style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c].split(' ')[0]}</th>)}<th>same?</th></tr></thead>
          <tbody>
            <tr className="font-semibold"><td style={{ textAlign: 'left' }}>v2.1 · 2 at.% (primary)</td>{CLASSES.map(c => <td key={c}>{pair.truth.includes(c) ? <Dot c={c} /> : ''}</td>)}<td /></tr>
            {keys.map(k => (
              <tr key={k}>
                <td style={{ textAlign: 'left' }}>{VARIANT_LABEL[k]}</td>
                {CLASSES.map(c => <td key={c}>{alt[k].includes(c) ? <Dot c={c} dim={!pair.truth.includes(c)} /> : pair.truth.includes(c) ? <span className="text-[var(--faint)]">·</span> : ''}</td>)}
                <td>{sameSet(alt[k], pair.truth) ? <CheckCircle2 size={14} className="inline" style={{ color: '#22c55e' }} /> : <XCircle size={14} className="inline" style={{ color: '#f59e0b' }} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-[10px] text-[var(--dim)] mt-2 leading-relaxed">Label source: {pair.label_source || 'algorithmic'}. A small dot marks a class present in the variant but not in the primary label; "·" marks a primary class the variant drops.</div>
    </div>
  )
}
const Dot = ({ c, dim }) => <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: CLASS_COLOR[c], opacity: dim ? 0.55 : 1, outline: dim ? `1.5px dashed ${CLASS_COLOR[c]}` : 'none', outlineOffset: 1 }} />

// ---- k-nearest systems in z-scored COMPASS-9 space ----
function SimilarPanel({ pair, similar, openPair }) {
  return (
    <div className="card glow p-4 fadein h-full">
      <div className="flex items-center gap-2 mb-2">
        <Sparkles size={15} className="text-[var(--accent2)]" />
        <h3 className="text-[11px] uppercase tracking-wider text-[var(--dim)] font-semibold">Nearest systems in COMPASS-9 space</h3>
      </div>
      {!similar.length ? (
        <div className="text-[11px] text-[var(--dim)] py-4">Descriptors pending for this system, so no neighbours can be computed.</div>
      ) : (
        <>
          <div className="text-[10px] text-[var(--dim)] mb-2">Euclidean distance after z-scoring D1–D8 + D13 over the 963 learned systems. Neighbours that share an element are marked.</div>
          <div className="flex flex-col gap-1.5">
            {similar.map(({ pair: q, dist }, i) => {
              const shared = [q.A, q.B].filter(e => e === pair.A || e === pair.B)
              const agree = sameSet(q.truth, pair.truth)
              return (
                <button key={q.pair} onClick={() => openPair(q.pair)}
                  className="rcard card text-left px-3 py-2 flex items-center gap-2.5 w-full">
                  <span className="stripe" style={{ background: CLASS_COLOR[dominantClass(q.truth)] || 'var(--border)' }} />
                  <span className="num text-[10px] text-[var(--faint)] w-4">{i + 1}</span>
                  <span className="font-semibold text-sm w-16">{q.pair}</span>
                  <span className="flex flex-wrap gap-1 flex-1">{q.truth.map(c => <Chip key={c} c={c} small />)}</span>
                  {shared.length > 0 && <span className="badge" style={{ background: 'var(--panel2)', color: 'var(--dim)' }}>shares {shared.join(', ')}</span>}
                  <span className="tip num text-[10.5px] text-[var(--dim)]" data-tip={agree ? 'same label set' : 'different label set'}>
                    <span style={{ color: agree ? '#22c55e' : '#f59e0b' }}>●</span> d = {dist.toFixed(2)}
                  </span>
                  <ArrowUpRight size={13} className="text-[var(--faint)]" />
                </button>
              )
            })}
          </div>
          <div className="text-[10px] text-[var(--dim)] mt-2">
            {similar.filter(s => sameSet(s.pair.truth, pair.truth)).length} of {similar.length} neighbours carry the same label set.
          </div>
        </>
      )}
    </div>
  )
}

// ---- DFT properties ----
function DftPanel({ pair, d }) {
  const sources = d.per_source ? Object.entries(d.per_source) : []
  return (
    <div className="card glow p-4 fadein">
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Database size={15} className="text-[var(--accent)]" />
          <h3 className="text-[11px] uppercase tracking-wider text-[var(--dim)] font-semibold">
            DFT properties <span className="text-[var(--accent)]">· {pair.A}–{pair.B}</span>
          </h3>
        </div>
        <div className="flex items-center gap-1.5 text-[10px]">
          {(d.sources || []).map(s => <span key={s} className="px-2 py-0.5 rounded-full chip-grad font-medium">{s}</span>)}
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <div className="stat"><div className="v">{d.n_stable}</div><div className="k">stable compounds on the hull</div></div>
        <div className="stat"><div className="v">{d.ground_state ? d.ground_state.formula : '—'}</div>
          <div className="k">{d.ground_state ? `ground state · ${d.ground_state.Ef} eV/atom · ${d.ground_state.source}` : 'ground state'}</div></div>
        <div className="stat"><div className="v num">{d.min_hull != null ? d.min_hull : '—'}</div><div className="k">min hull distance (eV/atom)</div></div>
        <div className="stat"><div className="v num text-[18px]">{d.elastic ? `${d.elastic.bulk_GPa ?? '—'} / ${d.elastic.shear_GPa ?? '—'}` : '—'}</div>
          <div className="k">{d.elastic ? `bulk / shear GPa · ${d.elastic.source} · ${d.elastic.for}` : 'bulk / shear modulus · not computed'}</div></div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {d.compounds?.length > 0 && (
          <div className="lg:col-span-2">
            <div className="text-[11px] text-[var(--dim)] mb-1">DFT-stable compounds on the convex hull — sorted by formation energy</div>
            <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
              <table className="tbl">
                <thead><tr><th>Compound</th><th>E<sub>f</sub> (eV/atom)</th><th style={{ textAlign: 'left' }}>Space group</th><th style={{ textAlign: 'left' }}>Source</th></tr></thead>
                <tbody>
                  {[...d.compounds].sort((a, b) => (a.Ef ?? 0) - (b.Ef ?? 0)).map((c, i) => (
                    <tr key={i}>
                      <td className="font-semibold">{c.formula}{i === 0 && <span className="ml-1.5 text-[9px] text-[var(--accent3)]">★ ground state</span>}</td>
                      <td className="num">{c.Ef}</td>
                      <td style={{ textAlign: 'left' }} className="text-[var(--dim)]">{c.spacegroup || '—'}</td>
                      <td style={{ textAlign: 'left' }}><span className="text-[var(--accent)]">{c.source}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {sources.length > 0 && (
          <div>
            <div className="text-[11px] text-[var(--dim)] mb-1">Per-source coverage (not averaged)</div>
            <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
              <table className="tbl">
                <thead><tr><th>Source</th><th>entries</th><th>stable</th><th>min E<sub>f</sub></th></tr></thead>
                <tbody>
                  {sources.map(([s, v]) => (
                    <tr key={s}><td className="font-semibold">{s}</td><td className="num">{v.n_entries ?? '—'}</td><td className="num">{v.n_stable ?? '—'}</td><td className="num">{v.min_Ef ?? '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      <div className="text-[10px] text-[var(--dim)] mt-2">
        Computed values from public DFT databases (PBE / PBE+U / OptB88vdW — see source). Multi-source: not averaged; each number keeps its provenance.
      </div>
    </div>
  )
}

const Block = ({ title, children }) => (
  <div className="mb-3">
    <div className="text-[11px] text-[var(--dim)] mb-1">{title}</div>
    <div className="flex flex-wrap gap-1 items-center">{children}</div>
  </div>
)
const Dash = () => <span className="text-[var(--dim)] text-sm">—</span>
export const Chip = ({ c, solid, small }) => (
  <span className={`inline-flex items-center rounded-full font-medium ${small ? 'px-1.5 text-[10px] leading-[16px]' : 'px-2 py-0.5 text-xs'}`}
    style={solid ? { background: CLASS_COLOR[c], color: '#0b1020' } : { border: `1px solid ${CLASS_COLOR[c]}`, color: CLASS_COLOR[c] }}>
    {CLASS_LABEL[c]}
  </span>
)
