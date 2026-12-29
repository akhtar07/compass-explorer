import React from 'react'
import { Coins } from 'lucide-react'
import { useApp } from '../lib/app'
import { Ev } from './Evidence'
import { elPrice, elSource, elWhy, mixCost, matCost, partCost, fmtUSD, fmtINR, withCost, withoutBase, tierText, noneWhy, labelOf, productLoc } from '../lib/cost'

// Approximate price layer (public/data/cost.json, scripts/build_cost.py). Rough on purpose: two significant figures, USD and INR
// side by side, the Estimate badge wherever the number is not the price of the metal itself, and the dated note under every use.
// No number is typed here.
export const useCost = () => useApp().useLazy('cost')
// engmat.json with the cost property and axis laid over it (a copy; see lib/cost.js withCost)
export function useEngmatCost() {
  const { useLazy } = useApp()
  const e = useLazy('engmat'), c = useLazy('cost')
  return e && c ? withCost(e, c) : null
}
export { withoutBase }
const cap = t => (t ? t[0].toUpperCase() + t.slice(1) : t)
const NO_COMP = 'This record has no element composition to price.'
// short tier mark beside a cost value: base-metal estimates and steel product prices are marked apart from composition estimates
export function CostTierBadge({ p }) {
  const cost = useCost()
  if (cost && p?.tier === 'product') return <span className="badge" data-cost-tier="product" title={`${cap(cost.meta.tiers.product)}. ${cost.meta.tier_note.product}`} style={{ background: 'transparent', color: 'var(--text)', border: '1px dashed var(--dim)' }}>product price</span>
  if (!cost || p?.tier !== 'base') return null
  return <span className="badge" data-cost-tier="base" title={`${cap(cost.meta.tiers.base)}. ${cost.meta.tier_note.base}`} style={{ background: 'color-mix(in srgb, #f59e0b 14%, transparent)', color: 'var(--text)', border: '1px dashed color-mix(in srgb, #f59e0b 80%, transparent)' }}>base metal only</span>
}
// material card: how the cost estimate of this record was made (tier), or why there is none; a lower bound is shown here, never ranked
export function MatCostLine({ id }) {
  const cost = useCost()
  if (!cost) return null
  const c = matCost(cost, id), why = noneWhy(cost, id)
  if (!c && !why) return null
  return (
    <div className="text-[11.5px] border-t border-[var(--border)] pt-2 leading-relaxed" data-testid="mat-cost-line" data-cost-tier={c ? c.tier : 'none'}>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><Coins size={12} className="text-[var(--dim)]" aria-hidden="true" /><span className="text-[var(--dim)]">{c?.tier === 'product' ? 'Steel product price' : 'Raw-material cost'}</span>
        {c ? <><Money usd={c.usd} inr={c.inr} lower={c.lower} /><Ev k="estimate" note={labelOf(cost, c)} /><CostTierBadge p={c} />{c.lower && <span className="text-amber-500" data-cost="lower">lower bound, not ranked</span>}</>
          : <span className="text-[var(--dim)]" data-cost="none">no estimate</span>}</div>
      <div className="text-[10.5px] text-[var(--dim)] leading-snug" style={{ overflowWrap: 'anywhere' }}>{c ? tierText(cost, c) : `${cap(why)}.`} {cost.meta.note}</div>
    </div>
  )
}

const LOWER = 'An element of this composition has no price in the source, so the sum covers only the priced part: a lower bound.'
// "$12/kg · ₹1,000/kg"
export function Money({ usd, inr, per = '/kg', lower = false, className = '' }) {
  return <span className={`mono whitespace-nowrap ${className}`}>{lower ? '≥ ' : ''}{fmtUSD(usd)}{per} · {fmtINR(inr)}{per}</span>
}
// the dated note that goes with every price shown
export function CostNote({ className = '', children, inline = false }) {
  const cost = useCost()
  if (!cost) return null
  if (inline) return <span className={`text-[10.5px] text-[var(--dim)] ${className}`} data-testid="cost-note">{cost.meta.note}</span>
  return <div className={`text-[10.5px] text-[var(--dim)] leading-snug ${className}`} role="note" data-testid="cost-note">{children}{children ? ' ' : ''}{cost.meta.note}</div>
}
const EstBadge = ({ e, s }) => (e.estimate ? <Ev k="estimate" note={`Not the price of ${s} metal: ${e.form}.${e.why ? ` ${e.why[0].toUpperCase()}${e.why.slice(1)}.` : ''}`} /> : null)

// price of one element, inline: "Ti $12/kg · ₹1,000/kg"; an element the source does not price says so
export function ElPrice({ s, label = true, className = '' }) {
  const cost = useCost()
  if (!cost) return null
  const p = elPrice(cost, s)
  if (!p) return <span className={`text-[var(--dim)] ${className}`} data-cost-el={s} data-cost="none" title={elSource(cost, s)}>{label ? <span className="mono">{s} </span> : null}no price in source</span>
  return <span className={`inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${className}`} data-cost-el={s} title={elSource(cost, s)}>{label ? <b className="mono">{s}</b> : null}<Money usd={p.usd} inr={p.inr} /><EstBadge e={p.e} s={s} /></span>
}
// under an element symbol in a table cell: two short lines, tooltip with the source row
export function ElPriceCell({ s }) {
  const cost = useCost()
  if (!cost) return null
  const p = elPrice(cost, s)
  return <div className="font-sans font-normal text-[10px] text-[var(--dim)] leading-tight whitespace-nowrap" data-cost-el={s} title={elSource(cost, s)}>{p ? <>{fmtUSD(p.usd)} · {fmtINR(p.inr)} /kg{p.e.estimate ? <span title={`Estimate: ${p.e.form}`}> (est.)</span> : null}</> : 'no price'}</div>
}
// element facts: one line with the form the price refers to
export function ElPriceLine({ s, className = '' }) {
  const cost = useCost()
  if (!cost) return null
  const p = elPrice(cost, s)
  return (
    <div className={`text-[11.5px] leading-relaxed ${className}`} data-testid="el-price">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><Coins size={12} className="text-[var(--dim)]" aria-hidden="true" /><span className="text-[var(--dim)]">Approximate price</span>
        {p ? <><Money usd={p.usd} inr={p.inr} /><EstBadge e={p.e} s={s} /></> : <span className="text-[var(--dim)]">no price in source</span>}</div>
      <div className="text-[10.5px] text-[var(--dim)] leading-snug">{p ? <>{p.e.form}, {p.e.year}{p.e.usgs_estimated ? ' (USGS estimate)' : ''}{p.e.alt ? `; other USGS series: ${p.e.alt.map(a => `${a.detail.split(': ').pop()} ${fmtUSD(a.usd_kg)}/kg`).join(', ')}` : ''}. </> : <>{elWhy(cost, s)[0].toUpperCase()}{elWhy(cost, s).slice(1)}. </>}{cost.meta.note}</div>
    </div>
  )
}
// short text for a title attribute
export function useElPriceText() {
  const cost = useCost()
  return s => { const p = cost && elPrice(cost, s); return p ? `about ${fmtUSD(p.usd)}/kg (${fmtINR(p.inr)}/kg)${p.e.estimate ? ', estimate' : ''}` : cost ? 'no price in source' : '' }
}

// raw-material estimate of a composition {el: amount} (atomic amounts by default), with the price of each element beside it
export function CompCost({ comp, basis = 'at', card = false, className = '' }) {
  const cost = useCost()
  const { elements } = useApp()
  if (!cost || !comp) return null
  const els = Object.keys(comp).filter(s => comp[s] > 0)
  if (!els.length) return null
  const r = mixCost(cost, comp, elements, basis)
  return (
    <div className={`${card ? 'card p-4' : ''} flex flex-col gap-1 text-[12px] leading-relaxed ${className}`} data-testid="comp-cost">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><Coins size={13} className="text-[var(--accent)]" aria-hidden="true" /><span className="font-semibold">Raw-material estimate</span>
        {!r ? <span className="text-[var(--dim)]">no estimate</span>
          : r.none ? <span className="text-[var(--dim)]" data-cost="none">no estimate: no price in source for {r.unpriced.join(', ')}</span>
            : <><Money usd={r.usd} inr={r.inr} lower={r.lower} className="font-semibold" /><Ev k="estimate" note={`Sum of mass fraction times element price. ${cost.meta.label}.${r.lower ? ` ${LOWER}` : ''}${r.est.length ? ` Prices of ${r.est.join(', ')} are themselves estimates from a compound, concentrate or other product form.` : ''}`} />
              {r.lower && <span className="text-amber-500" data-cost="lower">lower bound: no price in source for {r.unpriced.join(', ')} ({(100 * (1 - r.covered)).toFixed(0)}% of the mass)</span>}</>}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px]">{els.map(s => <ElPrice key={s} s={s} />)}</div>
      <div className="text-[10.5px] text-[var(--dim)] leading-snug" role="note">{cost.meta.label[0].toUpperCase()}{cost.meta.label.slice(1)}. {cost.meta.note}</div>
    </div>
  )
}

// Machine elements: rough material cost of the sized part = mass x raw-material estimate of the record
export function PartCostStat({ id, mass }) {
  const cost = useCost()
  if (!cost) return null
  const c = matCost(cost, id), p = partCost(cost, id, mass), why = noneWhy(cost, id)
  const tier = c ? cost.meta.tiers[c.tier].split(':')[0] : ''
  return (
    <div className="stat !py-2 min-w-0" data-testid="part-cost" data-cost-tier={c ? c.tier : 'none'} title={p ? `${tierText(cost, c)} ${cap(labelOf(cost, c))}. ${cost.meta.note}` : c ? '' : `${cap(why || NO_COMP)}`}>
      {p ? <><div className="v !text-[19px] flex flex-wrap items-center gap-x-1.5">{p.lower ? '≥ ' : ''}{fmtUSD(p.usd)} · {fmtINR(p.inr)} <Ev k="estimate" note={`Mass times the ${c.tier === 'product' ? 'steel product price' : 'raw-material estimate'} of this record (${fmtUSD(c.usd)}/kg). ${tierText(cost, c)} ${cap(labelOf(cost, c))}.`} /><CostTierBadge p={c} /></div><div className="k">rough material cost of the part · {c.lower ? '≥ ' : ''}{fmtUSD(c.usd)}/kg · {fmtINR(c.inr)}/kg · {tier}{c.tier === 'base' ? ` (${c.base} price, additions not priced)` : c.tier === 'product' ? ` (${cost.meta.products[c.product].trade_class}, U.S. imports ${cost.meta.products[c.product].year})` : ''}{c.lower ? ', lower bound' : ''}</div></>
        : <><div className="v !text-[19px] text-[var(--dim)]">no estimate</div><div className="k">material cost · {c ? 'no mass' : why ? why.split(':')[0].split(',')[0] : 'no element composition to price'}</div></>}
    </div>
  )
}
// Component designer: cost of the sized component (USD from the cost property laid over the record)
export function SizedCostStat({ usd, id, p }) {
  const cost = useCost()
  if (!cost) return null
  const c = matCost(cost, id)
  if (usd == null) return <div className="stat" data-testid="sized-cost" data-cost="none"><div className="v !text-[17px] text-[var(--dim)]">no estimate</div><div className="k">Material cost: {c?.lower ? `only a lower bound for this record (${fmtUSD(c.usd)}/kg or more), not used as a value` : c ? 'base-metal estimates are switched off' : cap(noneWhy(cost, id) || NO_COMP).replace(/\.$/, '')}</div></div>
  return <div className="stat" data-testid="sized-cost" data-cost-tier={c?.tier}><div className="v mono !text-[17px] flex flex-wrap items-center gap-x-1.5">{fmtUSD(usd)} · {fmtINR(usd * cost.meta.fx.mean)} <Ev k="estimate" note={`Mass times the ${c?.tier === 'product' ? 'steel product price' : 'raw-material estimate'}. ${c ? tierText(cost, c) : ''} ${cap(labelOf(cost, c))}.`} /><CostTierBadge p={p} /></div><div className="k">Rough material cost ({c?.tier === 'product' ? `mass × steel product price; unit value of U.S. imports of ${cost.meta.products[c.product].trade_class}, ${cost.meta.products[c.product].year}` : `mass × raw-material estimate; ${c?.tier === 'base' ? `${c.base} price only, alloying additions not priced` : c?.baseProduct ? 'element prices, iron balance as carbon steel' : 'element prices only'}`})</div></div>
}
// under a chart or ranking that uses the cost axis: what it is, who has one (by tier), the dated note
export function CostAxisNote({ data, ranked, baseIn = true, setBaseIn }) {
  const cost = useCost()
  if (!cost) return null
  const m = cost.meta, T = m.n_by_tier, V = m.n_value_by_tier
  const nLower = m.n_materials_lower_bound, nNone = m.n_materials_engmat - m.n_materials
  const PC = m.products.carbon_steel, PA = m.products.alloy_steel
  return (
    <div className="text-[11.5px] text-[var(--dim)] leading-relaxed" role="note" data-testid="cost-axis-note"><b style={{ color: 'var(--text)' }}>Cost is a rough raw-material estimate.</b> C<sub>m</sub> is a sum of mass fraction × element price ({m.label.replace('raw-material estimate: ', '')}) <Ev k="estimate" />; carbon and low-alloy steels carry a steel product price instead.
      {' '}Coverage of the {m.n_materials_engmat} materials by tier: {V.comp} from the composition of the record (pure elements, titanium alloys); {V.name + V.text} steels, copper-beryllium and aluminium alloys from a nominal composition in MIL-HDBK-5J ({V.name} read from the alloy name, {V.text} from a sentence of the handbook; the iron balance of a steel priced as carbon steel, not as scrap);
      {' '}{V.product} carbon and low-alloy steels at a steel product price, marked <CostTierBadge p={{ tier: 'product' }} />: the unit value of U.S. imports in {PC.year} ({fmtUSD(PC.usd_kg)}/kg carbon steel, {fmtUSD(PA.usd_kg)}/kg alloy steel other than stainless; U.S. Census Bureau FT-900A), a trade average that includes steelmaking and rolling, not a mill quote;
      {' '}{V.base} aluminium, magnesium and beryllium records at the price of the base metal alone, marked <CostTierBadge p={{ tier: 'base' }} /> (additions not priced: too low where they are dearer than the base metal, slightly too high where they are cheaper);
      {' '}{nLower} lower bounds (an addition named without an amount, or far dearer than the base metal) and {nNone} without an estimate (alloys without a composition in the sources held; woods, ceramics and polymers) are {ranked ? 'listed as not assessable, not ranked' : 'not plotted'}.
      {setBaseIn && <>{' '}<label className="inline-flex items-center gap-1.5 text-[var(--text)]"><input type="checkbox" data-testid="cost-base-toggle" checked={baseIn} onChange={e => setBaseIn(e.target.checked)} /> include base-metal estimates ({V.base})</label>.</>}
      {' '}Rupees at {m.fx.mean} INR per USD. {m.note}</div>
  )
}

// Data page: every priced element with the USGS row it comes from
export function CostTable() {
  const cost = useCost()
  const { elements } = useApp()
  if (!cost) return <div className="card p-4"><div className="skeleton h-24" /></div>
  const m = cost.meta, E = cost.elements
  return (
    <div className="card p-4" data-testid="cost-table">
      <div className="text-xs font-semibold mb-1 flex items-center gap-1.5"><Coins size={13} className="text-[var(--accent)]" /> Approximate prices (cost.json): one USGS row per element</div>
      <div className="text-[11.5px] text-[var(--dim)] mb-2 max-w-4xl leading-relaxed">{m.n_elements} elements priced ({m.n_has_data_priced} of the {m.n_has_data} elements of the phase data; no price in source: {m.has_data_unpriced.join(', ')}), built {m.built}, source files retrieved {m.retrieved}.
        {' '}{m.n_by_kind.metal} are prices of the element itself; the others carry the Estimate badge and name their form. Rupees at {m.fx.mean} INR per USD: mean of the {m.fx.n_obs} daily observations of {m.fx.year} ({m.fx.source}); latest observation in the file {m.fx.latest} on {m.fx.latest_date}.
        {' '}Material estimates: {m.n_materials} of the {m.n_materials_engmat} engineering materials ({m.n_by_tier.comp} from the composition of the record, {m.n_by_tier.name} from the alloy name and {m.n_by_tier.text} from a sentence of MIL-HDBK-5J, {m.n_by_tier.base} at the price of the base metal alone, {m.n_by_tier.product} carbon and low-alloy steels at a steel product price; {m.n_materials_lower_bound} of them are lower bounds). {m.label[0].toUpperCase()}{m.label.slice(1)}. {m.note}</div>
      <div className="text-[11.5px] text-[var(--dim)] mb-2 max-w-4xl leading-relaxed" data-testid="cost-products"><b style={{ color: 'var(--text)' }}>Steel product prices.</b> {m.steel_price.usgs_checked}. The price of a carbon or low-alloy steel is therefore a unit value of trade: Customs value divided by quantity of U.S. imports for consumption ({m.sources.census.cite}).
        {' '}{Object.entries(m.products).map(([k, P]) => <span key={k} data-cost-product={k}>{cap(P.trade_class)}: <span className="mono">{fmtUSD(P.usd_kg)}/kg · {fmtINR(P.inr_kg)}/kg</span> <Ev k="estimate" note={`${cap(P.form)}. ${m.tier_note.product}`} /> = {P.value.toLocaleString('en-US')} thousand dollars / {P.quantity.toLocaleString('en-US')} metric tons ({productLoc(cost, k)}; with semifinished products {fmtUSD(P.alt.all_products.usd_kg)}/kg). </span>)}
        {m.tier_note.product} {m.tier_note.steel_base} The element iron keeps the USGS steel scrap price.</div>
      <details>
        <summary className="link text-[12px] cursor-pointer">Show the {m.n_elements} element prices and their source rows</summary>
        <div className="overflow-x-auto mt-2" role="region" aria-label="Element prices and their source rows" tabIndex={0}>
          <table className="w-full text-[11.5px]" style={{ minWidth: 720 }}>
            <thead className="text-[var(--dim)]"><tr><th className="text-left font-normal py-1">element</th><th className="text-right font-normal">USD/kg</th><th className="text-right font-normal pl-2">INR/kg</th><th className="text-left font-normal pl-2">form</th><th className="text-left font-normal pl-2">USGS MCS 2026 row (as printed)</th><th className="text-left font-normal pl-2">year</th></tr></thead>
            <tbody>{Object.entries(E).map(([s, e]) => (
              <tr key={s} className="border-t border-[var(--border)] align-top" data-cost-el={s}>
                <td className="py-1 mono font-semibold whitespace-nowrap">{s} <span className="font-sans font-normal text-[var(--dim)]">{elements[s]?.name}</span></td>
                <td className="py-1 mono text-right whitespace-nowrap">{fmtUSD(e.usd_kg)}</td>
                <td className="py-1 mono text-right whitespace-nowrap pl-2">{fmtINR(e.inr_kg)}</td>
                <td className="py-1 pl-2"><span className="inline-flex flex-wrap items-center gap-1">{e.form}{e.formula && e.formula !== s ? ` (${e.formula}, mass fraction ${e.mass_fraction.toFixed(3)})` : ''} <EstBadge e={e} s={s} /></span></td>
                <td className="py-1 pl-2 text-[10.5px] text-[var(--dim)]" style={{ overflowWrap: 'anywhere' }}>{e.row.commodity}: {e.row.detail.trim()}: <span className="mono">{e.row.value}</span> {e.unit_used} (record {e.row.n}){e.alt ? `; also listed: ${e.alt.map(a => `${a.detail.split(': ').pop()} ${fmtUSD(a.usd_kg)}/kg`).join(', ')}` : ''}</td>
                <td className="py-1 pl-2 mono whitespace-nowrap">{e.year}{e.usgs_estimated ? ' e' : ''}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
        <div className="text-[10.5px] text-[var(--dim)] mt-2 leading-relaxed">e: estimated by USGS. Sources: {m.sources.usgs.cite}, <a className="link" href={m.sources.usgs.url} target="_blank" rel="noreferrer">doi:{m.sources.usgs.doi}</a> ({m.sources.usgs.licence}); {m.sources.fred.cite} ({m.sources.fred.licence}); {m.sources.census.cite}, <a className="link" href={m.sources.census.url} target="_blank" rel="noreferrer">census.gov</a> ({m.sources.census.licence}). Pinned files: <span className="mono break-all">{m.sources.census.file}</span> sha256 <span className="mono break-all">{m.sources.census.sha256.slice(0, 16)}…</span>, <span className="mono break-all">{m.sources.usgs.file}</span> sha256 <span className="mono break-all">{m.sources.usgs.sha256.slice(0, 16)}…</span>, <span className="mono break-all">{m.sources.fred.file}</span> sha256 <span className="mono break-all">{m.sources.fred.sha256.slice(0, 16)}…</span>. Elements named in the source only as an ore or chemical commodity are not converted: {Object.entries(m.absent_why).map(([s, w]) => `${s} (${w})`).join('; ')}.</div>
      </details>
    </div>
  )
}
