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
// served estimate of one engmat record: { usd, inr, lower, unpriced, est } or null (no composition, or nothing priced: no estimate)
export function matCost(cost, id) {
  const d = cost?.materials?.[id]
  return d ? { usd: d.usd_kg, inr: d.inr_kg, raw: d.usd_kg_raw, lower: d.lower_bound, unpriced: d.unpriced || [], est: d.est_els || [], covered: d.covered } : null
}
// material cost of a part of a given mass (kg): mass x price per kg, both currencies, rounded to two significant figures
export function partCost(cost, id, mass) {
  const c = matCost(cost, id)
  if (!c || !(mass > 0)) return null
  return { usd: sig2(mass * c.raw), inr: sig2(mass * c.raw * cost.meta.fx.mean), lower: c.lower, perKg: c }
}

// engmat.json with the price layer laid over it (a copy; the served file is not changed): a `cost` property on every record
// that has a complete estimate, and a `cost` axis. A lower bound is not a value, so those records get no property.
const merged = new WeakMap()
export function withCost(engmat, cost) {
  if (!engmat || !cost) return engmat
  let hit = merged.get(engmat)
  if (hit) return hit
  const fx = cost.meta.fx.mean
  let n = 0
  const materials = engmat.materials.map(m => {
    const d = cost.materials[m.id]
    if (!d || d.lower_bound || !m.comp) return m
    n++
    const els = Object.keys(m.comp).sort((a, b) => m.comp[b] - m.comp[a])
    return { ...m, props: { ...m.props, cost: { v: d.usd_kg, basis: 'estimate', src: 'usgs', loc: `price rows of ${els.map(s => `${s} (${cost.elements[s].form})`).join(', ')}`,
      how: `${cost.meta.label}; about ${fmtINR(d.inr_kg)} per kg at ${fx} INR per USD`, note: cost.meta.note.replace(/\.$/, ''), fmt: both(d.usd_kg, d.inr_kg) } } }
  })
  hit = { ...engmat, materials, meta: { ...engmat.meta, axes: { ...engmat.meta.axes, cost: { label: 'Raw-material cost (element prices only)', unit: 'USD · INR per kg', n } }, sources: { ...engmat.meta.sources, usgs: cost.meta.sources.usgs } } }
  merged.set(engmat, hit)
  return hit
}
