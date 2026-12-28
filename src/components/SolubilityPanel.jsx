import React, { useMemo, useState } from 'react'
import { Scatter } from 'react-chartjs-2'
import { Chart as ChartJS, LinearScale, PointElement, LineElement, Tooltip, Legend } from 'chart.js'
import { Droplets } from 'lucide-react'
import { useApp, useChartTheme } from '../lib/app'
import { useExpt, hbSol, hbRef } from './ExptPanel'
import { Ev } from './Evidence'
import { KIND, headline } from '../lib/windows'
ChartJS.register(LinearScale, PointElement, LineElement, Tooltip, Legend)

// Terminal solid solubility (solvus / solidus side of each terminal phase) read from the same pycalphad grid as
// the label, plus the classical rules next to it. Data: solubility.json (build_solubility.py, verify_solubility.py).
export const useSolubility = () => useApp().useLazy('solubility')
export const useWindows = () => useApp().useLazy('windows')
export const pct = v => (v == null ? '–' : v * 100 < 0.001 ? '<0.001' : v * 100 >= 10 ? (v * 100).toFixed(1) : v * 100 >= 0.1 ? (v * 100).toFixed(2) : (v * 100).toPrecision(2))

// what bounds the solid solution of a side, per kind of boundary (windows.json): never one bare "maximum solubility"
function extent(w, conv, u) {
  if (!w) return '…'
  const h = headline(w)
  if (!h || (!h.cont && !h.best)) return 'no solid terminal phase'
  const parts = (h.cont || []).map(p => `continuous in ${p.ph}, ${conv(p.cont[0]).toFixed(0)} to ${conv(p.cont[1]).toFixed(0)} ${u}`)
  if (h.at) for (const k of 'vtglu') if (h.at.max?.[k]) parts.push(`${h.at.ph} ${KIND[k].label}: up to ${pct(h.at.max[k][0])} at.% at ${conv(h.at.max[k][1]).toFixed(0)} ${u}`)
  return parts.join('; ')
}

export default function SolubilityPanel({ pair }) {
  const sol = useSolubility(), win = useWindows()
  const { theme } = useApp()
  const ct = useChartTheme()
  const [unit, setUnit] = useState('C')
  const ex = useExpt()
  const s = sol?.sys?.[pair.pair]
  const A = pair.A, B = pair.B
  const conv = t => (unit === 'C' ? t - 273.15 : t)
  const data = useMemo(() => {
    if (!s) return null
    const a = s.T.map((t, i) => s.sA[i] == null ? null : { x: s.sA[i] * 100, y: conv(t) }).filter(Boolean)
    const b = s.T.map((t, i) => s.sB[i] == null ? null : { x: 100 - s.sB[i] * 100, y: conv(t) }).filter(Boolean)
    return {
      datasets: [
        { label: `${A}-rich solid solution`, data: a, showLine: true, borderColor: '#0ea5e9', backgroundColor: '#0ea5e9', pointRadius: 0, borderWidth: 2 },
        { label: `${B}-rich solid solution`, data: b, showLine: true, borderColor: '#f59e0b', backgroundColor: '#f59e0b', pointRadius: 0, borderWidth: 2 },
      ],
    }
  }, [s, unit]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!sol) return <div className="card p-4"><div className="skeleton h-40" /></div>
  if (!s) return null
  const options = {
    maintainAspectRatio: false, animation: false, interaction: { mode: 'nearest', intersect: false },
    scales: {
      x: { type: 'linear', min: 0, max: 100, title: { display: true, text: `at.% ${B}`, color: ct.dim }, grid: { color: ct.grid }, ticks: { color: ct.dim } },
      y: { title: { display: true, text: unit === 'C' ? 'T (°C)' : 'T (K)', color: ct.dim }, grid: { color: ct.grid }, ticks: { color: ct.dim } },
    },
    plugins: {
      legend: { labels: { color: ct.dim, boxWidth: 10 } },
      tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.raw.x.toFixed(2)} at.% ${B} at ${c.raw.y.toFixed(0)} ${unit === 'C' ? '°C' : 'K'}` } },
    },
  }
  const inDG = s.dr_A != null && s.dX != null ? (Math.max(s.dr_A, s.dr_B) <= 15 && s.dX <= 0.4) : null
  const rows = [
    ...[['A', A, B], ['B', B, A]].map(([sd, base, x]) => [`${x} in ${base}: single-phase range`, extent(win?.sys?.[pair.pair]?.[sd], conv, unit === 'C' ? '°C' : 'K')]),
    ['Melting onset at the ' + A + ' / ' + B + ' end', `${conv(s.TmA).toFixed(0)} / ${conv(s.TmB).toFixed(0)} ${unit === 'C' ? '°C' : 'K'}`],
    ['Continuous solid solution', s.iso ? 'yes, at some temperature' : 'no'],
    ['Intermediate phases (database names)', s.inter.length ? s.inter.join(', ') : 'none'],
  ]
  const hbA = hbSol(ex, A, B), hbB = hbSol(ex, B, A)
  const hb = ex && (hbA !== undefined || hbB !== undefined)
  const rules = [
    ['Size mismatch |Δr|/r (solvent ' + A + ' / ' + B + ')', s.dr_A == null ? '–' : `${s.dr_A.toFixed(1)} % / ${s.dr_B.toFixed(1)} %`, s.dr_A == null ? null : Math.max(s.dr_A, s.dr_B) <= 15, 'Hume-Rothery: ≤ 15 % favours extensive solubility'],
    ['Electronegativity difference |ΔX| (Pauling)', s.dX == null ? '–' : s.dX.toFixed(2), s.dX == null ? null : s.dX <= 0.4, 'Darken–Gurry: ≤ 0.4'],
    ['Inside the Darken–Gurry ellipse (both)', inDG == null ? '–' : inDG ? 'yes' : 'no', inDG, ''],
    ['Miedema ΔH (equiatomic)', s.dH_mie == null ? '–' : `${s.dH_mie.toFixed(1)} kJ/mol`, null, 'negative favours compound formation; strongly positive favours immiscibility'],
  ]
  return (
    <div className="card p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Droplets size={14} className="text-[var(--accent)]" />
        <div className="text-sm font-semibold">Terminal solid solubility</div>
        <Ev k="assessed" note={`Equilibrium grid of ${pair.tdb || 'the assessment'}.`} />
        <div className="seg ml-auto text-[11px]"><button className={unit === 'C' ? 'on' : ''} onClick={() => setUnit('C')}>°C</button><button className={unit === 'K' ? 'on' : ''} onClick={() => setUnit('K')}>K</button></div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <div style={{ height: 280 }}><Scatter key={theme} data={data} options={options} /></div>
        <div className="flex flex-col gap-3 text-[12px]">
          <table className="w-full"><tbody>
            {rows.map(([k, v]) => <tr key={k} className="border-t border-[var(--border)] align-top"><td className="py-1 pr-2 text-[var(--dim)]">{k}</td><td className="py-1 mono text-right">{v}</td></tr>)}
          </tbody></table>
          {hb && <div>
            <div className="text-[11px] font-semibold mb-1">Literature compilation (Goodall 2019, CC BY 4.0)</div>
            <table className="w-full" title={hbRef(ex, A, B)}><tbody>
              <tr className="border-t border-[var(--border)]"><td className="py-1 pr-2 text-[var(--dim)]">Max. solubility of {B} in {A} (room-temperature {A} phase)</td><td className="py-1 mono text-right">{hbA === undefined ? "not tabulated" : hbA === 0 ? "0 (immiscible in the solid)" : `${pct(hbA)} at.%`}</td></tr>
              <tr className="border-t border-[var(--border)]"><td className="py-1 pr-2 text-[var(--dim)]">Max. solubility of {A} in {B} (room-temperature {B} phase)</td><td className="py-1 mono text-right">{hbB === undefined ? "not tabulated" : hbB === 0 ? "0 (immiscible in the solid)" : `${pct(hbB)} at.%`}</td></tr>
            </tbody></table>
            <div className="text-[10.5px] text-[var(--dim)] mt-0.5">Source: {hbRef(ex, A, B)}. Values come from assessed experimental or calculated diagrams, read off the diagram where not reported, and refer to the room-temperature phase of the solvent; the curve above follows whichever terminal phase the assessment has, so allotropic solvents can differ.</div>
          </div>}
          <div>
            <div className="text-[11px] font-semibold mb-1">Classical rules (for comparison with the assessment)</div>
            <table className="w-full"><tbody>
              {rules.map(([k, v, ok, note]) => (
                <tr key={k} className="border-t border-[var(--border)]" title={note}>
                  <td className="py-1 pr-2 text-[var(--dim)]">{k}</td>
                  <td className="py-1 mono text-right">{v}{ok != null && <span className="ml-1.5" style={{ color: ok ? '#22c55e' : '#ef4444' }}>{ok ? '●' : '○'}</span>}</td>
                </tr>))}
            </tbody></table>
          </div>
        </div>
      </div>
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        Curves: the composition of each terminal solid phase at the end of its single-phase field (the tie-line end), from the pycalphad equilibrium grid of the assessment ({pair.tdb || 'database'}); each point is a solvus, a transus, a miscibility-gap edge or a solidus point, and the curve is empty where the solid solution is continuous or the end is molten: the table names which, for the phase each metal has at half its melting point, and the window card below draws every kind separately. Radii: pymatgen metallic radii; ΔX: Pauling; Miedema: the paper's implementation. Filled dot = rule satisfied, open = not.
      </div>
    </div>
  )
}
