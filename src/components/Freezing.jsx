import React from 'react'
import { Snowflake } from 'lucide-react'
import { useApp } from '../lib/app'
import { Ev } from './Evidence'
import { fzSide, freezeAt, scheil, rankAt } from '../lib/freezing'
import { rangeTxt } from '../lib/thread'

// Freezing range of a base-rich binary alloy at one composition: liquidus, solidus and equilibrium range read from the
// tie lines of freezing.json (build_freezing.py; verify_freezing.py), and a Scheil-Gulliver estimate computed in the
// browser (src/lib/freezing.js). The range is shown as a number with its position among the partners of the base at
// the same atomic fraction: the site sets no limit for "wide".
export const useFreezing = () => useApp().useLazy('freezing')
const K0 = 273.15
const tK = t => `${t.toFixed(0)} K (${(t - K0).toFixed(0)} °C)`
const pc = x => `${+(x * 100).toPrecision(3)}`
const END = { eutectic: 'a eutectic', solid: 'an invariant below which no liquid is left', liquid: 'an invariant below which liquid is still present (freezing goes on below it and is not followed here)', unread: 'the last tie line read (the next isotherm holds no computed equilibrium there)', floor: 'the bottom of the grid' }
export const WHY = { none: 'no liquidus of a solid of the base was read on this side of the diagram', gap: 'the composition lies between two liquidus branches, or between the pure base and the first tie line: a stretch the grid does not resolve', beyond: 'the first solid to freeze at this composition is not a solid of the base, and only the liquidus of the base is read' }

// `compact`: the two-line text of the report; else the block of the window card
export function FreezeBlock({ fz, pair, base, solute, c0, compact = false }) {
  if (!fz) return compact ? null : <div className="skeleton h-16" />
  const side = fzSide(fz, pair, base), e = freezeAt(side, c0)
  if (e.status !== 'ok') return <div className="text-[11.5px]" data-testid="freeze" data-status={e.status}>{!compact && <div className="text-[11px] font-semibold mb-0.5">Freezing at {pc(c0)} at.% {solute}</div>}<span className="text-[var(--dim)]">Freezing range not read: {WHY[e.status]}.</span></div>
  const s = scheil(side, c0), R = rankAt(fz, base, c0), pos = R.pos(solute)
  const b = side.br[e.bi]
  const sol = e.TS[0] == null ? <>below {tK(e.TS[1])} (liquid is, or may be, present below the last tie line read)</> : e.TS[1] - e.TS[0] < 0.05 ? tK(e.TS[0]) : <>between {tK(e.TS[0])} and {tK(e.TS[1])} (the invariant lies between two isotherms)</>
  const lastTxt = s.last === 'base' ? <>the solid is richer in {solute} than the liquid (k above 1), so the last liquid is nearly pure {base} and freezes at {tK(s.Tend)}</>
    : s.last === 'pure' ? <>the liquid runs to pure {solute}, which freezes at {tK(b.end.a[0])}{s.fL != null ? <>; at the last tie line ({tK(s.Tend)}) <span className="mono">{(100 * s.fL).toPrecision(2)} %</span> of the atoms are still liquid, at {pc(s.cL)} at.% {solute}</> : ''}</>
      : s.last === 'congruent' ? <>the liquid runs to the congruent point ({pc(b.end.a[1])} at.% {solute}, {tK(b.end.a[0])}){s.fL != null ? <>; at the last tie line ({tK(s.Tend)}) <span className="mono">{(100 * s.fL).toPrecision(2)} %</span> of the atoms are still liquid</> : ''}</>
        : s.last === 'none' ? <>liquid and solid have the same composition here, so nothing segregates</>
          : <>the last liquid reaches {END[b.end.kind]}{b.end.kind === 'eutectic' ? <> ({b.ph} + {b.end.q})</> : b.end.fields?.length ? <> (next isotherm: {b.end.fields.join(' | ')})</> : ''}{b.end.T != null ? <> between {b.end.T.toFixed(0)} and {s.Tend.toFixed(0)} K</> : ''}. Liquid remaining there: <span className="mono" data-testid="freeze-fl">{s.ext ? `${(100 * s.ext.fL).toPrecision(2)} to ${(100 * s.fL).toPrecision(2)}` : (100 * s.fL).toPrecision(2)} %</span> of the atoms, at <span className="mono">{s.ext ? `${pc(s.cL)} to ${pc(s.ext.cL)}` : pc(s.cL)} at.% {solute}</span>{s.ext ? <> (lower value of the fraction: liquidus extended one isotherm further)</> : ''}</>
  if (compact) return (
    <div className="text-[12px] leading-relaxed" data-testid="freeze" data-status="ok">Freezing at that composition <Ev k="assessed" />: liquidus <span className="mono">{e.TL.toFixed(0)} K</span>, solidus {e.TS[0] == null ? `below ${e.TS[1].toFixed(0)} K` : e.TS[1] - e.TS[0] < 0.05 ? `${e.TS[0].toFixed(0)} K` : `${e.TS[0].toFixed(0)} to ${e.TS[1].toFixed(0)} K`}, equilibrium range <span className="mono">{rangeTxt(e.eq)} K</span> (number {pos} of {R.n} partners of {base} at this fraction, 1 = widest). <Ev k="estimate">Scheil estimate</Ev> <span className="mono">{rangeTxt(s.range)} K</span>, an upper bound.</div>)
  return (
    <div className="flex flex-col gap-0.5 text-[11.5px] leading-relaxed" data-testid="freeze" data-status="ok">
      <div className="text-[11px] font-semibold flex flex-wrap items-center gap-1.5"><Snowflake size={11} className="text-[var(--accent)]" /> Freezing at {pc(c0)} at.% {solute} <Ev k="assessed" /></div>
      <div>Liquidus <b className="mono" data-testid="freeze-tl">{tK(e.TL)}</b>, first solid {b.ph} with {pc(e.cs0)} at.% {solute}{e.k0 != null ? <> (k = <span className="mono">{e.k0.toFixed(2)}</span>)</> : ''}. Solidus {sol}.</div>
      <div>Equilibrium freezing range: <b className="mono" data-testid="freeze-eq">{rangeTxt(e.eq)} K</b>{pos != null && <span data-testid="freeze-rank">: number <span className="mono">{pos}</span> of the <span className="mono">{R.n}</span> partners of {base} with a liquidus read at the same atomic fraction (1 = widest)</span>}.</div>
      <div><Ev k="estimate" note="Scheil-Gulliver: no diffusion in the solid, complete mixing in the liquid, equilibrium at the interface. Integrated in the browser along the stored tie lines down to the first invariant.">Scheil estimate</Ev> Freezing range <b className="mono" data-testid="freeze-scheil">{rangeTxt(s.range)} K</b>: {lastTxt}. An upper bound of the range: real solidification lies between this and equilibrium.</div>
      <div className="text-[var(--dim)]" role="note">For casting, welding and laser fusion: a wide freezing range goes with hot tearing and segregation. The site sets no limit for “wide”; read the number and the position above. Cracking also depends on restraint, grain structure and the process, so this is a prompt, not a prediction. Binary only; fractions are fractions of the atoms.</div>
    </div>
  )
}
