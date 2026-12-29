import React from 'react'
import { BookCheck, Microscope, Compass, Ruler, Pencil, Calculator, CircleOff } from 'lucide-react'
import { CLASSES, CLASS_COLOR, CLASS_LABEL } from '../lib/util'

// One evidence-grade badge for the whole site: the same seven words, each with its own icon, colour and border style,
// so the grade is never carried by colour alone. Numbers quoted in a tooltip are passed in by the caller from the
// served JSON (hit rates, macro-F1, tier accuracy); none is typed here.
export const EVIDENCE = {
  assessed: { label: 'Assessed', icon: BookCheck, color: '#0ea5e9', border: 'solid', text: 'Computed from a published CALPHAD assessment (pycalphad equilibrium grid). An assessment is itself a model fitted to measurements.' },
  measured: { label: 'Measured', icon: Microscope, color: '#10b981', border: 'solid', text: 'A published measurement or handbook value, with its source.' },
  predicted: { label: 'Predicted', icon: Compass, color: '#a855f7', border: 'dashed', text: 'Output of the paper’s classifier (MAGPIE + hull), shown with its conformal set. Not checked against any diagram.' },
  rule: { label: 'Rule', icon: Ruler, color: '#f59e0b', border: 'dotted', text: 'An empirical rule from the literature, shown with its measured hit rate where one is served.' },
  sketch: { label: 'Sketch', icon: Pencil, color: '#ec4899', border: 'dashed', text: 'Extrapolated from the binary assessments only: no ternary interaction, no ternary compound.' },
  estimate: { label: 'Estimate', icon: Calculator, color: '#ef4444', border: 'dotted', text: 'Computed here from other served values (for example a rule of mixtures); not a measurement.' },
  na: { label: 'Not assessed', icon: CircleOff, color: '#64748b', border: 'dashed', text: 'Recorded so that it is not forgotten, or outside the data: nothing on this site is computed from it, and it carries no pass or fail.' },
}

export function Ev({ k, note, children, className = '' }) {
  const e = EVIDENCE[k]
  if (!e) return null
  const I = e.icon
  return (
    <span className={`badge ev ${className}`} data-ev={k} title={note ? `${e.label}: ${e.text} ${note}` : `${e.label}: ${e.text}`}
      style={{ background: `color-mix(in srgb, ${e.color} 14%, transparent)`, color: 'var(--text)', border: `1px ${e.border} color-mix(in srgb, ${e.color} 70%, transparent)` }}>
      <I size={10} aria-hidden="true" style={{ color: e.color }} />{children || e.label}
    </span>
  )
}

// the grades in one line (legend)
export function EvidenceLegend({ className = '' }) {
  return (
    <div className={`flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--dim)] ${className}`} data-testid="evidence-legend">
      <span>Evidence grades:</span>
      {Object.keys(EVIDENCE).map(k => <Ev key={k} k={k} />)}
      <span>(hover or long-press a badge for what it means)</span>
    </div>
  )
}

// conformal set as text: classes in the set, "?" where the set holds both answers
export function setWords(set) {
  if (!set) return null
  const yes = CLASSES.filter((c, i) => set[i] === 1), und = CLASSES.filter((c, i) => set[i] === 2)
  return { yes, und, none: !yes.length && !und.length }
}
export function setText(set, alpha = 0.1) {
  const w = setWords(set)
  if (!w) return 'no conformal set'
  const s = w.none ? 'no class in the set' : [...w.yes.map(c => CLASS_LABEL[c]), ...w.und.map(c => `${CLASS_LABEL[c]}?`)].join(', ')
  return `${!w.yes.length && w.und.length ? 'undecided: ' : ''}${s} (conformal set, α = ${alpha})`
}

// A predicted class is never shown without its conformal set: this is the only component that renders one.
export function PredSet({ set, alpha = 0.1, note, oof = false, compact = false }) {
  const w = setWords(set)
  const tip = oof ? 'Out-of-fold: made with this system held out of training.' : 'Trained on every labelled system; this pair has no assessment to check it against.'
  if (!w) return <span className="inline-flex flex-wrap items-center gap-1"><Ev k="predicted" note={tip} /><span className="text-[10.5px] text-[var(--dim)]">no conformal set served</span></span>
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-predset="1" data-set={w.none ? 'no class' : [...w.yes.map(c => CLASS_LABEL[c]), ...w.und.map(c => `${CLASS_LABEL[c]}?`)].join(', ')} title={`${setText(set, alpha)}. "?" = the set holds both yes and no for that class. ${note || ''}`}>
      <Ev k="predicted" note={tip} />
      {w.none && <span className="text-[10.5px] text-[var(--dim)]">no class in the set</span>}
      {!w.yes.length && w.und.length > 0 && <span className="text-[10.5px] font-semibold text-amber-500">undecided</span>}
      {w.yes.map(c => <span key={c} className="text-[10.5px] font-medium" style={{ color: CLASS_COLOR[c] }}>{compact ? CLASS_LABEL[c].split(' ')[0] : CLASS_LABEL[c]}</span>)}
      {w.und.map(c => <span key={c} className="text-[10.5px] text-[var(--dim)]">{compact ? CLASS_LABEL[c].split(' ')[0] : CLASS_LABEL[c]}?</span>)}
      <span className="text-[10px] text-[var(--dim)] whitespace-nowrap">(α = {alpha})</span>
    </span>
  )
}
