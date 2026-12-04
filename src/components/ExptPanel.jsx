import React, { useMemo } from 'react'
import { Scatter } from 'react-chartjs-2'
import { Chart as ChartJS, LinearScale, PointElement, Tooltip, Legend } from 'chart.js'
import { Beaker } from 'lucide-react'
import { useApp, useChartTheme } from '../lib/app'
ChartJS.register(LinearScale, PointElement, Tooltip, Legend)

// Experimental reference layers (expt.json, build_expt_data.py -> verify_expt_data.py):
//  - Goodall et al. 2019 (CC BY 4.0): handbook maximum solubility of B in A, room-temperature phase of A.
//  - Kim et al. 2017 (CC BY 4.0): measured standard formation enthalpies with the MP / OQMD values the
//    dataset authors matched in 2017.
export const useExpt = () => useApp().useLazy('expt')
export const hbSol = (ex, solvent, solute) => {
  const v = ex?.gsol?.[solvent]?.[solute]
  return v == null ? undefined : v / 100
}
export function hbRef(ex, a, b) {
  if (!ex) return ''
  const k = [a, b].sort().join('-')
  const idx = ex.gref?.[k]
  if (idx?.length) return idx.map(i => ex.meta.goodall.refs[i]).join(' | ')
  const note = (a === 'Ag' || b === 'Ag' || a === 'Au' || b === 'Au') ? '; systems immiscible with Ag / Au may instead come from the dataset\'s Ag / Au reviews' : ''
  const un = ex.meta.goodall.refs_unparsed?.length ? `; the dataset's Refs sheet also has entries that are not valid pairs (${ex.meta.goodall.refs_unparsed.join(', ')}), so check it for this system` : ''
  return 'dataset default: ' + ex.meta.goodall.default_ref + note + un
}

export default function ExptPanel({ pair }) {
  const ex = useExpt()
  const { theme } = useApp()
  const ct = useChartTheme()
  const rows = ex?.hf?.[pair.pair]
  const data = useMemo(() => {
    if (!rows) return null
    const ds = (label, pts, color, style) => ({ label, data: pts, pointStyle: style, pointRadius: 5, pointHoverRadius: 7, backgroundColor: color, borderColor: color })
    return { datasets: [
      ds('measured', rows.map(r => ({ x: r.xB * 100, y: r.H, r, src: 'measured' })), '#0ea5e9', 'circle'),
      ds('Materials Project (as matched in the dataset)', rows.filter(r => r.mp).map(r => ({ x: r.xB * 100, y: r.mp[1], r, src: 'MP ' + r.mp[0] })), '#f59e0b', 'triangle'),
      ds('OQMD (as matched in the dataset)', rows.filter(r => r.oqmd).map(r => ({ x: r.xB * 100, y: r.oqmd[1], r, src: 'OQMD ' + r.oqmd[0] })), '#a855f7', 'rectRot'),
    ] }
  }, [rows])
  if (!ex || !rows) return null
  const B = pair.B
  return (
    <div className="card p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Beaker size={14} className="text-[var(--accent)]" />
        <div className="text-sm font-semibold">Measured formation enthalpies</div>
        <span className="text-[11px] text-[var(--dim)]">{rows.length} calorimetric entr{rows.length === 1 ? 'y' : 'ies'} · Kim et al., Sci. Data 4, 170162 (2017), CC BY 4.0</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <div style={{ height: 260 }}>
          <Scatter key={theme} data={data} options={{
            maintainAspectRatio: false, animation: false,
            scales: { x: { type: 'linear', min: 0, max: 100, title: { display: true, text: `at.% ${B}`, color: ct.dim }, grid: { color: ct.grid }, ticks: { color: ct.dim } },
                      y: { title: { display: true, text: 'ΔHf (kJ/mol of atoms)', color: ct.dim }, grid: { color: ct.grid }, ticks: { color: ct.dim } } },
            plugins: { legend: { labels: { color: ct.dim, boxWidth: 8, usePointStyle: true } },
              tooltip: { callbacks: { title: i => i[0].raw.r.f, label: c => `${c.raw.src}: ${c.raw.y.toFixed(1)} kJ/mol` } } } }} />
        </div>
        <div className="overflow-x-auto max-h-[280px] overflow-y-auto">
          <table className="w-full text-[11.5px]">
            <thead className="text-[var(--dim)]"><tr>
              <th className="text-left font-normal">formula</th><th className="text-right font-normal">ΔHf meas.</th><th className="text-right font-normal">MP</th><th className="text-right font-normal">OQMD</th>
              <th className="text-left font-normal pl-2">method</th><th className="text-left font-normal">structure</th></tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.id} className="border-t border-[var(--border)]" title={r.cite}>
                <td className="py-1 mono">{r.f}</td>
                <td className="py-1 mono text-right">{r.H.toFixed(1)}{r.sd != null && <span className="text-[var(--dim)]"> ± {r.sd}</span>}</td>
                <td className="py-1 mono text-right">{r.mp ? r.mp[1].toFixed(1) : '–'}</td>
                <td className="py-1 mono text-right">{r.oqmd ? r.oqmd[1].toFixed(1) : '–'}</td>
                <td className="py-1 pl-2">{r.method}{r.T && r.T !== 298 ? ` (${r.T} K)` : ''}</td>
                <td className="py-1 mono">{[r.ps, r.sg].filter(Boolean).join(' ')}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </div>
      <div className="text-[11px] text-[var(--dim)] leading-relaxed">
        kJ/mol of atoms. Hover a row for the original measurement reference. MP and OQMD columns are the values the dataset authors matched to each measured phase in 2017; current database values may differ (see the DFT panel). Entries without a DFT match are off-stoichiometric or unmatched phases.
      </div>
    </div>
  )
}
