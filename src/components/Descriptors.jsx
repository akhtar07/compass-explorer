import React, { useMemo } from 'react'
import { BookOpen, Sigma } from 'lucide-react'
import { CLASSES, CLASS_COLOR, CLASS_LABEL, dominantClass } from '../lib/util'

const D = [
  { id:'D1', name:'Dominant-level offset', img:'d1_mismatch.png',
    formula:'D₁ = |ε_A − ε_B|',
    desc:'Offset between the dominant valence levels of A and B (priority d > p > s among occupied shells, f never taken). ε are occupied-PDOS centroids of PAW-PBE isolated atoms, aligned to the vacuum level of the 15 Å cell.' },
  { id:'D2', name:'Occupation-weighted offset', img:'d2_weighted.png',
    formula:'D₂ = Σ nₗᴬ nₗ′ᴮ |εₗᴬ − εₗ′ᴮ| / Σ nₗᴬ nₗ′ᴮ',
    desc:'Offset averaged over every pair of occupied valence levels, weighted by their occupations.' },
  { id:'D3', name:'Mean dominant-orbital energy', img:'d3_mean.png',
    formula:'D₃ = ½(ε_A + ε_B)',
    desc:'Mean of the two dominant levels: the common energy scale of the pair.' },
  { id:'D4', name:'Valence-shell similarity', img:'d4_cosine.png',
    formula:'D₄ = cos(v_A, v_B),  v = [n_s, n_p, n_d, n_f]',
    desc:'Cosine of the free-atom occupation vectors (Zn, Cd, Hg d¹⁰ as core; Mg (2,0,0,0)). Dominated by the largest shell, so it acts mainly as a block indicator.' },
  { id:'D5', name:'Harrison coupling', img:'d5_harrison.png',
    formula:'D₅ = |H_AB|,  d = 0.905 (r₀A + r₀B)',
    desc:'Harrison σ coupling for the channel set by the two dominant orbitals (ss, sp, pp ∝ 1/d²; sd, pd ∝ r_d^{3/2}/d^{7/2} with r_d of the d-dominant partner; dd ∝ r_dA^{3/2} r_dB^{3/2}/d⁵), with Harrison’s Solid State Table r_d and Wigner–Seitz r₀.' },
  { id:'D6', name:'Two-level coupling energy', img:'d6_bond.png',
    formula:'D₆ = n_b|H_AB|² / √(D₁² + 4|H_AB|²),  n_b = ½',
    desc:'Energy of a two-level bond with fixed occupancy. It is a coupling energy, not a band-filling cohesion model; for a pure metal D₆ = |H|/4.' },
  { id:'D7', name:'Size mismatch', formula:'D₇ = |r₀A − r₀B| / (r₀A + r₀B)',
    desc:'Relative difference of the experimental Wigner–Seitz radii (one radius set for every element).' },
  { id:'D8', name:'Electronegativity difference', formula:'D₈ = |χ_A − χ_B|  (Allred–Rochow)',
    desc:'Electronegativity difference. Within COMPASS-9 it adds nothing once the group distance D₁₃ is present.' },
  { id:'D13', name:'Periodic-group distance', noimg:true,
    formula:'D₁₃ = |G_A − G_B|',
    desc:'IUPAC group difference, with the lanthanides and actinides in group 3. In both COMPASS-9 and MAGPIE the largest attribution falls on this periodic-group axis (in COMPASS-9, size leads only for the partial class).' },
  { id:'D9', name:'Legacy: geometric-mean |ICOHP|', formula:'D₉ = √(|ICOHP_A|·|ICOHP_B|)', bonding:true,
    desc:'Per-element DFT + LOBSTER bond strength. Not part of COMPASS-9; used only in a control on the systems whose elements both have LOBSTER data.' },
  { id:'D10', name:'Legacy: |ICOHP| difference', formula:'D₁₀ = ||ICOHP_A| − |ICOHP_B||', bonding:true,
    desc:'Not part of COMPASS-9 (control only).' },
  { id:'D11', name:'Legacy: geometric-mean ICOBI', formula:'D₁₁ = √(ICOBI_A·ICOBI_B)', bonding:true,
    desc:'Per-element crystal-orbital bond index. Not part of COMPASS-9 (control only).' },
  { id:'D12', name:'Legacy: ICOBI difference', formula:'D₁₂ = |ICOBI_A − ICOBI_B|', bonding:true,
    desc:'Not part of COMPASS-9 (control only).' },
]
const NBINS = 24

// per-class histogram of one descriptor over the labelled set (dominant class per pair)
function classHist(pairs, id) {
  const vals = []
  pairs.forEach(p => { const v = p.D?.[id]; if (v == null || isNaN(v)) return; vals.push([v, dominantClass(p.truth)]) })
  if (!vals.length) return null
  let lo = Infinity, hi = -Infinity
  vals.forEach(([v]) => { if (v < lo) lo = v; if (v > hi) hi = v })
  const span = hi - lo || 1
  const bins = Object.fromEntries(CLASSES.map(c => [c, new Array(NBINS).fill(0)]))
  const n = Object.fromEntries(CLASSES.map(c => [c, 0]))
  vals.forEach(([v, c]) => { if (!c) return; const b = Math.min(NBINS - 1, Math.floor((v - lo) / span * NBINS)); bins[c][b]++; n[c]++ })
  // normalise each class to its own peak so shape (not prevalence) is compared
  const rows = CLASSES.map(c => { const mx = Math.max(1, ...bins[c]); return { c, n: n[c], w: bins[c].map(x => x / mx) } })
  return { lo, hi, rows, total: vals.length }
}
const tick = v => Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)

function StripChart({ h }) {
  if (!h) return <div className="text-[10.5px] text-[var(--faint)] mt-2">no values</div>
  const W = 240, rowH = 9, gap = 2, left = 0, H = CLASSES.length * (rowH + gap) + 14
  const bw = W / NBINS
  return (
    <div className="mt-2">
      <div className="flex items-center justify-between text-[10px] text-[var(--dim)] mb-1">
        <span>distribution by dominant label</span>
        <span className="mono">n = {h.total}</span>
      </div>
      <svg viewBox={`0 0 ${W + 70} ${H}`} className="w-full" style={{ maxHeight: 70 }} role="img" aria-label="per-class histogram">
        {h.rows.map((r, i) => {
          const y = i * (rowH + gap)
          return (
            <g key={r.c}>
              <rect x={left} y={y} width={W} height={rowH} fill="var(--cell)" rx="2" />
              {r.w.map((v, b) => v > 0 && <rect key={b} x={left + b * bw} y={y} width={Math.max(bw - 0.4, 0.6)} height={rowH} fill={CLASS_COLOR[r.c]} opacity={0.2 + 0.8 * v} />)}
              <text x={W + 5} y={y + rowH - 1.5} fontSize="7.5" fill={CLASS_COLOR[r.c]} fontFamily="Inter, sans-serif">{CLASS_LABEL[r.c].split(' ')[0]}</text>
              <text x={W + 68} y={y + rowH - 1.5} fontSize="7" fill="var(--faint)" textAnchor="end" fontFamily="JetBrains Mono, monospace">{r.n}</text>
            </g>
          )
        })}
        <text x={left} y={H - 2} fontSize="7.5" fill="var(--dim)" fontFamily="JetBrains Mono, monospace">{tick(h.lo)}</text>
        <text x={W} y={H - 2} fontSize="7.5" fill="var(--dim)" textAnchor="end" fontFamily="JetBrains Mono, monospace">{tick(h.hi)}</text>
      </svg>
    </div>
  )
}

export default function Descriptors({ pairs = [] }) {
  const hists = useMemo(() => Object.fromEntries(D.map(d => [d.id, classHist(pairs, d.id)])), [pairs])
  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4 flex flex-col gap-2">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[.12em] text-[var(--dim)]"><BookOpen size={13} className="text-[var(--accent)]" /> Descriptor definitions</div>
        <p className="text-[var(--dim)] text-sm max-w-3xl leading-relaxed">
          <b className="text-[var(--text)]">COMPASS-9</b> (Chemical-Orbital Mismatch, Periodicity And Size Set) is nine closed-form
          functions of per-element quantities: vacuum-aligned PBE free-atom levels, free-atom valence occupations, Harrison
          tight-binding couplings with tabulated d-state radii, Wigner–Seitz radii, Allred–Rochow electronegativity and the
          periodic group. It needs no calculation on the alloy. Under leave-one-element-out validation it is not resolved from a
          three-feature Miedema model and below the 132-feature composition statistics (MAGPIE); its orbital-energy and coupling
          block is load-bearing on its own but has no resolved contribution once convex-hull stability is present (Benchmark tab). D₉–D₁₂ are
          legacy per-element LOBSTER quantities kept for reference; they are not part of COMPASS-9. Per-element inputs are on the
          Periodic Table tab (Model accuracy or Property heatmap mode, hover an element). Each card ends with the descriptor's
          distribution over the {pairs.filter(p => p.D?.D1 != null).length} learned systems, one strip per dominant label (scaled to its own peak).
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {D.map(d => (
          <div key={d.id} className="card p-4 flex flex-col">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-lg font-extrabold grad-text mono">{d.id}</span>
              <span className="text-sm text-[var(--text)]">{d.name}</span>
              <span className="ml-auto badge" style={d.bonding
                ? { background: 'color-mix(in srgb, #f59e0b 16%, transparent)', color: '#d97706' }
                : { background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--accent)' }}>{d.bonding ? 'DFT/LOBSTER' : 'COMPASS-9'}</span>
            </div>
            {!d.noimg && (
              <div className="rounded-lg mt-1 mb-2 flex justify-center bg-white/95 p-1">
                <img src={`./descr/${d.id}.png`} alt={`${d.id} schematic`} className="w-full object-contain max-h-32" />
              </div>
            )}
            <div className="mono text-[12px] rounded-lg px-2 py-1 mb-2 overflow-x-auto flex items-center gap-2" style={{ background: 'var(--panel2)', color: 'var(--accent3)' }}><Sigma size={12} className="shrink-0 opacity-70" /> {d.formula}</div>
            <p className="text-xs text-[var(--dim)] leading-relaxed">{d.desc}</p>
            <div className="mt-auto"><StripChart h={hists[d.id]} /></div>
          </div>
        ))}
      </div>
    </div>
  )
}
