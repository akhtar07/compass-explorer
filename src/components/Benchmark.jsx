import React, { useMemo, useState } from 'react'
import { Line } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler } from 'chart.js'
import { BarChart3, Layers, Activity, SlidersHorizontal, Gauge, Grid3x3, ShieldCheck, FlaskConical, Scale, GitCompare, Shuffle, Tags, Ruler } from 'lucide-react'
import { useApp, useBenchmark, usePredictions, useChartTheme } from '../lib/app'
import { rocCurve, prCurve, f1AtThreshold, confusion, fmt3, signed } from '../lib/metrics'
import { CLASSES, CLASS_COLOR, CLASS_LABEL, setLabel } from '../lib/util'
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler)

// BENCHMARK TAB (referee-2 revision). Every number is read from public/data/benchmark.json (build_site_data.py,
// from the paper's result JSONs) or recomputed in the browser from public/data/predictions.json (the stored
// leave-one-element-out probabilities). Nothing numeric is typed in this file.

const METHOD = {   // [light, dark]
  'e/a (s+p)': ['#c3c1bb', '#cfcdc6'], VEC: ['#a3a6a8', '#b3b6b8'], Miedema: ['#66737d', '#8e9ba5'],
  'hull only': ['#b9a27a', '#d1bb92'], 'COMPASS-9': ['#3f8c9d', '#5fb3c6'], MAGPIE: ['#1f5b6b', '#3d8ea3'],
  'Miedema+hull': ['#8a6f86', '#ab90a7'], 'COMPASS-9+hull': ['#b4698f', '#d38ab0'], 'MAGPIE+hull': ['#6a3566', '#a869a5'],
  'COMPASS+MAGPIE+hull': ['#3d2a52', '#8c79b8'],
}
const isHull = k => /hull/.test(k)
const withA = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, '0')
const excludesZero = ci => ci && (ci[0] > 0 || ci[1] < 0)
const fmtCI = ci => ci ? `[${signed(ci[0])}, ${signed(ci[1])}]` : ''
const DIFF = k => k.split(' - ').map(setLabel).join(' − ')

function SectionHead({ icon: Icon, title, sub, right }) {
  return (
    <div className="flex flex-wrap sm:flex-nowrap items-start gap-2 mb-3">
      <span className="w-7 h-7 rounded-lg chip-grad flex items-center justify-center shrink-0 mt-0.5"><Icon size={15} className="text-[var(--accent)]" /></span>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] uppercase tracking-[.08em] font-semibold text-[var(--dim)]">{title}</div>
        {sub && <div className="text-[12px] text-[var(--dim)] leading-relaxed mt-0.5 max-w-3xl">{sub}</div>}
      </div>
      {right && <div className="ml-auto sm:shrink-0 max-w-full">{right}</div>}
    </div>
  )
}
const Verdict = ({ ci, yes = 'interval excludes 0', no = 'interval includes 0' }) => {
  const ex = excludesZero(ci)
  return <span className="badge" style={{ background: ex ? withA('#22c55e', 0.16) : 'var(--panel3)', color: ex ? '#16a34a' : 'var(--dim)' }}>{ex ? yes : no}</span>
}

export default function Benchmark() {
  const b = useBenchmark()
  const pred = usePredictions()
  const { pairIndex, theme, meta } = useApp()
  const th = useChartTheme()
  const dark = theme !== 'light'
  const mcolor = key => (METHOD[key] || ['#888', '#aaa'])[dark ? 1 : 0]

  const mats = useMemo(() => {
    if (!pred || !pairIndex) return null
    const keys = Object.keys(pred.pairs)
    const Y = keys.map(k => { const t = pairIndex[k]?.truth || []; return CLASSES.map(c => t.includes(c) ? 1 : 0) })
    const P = pred.sets.map((_, si) => keys.map(k => { const r = pred.pairs[k][si]; return r && r.every(v => v != null) ? r : null }))
    return { keys, Y, P }
  }, [pred, pairIndex])

  if (!b) return <div className="flex flex-col gap-4"><div className="skeleton h-40" /><div className="skeleton h-72" /><div className="skeleton h-56" /></div>
  const S = Object.fromEntries(b.sets.map(s => [s.key, s]))
  const best = [...b.sets].sort((a, z) => z.macro - a.macro)[0]
  const nEl = Object.keys(b.per_element?.MAGPIE || {}).length

  return (
    <div className="flex flex-col gap-4 pb-10 fade-up">
      <div className="card glow p-5 hero-grad">
        <div className="flex items-center gap-2 mb-1">
          <BarChart3 size={20} className="text-[var(--accent)]" />
          <h2 className="text-xl font-extrabold leading-tight tracking-tight">Benchmark</h2>
        </div>
        <p className="text-sm text-[var(--dim)] max-w-3xl leading-relaxed">{b.protocol}</p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 mt-4">
          <div className="stat"><div className="v mono">{b.N}</div><div className="k">learned systems (CALPHAD labels v2.1)</div></div>
          <div className="stat"><div className="v mono">{nEl || '—'}</div><div className="k">leave-one-element-out folds</div></div>
          <div className="stat"><div className="v mono">{b.class_counts.join(' / ')}</div><div className="k">iso / partial / immis / inter</div></div>
          <div className="stat"><div className="v mono">{S.MAGPIE?.macro.toFixed(3)}</div><div className="k">MAGPIE macro-F1</div></div>
          <div className="stat"><div className="v mono">{best.macro.toFixed(3)}</div><div className="k">best · {setLabel(best.key)}</div></div>
        </div>
      </div>

      <Primary b={b} th={th} />
      <Ladder b={b} th={th} mcolor={mcolor} />
      <PerClassTable b={b} mcolor={mcolor} />
      <PairedForest b={b} th={th} />
      <CurveExplorer pred={pred} mats={mats} th={th} mcolor={mcolor} S={S} />
      <OperatingPoint pred={pred} mats={mats} th={th} mcolor={mcolor} />
      <Calibration b={b} th={th} />
      <Ablation b={b} th={th} />
      <Robustness b={b} />
      <Learners b={b} />
      <DescriptorLadder b={b} th={th} />

      <div className="text-[10.5px] text-[var(--dim)] leading-relaxed">
        Source: {b.generated.sources.join(', ')} → {b.generated.script} ({b.generated.date}){meta?.paper_commit ? `, paper commit ${meta.paper_commit}` : ''}.
        Curves, F1 values and confusion counts in the live panels are recomputed in the browser from the stored out-of-fold probabilities.
        Cluster intervals resample elements as clusters; dyadic intervals resample elements and weight each system by the product of its two elements' draws, so they also cover the dependence between systems that share an element.
      </div>
    </div>
  )
}

/* ================= the three designated primary comparisons ================= */
function Primary({ b, th }) {
  const rows = b.primary.rows
  const W = 760, L = 250, R = 20, rowH = 46, top = 26, H = top + rows.length * rowH + 28
  const vals = rows.flatMap(r => [...r.dyadic_bonf, ...r.cluster_bonf, 0])
  const lo = Math.floor((Math.min(...vals) - 0.01) * 50) / 50, hi = Math.ceil((Math.max(...vals) + 0.01) * 50) / 50
  const x = v => L + (v - lo) / (hi - lo) * (W - L - R)
  const ticks = []; for (let t = lo; t <= hi + 1e-9; t += 0.02) ticks.push(+t.toFixed(2))
  return (
    <div className="card glow p-4">
      <SectionHead icon={Scale} title={`Primary comparisons · ${b.primary.m} designated, Bonferroni ${(b.primary.level * 100).toFixed(1)} % intervals`}
        sub="Paired macro-F1 differences on the same systems. Thick bar: dyadic Bonferroni interval (the stricter); thin bar: element-cluster Bonferroni interval; dot: point estimate." />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[1000px]" style={{ fontFamily: th.font }}>
        {ticks.map(t => <g key={t}><line x1={x(t)} x2={x(t)} y1={top - 6} y2={H - 22} stroke={t === 0 ? th.ink : th.grid} strokeWidth={t === 0 ? 1.2 : 1} /><text x={x(t)} y={H - 8} fontSize="10" textAnchor="middle" fill={th.dim}>{t.toFixed(2)}</text></g>)}
        {rows.map((r, i) => {
          const cy = top + i * rowH + rowH / 2, ex = excludesZero(r.dyadic_bonf)
          const col = ex ? th.accent : th.faint
          return (
            <g key={r.name}>
              <text x={L - 10} y={cy - 3} fontSize="12" fontWeight="600" textAnchor="end" fill={th.ink}>{DIFF(r.name)}</text>
              <text x={L - 10} y={cy + 12} fontSize="10" textAnchor="end" fill={th.dim}>{r.desc} · n = {r.n}</text>
              <line x1={x(r.cluster_bonf[0])} x2={x(r.cluster_bonf[1])} y1={cy - 9} y2={cy - 9} stroke={col} strokeWidth="1.6" />
              <line x1={x(r.dyadic_bonf[0])} x2={x(r.dyadic_bonf[1])} y1={cy} y2={cy} stroke={col} strokeWidth="5" strokeLinecap="round" opacity="0.85" />
              <circle cx={x(r.delta)} cy={cy} r="5.5" fill={th.panel} stroke={col} strokeWidth="2.2"><title>{signed(r.delta)} · dyadic {fmtCI(r.dyadic_bonf)} · cluster {fmtCI(r.cluster_bonf)}</title></circle>
            </g>
          )
        })}
      </svg>
      <ul className="text-[12px] leading-relaxed mt-1 space-y-0.5">
        {rows.map(r => (
          <li key={r.name} className="flex flex-wrap items-center gap-2">
            <b>{DIFF(r.name)}</b> <span className="mono">{signed(r.delta)}</span>
            <span className="text-[var(--dim)]">dyadic {fmtCI(r.dyadic_bonf)}</span>
            <Verdict ci={r.dyadic_bonf} yes="resolved" no="not resolved" />
          </li>
        ))}
      </ul>
    </div>
  )
}

/* ================= feature-set ladder (SVG dot + cluster CI) ================= */
function Ladder({ b, th, mcolor }) {
  const order = ['e/a (s+p)', 'VEC', 'hull only', 'Miedema', 'COMPASS-9', 'MAGPIE', 'Miedema+hull', 'COMPASS-9+hull', 'MAGPIE+hull', 'COMPASS+MAGPIE+hull']
  const rows = order.map(k => b.sets.find(s => s.key === k)).filter(Boolean)
  const refs = [['always majority', b.trivial.always_majority], ['random at prevalence', b.trivial.random_at_prevalence], ['Hume-Rothery 15 % rule', b.trivial.hume_rothery_solvent]]
  const W = 760, L = 170, R = 60, rowH = 26, top = 30, H = top + rows.length * rowH + 26
  const lo = 0.15, hi = 0.9, x = v => L + (v - lo) / (hi - lo) * (W - L - R)
  const ticks = []; for (let t = 0.2; t <= hi + 1e-9; t += 0.1) ticks.push(+t.toFixed(1))
  return (
    <div className="card glow p-4">
      <SectionHead icon={Layers} title="Feature sets · macro-F1 at the 0.5 operating point"
        sub="Ten-seed XGBoost under leave-one-element-out validation. Whiskers: element-cluster bootstrap 95 % intervals. Dashed lines are references that use no model." />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[1000px]" style={{ fontFamily: th.font }}>
        {ticks.map(t => <g key={t}><line x1={x(t)} x2={x(t)} y1={top - 8} y2={H - 22} stroke={th.grid} /><text x={x(t)} y={H - 8} fontSize="10" textAnchor="middle" fill={th.dim}>{t.toFixed(1)}</text></g>)}
        {refs.map(([n, v], i) => <g key={n}><line x1={x(v)} x2={x(v)} y1={top - 8} y2={H - 22} stroke={th.faint} strokeDasharray="3 3" /><text x={x(v) + 3} y={top - 12 + (i % 2) * 0} fontSize="9" fill={th.dim} transform={`rotate(-0 ${x(v)} ${top})`}>{i === 0 ? n : ''}</text></g>)}
        {rows.map((r, i) => {
          const cy = top + i * rowH + rowH / 2
          return (
            <g key={r.key}>
              <text x={L - 8} y={cy + 4} fontSize="11.5" textAnchor="end" fill={th.ink} fontWeight={isHull(r.key) ? 600 : 400}>{setLabel(r.key)}{r.n !== b.N ? ` (n=${r.n})` : ''}</text>
              <line x1={x(r.cluster[0])} x2={x(r.cluster[1])} y1={cy} y2={cy} stroke={mcolor(r.key)} strokeWidth="3" strokeLinecap="round" opacity=".55" />
              <circle cx={x(r.macro)} cy={cy} r="6" fill={mcolor(r.key)} stroke={th.panel} strokeWidth="1.5"><title>{r.macro.toFixed(3)} [{r.cluster[0].toFixed(3)}, {r.cluster[1].toFixed(3)}] · seed s.d. {r.seed_sd.toFixed(3)}</title></circle>
              <text x={W - R + 6} y={cy + 4} fontSize="10.5" fill={th.dim} fontFamily="JetBrains Mono, monospace">{r.macro.toFixed(3)}</text>
            </g>
          )
        })}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--dim)]">
        {refs.map(([n, v]) => <span key={n}>{n}: <span className="mono">{v.toFixed(3)}</span></span>)}
      </div>
    </div>
  )
}

/* ================= per-class table ================= */
function PerClassTable({ b, mcolor }) {
  return (
    <div className="card glow p-4">
      <SectionHead icon={Grid3x3} title="Per class and threshold-free" sub="F1 per class at 0.5, macro-F1 with its cluster interval and seed s.d., macro ROC-AUC and PR-AUC, the Brier score and expected calibration error, and the exact-match rate of the four-label set." />
      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table className="tbl">
          <thead><tr>
            <th style={{ textAlign: 'left' }}>Feature set</th>
            {CLASSES.map(c => <th key={c} style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c].split(' ')[0]}</th>)}
            <th>Macro-F1</th><th>95 % CI</th><th>seed s.d.</th><th>5-fold</th><th>ROC</th><th>PR</th><th>Brier</th><th>ECE</th><th>exact</th><th>n</th>
          </tr></thead>
          <tbody>
            {b.sets.map(r => (
              <tr key={r.key}>
                <td style={{ textAlign: 'left' }} className="whitespace-nowrap"><span className="inline-block w-2 h-2 rounded-sm mr-1.5" style={{ background: mcolor(r.key) }} />{setLabel(r.key)}</td>
                {r.per_class.map((v, i) => <td key={i} className="num">{v.toFixed(3)}</td>)}
                <td className="num font-semibold">{r.macro.toFixed(3)}</td>
                <td className="num text-[var(--dim)]">{r.cluster[0].toFixed(3)}–{r.cluster[1].toFixed(3)}</td>
                <td className="num text-[var(--dim)]">{r.seed_sd.toFixed(3)}</td>
                <td className="num text-[var(--dim)]">{r.fivefold.toFixed(3)}</td>
                <td className="num">{r.roc_auc.toFixed(3)}</td><td className="num">{r.pr_auc.toFixed(3)}</td>
                <td className="num text-[var(--dim)]">{r.brier.toFixed(3)}</td><td className="num text-[var(--dim)]">{r.ece.toFixed(3)}</td>
                <td className="num text-[var(--dim)]">{r.multilabel.exact.toFixed(3)}</td><td className="num text-[var(--dim)]">{r.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-[10.5px] text-[var(--dim)] mt-1.5">Class prevalence: {CLASSES.map((c, i) => `${CLASS_LABEL[c].toLowerCase()} ${b.prevalence[i].toFixed(3)}`).join(' · ')}. Miedema sets cover the {b.sets.find(s => s.key === 'Miedema')?.n} systems with Miedema parameters. 5-fold: random stratified folds, shown only to contrast with leave-one-element-out.</div>
    </div>
  )
}

/* ================= paired differences forest ================= */
function PairedForest({ b, th }) {
  const [cls, setCls] = useState('macro')
  const keys = Object.keys(b.paired)
  const ci = CLASSES.indexOf(cls)
  const rows = keys.map(k => {
    const p = b.paired[k]
    return cls === 'macro' ? { k, n: p.n, d: p.delta, c: p.cluster, y: p.dyadic } : { k, n: p.n, d: p.per_class[ci].delta, c: p.per_class[ci].cluster, y: null }
  })
  const W = 760, L = 290, R = 70, rowH = 24, top = 14, H = top + rows.length * rowH + 26
  const vals = rows.flatMap(r => [...r.c, ...(r.y || []), 0])
  const lo = Math.floor(Math.min(...vals) * 20) / 20, hi = Math.ceil(Math.max(...vals) * 20) / 20
  const x = v => L + (v - lo) / (hi - lo) * (W - L - R)
  const step = (hi - lo) > 0.5 ? 0.1 : 0.05
  const ticks = []; for (let t = lo; t <= hi + 1e-9; t += step) ticks.push(+t.toFixed(2))
  return (
    <div className="card glow p-4">
      <SectionHead icon={GitCompare} title="Paired differences between feature sets"
        sub="Each row is a paired difference on the same systems. Thick bar: element-cluster 95 % interval; thin outer bar: dyadic 95 % interval (macro-F1 only)."
        right={<div className="seg"><button className={cls === 'macro' ? 'on' : ''} onClick={() => setCls('macro')}>macro</button>{CLASSES.map(c => <button key={c} className={cls === c ? 'on' : ''} style={cls === c ? { color: CLASS_COLOR[c] } : {}} onClick={() => setCls(c)}>{CLASS_LABEL[c].split(' ')[0]}</button>)}</div>} />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[1000px]" style={{ fontFamily: th.font }}>
        {ticks.map(t => <g key={t}><line x1={x(t)} x2={x(t)} y1={top - 4} y2={H - 22} stroke={Math.abs(t) < 1e-9 ? th.ink : th.grid} /><text x={x(t)} y={H - 8} fontSize="10" textAnchor="middle" fill={th.dim}>{t.toFixed(2)}</text></g>)}
        {rows.map((r, i) => {
          const cy = top + i * rowH + rowH / 2, col = excludesZero(r.y || r.c) ? (cls === 'macro' ? th.accent : CLASS_COLOR[cls]) : th.faint
          return (
            <g key={r.k}>
              <text x={L - 8} y={cy + 4} fontSize="11" textAnchor="end" fill={th.ink}>{DIFF(r.k)}{r.n !== b.N ? ` (n=${r.n})` : ''}</text>
              {r.y && <line x1={x(r.y[0])} x2={x(r.y[1])} y1={cy} y2={cy} stroke={col} strokeWidth="1.3" />}
              <line x1={x(r.c[0])} x2={x(r.c[1])} y1={cy} y2={cy} stroke={col} strokeWidth="4.5" strokeLinecap="round" opacity=".8" />
              <circle cx={x(r.d)} cy={cy} r="4.2" fill={th.panel} stroke={col} strokeWidth="2"><title>{signed(r.d)} cluster {fmtCI(r.c)}{r.y ? ` dyadic ${fmtCI(r.y)}` : ''}</title></circle>
              <text x={W - R + 6} y={cy + 4} fontSize="10" fill={th.dim} fontFamily="JetBrains Mono, monospace">{signed(r.d)}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/* ================= live ROC / PR explorer ================= */
const DEFAULT_SETS = ['Miedema', 'COMPASS-9', 'MAGPIE', 'COMPASS-9+hull', 'MAGPIE+hull']
function CurveExplorer({ pred, mats, th, mcolor, S }) {
  const [cls, setCls] = useState('partial')
  const [kind, setKind] = useState('roc')
  const [sel, setSel] = useState(DEFAULT_SETS)
  const ci = CLASSES.indexOf(cls)
  const toggle = k => setSel(s => s.includes(k) ? (s.length > 1 ? s.filter(x => x !== k) : s) : [...s, k])
  const curves = useMemo(() => {
    if (!mats || !pred) return null
    return pred.sets.map((k, si) => {
      const keep = mats.P[si].map((r, i) => r ? i : -1).filter(i => i >= 0)
      const scores = keep.map(i => mats.P[si][i][ci]), labels = keep.map(i => mats.Y[i][ci])
      return { key: k, roc: rocCurve(scores, labels), pr: prCurve(scores, labels), n: keep.length }
    })
  }, [mats, pred, ci])
  const chart = useMemo(() => {
    if (!curves) return null
    const prevalence = curves.find(c => c.key === 'MAGPIE')?.pr.prevalence ?? 0
    const ds = curves.filter(c => sel.includes(c.key)).map(c => ({
      label: setLabel(c.key),
      data: kind === 'roc' ? c.roc.points.map(p => ({ x: p.fpr, y: p.tpr, thr: p.thr })) : c.pr.points.map(p => ({ x: p.recall, y: p.precision, thr: p.thr })),
      borderColor: mcolor(c.key), borderWidth: isHull(c.key) ? 2.4 : 2, borderDash: isHull(c.key) ? [] : [6, 4], pointRadius: 0, pointHitRadius: 6, tension: 0,
    }))
    ds.push({ label: kind === 'roc' ? 'random ranker' : 'prevalence', data: kind === 'roc' ? [{ x: 0, y: 0 }, { x: 1, y: 1 }] : [{ x: 0, y: prevalence }, { x: 1, y: prevalence }], borderColor: th.faint, borderWidth: 1, borderDash: [3, 3], pointRadius: 0, pointHitRadius: 0 })
    const axis = { type: 'linear', min: 0, max: 1, grid: { color: th.grid }, ticks: { color: th.dim, stepSize: 0.2, font: { family: th.font } } }
    return {
      data: { datasets: ds },
      options: {
        maintainAspectRatio: false, animation: { duration: 250 }, parsing: false, normalized: true, interaction: { mode: 'nearest', intersect: false },
        scales: { x: { ...axis, title: { display: true, text: kind === 'roc' ? 'False-positive rate' : 'Recall', color: th.dim } }, y: { ...axis, title: { display: true, text: kind === 'roc' ? 'True-positive rate' : 'Precision', color: th.dim } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => { const p = c.raw; return ` ${c.dataset.label}: ${p.x.toFixed(3)}, ${p.y.toFixed(3)}${p.thr != null && isFinite(p.thr) ? ` · threshold ${p.thr.toFixed(3)}` : ''}` } } } },
      },
    }
  }, [curves, sel, kind, th, mcolor])
  return (
    <div className="card glow p-4">
      <SectionHead icon={FlaskConical} title="Live ROC / PR explorer" sub="Computed in the browser from the stored out-of-fold probabilities for the chosen class. The macro areas in the table above come from the paper's result file." />
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="seg">{CLASSES.map(c => <button key={c} className={cls === c ? 'on' : ''} style={cls === c ? { color: CLASS_COLOR[c] } : {}} onClick={() => setCls(c)}>{CLASS_LABEL[c]}</button>)}</div>
        <div className="seg ml-auto"><button className={kind === 'roc' ? 'on' : ''} onClick={() => setKind('roc')}>ROC</button><button className={kind === 'pr' ? 'on' : ''} onClick={() => setKind('pr')}>Precision–recall</button></div>
      </div>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {(pred?.sets || []).map(k => {
          const on = sel.includes(k)
          return <button key={k} className="facet" style={on ? { borderColor: mcolor(k), background: withA(mcolor(k), 0.16), color: 'var(--text)' } : { color: 'var(--dim)' }} onClick={() => toggle(k)}>
            <span className="w-2 h-2 rounded-full" style={{ background: mcolor(k), opacity: on ? 1 : 0.45 }} />{setLabel(k)}
          </button>
        })}
      </div>
      {!chart ? <div className="skeleton h-80" /> : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-3" style={{ height: 380 }}><Line data={chart.data} options={chart.options} /></div>
          <div className="lg:col-span-2 flex flex-col gap-1.5">
            <div className="text-[11px] uppercase tracking-[.08em] font-semibold text-[var(--dim)]">{kind === 'roc' ? 'ROC-AUC' : 'average precision'} · {CLASS_LABEL[cls]}</div>
            {curves.filter(c => sel.includes(c.key)).sort((a, z) => (kind === 'roc' ? z.roc.auc - a.roc.auc : z.pr.ap - a.pr.ap)).map(c => (
              <div key={c.key} className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-1.5 text-[12px]">
                <svg width="22" height="10"><line x1="0" x2="22" y1="5" y2="5" stroke={mcolor(c.key)} strokeWidth="2.4" strokeDasharray={isHull(c.key) ? '' : '5 3'} /></svg>
                <span className="truncate">{setLabel(c.key)}</span>
                <span className="text-[10px] text-[var(--dim)]">n={c.n}</span>
                <span className="mono ml-auto font-semibold">{fmt3(kind === 'roc' ? c.roc.auc : c.pr.ap)}</span>
              </div>
            ))}
            <div className="text-[10.5px] text-[var(--dim)] leading-relaxed mt-1">Dashed: no hull feature · solid: with hull. Prevalence of {CLASS_LABEL[cls].toLowerCase()}: {fmt3(curves.find(c => c.key === 'MAGPIE')?.pr.prevalence)}.</div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ================= operating-point explorer ================= */
const Slider = ({ value, onChange, color }) => (
  <input type="range" min="0.05" max="0.95" step="0.05" value={value} onChange={e => onChange(+e.target.value)} className="w-full" style={{ accentColor: color || 'var(--accent)' }} />
)
function OperatingPoint({ pred, mats, th, mcolor }) {
  const [setKey, setSetKey] = useState('MAGPIE+hull')
  const [perClass, setPerClass] = useState(false)
  const [thr, setThr] = useState(0.5)
  const [thrs, setThrs] = useState([0.5, 0.5, 0.5, 0.5])
  const si = pred ? pred.sets.indexOf(setKey) : -1
  const sub = useMemo(() => {
    if (!mats || si < 0) return null
    const keep = mats.P[si].map((r, i) => r ? i : -1).filter(i => i >= 0)
    return { P: keep.map(i => mats.P[si][i]), Y: keep.map(i => mats.Y[i]) }
  }, [mats, si])
  const live = useMemo(() => {
    if (!sub) return null
    const t = perClass ? thrs : thr
    const r = f1AtThreshold(sub.P, sub.Y, t)
    const conf = CLASSES.map((_, c) => confusion(sub.P.map(row => row[c]), sub.Y.map(y => y[c]), Array.isArray(t) ? t[c] : t))
    return { ...r, conf }
  }, [sub, perClass, thr, thrs])
  const sweep = useMemo(() => {
    if (!mats || !pred) return null
    const ts = []; for (let t = 0.05; t <= 0.951; t += 0.05) ts.push(+t.toFixed(2))
    return ['COMPASS-9', 'MAGPIE', 'COMPASS-9+hull', 'MAGPIE+hull'].map(k => {
      const s = pred.sets.indexOf(k); const keep = mats.P[s].map((r, i) => r ? i : -1).filter(i => i >= 0)
      const P = keep.map(i => mats.P[s][i]), Y = keep.map(i => mats.Y[i])
      return { k, pts: ts.map(t => ({ x: t, y: f1AtThreshold(P, Y, t).macro })) }
    })
  }, [mats, pred])
  const sweepChart = useMemo(() => {
    if (!sweep) return null
    const ds = sweep.map(s => ({ label: setLabel(s.k), data: s.pts, borderColor: mcolor(s.k), borderWidth: s.k === setKey ? 3 : 1.6, borderDash: isHull(s.k) ? [] : [5, 3], pointRadius: 0, pointHitRadius: 6, tension: 0.25 }))
    if (!perClass) ds.push({ label: 'current threshold', data: [{ x: thr, y: 0 }, { x: thr, y: 1 }], borderColor: th.accent, borderWidth: 1.5, borderDash: [4, 3], pointRadius: 0, pointHitRadius: 0 })
    return {
      data: { datasets: ds },
      options: {
        maintainAspectRatio: false, animation: { duration: 200 }, parsing: false, interaction: { mode: 'nearest', intersect: false },
        scales: {
          x: { type: 'linear', min: 0, max: 1, grid: { color: th.grid }, ticks: { color: th.dim, stepSize: 0.1 }, title: { display: true, text: 'Global decision threshold', color: th.dim } },
          y: { type: 'linear', min: 0, max: 1, grid: { color: th.grid }, ticks: { color: th.dim, stepSize: 0.2 }, title: { display: true, text: 'Macro-F1', color: th.dim } },
        },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => c.dataset.label === 'current threshold' ? null : ` ${c.dataset.label}: ${c.raw.y.toFixed(3)} at ${c.raw.x.toFixed(2)}` } } },
      },
    }
  }, [sweep, setKey, thr, perClass, th, mcolor])
  return (
    <div className="card glow p-4">
      <SectionHead icon={SlidersHorizontal} title="Operating-point explorer"
        sub="Move the decision threshold and watch per-class F1, macro-F1 and the confusion counts recompute. The paper reports the fixed 0.5 point; tuning thresholds on the same systems that are scored would overstate accuracy."
        right={<select className="sel text-[12px] rounded-lg border border-[var(--border)] bg-[var(--input)] px-2 py-1.5" value={setKey} onChange={e => setSetKey(e.target.value)}>{(pred?.sets || []).map(k => <option key={k} value={k}>{setLabel(k)}</option>)}</select>} />
      {!live ? <div className="skeleton h-72" /> : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-2 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <div className="seg"><button className={!perClass ? 'on' : ''} onClick={() => setPerClass(false)}>Global</button><button className={perClass ? 'on' : ''} onClick={() => setPerClass(true)}>Per class</button></div>
              <button className="pill ml-auto" onClick={() => { setThr(0.5); setThrs([0.5, 0.5, 0.5, 0.5]) }}>reset to 0.5</button>
            </div>
            {!perClass ? (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-3">
                <div className="flex items-baseline justify-between text-[12px]"><span className="text-[var(--dim)]">threshold</span><span className="mono font-semibold">{thr.toFixed(2)}</span></div>
                <Slider value={thr} onChange={setThr} />
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-3 flex flex-col gap-2">
                {CLASSES.map((c, i) => (
                  <div key={c}>
                    <div className="flex items-baseline justify-between text-[12px]"><span style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</span><span className="mono font-semibold">{thrs[i].toFixed(2)}</span></div>
                    <Slider value={thrs[i]} color={CLASS_COLOR[c]} onChange={v => setThrs(t => t.map((x, j) => j === i ? v : x))} />
                  </div>
                ))}
              </div>
            )}
            <div className="stat"><div className="v mono">{live.macro.toFixed(3)}</div><div className="k">live macro-F1 · n = {live.n}</div></div>
            <div className="flex flex-col gap-1.5">
              {CLASSES.map((c, i) => {
                const k = live.conf[i], tot = k.tp + k.fp + k.fn + k.tn || 1
                return (
                  <div key={c} className="text-[11.5px]">
                    <div className="flex items-center gap-2 mb-0.5"><span className="w-2 h-2 rounded-full" style={{ background: CLASS_COLOR[c] }} /><span>{CLASS_LABEL[c]}</span><span className="mono ml-auto font-semibold">F1 {live.perClass[i].toFixed(3)}</span></div>
                    <div className="flex h-2.5 rounded-full overflow-hidden gap-px" title={`TP ${k.tp} · FP ${k.fp} · FN ${k.fn} · TN ${k.tn}`}>
                      <span style={{ width: `${k.tp / tot * 100}%`, background: CLASS_COLOR[c] }} /><span style={{ width: `${k.fp / tot * 100}%`, background: withA(CLASS_COLOR[c], 0.45) }} />
                      <span style={{ width: `${k.fn / tot * 100}%`, background: th.faint }} /><span style={{ width: `${k.tn / tot * 100}%`, background: th.grid }} />
                    </div>
                    <div className="flex gap-3 text-[10px] text-[var(--dim)] mono mt-0.5"><span>TP {k.tp}</span><span>FP {k.fp}</span><span>FN {k.fn}</span><span>TN {k.tn}</span></div>
                  </div>
                )
              })}
            </div>
          </div>
          <div className="lg:col-span-3">
            {sweepChart && <div style={{ height: 300 }}><Line data={sweepChart.data} options={sweepChart.options} /></div>}
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[var(--dim)] mt-1">{sweep?.map(s => <span key={s.k} className="inline-flex items-center gap-1"><svg width="16" height="8"><line x1="0" x2="16" y1="4" y2="4" stroke={mcolor(s.k)} strokeWidth="2" strokeDasharray={isHull(s.k) ? '' : '4 2'} /></svg>{setLabel(s.k)}</span>)}</div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ================= calibration ================= */
function Calibration({ b, th }) {
  const keys = Object.keys(b.reliability || {})
  const [key, setKey] = useState('MAGPIE+hull')
  if (!keys.length) return null
  const r = b.reliability[key], MIN = 10
  const ece = b.sets.find(s => s.key === key)
  const mk = c => {
    const d = r[c]; const pts = d.mean_pred.map((x, i) => ({ x, y: d.obs_freq[i], n: d.count[i] })).filter(p => p.x != null)
    return {
      data: { datasets: [
        { data: pts.filter(p => p.n >= MIN), borderColor: CLASS_COLOR[c], backgroundColor: CLASS_COLOR[c], borderWidth: 2, pointRadius: 4, showLine: true, tension: 0 },
        { data: pts.filter(p => p.n < MIN), borderColor: CLASS_COLOR[c], backgroundColor: th.panel, borderWidth: 1.5, pointRadius: 3.5, showLine: false },
        { data: [{ x: 0, y: 0 }, { x: 1, y: 1 }], borderColor: th.faint, borderWidth: 1, borderDash: [3, 3], pointRadius: 0, pointHitRadius: 0 },
      ] },
      options: {
        maintainAspectRatio: false, animation: { duration: 200 }, parsing: false,
        scales: { x: { type: 'linear', min: 0, max: 1, grid: { color: th.grid }, ticks: { color: th.dim, stepSize: 0.25, font: { size: 10 } } }, y: { type: 'linear', min: 0, max: 1, grid: { color: th.grid }, ticks: { color: th.dim, stepSize: 0.25, font: { size: 10 } } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => c.raw.n == null ? null : ` predicted ${c.raw.x.toFixed(3)} · observed ${c.raw.y.toFixed(3)} · ${c.raw.n} systems` } } },
      },
    }
  }
  return (
    <div className="card glow p-4">
      <SectionHead icon={Gauge} title="Calibration"
        sub={`Reliability of the out-of-fold probabilities in ten equal-width bins (x: mean predicted, y: observed frequency); bins with fewer than ${MIN} systems are open markers.`}
        right={<select className="sel text-[12px] rounded-lg border border-[var(--border)] bg-[var(--input)] px-2 py-1.5" value={key} onChange={e => setKey(e.target.value)}>{keys.map(k => <option key={k} value={k}>{setLabel(k)}</option>)}</select>} />
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {CLASSES.map(c => { const ch = mk(c); return (
          <div key={c} className="rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-2.5">
            <div className="text-[11.5px] mb-1 font-semibold" style={{ color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</div>
            <div style={{ height: 180 }}><Line data={ch.data} options={ch.options} /></div>
          </div>) })}
      </div>
      {ece && <div className="text-[11px] text-[var(--dim)] mt-2">{setLabel(key)}: Brier <span className="mono text-[var(--text)]">{ece.brier.toFixed(3)}</span>, expected calibration error <span className="mono text-[var(--text)]">{ece.ece.toFixed(3)}</span>.</div>}
    </div>
  )
}

/* ================= ablation ================= */
function Ablation({ b, th }) {
  const [hull, setHull] = useState(false)
  const pre = hull ? 'COMPASS-9+hull -' : 'COMPASS-9 -'
  const rows = Object.entries(b.ablation).filter(([k]) => k.startsWith(pre + '[')).map(([k, v]) => ({ k: k.slice(pre.length).trim(), ...v }))
  const extra = Object.entries(b.ablation).filter(([k]) => !k.startsWith('COMPASS-9 -') && !k.startsWith('COMPASS-9+hull -'))
  const single = Object.entries(b.single).sort((a, z) => z[1] - a[1])
  return (
    <div className="card glow p-4">
      <SectionHead icon={Ruler} title="What COMPASS-9 relies on · drop-one-block ablation"
        sub="Change in macro-F1 when a descriptor block is removed (negative = the block was load-bearing), with cluster and dyadic 95 % intervals."
        right={<div className="seg"><button className={!hull ? 'on' : ''} onClick={() => setHull(false)}>without hull</button><button className={hull ? 'on' : ''} onClick={() => setHull(true)}>with hull</button></div>} />
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-3 overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="tbl">
            <thead><tr><th style={{ textAlign: 'left' }}>removed</th><th>Δ macro-F1</th><th>cluster 95 %</th><th>dyadic 95 %</th><th /></tr></thead>
            <tbody>
              {rows.map(r => <tr key={r.k}><td style={{ textAlign: 'left' }}>{r.k.replace(/[[\]]/g, '')}</td><td className="num font-semibold">{signed(r.delta)}</td><td className="num text-[var(--dim)]">{fmtCI(r.cluster)}</td><td className="num text-[var(--dim)]">{fmtCI(r.dyadic)}</td><td><Verdict ci={r.dyadic} yes="dyadic excludes 0" no="unresolved" /></td></tr>)}
              {!hull && extra.map(([k, v]) => <tr key={k}><td style={{ textAlign: 'left' }}>{k.replace('dMendeleev', 'ΔMendeleev')}</td><td className="num font-semibold">{signed(v.delta)}</td><td className="num text-[var(--dim)]">{fmtCI(v.cluster)}</td><td className="num text-[var(--dim)]">{fmtCI(v.dyadic)}</td><td><Verdict ci={v.dyadic} yes="dyadic excludes 0" no="unresolved" /></td></tr>)}
            </tbody>
          </table>
        </div>
        <div className="xl:col-span-2">
          <div className="text-[11px] text-[var(--dim)] mb-1.5">Single descriptor alone (macro-F1)</div>
          {single.map(([k, v]) => (
            <div key={k} className="flex items-center gap-2 mb-1 text-[11px]">
              <span className="w-16">{k.replace('_eV', '').replace('_group', '')}</span>
              <div className="flex-1 h-2 rounded bg-[var(--panel2)] overflow-hidden"><div className="h-full rounded" style={{ width: `${v * 100}%`, background: th.accent }} /></div>
              <span className="mono w-12 text-right">{v.toFixed(3)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ================= robustness: label variants, controls, subsets, year, multisource, LOFO, conformal ================= */
function Robustness({ b }) {
  const cols = ['Miedema', 'COMPASS-9', 'MAGPIE', 'COMPASS-9+hull', 'MAGPIE+hull']
  const lofoSets = Object.keys(b.lofo)
  const fams = Object.keys(b.lofo[lofoSets[0]]).filter(f => f !== 'mean')
  const ctl = Object.entries(b.controls).filter(([, v]) => v)
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <div className="card glow p-4">
        <SectionHead icon={Tags} title="Label definition" sub="Macro-F1 when the models are retrained and scored on each label version (same systems)." />
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="tbl"><thead><tr><th style={{ textAlign: 'left' }}>labels</th>{cols.map(c => <th key={c}>{setLabel(c)}</th>)}</tr></thead>
            <tbody>{Object.entries(b.label_variants).map(([k, v]) => <tr key={k} className={/primary/.test(k) ? 'font-semibold' : ''}><td style={{ textAlign: 'left' }}>{k}</td>{cols.map(c => <td key={c} className="num">{fmt3(v[c])}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <div className="text-[10.5px] text-[var(--dim)] mt-1.5">Class counts (970 systems): {Object.entries(b.label_stats).map(([k, v]) => `${k.replace('/970', '')} ${CLASSES.map(c => v.counts[c]).join('/')}`).join(' · ')}.</div>
      </div>

      <div className="card glow p-4">
        <SectionHead icon={ShieldCheck} title="Is the hull gain study bias?" sub="Adding each control to MAGPIE: a count of database entries, missingness indicators, single hull features. Δ against MAGPIE alone." />
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="tbl"><thead><tr><th style={{ textAlign: 'left' }}>set</th><th>Δ vs MAGPIE</th><th>dyadic 95 %</th></tr></thead>
            <tbody>{ctl.map(([k, v]) => <tr key={k}><td style={{ textAlign: 'left' }}>{k.replace(/\+/g, ' + ')}</td><td className="num font-semibold">{signed(v.delta)}</td><td className="num text-[var(--dim)]">{fmtCI(v.dyadic)}</td></tr>)}</tbody>
          </table>
        </div>
        {b.conditional && <>
          <div className="text-[11px] font-semibold mt-3 mb-1">Hull gain measured against a count of experimentally reported structures</div>
          <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
            <table className="tbl"><thead><tr><th style={{ textAlign: 'left' }}>set</th><th style={{ textAlign: 'left' }}>against</th><th>n</th><th>Δ</th><th>dyadic 95 %</th></tr></thead>
              <tbody>{b.conditional.rows.map(([a, r, v]) => <tr key={a + r}><td style={{ textAlign: 'left' }}>{a}</td><td style={{ textAlign: 'left' }}>{r}</td><td className="num">{v.n}</td><td className="num font-semibold">{signed(v.delta)}</td><td className="num text-[var(--dim)]">{fmtCI(v.dyadic)}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="text-[10.5px] text-[var(--dim)] mt-1.5">ICSD count: distinct ICSD structures among the OQMD entries of the pair, harvested for {b.conditional.n_covered} systems; rows with it use those systems only. A reported structure is usually a reported compound: a non-zero ICSD count coincides with the intermetallic label for {(100 * b.conditional.icsd_eq_inter).toFixed(1)} % of these systems, so conditioning on it removes stability information as well as study bias. The MP/JARVIS count includes computed entries.</div>
        </>}
      </div>

      <div className="card glow p-4">
        <SectionHead icon={Shuffle} title="Subsets and assessment year" sub="MAGPIE − COMPASS-9 on chemical subsets, and the hull gain on systems assessed before and after 2005." />
        <div className="overflow-x-auto rounded-lg border border-[var(--border)] mb-3">
          <table className="tbl"><thead><tr><th style={{ textAlign: 'left' }}>subset</th><th>n</th><th>COMPASS-9</th><th>MAGPIE</th><th>Δ</th><th>dyadic 95 %</th></tr></thead>
            <tbody>{Object.entries(b.subsets).map(([k, v]) => <tr key={k}><td style={{ textAlign: 'left' }}>{k}</td><td className="num">{v.n}</td><td className="num">{fmt3(v['COMPASS-9'])}</td><td className="num">{fmt3(v.MAGPIE)}</td><td className="num font-semibold">{signed(v['MAGPIE - COMPASS-9'].delta)}</td><td className="num text-[var(--dim)]">{fmtCI(v['MAGPIE - COMPASS-9'].dyadic)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="tbl"><thead><tr><th style={{ textAlign: 'left' }}>assessed</th><th>n</th><th>MAGPIE hull gain</th><th>dyadic 95 %</th><th>COMPASS-9 hull gain</th></tr></thead>
            <tbody>{Object.entries(b.year).filter(([, v]) => typeof v === 'object').map(([k, v]) => <tr key={k}><td style={{ textAlign: 'left' }}>{k.replace('assessed ', '')}</td><td className="num">{v.n}</td><td className="num font-semibold">{signed(v.magpie_hull_gain.delta)}</td><td className="num text-[var(--dim)]">{fmtCI(v.magpie_hull_gain.dyadic)}</td><td className="num">{signed(v.c9_hull_gain.delta)}</td></tr>)}</tbody>
          </table>
        </div>
      </div>

      <div className="card glow p-4">
        <SectionHead icon={Activity} title="Hull from one database at a time" sub="Gain from adding hull features built from a single database (pooled = all three)." />
        <div className="overflow-x-auto rounded-lg border border-[var(--border)] mb-3">
          <table className="tbl"><thead><tr><th style={{ textAlign: 'left' }}>source</th><th>systems with a hull</th><th>COMPASS-9 gain</th><th>dyadic 95 %</th><th>MAGPIE gain</th><th>dyadic 95 %</th></tr></thead>
            <tbody>{Object.entries(b.multisource).map(([k, v]) => <tr key={k}><td style={{ textAlign: 'left' }}>{k}</td><td className="num">{v.n_min_hull ?? '—'}</td><td className="num">{signed(v['COMPASS-9 gain'].delta)}</td><td className="num text-[var(--dim)]">{fmtCI(v['COMPASS-9 gain'].dyadic)}</td><td className="num font-semibold">{signed(v['MAGPIE gain'].delta)}</td><td className="num text-[var(--dim)]">{fmtCI(v['MAGPIE gain'].dyadic)}</td></tr>)}</tbody>
          </table>
        </div>
        {b.crossverify && <div className="text-[10.5px] text-[var(--dim)]">Hull agreement between databases (entries present in both): {Object.entries(b.crossverify).map(([k, v]) => `${k} ${(v.agree * 100).toFixed(1)} %, κ ${v.kappa.toFixed(2)}`).join(' · ')}.</div>}
      </div>

      <div className="card glow p-4">
        <SectionHead icon={Shuffle} title="Leave one family out" sub="Macro-F1 when a whole chemical family is held out of training (n = systems containing the family)." />
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="tbl"><thead><tr><th style={{ textAlign: 'left' }}>family</th><th>n</th>{lofoSets.map(s => <th key={s}>{setLabel(s)}</th>)}</tr></thead>
            <tbody>
              {fams.map(f => {
                const vals = lofoSets.map(s => b.lofo[s][f].macro), mn = Math.min(...vals)
                return <tr key={f}><td style={{ textAlign: 'left' }}>{f}</td><td className="num">{b.lofo[lofoSets[0]][f].n}</td>{vals.map((v, i) => <td key={i} className="num">{v.toFixed(3)}</td>)}</tr>
              })}
              <tr className="font-semibold"><td style={{ textAlign: 'left' }}>mean</td><td />{lofoSets.map(s => <td key={s} className="num">{fmt3(b.lofo[s].mean)}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="card glow p-4">
        <SectionHead icon={ShieldCheck} title="Conformal prediction sets" sub="Mondrian split-conformal per class: coverage, the share of systems whose set is a single answer, and that answer's accuracy." />
        <ConformalTable b={b} />
      </div>
    </div>
  )
}
function ConformalTable({ b }) {
  const sets = Object.keys(b.conformal)
  const [s, setS] = useState(sets[sets.length - 1])
  const [a, setA] = useState('0.1')
  const d = b.conformal[s][a]
  return (
    <>
      <div className="flex gap-2 mb-2">
        <div className="seg">{sets.map(k => <button key={k} className={s === k ? 'on' : ''} onClick={() => setS(k)}>{setLabel(k)}</button>)}</div>
        <div className="seg ml-auto">{Object.keys(b.conformal[s]).map(k => <button key={k} className={a === k ? 'on' : ''} onClick={() => setA(k)}>α {k}</button>)}</div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table className="tbl"><thead><tr><th style={{ textAlign: 'left' }}>class</th><th>coverage</th><th>single answer</th><th>accuracy of single answers</th></tr></thead>
          <tbody>{CLASSES.map(c => <tr key={c}><td style={{ textAlign: 'left', color: CLASS_COLOR[c] }}>{CLASS_LABEL[c]}</td><td className="num">{(d[c].coverage * 100).toFixed(1)} %</td><td className="num">{(d[c].singleton_frac * 100).toFixed(1)} %</td><td className="num">{(d[c].singleton_acc * 100).toFixed(1)} %</td></tr>)}</tbody>
        </table>
      </div>
      <div className="text-[10.5px] text-[var(--dim)] mt-1.5">All four classes covered jointly for {(d.joint_cov * 100).toFixed(1)} % of systems. Each system page shows its own set and lets you change α.</div>
    </>
  )
}

/* ================= other learners ================= */
function Learners({ b }) {
  const L = b.learners, cols = ['Miedema', 'COMPASS-9', 'MAGPIE', 'COMPASS-9+hull', 'MAGPIE+hull']
  const NAME = { RF: 'random forest', HGB: 'hist. gradient boosting', LR: 'logistic regression', SVM: 'RBF SVM', MLP: 'MLP' }
  return (
    <div className="card glow p-4">
      <SectionHead icon={Grid3x3} title="Other learners (seed 0, same folds)" sub="Is the ordering a property of XGBoost? Macro-F1 of five other learners, with the two key paired gaps." />
      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table className="tbl">
          <thead><tr><th style={{ textAlign: 'left' }}>learner</th>{cols.map(c => <th key={c}>{setLabel(c)}</th>)}<th>MAGPIE − COMPASS-9</th><th>MAGPIE+hull − COMPASS-9+hull</th><th>dyadic 95 %</th></tr></thead>
          <tbody>{Object.entries(L).map(([k, v]) => (
            <tr key={k}><td style={{ textAlign: 'left' }}>{NAME[k] || k}</td>{cols.map(c => <td key={c} className="num">{fmt3(v[c])}</td>)}
              <td className="num font-semibold">{signed(v['MAGPIE - COMPASS-9'].delta)}</td><td className="num font-semibold">{signed(v['MAGPIE+hull - COMPASS-9+hull'].delta)}</td><td className="num text-[var(--dim)]">{fmtCI(v['MAGPIE+hull - COMPASS-9+hull'].dyadic)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  )
}

/* ================= descriptor-version ladder ================= */
function DescriptorLadder({ b, th }) {
  const rows = b.descriptor_ladder
  const W = 760, H = 230, L = 46, R = 16, T = 14, B = 40
  const vals = rows.flatMap(r => [r['COMPASS-9'][0] - r['COMPASS-9'][1], r['COMPASS-9+hull'][0] + r['COMPASS-9+hull'][1]])
  const lo = Math.floor(Math.min(...vals) * 50) / 50 - 0.02, hi = Math.ceil(Math.max(...vals) * 50) / 50 + 0.01
  const x = i => L + (i + 0.5) / rows.length * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B)
  const ticks = []; for (let t = Math.ceil(lo * 50) / 50; t <= hi; t += 0.02) ticks.push(+t.toFixed(2))
  // the v10 rungs are alternatives to v9 (one change each), not further cumulative steps: no line through them
  const alt = r => r.v.startsWith('v10'), iAlt = rows.findIndex(alt)
  const line = key => rows.filter(r => !alt(r)).map((r, i) => `${i ? 'L' : 'M'}${x(i)},${y(r[key][0])}`).join(' ')
  return (
    <div className="card glow p-4">
      <SectionHead icon={Ruler} title="Descriptor corrections, one at a time"
        sub="Each rung applies one correction to the preliminary COMPASS inputs (v0) on the v2.1 labels: Am removed, Harrison radii, one radius set, Zn/Cd/Hg d¹⁰ as core, Mg valence, f configurations, |D7|, every pair evaluated, vacuum alignment (v9, with 16 free atoms below the plane-wave cutoff ENMAX), the same with those atoms recomputed at ENMAX (v9c, final) and a rerun (v9rc). The last four rungs change only the free-atom levels: spherical non-spin-polarised atoms (v10sc, smearing 0.05 eV; v10s2c, 0.2 eV; v10s2rc, v10s2c with the atoms failing the sphericity check kept at v9c) and trivalent lanthanides with f in core (v10tc). Mean ± s.d. of the single-seed macro-F1 over ten seeds." />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[1000px]" style={{ fontFamily: th.font }}>
        {ticks.map(t => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={th.grid} /><text x={L - 6} y={y(t) + 3} fontSize="10" textAnchor="end" fill={th.dim}>{t.toFixed(2)}</text></g>)}
        {iAlt > 0 && <g><line x1={(x(iAlt - 1) + x(iAlt)) / 2} x2={(x(iAlt - 1) + x(iAlt)) / 2} y1={T} y2={H - B} stroke={th.dim} strokeDasharray="3 3" /><text x={(x(iAlt) + x(rows.length - 1)) / 2} y={T + 8} fontSize="10" textAnchor="middle" fill={th.dim}>alternatives to v9c</text></g>}
        {[['COMPASS-9', th.accent], ['COMPASS-9+hull', th.accent2]].map(([k, col]) => (
          <g key={k}>
            <path d={line(k)} fill="none" stroke={col} strokeWidth="2" />
            {rows.map((r, i) => <g key={i}><line x1={x(i)} x2={x(i)} y1={y(r[k][0] - r[k][1])} y2={y(r[k][0] + r[k][1])} stroke={col} strokeWidth="1.5" /><circle cx={x(i)} cy={y(r[k][0])} r={r.v === 'v9c' ? 5 : 3.5} fill={r.v === 'v9c' ? col : th.panel} stroke={col} strokeWidth="1.8"><title>{r.v}: {r[k][0].toFixed(3)} ± {r[k][1].toFixed(3)} (N = {r.N})</title></circle></g>)}
          </g>
        ))}
        {rows.map((r, i) => <text key={r.v} x={x(i)} y={H - B + 16} fontSize="10.5" textAnchor="middle" fill={r.v === 'v9c' ? th.ink : th.dim} fontWeight={r.v === 'v9c' ? 700 : 400}>{r.v}</text>)}
      </svg>
      <div className="flex gap-4 text-[11px] text-[var(--dim)]"><span style={{ color: th.accent }}>● COMPASS-9</span><span style={{ color: th.accent2 }}>● COMPASS-9 + hull</span><span>filled marker: the final descriptors</span></div>
    </div>
  )
}
