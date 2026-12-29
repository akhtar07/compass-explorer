// Approximate price layer. Every number comes from public/data/cost.json (scripts/build_cost.py: USGS Mineral Commodity
// Summaries 2026 and the Federal Reserve H.10 rupee rate); nothing about a price is typed in here.
// Pure functions only (no React), so that scripts/cost_harness.mjs can run them for scripts/verify_cost.py.

export const sig2 = x => Number(Number(x).toPrecision(2))
// prices are rough: two significant figures, grouped digits (rupees with Indian grouping)
const grp = (v, loc) => (v == null || !isFinite(v) ? '–' : sig2(v).toLocaleString(loc, { maximumSignificantDigits: 2 }))
export const fmtUSD = v => `$${grp(v, 'en-US')}`
export const fmtINR = v => `₹${grp(v, 'en-IN')}`
export const both = (usd, inr, per = '') => `${fmtUSD(usd)}${per} · ${fmtINR(inr)}${per}`

// one element: { usd, inr, e } or null ("no price in source")
export function elPrice(cost, s) {
  const e = cost?.elements?.[s]
  return e ? { usd: e.usd_kg, inr: e.inr_kg, e } : null
}
export const elWhy = (cost, s) => cost?.meta?.absent_why?.[s] || 'no price in source'
// where an element price comes from, in one sentence (tooltip text)
export function elSource(cost, s) {
  const e = cost?.elements?.[s]
  if (!e) return `${s}: ${elWhy(cost, s)}.`
  return `${s}: ${e.form}. USGS MCS 2026, ${e.row.commodity}, "${e.row.detail.trim()}": ${e.row.value} ${e.unit_used} (${e.year}${e.usgs_estimated ? ', USGS estimate' : ''})${e.formula && e.formula !== s ? `; divided by the mass fraction of ${s} in ${e.formula} (${e.mass_fraction.toFixed(4)})` : ''}${e.year_note ? `; ${e.year_note}` : ''}${e.why ? `. ${e.why[0].toUpperCase()}${e.why.slice(1)}` : ''}.`
}

// {el: amount} in atomic ('at') or mass ('wt') amounts -> mass fractions that sum to 1 (null when an atomic mass is missing)
export function massFractions(comp, elements, basis = 'at') {
  const out = {}
  let tot = 0
  for (const [s, x] of Object.entries(comp || {})) {
    if (!(x > 0)) continue
    const w = basis === 'wt' ? x : x * (elements?.[s]?.MAGPIE_AtomicWeight ?? NaN)
    if (!isFinite(w)) return null
    out[s] = w; tot += w
  }
  if (!(tot > 0)) return null
  for (const s of Object.keys(out)) out[s] /= tot
  return out
}
// raw-material estimate of a composition: sum of mass fraction x element price over the priced elements.
// lower = true when an element has no price (the sum is then a lower bound); { none } when nothing is priced.
export function mixCost(cost, comp, elements, basis = 'at') {
  const w = massFractions(comp, elements, basis)
  if (!w || !cost?.elements) return null
  let raw = 0, covered = 0
  const unpriced = [], est = []
  for (const [s, f] of Object.entries(w)) {
    const e = cost.elements[s]
    if (!e) { unpriced.push(s); continue }
    raw += f * e.usd_kg_raw; covered += f
    if (e.estimate) est.push(s)
  }
  if (!(covered > 0)) return { none: true, unpriced: unpriced.sort() }
  return { usd: sig2(raw), inr: sig2(raw * cost.meta.fx.mean), raw, covered, unpriced: unpriced.sort(), lower: unpriced.length > 0, est: est.sort(), w }
}
// served estimate of one engmat record, or null (no estimate). tier says how it was made:
//   comp  composition of the record itself (pure element, titanium alloy, literature alloy)
//   name  nominal composition read from the alloy name (MIL-HDBK-5J), balance base metal
//   text  nominal composition stated in a sentence of MIL-HDBK-5J, balance base metal
//   base  base-metal price only, alloying additions not priced (approximate)
// lower = true: not a value (an element without a price, an addition named without an amount, or a base-metal figure with a
// far dearer addition named by the handbook).
export function matCost(cost, id) {
  const d = cost?.materials?.[id]
  return d ? { usd: d.usd_kg, inr: d.inr_kg, raw: d.usd_kg_raw, lower: d.lower_bound, unpriced: d.unpriced || [], est: d.est_els || [], covered: d.covered,
    tier: d.tier, base: d.base || null, comp: d.comp || null, src: d.src || null, unquantified: d.unquantified || [], additions: d.additions || null, dear: d.dear || [], folded: d.folded || null } : null
}
// why a record has no estimate (text), or '' when the builder gives no reason (non-metals, elements without a price)
export const noneWhy = (cost, id) => cost?.meta?.none_why_text?.[cost?.meta?.none_why?.[id]] || ''
const pct = w => `${+(100 * w).toFixed(2)}`
// the composition a composition estimate rests on, as text: "17 Cr, 4 Ni, balance Fe (wt.%)"
export function compText(c) {
  if (!c?.comp) return ''
  const add = Object.entries(c.comp).filter(([s]) => s !== c.base).map(([s, w]) => `${pct(w)} ${s}`)
  return `${add.join(', ')}${add.length ? ', ' : ''}balance ${c.base} (wt.%)`
}
// one material estimate in words: tier label, what it rests on, what it leaves out (card and tooltip text)
export function tierText(cost, c) {
  if (!c) return ''
  const T = cost.meta.tiers, N = cost.meta.tier_note, out = [T[c.tier][0].toUpperCase() + T[c.tier].slice(1)]
  if (c.tier === 'name') out.push(`${compText(c)} from the name "${c.src.name}" (${c.src.loc}). ${N.name}`)
  if (c.tier === 'text') out.push(`${compText(c)} from MIL-HDBK-5J, PDF p. ${c.src.page}: "${c.src.quote}". ${N.text}`)
  if (c.tier === 'base') out.push(`${N.base.replace('the base metal alone', `the base metal alone (${c.base})`)}${c.additions?.length ? ` The handbook names ${c.additions.join(', ')} as additions, without amounts (PDF p. ${c.src.page})` : ''}`)
  if (c.folded) out.push(`Carbon (${Object.values(c.folded).map(pct).join(', ')} wt.%) is left in the iron balance`)
  if (c.unquantified.length) out.push(`Lower bound: the name gives no amount for ${c.unquantified.join(', ')}, dearer than ${c.base}`)
  if (c.dear.length) out.push(`Lower bound: ${c.dear.join(', ')}, named by the handbook as an addition, is more than ${cost.meta.dear_factor} times dearer than ${c.base}, so the base-metal price is not used as a value`)
  if (c.unpriced.length) out.push(`Lower bound: no price in source for ${c.unpriced.join(', ')}`)
  return out.map(x => x.replace(/\.$/, '')).join('. ') + '.'
}
// material cost of a part of a given mass (kg): mass x price per kg, both currencies, rounded to two significant figures
export function partCost(cost, id, mass) {
  const c = matCost(cost, id)
  if (!c || !(mass > 0)) return null
  return { usd: sig2(mass * c.raw), inr: sig2(mass * c.raw * cost.meta.fx.mean), lower: c.lower, perKg: c }
}

// engmat.json with the price layer laid over it (a copy; the served file is not changed): a `cost` property on every record
// that has an estimate which is a value, and a `cost` axis. A lower bound is not a value, so those records get no property.
// The property carries its tier; base-metal estimates (tier 'base') can be taken out again with withoutBase().
const merged = new WeakMap(), stripped = new WeakMap()
export function withCost(engmat, cost) {
  if (!engmat || !cost) return engmat
  let hit = merged.get(engmat)
  if (hit) return hit
  const fx = cost.meta.fx.mean
  let n = 0
  const byTier = {}
  const materials = engmat.materials.map(m => {
    const d = cost.materials[m.id]
    if (!d || d.lower_bound) return m
    const comp = m.comp || d.comp || { [d.base]: 1 }
    n++; byTier[d.tier] = (byTier[d.tier] || 0) + 1
    const els = Object.keys(comp).filter(s => cost.elements[s]).sort((a, b) => comp[b] - comp[a])
    const c = matCost(cost, m.id)
    const rows = `price row${els.length > 1 ? 's' : ''} of ${els.map(s => `${s} (${cost.elements[s].form})`).join(', ')}`
    return { ...m, props: { ...m.props, cost: { v: d.usd_kg, basis: 'estimate', src: 'usgs', tier: d.tier, loc: rows,
      how: `${d.tier === 'comp' ? cost.meta.label : `${tierText(cost, c).replace(/\.$/, '')}. ${cost.meta.label[0].toUpperCase()}${cost.meta.label.slice(1)}`}; about ${fmtINR(d.inr_kg)} per kg at ${fx} INR per USD`, note: cost.meta.note.replace(/\.$/, ''), fmt: both(d.usd_kg, d.inr_kg) } } }
  })
  hit = { ...engmat, materials, meta: { ...engmat.meta, axes: { ...engmat.meta.axes, cost: { label: 'Raw-material cost (element prices only)', unit: 'USD/kg', n, byTier } }, sources: { ...engmat.meta.sources, usgs: cost.meta.sources.usgs } } }
  merged.set(engmat, hit)
  return hit
}
// the same data without the cost property of base-metal estimates (for a ranking or chart that should use composition estimates only)
export function withoutBase(data) {
  if (!data?.meta?.axes?.cost) return data
  let hit = stripped.get(data)
  if (hit) return hit
  const materials = data.materials.map(m => { if (m.props.cost?.tier !== 'base') return m; const { cost: _c, ...props } = m.props; return { ...m, props } })
  const nb = data.meta.axes.cost.byTier.base || 0
  hit = { ...data, materials, meta: { ...data.meta, axes: { ...data.meta.axes, cost: { ...data.meta.axes.cost, n: data.meta.axes.cost.n - nb, baseOut: nb } } } }
  stripped.set(data, hit)
  return hit
}
